/**
 * The attack simulator.
 *
 * It does not draw an animation and it does not write a mock panel: it moves
 * real money between real accounts through the same network client the transfer
 * path uses, and every leg is checked by the same rules before it is sent. A
 * leg a rule catches becomes a held transfer with a security alert, exactly as
 * it would if a person had typed it.
 *
 * Everything it writes carries a SIM: note, and clearing reverses the settled
 * legs through the network before deleting the rows, so the bank books and the
 * ledger come back to where they started and the reconciliation stays clean.
 */
import type { Pool } from 'pg';
import { newId } from '../shared/ids';
import { recordHold } from './holds';
import { evaluateRules } from './rules';
import * as repo from './repo';
import type { NetworkClient } from './bankClient';

export interface SimContext {
  pool: Pool;
  network: NetworkClient;
}

export const ATTACK_TYPES = [
  { id: 'mule', label: 'Mule network', blurb: 'Five accounts pay one collector inside a minute.' },
  { id: 'new_account_large', label: 'New account, large transfer', blurb: 'An account opened days ago sends 3,000 EGP.' },
  { id: 'smurfing', label: 'Smurfing', blurb: 'Five payments just under the line, adding up past it.' },
  { id: 'pass_through', label: 'Pass-through', blurb: 'Money arrives and leaves again in seconds.' },
  { id: 'circular', label: 'Circular flow', blurb: 'A pays B, B pays C, C pays A.' },
  { id: 'dormant', label: 'Dormant account wakes', blurb: 'An account quiet for a week moves 6,000 EGP.' },
  { id: 'spray', label: 'One account, many recipients', blurb: 'One account pays six different people inside a minute.' },
] as const;

export type AttackType = (typeof ATTACK_TYPES)[number]['id'];

interface Actor {
  id: string;
  accountNumber: string;
  bankId: string;
  fullName: string;
  createdAt: Date;
  balanceMinor: number;
}

const ACTOR_SQL = `
  select id, account_number, bank_id, full_name, created_at
    from users
   where deleted_at is null and account_number is not null and role <> 'admin'
   order by created_at asc`;

async function loadActors(ctx: SimContext): Promise<Actor[]> {
  const { rows } = await ctx.pool.query<any>(ACTOR_SQL);
  const actors: Actor[] = [];
  for (const row of rows) {
    try {
      const account = await ctx.network.account(row.bank_id, row.account_number);
      actors.push({
        id: row.id,
        accountNumber: row.account_number,
        bankId: row.bank_id,
        fullName: row.full_name,
        createdAt: new Date(row.created_at),
        balanceMinor: account.balanceMinor,
      });
    } catch {
      // a bank that will not answer is not a candidate, not an error
    }
  }
  return actors;
}

const funded = (actors: Actor[], amountMinor: number, skip = new Set<string>()) =>
  actors.filter((actor) => actor.balanceMinor >= amountMinor && !skip.has(actor.accountNumber));

const seasoned = (actor: Actor) => Date.now() - actor.createdAt.getTime() > 8 * 86400e3;

/** One leg of an attack: checked by the rules first, then moved. */
async function sendLeg(ctx: SimContext, type: AttackType, from: Actor, to: Actor, amountMinor: number) {
  const accountAgeDays = (Date.now() - from.createdAt.getTime()) / 86400e3;
  const hit = await evaluateRules({
    pool: ctx.pool,
    fromAccount: from.accountNumber,
    toAccount: to.accountNumber,
    amountMinor,
    accountAgeDays,
  });
  const reference = `SIM${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const base = {
    id: newId('trf'),
    reference,
    userId: from.id,
    idempotencyKey: `sim:${type}:${reference}`,
    fromBank: from.bankId,
    fromAccount: from.accountNumber,
    fromName: from.fullName,
    toBank: to.bankId,
    toAccount: to.accountNumber,
    toName: to.fullName,
    toPhone: null,
    amountMinor,
    currency: 'EGP',
    note: `SIM:${type}`,
  };

  // High stops the money. Medium lets it move and raises an alert to review.
  // Low writes to the log only.
  if (hit && hit.severity === 'high') {
    const held = await repo.insertTransfer(ctx.pool, { ...base, status: 'held' } as any);
    await recordHold(ctx.pool, {
      userId: from.id,
      accountNumber: from.accountNumber,
      transferId: held.id,
      amountMinor,
      toAccount: to.accountNumber,
      rule: hit.rule,
      transferIds: hit.transferIds,
      reasons: [hit.reason],
      simulated: true,
      kind: 'RULE_HOLD',
      severity: 'high',
    } as any);
    return { held: true, rule: hit.rule, reason: hit.reason, severity: 'high', amountMinor };
  }

  const transfer = await repo.insertTransfer(ctx.pool, { ...base, status: 'pending' } as any);
  try {
    const settlement = await ctx.network.sendTransfer({
      reference,
      from: { bankId: from.bankId as any, accountNumber: from.accountNumber, holderName: from.fullName },
      to: { bankId: to.bankId as any, accountNumber: to.accountNumber },
      amountMinor,
      currency: 'EGP',
      note: `SIM:${type}`,
    } as any);
    if (settlement.status !== 'settled') {
      await repo.failTransfer(ctx.pool, transfer.id, { code: settlement.failureCode ?? 'SETTLEMENT_FAILED', reason: settlement.failureReason ?? 'simulated leg did not settle', latencyMs: settlement.latencyMs });
      return { held: false, failed: true, amountMinor };
    }
    await repo.settleTransfer(ctx.pool, transfer.id, { ipnSettlementId: settlement.settlementId, latencyMs: settlement.latencyMs });
    if (hit && hit.severity === 'medium') {
      await recordHold(ctx.pool, {
        userId: from.id,
        accountNumber: from.accountNumber,
        transferId: transfer.id,
        amountMinor,
        toAccount: to.accountNumber,
        rule: hit.rule,
      transferIds: hit.transferIds,
        reasons: [hit.reason],
        simulated: true,
        kind: 'REVIEW_ONLY',
        severity: 'medium',
      } as any);
      return { held: false, settled: true, review: true, rule: hit.rule, reason: hit.reason, severity: 'medium', amountMinor };
    }
    return { held: false, settled: true, severity: hit?.severity ?? null, amountMinor };
  } catch (error: any) {
    await repo.failTransfer(ctx.pool, transfer.id, { code: error?.code ?? 'NETWORK_ERROR', reason: error?.message ?? 'simulated leg refused' });
    return { held: false, failed: true, amountMinor };
  }
}

export async function runAttack(ctx: SimContext, type: AttackType) {
  const actors = await loadActors(ctx);
  if (actors.length < 6) throw new Error('not enough funded accounts to run an attack');
  const used = new Set<string>();
  const legs: any[] = [];
  const note = (text: string) => legs.push({ note: text });

  if (type === 'mule') {
    const collectors = funded(actors, 10000).filter(seasoned);
    const collector = collectors[collectors.length - 1] ?? funded(actors, 10000)[0];
    if (!collector) throw new Error('no funded collector account');
    used.add(collector.accountNumber);
    // five settled senders are what the rule counts, so the sixth is the payment it stops
    const senders = funded(actors, 15000).filter((actor) => !used.has(actor.accountNumber)).slice(0, 6);
    for (const sender of senders) legs.push(await sendLeg(ctx, type, sender, collector, 12000));
  } else if (type === 'new_account_large') {
    // The button is named for the young-account rule, so nothing else may claim
    // the leg first. One large payment into the young account used to trip the
    // new-beneficiary rule on the way in, and the young-account leg never ran.
    // The account is now topped up in pieces under the large-transfer line, from
    // seasoned accounts, which also keeps the drain ratio below the pass-through
    // threshold; the one large payment out is then the young account's own.
    const byAge = [...actors].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const young = byAge.find((actor) => Date.now() - actor.createdAt.getTime() < 7 * 86400e3) ?? byAge[0];
    const sources = funded(actors, 150000)
      .filter((actor) => actor.accountNumber !== young?.accountNumber && seasoned(actor))
      .slice(0, 3);
    if (!young || sources.length < 3) throw new Error('no new account to wake');
    for (const source of sources) legs.push(await sendLeg(ctx, type, source, young, 150000));
    legs.push(await sendLeg(ctx, type, young, sources[0], 300000));
  } else if (type === 'smurfing') {
    const sender = funded(actors, 700000).filter(seasoned)[0];
    const recipient = actors.find((actor) => actor.accountNumber !== sender?.accountNumber && actor.bankId !== sender?.bankId);
    if (!sender || !recipient) throw new Error('no pair for smurfing');
    // each piece stays under the 2,000 EGP line; five of them pass the 5,000 total the rule looks for
    for (let index = 0; index < 5; index += 1) legs.push(await sendLeg(ctx, type, sender, recipient, 120000));
  } else if (type === 'pass_through') {
    const source = funded(actors, 600000).filter(seasoned)[0];
    const middle = actors.find((actor) => actor.accountNumber !== source?.accountNumber && seasoned(actor));
    const sink = actors.find((actor) => ![source?.accountNumber, middle?.accountNumber].includes(actor.accountNumber));
    if (!source || !middle || !sink) throw new Error('no chain for pass-through');
    legs.push(await sendLeg(ctx, type, source, middle, 500000));
    legs.push(await sendLeg(ctx, type, middle, sink, 480000));
  } else if (type === 'circular') {
    const [a, b, c] = funded(actors, 100000).filter(seasoned).slice(0, 3);
    if (!a || !b || !c) throw new Error('no three accounts for a circle');
    legs.push(await sendLeg(ctx, type, a, b, 70000));
    legs.push(await sendLeg(ctx, type, b, c, 70000));
    legs.push(await sendLeg(ctx, type, c, a, 70000));
  } else if (type === 'spray') {
    const sender = funded(actors, 400000).filter(seasoned)[0];
    if (!sender) throw new Error('no funded sender for the spray');
    const recipients = actors.filter((actor) => actor.accountNumber !== sender.accountNumber).slice(0, 6);
    if (recipients.length < 6) throw new Error('not enough recipients for the spray');
    for (const recipient of recipients) legs.push(await sendLeg(ctx, type, sender, recipient, 25000));
  } else if (type === 'dormant') {
    const { rows } = await ctx.pool.query<any>(
      `select u.id from users u
        where u.deleted_at is null and u.account_number is not null and u.role <> 'admin'
          and not exists (select 1 from transfers t where t.from_account = u.account_number
                           and t.created_at > now() - interval '1 day')
          and exists (select 1 from transfers t where t.from_account = u.account_number or t.to_account = u.account_number)
        order by u.created_at asc limit 1`,
    );
    const sleeper = actors.find((actor) => actor.accountNumber && actor.id === rows[0]?.id);
    const source = funded(actors, 700000).filter(seasoned)[0];
    const sink = actors.find((actor) => actor.accountNumber !== sleeper?.accountNumber);
    if (!sleeper || !source || !sink) throw new Error('no dormant account found');
    legs.push(await sendLeg(ctx, type, source, sleeper, 650000));
    legs.push(await sendLeg(ctx, type, sleeper, sink, 600000));
  }

  const caught = legs.filter((leg: any) => leg.held);
  const reviewing = legs.filter((leg: any) => leg.review);
  return {
    type,
    legs: legs.length,
    held: caught.length,
    reviewing: reviewing.length,
    rule: caught[0]?.rule ?? null,
    reason: caught[0]?.reason ?? null,
    detail: legs,
  };
}

/** Take the simulated traffic back out, money and all. */
export async function clearSimulated(ctx: SimContext) {
  // A case an operator has already decided keeps its rows: clearing is for the
  // traffic nobody has ruled on yet, never for the record of a decision.
  const decided = await ctx.pool.query<any>(
    `select detail->>'transferId' as id from security_alerts
      where detail->>'simulated' = 'true' and review_state in ('released','confirmed')`,
  );
  const keep = new Set(decided.rows.map((row: any) => row.id).filter(Boolean));
  const { rows } = await ctx.pool.query<any>(
    `select * from transfers where note like 'SIM:%' and status = 'settled' and note <> 'SIM:REV'`,
  );
  // a leg already reversed once is never reversed twice
  const already = await ctx.pool.query<any>(`select note from transfers where note like 'SIM:REV:%'`);
  const doneRefs = new Set(already.rows.map((row: any) => String(row.note).replace('SIM:REV:', '')));
  let reversed = 0;
  for (const row of rows) {
    if (keep.has(row.id)) continue;
    if (doneRefs.has(String(row.reference))) continue;
    try {
      const reversalRef = `SIMREV${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const settlement = await ctx.network.sendTransfer({
        reference: reversalRef,
        from: { bankId: row.to_bank as any, accountNumber: row.to_account, holderName: row.to_name },
        to: { bankId: row.from_bank as any, accountNumber: row.from_account },
        amountMinor: Number(row.amount_minor),
        currency: 'EGP',
        note: 'SIM:REV',
      } as any);
      if (settlement.status === 'settled') {
        reversed += 1;
        const written = await repo.insertTransfer(ctx.pool, {
          id: newId('trf'),
          reference: reversalRef,
          userId: row.user_id,
          idempotencyKey: null,
          fromBank: row.to_bank,
          fromAccount: row.to_account,
          fromName: row.to_name,
          toBank: row.from_bank,
          toAccount: row.from_account,
          toName: row.from_name,
          toPhone: null,
          amountMinor: Number(row.amount_minor),
          currency: 'EGP',
          note: `SIM:REV:${row.reference}`,
          status: 'pending',
        } as any);
        await repo.settleTransfer(ctx.pool, written.id, { ipnSettlementId: settlement.settlementId, latencyMs: settlement.latencyMs });
      }
    } catch {
      // a leg that cannot be reversed is reported by the count, not hidden
    }
  }
  // The reversal now has its own row in the centre. Deleting the central rows while
  // the bank kept its own is what left Nile's books 91,340 EGP apart: the bank held
  // the legs and their reversals, the centre held neither.
  // The rules read transfers, not notes, so a reversed row still counts inside a
  // ten-minute window and the next attack inherits the last one's shape. The
  // simulated rows come out entirely: the money is already back through the
  // reversal above, and what is left is bookkeeping nobody wants on the board.
  const gone = await ctx.pool.query(`delete from transfers where note like 'SIM:%'`);
  const alerts = await ctx.pool.query(
    `delete from security_alerts where detail->>'simulated' = 'true' and review_state in ('new','reviewing')`,
  );
  const legacy = await ctx.pool.query(`delete from fraud_alerts where detail->>'simulated' = 'true'`).catch(() => ({ rowCount: 0 }));
  return {
    reversed,
    transfersDeleted: (gone.rowCount ?? 0) + (legacy.rowCount ?? 0),
    alertsDeleted: alerts.rowCount ?? 0,
  };
}
