/**
 * The rules that decide a hold, in one place.
 *
 * There is no model here and there is no score: each rule is a plain query over
 * the ledger and a plain sentence explaining what it saw. The transfer path and
 * the attack simulator both call this, so a simulated attack is caught by
 * exactly the code that catches real traffic.
 *
 * The order matters: the more specific shape is asked first, so a circular flow
 * is named as a circular flow rather than as a pass-through that happened to
 * match one leg of it. Every rule that stops the money is asked before any rule
 * that only raises an alert.
 */
import type { Pool } from 'pg';

export type Severity = 'high' | 'medium' | 'low';

export interface RuleHit {
  rule: string;
  reason: string;
  severity: Severity;
  /** The transfers the rule counted, when it counted more than the one it stopped.
   *  Evidence for the operator's queue, never an input to the decision. */
  transferIds?: string[];
  /** The numbers this rule counted, kept so a case can be read in Arabic from
   *  the same values rather than from a translated sentence. */
  facts?: Record<string, number | string>;
  /** The other rules this transfer also matched. The operator reads the most
   *  serious one, and the rest stay in the case detail instead of being lost. */
  alsoMatched?: { rule: string; severity: Severity; reason: string }[];
}

export interface RuleInput {
  pool: Pool;
  fromAccount: string;
  toAccount: string;
  amountMinor: number;
  accountAgeDays: number;
}

const LARGE_LINE_MINOR = 200_000; // 2,000 EGP
const SMURF_TOTAL_MINOR = 500_000; // 5,000 EGP in small pieces
const NEAR_LINE_FLOOR_MINOR = Math.floor(LARGE_LINE_MINOR * 0.9); // just under the line

const count = async (pool: Pool, sql: string, params: unknown[]): Promise<number> => {
  const { rows } = await pool.query<{ n: string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
};

const money = (minor: number) => (minor / 100).toLocaleString('en-US');

/** The severity an operator has set for a rule. High stops the money. */
export async function severityOf(pool: Pool, rule: string): Promise<Severity> {
  const { rows } = await pool.query<{ severity: Severity }>(`select severity from rule_settings where rule = $1`, [rule]);
  return rows[0]?.severity ?? 'medium';
}

/** The hour in Cairo, which is the clock an Egyptian operator reads. */
const cairoHour = (): number =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date())) % 24;

/** Every rule, in the order the operator would want to read it. */
/** Highest severity wins. On a tie the order below decides, and it is fixed so
 *  the same pair of rules always produces the same case: the rule that names the
 *  shape of the money comes before the general behavioural ones. */
const SEVERITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };
const RULE_PRECEDENCE = [
  'CIRCULAR_FLOW',
  'MANY_SENDERS_ONE_ACCOUNT',
  'SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS',
  'RAPID_DRAIN',
  'NEW_BENEFICIARY_LARGE_FIRST',
  'SMURFING',
  'THRESHOLD_AVOIDANCE',
  'REPEATED_IDENTICAL_AMOUNT',
  'SAME_DAY_CLUSTER',
  'CARD_SECOND_ADDED',
  'CARD_REPLACED',
  'PASS_THROUGH',
  'REPEATED_ROUTE',
  'DORMANT_ACCOUNT_WAKES',
  'YOUNG_ACCOUNT_LARGE_TRANSFER',
  'UNUSUAL_HOUR',
  'REPEATED_FAILURES',
];

export async function evaluateRules(input: RuleInput): Promise<RuleHit | null> {
  const { pool, fromAccount, toAccount, amountMinor, accountAgeDays } = input;
  const ids = async (sql: string, params: unknown[]): Promise<string[]> => {
    const { rows } = await pool.query<{ id: string }>(sql, params);
    return rows.map((row) => row.id);
  };

  // The rows a rule counted, for the queue's evidence panel. These are read only
  // after a rule has already fired, so no decision below can depend on them:
  // this is evidence, not logic. Each query repeats the predicate of the rule it
  // belongs to, and none of them feeds back into the verdict.
  const evidence: Record<string, () => Promise<string[]>> = {
    CIRCULAR_FLOW: () =>
      ids(
        `select a.id from transfers a join transfers b on b.from_account = a.to_account
          where a.from_account = $1 and b.to_account = $1
            and a.status = 'settled' and b.status = 'settled'
            and a.created_at > now() - interval '10 minutes'
            and b.created_at > now() - interval '10 minutes'
            and a.to_account = $2
            and abs(b.amount_minor - a.amount_minor) <= (a.amount_minor * 0.15)
         union
         select b.id from transfers a join transfers b on b.from_account = a.to_account
          where a.from_account = $1 and b.to_account = $1
            and a.status = 'settled' and b.status = 'settled'
            and a.created_at > now() - interval '10 minutes'
            and b.created_at > now() - interval '10 minutes'
            and a.to_account = $2
            and abs(b.amount_minor - a.amount_minor) <= (a.amount_minor * 0.15)
         limit 20`,
        [toAccount, fromAccount],
      ),
    MANY_SENDERS_ONE_ACCOUNT: () =>
      ids(
        `select distinct on (from_account) id from transfers
          where to_account = $1 and status = 'settled' and created_at > now() - interval '10 minutes'
          order by from_account, created_at limit 20`,
        [toAccount],
      ),
    SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: () =>
      ids(
        `select distinct on (to_account) id from transfers
          where from_account = $1 and status = 'settled' and created_at > now() - interval '10 minutes'
          order by to_account, created_at limit 20`,
        [fromAccount],
      ),
    PASS_THROUGH: () =>
      ids(
        `select id from transfers
          where to_account = $1 and status = 'settled' and amount_minor >= $2
            and from_bank <> 'cash' and created_at > now() - interval '2 minutes'
          order by created_at limit 20`,
        [fromAccount, Math.floor(amountMinor * 0.8)],
      ),
    RAPID_DRAIN: () =>
      ids(
        `select id from transfers
          where to_account = $1 and status = 'settled' and from_bank <> 'cash'
            and created_at > now() - interval '10 minutes'
         union all
         select id from transfers
          where from_account = $1 and status = 'settled'
            and created_at > now() - interval '10 minutes'
         limit 40`,
        [fromAccount],
      ),
    SAME_DAY_CLUSTER: () =>
      ids(
        `with cohort as (
           select u.account_number, date(u.created_at) as d
             from users u
            where u.account_number is not null
              and u.deleted_at is null
              and date(u.created_at) in (select date(created_at) from users where account_number in ($1,$2))
              and u.created_at > now() - interval '30 days'
         )
         select t.id from cohort c
           join transfers t on (t.from_account = c.account_number or t.to_account = c.account_number)
           join users other on other.account_number = case when t.from_account = c.account_number then t.to_account else t.from_account end
          where other.deleted_at is null
            and t.created_at > now() - interval '24 hours'
            and date(other.created_at) = c.d
          limit 20`,
        [fromAccount, toAccount],
      ),
    THRESHOLD_AVOIDANCE: () =>
      ids(
        `select id from transfers
          where from_account = $1 and status in ('settled','pending','held')
            and amount_minor >= $2 and amount_minor < $3
            and created_at > now() - interval '30 minutes'
          order by created_at limit 20`,
        [fromAccount, NEAR_LINE_FLOOR_MINOR, LARGE_LINE_MINOR],
      ),
    REPEATED_IDENTICAL_AMOUNT: () =>
      ids(
        `select distinct on (to_account) id from transfers
          where from_account = $1 and amount_minor = $2 and status in ('settled','pending','held')
            and created_at > now() - interval '30 minutes'
          order by to_account, created_at limit 20`,
        [fromAccount, amountMinor],
      ),
    SMURFING: () =>
      ids(
        `select id from transfers
          where from_account = $1 and to_account = $2 and status = 'settled'
            and amount_minor < $3 and created_at > now() - interval '15 minutes'
          order by created_at limit 20`,
        [fromAccount, toAccount, LARGE_LINE_MINOR],
      ),
    REPEATED_ROUTE: () =>
      ids(
        `select id from transfers
          where from_account = $1 and to_account = $2 and amount_minor < $3
            and status in ('settled','pending','held')
            and created_at > now() - interval '24 hours'
          order by created_at limit 20`,
        [fromAccount, toAccount, LARGE_LINE_MINOR],
      ),
    REPEATED_FAILURES: () =>
      ids(
        `select a.id from audit_log a
           join users u on u.id = a.actor_user_id
          where u.account_number = $1
            and a.action in ('TRANSFER_REFUSED','TRANSFER_KEY_REFUSED')
            and a.ts > now() - interval '10 minutes'
          order by a.ts limit 20`,
        [fromAccount],
      ),
  };

  const hit = async (rule: string, reason: string, facts?: Record<string, number | string>): Promise<RuleHit> => {
    const rows = evidence[rule] ? await evidence[rule]!() : [];
    return {
      rule,
      reason,
      severity: await severityOf(pool, rule),
      ...(rows.length ? { transferIds: rows } : {}),
      ...(facts ? { facts } : {}),
    };
  };

  const hits: RuleHit[] = [];

  // 1) circular flow: the money comes back to where it started
  // A circle is the money coming back, not two unrelated hops that happen to
  // touch. On a busy network everyone has paid everyone inside half an hour, so
  // the returning leg has to be the same money: within 15 percent of what went
  // out, inside ten minutes.
  const loop = await count(
    pool,
    `select count(*)::text as n from transfers a
       join transfers b on b.from_account = a.to_account
      where a.from_account = $1 and b.to_account = $1
        and a.status = 'settled' and b.status = 'settled'
        and a.created_at > now() - interval '10 minutes'
        and b.created_at > now() - interval '10 minutes'
        and a.to_account = $2
        and abs(b.amount_minor - a.amount_minor) <= (a.amount_minor * 0.15)`,
    [toAccount, fromAccount],
  );
  if (loop > 0) {
    hits.push(await hit('CIRCULAR_FLOW', 'the money is closing a circle: this account paid an account that paid this one back inside 30 minutes, so nothing was really bought', { windowMinutes: 30 }));
  }

  // 2) many different accounts paying one account: the shape of a mule
  const senders = await count(
    pool,
    `select count(distinct from_account)::text as n from transfers
      where to_account = $1 and status = 'settled' and created_at > now() - interval '10 minutes'`,
    [toAccount],
  );
  if (senders >= 5) {
    hits.push(await hit('MANY_SENDERS_ONE_ACCOUNT', `${senders} different accounts paid this account in the last 10 minutes, which is the shape of a mule collecting money`, { count: senders, windowMinutes: 10 }));
  }

  // 3) one account spraying money at many recipients: an account takeover
  const sprayed = await count(
    pool,
    `select count(distinct to_account)::text as n from transfers
      where from_account = $1 and status = 'settled' and created_at > now() - interval '10 minutes'`,
    [fromAccount],
  );
  if (sprayed >= 5) {
    hits.push(await hit('SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS', `this account paid ${sprayed} different accounts in the last 10 minutes, which is a spray of payments rather than a person paying someone`, { count: sprayed, windowMinutes: 10 }));
  }

  // 4a) a dormant account that wakes up and moves a large amount (checked before the general drain rule)
  const quiet = await count(
    pool,
    `select count(*)::text as n from transfers
      where from_account = $1 and status = 'settled' and created_at > now() - interval '1 day'`,
    [fromAccount],
  );
  if (quiet === 0 && amountMinor >= 500_000) {
    const everMoved = await count(pool, `select count(*)::text as n from transfers where from_account = $1 or to_account = $1`, [fromAccount]);
    if (everMoved > 0) {
      hits.push(await hit('DORMANT_ACCOUNT_WAKES', `this account had not moved money for a day and is now sending ${money(amountMinor)} EGP in one payment`, { amountMinor, quietDays: 1 }));
    }
  }

  // 4b) pass-through: money arrives and leaves again almost immediately (checked before the general drain rule)
  const arrivedRow = await pool.query<{ n: string; total: string }>(
    `select count(*)::text as n, coalesce(sum(amount_minor), 0)::text as total from transfers
      where to_account = $1 and status = 'settled' and amount_minor >= $2
        and from_bank <> 'cash'
        and created_at > now() - interval '2 minutes'`,
    [fromAccount, Math.floor(amountMinor * 0.8)],
  );
  const arrived = Number(arrivedRow.rows[0]?.n ?? 0);
  // The sentence names the money that came in, not the rule's own threshold:
  // 80 percent of a 250 EGP transfer is a cut-off, not a receipt.
  const arrivedMinor = Number(arrivedRow.rows[0]?.total ?? 0);
  if (arrived > 0) {
    hits.push(await hit('PASS_THROUGH', `this account received ${money(arrivedMinor)} EGP in the last two minutes and is sending it straight back out, which is money passing through rather than resting`, { arrivedMinor, amountMinor, windowMinutes: 2 }));
  }

  // 4) rapid drain: a large amount arrives and leaves again inside ten minutes
  const inflow = await count(
    pool,
    `select coalesce(sum(amount_minor),0)::text as n from transfers
      where to_account = $1 and status = 'settled' and from_bank <> 'cash'
        and created_at > now() - interval '10 minutes'`,
    [fromAccount],
  );
  if (inflow >= LARGE_LINE_MINOR) {
    const outflow = await count(
      pool,
      `select coalesce(sum(amount_minor),0)::text as n from transfers
        where from_account = $1 and status = 'settled' and created_at > now() - interval '10 minutes'`,
      [fromAccount],
    );
    const leaving = outflow + amountMinor;
    if (leaving >= Math.floor(inflow * 0.9)) {
      hits.push(await hit('RAPID_DRAIN', `${money(inflow)} EGP arrived in this account in the last 10 minutes and ${money(leaving)} EGP is leaving it again, this ${money(amountMinor)} EGP transfer included, which is money being pulled straight back out`, { inflowMinor: inflow, leavingMinor: leaving, amountMinor, windowMinutes: 10 }));
    }
  }

  // 5) a large payment out of an account that was opened days ago
  if (accountAgeDays < 7 && amountMinor >= LARGE_LINE_MINOR) {
    hits.push(await hit('YOUNG_ACCOUNT_LARGE_TRANSFER', `the account is ${accountAgeDays.toFixed(1)} days old and this transfer is at or above the ${money(LARGE_LINE_MINOR)} EGP large-transfer line`, { accountAgeDays: Math.round(accountAgeDays * 10) / 10, amountMinor, lineMinor: LARGE_LINE_MINOR }));
  }

  // 6) accounts opened the same day, paying each other: a ring built in one sitting
  const cluster = await count(
    pool,
    `with cohort as (
       select u.account_number, date(u.created_at) as d
         from users u
        where u.account_number is not null
          and u.deleted_at is null
          and date(u.created_at) in (select date(created_at) from users where account_number in ($1,$2))
          and u.created_at > now() - interval '30 days'
     )
     select count(distinct c.account_number)::text as n
       from cohort c
       join transfers t on (t.from_account = c.account_number or t.to_account = c.account_number)
       join users other on other.account_number = case when t.from_account = c.account_number then t.to_account else t.from_account end
      where other.deleted_at is null
        and t.created_at > now() - interval '24 hours'
        and date(other.created_at) = c.d`,
    [fromAccount, toAccount],
  );
  if (cluster >= 3) {
    hits.push(await hit('SAME_DAY_CLUSTER', `${cluster} accounts opened on the same day are paying each other, which is a set of accounts built together rather than customers who happen to trade`, { count: cluster }));
  }

  // 7) amounts sitting just under the large-transfer line, again and again
  const nearLine = await count(
    pool,
    `select count(*)::text as n from transfers
      where from_account = $1 and status in ('settled','pending','held')
        and amount_minor >= $2 and amount_minor < $3
        and created_at > now() - interval '30 minutes'`,
    [fromAccount, NEAR_LINE_FLOOR_MINOR, LARGE_LINE_MINOR],
  );
  if (nearLine >= 2 && amountMinor >= NEAR_LINE_FLOOR_MINOR && amountMinor < LARGE_LINE_MINOR) {
    hits.push(await hit('THRESHOLD_AVOIDANCE', `${nearLine + 1} payments in the last 30 minutes sit just under the ${money(LARGE_LINE_MINOR)} EGP line, close enough that it reads as staying below the line on purpose`, { count: nearLine + 1, lineMinor: LARGE_LINE_MINOR, windowMinutes: 30 }));
  }

  // 8) the first ever payment to a recipient is itself a large one
  if (amountMinor >= LARGE_LINE_MINOR) {
    const seenBefore = await count(
      pool,
      `select count(*)::text as n from transfers
        where from_account = $1 and to_account = $2 and status in ('settled','pending','held')
          and created_at > now() - interval '90 days'`,
      [fromAccount, toAccount],
    );
    if (seenBefore === 0) {
      hits.push(await hit('NEW_BENEFICIARY_LARGE_FIRST', `this is the first payment this account has ever sent to that recipient, and it is ${money(amountMinor)} EGP, which is the shape of a payout to a mule rather than a normal first payment`, { amountMinor }));
    }
  }

  // 9) the same exact figure sent to several different people
  const sameFigure = await count(
    pool,
    `select count(distinct to_account)::text as n from transfers
      where from_account = $1 and amount_minor = $2 and status in ('settled','pending','held')
        and created_at > now() - interval '30 minutes'`,
    [fromAccount, amountMinor],
  );
  if (sameFigure >= 3) {
    hits.push(await hit('REPEATED_IDENTICAL_AMOUNT', `the exact same amount, ${money(amountMinor)} EGP, has gone to ${sameFigure} different accounts in the last 30 minutes, which is distributing money in equal parcels`, { count: sameFigure, amountMinor, windowMinutes: 30 }));
  }

  // 10) smurfing: many small payments, each under the line, adding up past it
  const smurfs = await pool.query<{ n: string; total: string }>(
    `select count(*)::text as n, coalesce(sum(amount_minor),0)::text as total from transfers
      where from_account = $1 and to_account = $2 and status = 'settled'
        and amount_minor < $3 and created_at > now() - interval '15 minutes'`,
    [fromAccount, toAccount, LARGE_LINE_MINOR],
  );
  const smurfCount = Number(smurfs.rows[0]?.n ?? 0);
  const smurfTotal = Number(smurfs.rows[0]?.total ?? 0) + amountMinor;
  if (smurfCount >= 3 && amountMinor < LARGE_LINE_MINOR && smurfTotal >= SMURF_TOTAL_MINOR) {
    hits.push(await hit('SMURFING', `${smurfCount + 1} payments of under ${money(LARGE_LINE_MINOR)} EGP went to the same account inside 15 minutes, ${money(smurfTotal)} EGP in total, which is splitting one large payment into pieces`, { count: smurfCount + 1, totalMinor: smurfTotal, lineMinor: LARGE_LINE_MINOR, windowMinutes: 15 }));
  }

  // 11) the same sender paying the same recipient over and over
  const sameRoute = await count(
    pool,
    `select count(*)::text as n from transfers
      where from_account = $1 and to_account = $2 and amount_minor < $3
        and status in ('settled','pending','held')
        and created_at > now() - interval '24 hours'`,
    [fromAccount, toAccount, LARGE_LINE_MINOR],
  );
  if (sameRoute >= 3) {
    hits.push(await hit('REPEATED_ROUTE', `${sameRoute} payments went from this account to the same recipient in the last 24 hours, each under the ${money(LARGE_LINE_MINOR)} EGP line`, { count: sameRoute, lineMinor: LARGE_LINE_MINOR, windowHours: 24 }));
  }

  // 14) several failed attempts in a row from the same account
  const failures = await count(
    pool,
    `select count(*)::text as n from audit_log a
       join users u on u.id = a.actor_user_id
      where u.account_number = $1
        and a.action in ('TRANSFER_REFUSED','TRANSFER_KEY_REFUSED')
        and a.ts > now() - interval '10 minutes'`,
    [fromAccount],
  );
  if (failures >= 2) {
    hits.push(await hit('REPEATED_FAILURES', `${failures} payment attempts from this account were refused in the last 10 minutes, which is someone trying again and again`, { count: failures, windowMinutes: 10 }));
  }

  // 15) money moving in the small hours, in an amount worth looking at. An odd
  // hour on its own is not evidence: at 03:00 every payment in the country is at
  // an odd hour, and flagging them all buries the cases that matter.
  const hour = cairoHour();
  if (hour < 6 && amountMinor >= 500_000) {
    hits.push(await hit('UNUSUAL_HOUR', `this payment of ${money(amountMinor)} EGP went out at ${String(hour).padStart(2, '0')}:00 Cairo time, in the hours when almost nobody pays and the amount is large`, { amountMinor, hour }));
  }

  if (hits.length === 0) return null;
  const rankOf = (h: RuleHit) => SEVERITY_RANK[h.severity] ?? 0;
  const orderOf = (h: RuleHit) => {
    const i = RULE_PRECEDENCE.indexOf(h.rule);
    return i === -1 ? RULE_PRECEDENCE.length : i;
  };
  const sorted = hits
    .map((h, i) => ({ h, i }))
    .sort((a, b) => rankOf(b.h) - rankOf(a.h) || orderOf(a.h) - orderOf(b.h) || a.i - b.i);
  const best = sorted[0].h;
  const alsoMatched = sorted.slice(1).map((x) => ({ rule: x.h.rule, severity: x.h.severity, reason: x.h.reason }));
  return alsoMatched.length > 0 ? { ...best, alsoMatched } : best;
}
