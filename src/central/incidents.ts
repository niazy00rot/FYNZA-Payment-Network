/**
 * Incidents: alerts that belong to the same story, put together.
 *
 * The queue answers "what needs a decision". This answers "what happened".
 * Twenty separate cards that share accounts are one event that moved, so the
 * console groups them by what actually connects them:
 *
 *   - the same account appearing in both (as sender or recipient),
 *   - a transfer that one case sent and another case received,
 *   - and time: a group only holds together while its members are within the
 *     same window, so last night's traffic is not merged into today's.
 *
 * Nothing is inferred from names or amounts alone: two people paying the same
 * figure are not the same incident unless an account joins them.
 */
import type { Pool } from 'pg';

export interface IncidentAccount {
  accountNumber: string;
  name: string | null;
  openedAt: string | null;
}

export interface IncidentEvent {
  at: string;
  kind: 'opened' | 'transfer' | 'hold' | 'review' | 'release' | 'confirm';
  text: string;
  account?: string;
  toAccount?: string;
  amountMinor?: number;
  rule?: string;
}

export interface IncidentAlert {
  id: string;
  rule: string;
  severity: string;
  state: string;
  lane: string;
  accountNumber: string;
  toAccount: string;
  amountMinor: number;
  at: string;
  reason: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export interface Incident {
  id: string;
  title: string;
  rule: string;
  rules: string[];
  severity: string;
  state: string;
  firstAt: string;
  lastAt: string;
  amountMinor: number;
  accounts: IncidentAccount[];
  alerts: IncidentAlert[];
  events: IncidentEvent[];
  simulated: boolean;
}

const money = (minor: number) => `${Math.round((minor || 0) / 100).toLocaleString('en-US')} EGP`;

/** Union-find over account numbers: two accounts in one alert end up in one story. */
const makeUnion = () => {
  const parent = new Map<string, string>();
  const find = (item: string): string => {
    if (!parent.has(item)) parent.set(item, item);
    const root = parent.get(item)!;
    if (root === item) return item;
    const resolved = find(root);
    parent.set(item, resolved);
    return resolved;
  };
  const union = (a: string, b: string) => {
    if (!a || !b) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  return { find, union };
};

export async function buildIncidents(pool: Pool, hours = 24, limit = 40): Promise<Incident[]> {
  const alertsQuery = await pool.query<any>(
    `select id, user_id, account_number, rule, detail, review_state, reviewed_at, reviewed_by, created_at
       from security_alerts
      where created_at > now() - ($1 || ' hours')::interval
      order by created_at asc
      limit 400`,
    [String(hours)],
  );
  const rows = alertsQuery.rows;
  if (!rows.length) return [];

  const union = makeUnion();
  const byAccount = new Map<string, string[]>(); // account -> alert ids
  const alertAccounts = new Map<string, string[]>();

  for (const row of rows) {
    const detail = row.detail ?? {};
    const accounts = [String(row.account_number ?? ''), String(detail.toAccount ?? '')].filter(Boolean);
    alertAccounts.set(row.id, accounts);
    if (accounts.length === 2) union.union(accounts[0], accounts[1]);
    accounts.forEach((account) => {
      const list = byAccount.get(account) ?? [];
      list.push(row.id);
      byAccount.set(account, list);
    });
  }

  // two alerts that mention the same account are the same story, even when they
  // are on opposite sides of the payment
  const atOf = new Map(rows.map((row) => [row.id, new Date(row.created_at).getTime()]));
  const STORY_GAP_MS = 2 * 3600e3;
  for (const [, ids] of byAccount) {
    const ordered = [...ids].sort((a, b) => (atOf.get(a) ?? 0) - (atOf.get(b) ?? 0));
    for (let index = 1; index < ordered.length; index += 1) {
      const gap = Math.abs((atOf.get(ordered[index]) ?? 0) - (atOf.get(ordered[index - 1]) ?? 0));
      if (gap > STORY_GAP_MS) continue;
      const first = alertAccounts.get(ordered[index - 1])?.[0];
      const next = alertAccounts.get(ordered[index])?.[0];
      if (first && next) union.union(first, next);
    }
  }

  const groups = new Map<string, any[]>();
  const BUCKET_MS = 2 * 3600e3;
  for (const row of rows) {
    const accounts = alertAccounts.get(row.id) ?? [];
    const root = union.find(accounts[0] ?? row.id);
    // a hub account that is busy all day would otherwise chain the whole day into
    // one incident: the same connection only holds inside a two-hour bucket
    const bucket = Math.floor(new Date(row.created_at).getTime() / BUCKET_MS);
    const key = `${root}#${bucket}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const incidents: Incident[] = [];
  for (const [key, members] of groups) {
    const accounts = [...new Set(members.flatMap((row) => alertAccounts.get(row.id) ?? []))].filter(Boolean).slice(0, 8);
    if (!accounts.length) continue;

    const people = await pool.query<any>(
      `select account_number, full_name, created_at from users where account_number = any($1::text[])`,
      [accounts],
    );
    const peopleByAccount = new Map(people.rows.map((row) => [String(row.account_number), row]));

    const transfers = await pool.query<any>(
      `select id, from_account, from_name, to_account, to_name, amount_minor, status, created_at
         from transfers
        where (from_account = any($1::text[]) or to_account = any($1::text[]))
          and created_at > now() - interval '24 hours'
        order by created_at asc
        limit 120`,
      [accounts],
    );

    const events: IncidentEvent[] = [];
    for (const account of accounts) {
      const person = peopleByAccount.get(account);
      if (person?.created_at) {
        events.push({ at: new Date(person.created_at).toISOString(), kind: 'opened', text: `${person.full_name ?? 'account'} opened`, account });
      }
    }
    for (const transfer of transfers.rows) {
      events.push({
        at: new Date(transfer.created_at).toISOString(),
        kind: 'transfer',
        text: `${transfer.from_name ?? transfer.from_account} → ${transfer.to_name ?? transfer.to_account} · ${money(Number(transfer.amount_minor))} · ${transfer.status}`,
        account: String(transfer.from_account),
        toAccount: String(transfer.to_account),
        amountMinor: Number(transfer.amount_minor),
      });
    }
    const alerts: IncidentAlert[] = members.map((row) => {
      const detail = row.detail ?? {};
      return {
        id: row.id,
        rule: row.rule,
        severity: detail.severity ?? 'high',
        state: row.review_state,
        lane: detail.kind === 'REVIEW_ONLY' ? 'review' : 'held',
        accountNumber: String(row.account_number ?? ''),
        toAccount: String(detail.toAccount ?? ''),
        amountMinor: Number(detail.amountMinor ?? 0),
        at: new Date(row.created_at).toISOString(),
        reason: String((detail.reasons ?? [])[0] ?? ''),
        reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
        reviewedBy: row.reviewed_by ?? null,
      };
    });
    for (const alert of alerts) {
      events.push({
        at: alert.at,
        kind: alert.lane === 'review' ? 'review' : 'hold',
        text: `${alert.rule} · ${money(alert.amountMinor)} · ${alert.lane === 'review' ? 'flagged for review, the money moved' : 'held, the money is stopped'}`,
        account: alert.accountNumber,
        toAccount: alert.toAccount,
        amountMinor: alert.amountMinor,
        rule: alert.rule,
      });
      if (alert.reviewedAt) {
        events.push({
          at: alert.reviewedAt,
          kind: alert.state === 'released' ? 'release' : alert.state === 'confirmed' ? 'confirm' : 'review',
          text: `${alert.state === 'released' ? 'released, the money moved' : alert.state === 'confirmed' ? 'confirmed as fraud, the account stays flagged' : 'marked under review'} by ${alert.reviewedBy ?? 'operator'}`,
          account: alert.accountNumber,
          rule: alert.rule,
        });
      }
    }
    events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

    const alertTimes = alerts.map((row) => new Date(row.at).getTime()).sort((a, b) => a - b);
    const firstAt = new Date(alertTimes[0]).toISOString();
    const lastAt = new Date(alertTimes[alertTimes.length - 1]).toISOString();
    const main = alerts.reduce((best, row) => (row.amountMinor > best.amountMinor ? row : best), alerts[0]);
    const mainPerson = peopleByAccount.get(main.accountNumber);
    const title = mainPerson?.full_name ? `${mainPerson.full_name} · ${main.accountNumber.slice(-6)}` : `Account ${main.accountNumber.slice(-6)}`;
    const rules = [...new Set(alerts.map((row) => row.rule))];
    const anyWaiting = alerts.some((row) => ['new', 'reviewing'].includes(row.state));

    incidents.push({
      id: key,
      title,
      rule: main.rule,
      rules,
      severity: alerts.some((row) => row.severity === 'high') ? 'high' : 'medium',
      state: anyWaiting ? 'waiting' : alerts.every((row) => row.state === 'released') ? 'released' : 'decided',
      firstAt,
      lastAt,
      amountMinor: alerts.reduce((total, row) => total + row.amountMinor, 0),
      accounts: accounts.map((account) => ({
        accountNumber: account,
        name: peopleByAccount.get(account)?.full_name ?? null,
        openedAt: peopleByAccount.get(account)?.created_at ? new Date(peopleByAccount.get(account).created_at).toISOString() : null,
      })),
      alerts,
      events,
      simulated: members.some((row) => row.detail?.simulated === true),
    });
  }

  return incidents
    .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime())
    .slice(0, limit);
}
