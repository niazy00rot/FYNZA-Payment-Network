import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { BankId } from '../shared/config';
import { BANK_IDS, bankName } from '../shared/config';
import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';
import { ApiError, createCustomer } from './accounts';
import { audit } from './audit';
import { buildIncidents } from './incidents';
import { issueTransferKey } from './transferKey';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';
import { buildReconciliation } from './controls';
import { ATTACK_TYPES, clearSimulated, runAttack, type AttackType } from './simulate';
import { REVIEW_STATE, cardDto, findActiveCard, openSecurityAlerts, securityAlertDto } from './cards';
import { newId } from '../shared/ids';
import { speak, VOICE_ID } from './tts';

/**
 * The shape of an attack, drawn from the rows that made the alert. For a mule
 * collecting money the centre is the receiving account and the lines point in;
 * for one account spraying money out the centre is the sender and they point
 * out. Nothing here is invented: every line is a transfer row.
 */
async function buildThreads(pool: Pool, alerts: Array<{ id: string; rule: string; account_number: string; created_at: Date; detail: Record<string, unknown> }>) {
  const threads: Array<Record<string, unknown>> = [];
  for (const alert of alerts.slice(-12)) {
    const detail = alert.detail ?? {};
    const fanIn = alert.rule === 'MANY_SENDERS_ONE_ACCOUNT';
    const centre = fanIn ? String((detail as any)?.toAccount ?? '') : alert.account_number;
    if (!centre) continue;
    const windowSeconds = fanIn ? 600 : 300;
    // A pattern alert is drawn from the rows that make the pattern: for a mule
    // that is every payment into the account inside the rule's own window; for a
    // spray it is every payment out. Newest first, then reversed for display, so
    // a busy account cannot push the pattern out of the cap.
    const patternQuery = fanIn
      ? `select from_account, to_account, from_bank, to_bank, from_name, to_name, amount_minor, status, created_at
           from transfers
          where to_account = $1 and created_at > $2::timestamptz - ($3 || ' seconds')::interval and created_at <= $2::timestamptz
          order by created_at desc limit 200`
      : `select from_account, to_account, from_bank, to_bank, from_name, to_name, amount_minor, status, created_at
           from transfers
          where from_account = $1 and created_at > $2::timestamptz - ($3 || ' seconds')::interval and created_at <= $2::timestamptz
          order by created_at desc limit 200`;
    const { rows: patternRows } = await pool.query<any>(patternQuery, [centre, alert.created_at, String(windowSeconds)]);
    patternRows.reverse();
    const counterparties = [...new Set(patternRows.map((row) => (fanIn ? row.from_account : row.to_account)))].filter((account) => account && account !== centre);
    // the other side of the same relationships, so a mule that also pays out shows it
    let rows = patternRows;
    if (counterparties.length) {
      const { rows: backRows } = await pool.query<any>(
        `select from_account, to_account, from_bank, to_bank, from_name, to_name, amount_minor, status, created_at
           from transfers
          where ${fanIn ? 'from_account = $1 and to_account = any($2)' : 'to_account = $1 and from_account = any($2)'}
            and created_at > $3::timestamptz - ($4 || ' seconds')::interval and created_at <= $3::timestamptz
          order by created_at asc limit 200`,
        [centre, counterparties, alert.created_at, String(windowSeconds)],
      );
      rows = [...patternRows, ...backRows].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    }
    const settledParties = new Set(patternRows.filter((row) => row.status === 'settled').map((row) => (fanIn ? row.from_account : row.to_account))).size;
    const heldCount = patternRows.filter((row) => row.status === 'held').length;
    const parties = new Set<string>();
    rows.forEach((row) => { parties.add(row.from_account); parties.add(row.to_account); });
    const names = new Map<string, string>();
    const banks = new Map<string, string>();
    rows.forEach((row) => {
      if (row.from_name) names.set(row.from_account, row.from_name);
      if (row.to_name) names.set(row.to_account, row.to_name);
      if (row.from_bank) banks.set(row.from_account, row.from_bank);
      if (row.to_bank) banks.set(row.to_account, row.to_bank);
    });
    const first = rows[0]?.created_at ? new Date(rows[0].created_at).getTime() : null;
    const last = rows[rows.length - 1]?.created_at ? new Date(rows[rows.length - 1].created_at).getTime() : null;
    threads.push({
      id: alert.id,
      rule: alert.rule,
      at: new Date(alert.created_at).toISOString(),
      centre,
      centreName: names.get(centre) ?? '',
      direction: fanIn ? 'in' : 'out',
      windowSeconds,
      accountCount: parties.size,
      patternAccounts: settledParties,
      heldCount,
      totalMinor: rows.reduce((sum, row) => sum + Number(row.amount_minor), 0),
      spanSeconds: first && last ? Math.round((last - first) / 1000) : 0,
      nodes: [...parties].map((account) => ({
        account,
        name: names.get(account) ?? '',
        bank: banks.get(account) ?? '',
        isCentre: account === centre,
      })),
      edges: rows.map((row) => ({
        from: row.from_account,
        to: row.to_account,
        fromBank: row.from_bank,
        toBank: row.to_bank,
        fromName: row.from_name ?? '',
        toName: row.to_name ?? '',
        amountMinor: Number(row.amount_minor),
        status: row.status,
        at: new Date(row.created_at).toISOString(),
      })),
    });
  }
  return threads;
}

export interface AdminDeps {
  pool: Pool;
  logger: Logger;
  network: NetworkClient;
  requireUser: (req: any, res: Response, next: NextFunction) => Promise<void>;
  requireAdmin: (req: any, res: Response, next: NextFunction) => Promise<void>;
}

const createUserSchema = z.object({
  phone: z.string().min(6),
  email: z.string().email().optional(),
  fullName: z.string().min(2).max(80),
  password: z.string().min(8).max(128),
  bankId: z.enum(BANK_IDS as [BankId, ...BankId[]]).optional(),
  openingBalance: z.number().min(0).max(1_000_000).optional(),
});

const statusSchema = z.object({ status: z.enum(['active', 'suspended', 'closed']) });

/**
 * How many transfers are actually stopped right now. The queue's headline is
 * this number, not the number of open cases: an alert whose transfer has since
 * been released, failed or deleted stops no money and must not inflate it.
 */
async function heldTransferCount(pool: Pool): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(`select count(*)::text as n from transfers where status = 'held'`);
  return Number(rows[0]?.n ?? 0);
}

function page(req: Request) {
  const pageNumber = Math.max(1, Number(req.query.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize ?? 20) || 20));
  return { pageNumber, pageSize, offset: (pageNumber - 1) * pageSize };
}

/**
 * The admin area. Every route here sits behind requireAdmin, which reads the
 * role from the database session on each request: hiding a button in the
 * browser grants nothing.
 */
export function createAdminRouter({ pool, logger, network, requireUser, requireAdmin }: AdminDeps): express.Router {
  const router = express.Router();

  // The sentence a hold speaks, as audio. The browser asks for it only when it
  // has no Arabic voice of its own; every sentence is cached, so a repeat is free.
  router.get('/api/admin/tts', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const result = await speak(pool, String(req.query.text ?? ''));
      if (!result.ok) {
        res.status(result.reason === 'no_permission' ? 503 : 502).json({ error: result.reason, detail: result.detail ?? null, voice: VOICE_ID });
        return;
      }
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.setHeader('X-Voice-Id', VOICE_ID);
      res.send(result.audio);
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/admin/overview', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      // Order matters: the names below are assigned positionally.
      const [users, transfers, alerts, logs, security, flagged] = await Promise.all([
        pool.query<{ count: string }>(`select count(*)::text as count from users where deleted_at is null`),
        pool.query<{ count: string }>(`select count(*)::text as count from transfers`),
        pool.query<{ count: string }>(`select count(*)::text as count from security_alerts where status = 'open'`),
        pool.query<{ count: string }>(`select count(*)::text as count from audit_log`),
        pool.query<{ count: string }>(`select count(*)::text as count from security_alerts where review_state = 'new'`),
        pool.query<{ count: string }>(
          `select count(distinct f.account_number)::text as count
             from account_flags f
             join users u on u.account_number = f.account_number and u.deleted_at is null
            where f.released_at is null`,
        ),
      ]);
      res.json({
        users: Number(users.rows[0]?.count ?? 0),
        transfers: Number(transfers.rows[0]?.count ?? 0),
        openAlerts: Number(alerts.rows[0]?.count ?? 0),
        openSecurityAlerts: Number(security.rows[0]?.count ?? 0),
        flaggedAccounts: Number(flagged.rows[0]?.count ?? 0),
        auditEntries: Number(logs.rows[0]?.count ?? 0),
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * The projector screen. Everything here is read from the database: accounts,
   * the real transfers of the last hours, and the real rule holds. Nothing is
   * simulated, and the query is read-only so it cannot slow the transfer path.
   */
  router.get('/api/admin/live', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const hours = Math.min(Math.max(Number(req.query.hours ?? 6) || 6, 1), 24);
      const [accounts, transfers, holds] = await Promise.all([
        pool.query<{ account_number: string; bank_id: string; full_name: string; created_at: Date; savings_account_number: string | null }>(
          `select account_number, bank_id, full_name, created_at, savings_account_number
             from users where deleted_at is null and account_number is not null order by created_at asc`,
        ),
        pool.query<{
          id: string; reference: string; from_bank: string; from_account: string; to_bank: string; to_account: string;
          from_name: string; to_name: string; amount_minor: string; status: string; created_at: Date; settled_at: Date | null;
        }>(
          `select id, reference, from_bank, from_account, to_bank, to_account, from_name, to_name, amount_minor, status, created_at, settled_at
             from transfers
            where created_at > now() - ($1 || ' hours')::interval
            order by created_at asc
            limit 3000`,
          [String(hours)],
        ),
        pool.query<{ id: string; rule: string; account_number: string; created_at: Date; detail: Record<string, unknown> }>(
          `select id, rule, account_number, created_at, detail
             from security_alerts
            where created_at > now() - ($1 || ' hours')::interval
            order by created_at asc
            limit 500`,
          [String(hours)],
        ),
      ]);
      const nets = await pool.query<{ account_number: string; net: string }>(
        `select account_number, sum(delta)::text as net from (
            select to_account as account_number, sum(amount_minor) as delta from transfers where status = 'settled' group by to_account
            union all
            select from_account as account_number, -sum(amount_minor) as delta from transfers where status = 'settled' group by from_account
         ) parts group by account_number`,
      );
      const netByAccount = new Map(nets.rows.map((row) => [row.account_number, Number(row.net)]));
      const fraud = await pool.query<{ id: string; rule: string; account_number: string; created_at: Date; detail: Record<string, unknown> | null }>(
        `select id, rule, account_number, created_at, detail
           from fraud_alerts
          where created_at > now() - ($1 || ' hours')::interval
          order by created_at asc
          limit 200`,
        [String(hours)],
      );
      const threadRows = [
        ...holds.rows.map((row) => ({ id: row.id, rule: row.rule, account_number: row.account_number, created_at: row.created_at, detail: (row.detail ?? {}) as Record<string, unknown> })),
        ...fraud.rows.map((row) => ({ id: row.id, rule: row.rule, account_number: row.account_number, created_at: row.created_at, detail: (row.detail ?? {}) as Record<string, unknown> })),
      ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      const threads = await buildThreads(pool, threadRows.map((row) => ({
        id: row.id,
        rule: row.rule,
        account_number: row.account_number,
        created_at: row.created_at,
        detail: row.detail,
      })));
      res.json({
        serverTime: new Date().toISOString(),
        hours,
        threads,
        banks: ['bank-a', 'bank-b', 'bank-c', 'bank-d', 'bank-e'],
        accounts: accounts.rows
          .filter((row) => !row.savings_account_number || row.account_number !== row.savings_account_number)
          .map((row) => ({
            accountNumber: row.account_number,
            bankId: row.bank_id,
            name: row.full_name,
            openedAt: new Date(row.created_at).toISOString(),
            netMinor: netByAccount.get(row.account_number) ?? 0,
          })),
        transfers: transfers.rows.map((row) => ({
          id: row.id,
          reference: row.reference,
          fromBank: row.from_bank,
          fromAccount: row.from_account,
          toBank: row.to_bank,
          toAccount: row.to_account,
          fromName: row.from_name,
          toName: row.to_name,
          amountMinor: Number(row.amount_minor),
          status: row.status,
          at: new Date(row.settled_at ?? row.created_at).toISOString(),
        })),
        holds: holds.rows.map((row) => ({
          id: row.id,
          rule: row.rule,
          accountNumber: row.account_number,
          at: new Date(row.created_at).toISOString(),
          reasons: Array.isArray((row.detail as any)?.reasons) ? (row.detail as any).reasons : [],
          // A review-only case moved the money; only a RULE_HOLD stopped it. The
          // board must not call the first one a hold.
          kind: String((row.detail as any)?.kind ?? 'RULE_HOLD'),
          amountMinor: Number((row.detail as any)?.amountMinor ?? 0),
          toAccount: String((row.detail as any)?.toAccount ?? ''),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ rule severities
  // The governing rule, in the operator's words: if the shape has no innocent
  // explanation, hold it; if it could plausibly be normal, only alert. The
  // table is data, not code, so it can be argued with and changed.
  const RULE_NOTES: Record<string, string> = {
    MANY_SENDERS_ONE_ACCOUNT: 'Many different accounts paying one account has no innocent explanation.',
    YOUNG_ACCOUNT_LARGE_TRANSFER: 'An account days old moving thousands has no innocent explanation.',
    CIRCULAR_FLOW: 'Money coming back to where it started has no innocent explanation.',
    SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: 'One account paying many strangers in minutes is a spray, not a payment.',
    SMURFING: 'Splitting a payment into pieces could be a shop paying suppliers.',
    PASS_THROUGH: 'Money in and straight out could be a wallet being topped up.',
    DORMANT_ACCOUNT_WAKES: 'A quiet account moving money again could simply be someone back from travel.',
    REPEATED_ROUTE: 'Many small transfers to the same recipient is often a salary or a subscription.',
    UNUSUAL_HOUR: 'Activity at an odd hour is often someone working late.',
    REPEATED_FAILURES: 'Several failed attempts is often a mistyped card or a bad connection.',
  PROBE_BURST: 'This account asked for transfer ids it does not own, repeatedly, inside ten minutes - someone walking the id space.',
  RAPID_DRAIN: 'A large amount arriving and leaving within minutes is the shape of a mule account being cashed out.',
  SAME_DAY_CLUSTER: 'Several accounts opened the same day paying each other is a ring built in one sitting.',
  THRESHOLD_AVOIDANCE: 'Amounts sitting just under the large-transfer line, repeatedly, look deliberate.',
  NEW_BENEFICIARY_LARGE_FIRST: 'A first payment to a new recipient that is already large is how a payout to a mule looks.',
  REPEATED_IDENTICAL_AMOUNT: 'The same exact figure to several different people is money being split into equal parcels.',
  CARD_SECOND_ADDED: 'A second card on an account that already has one is how a stolen account is cashed out, so the attempt is blocked and the account goes to review.',
  CARD_REPLACED: 'Replacing the card on an account that already has one is the same takeover shape, so the change is blocked and the account goes to review.',
  };

  /**
   * The reading view: alerts grouped into the stories they belong to. The queue
   * stays the working view; this one is for understanding what happened.
   */
  router.get('/api/admin/incidents', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const hours = Math.min(168, Math.max(1, Number(req.query.hours ?? 24)));
      const incidents = await buildIncidents(pool, hours);
      res.json({ hours, incidents });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Every question typed into the console's Arabic box, with what came back.
   * The box parses in the page, so without this the console never sees the
   * questions that failed, and they cannot be fixed.
   */
  router.post('/api/admin/ask-log', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const question = String(req.body?.question ?? '').slice(0, 500);
      if (!question.trim()) {
        res.status(400).json({ code: 'QUESTION_REQUIRED', message: 'question is required' });
        return;
      }
      const { rows } = await pool.query(
        `insert into ask_log (id, user_id, phone, question, answer, understood, matched, elapsed_ms)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [
          newId('ask'),
          req.user?.id ?? null,
          req.user?.phone ?? null,
          question,
          String(req.body?.answer ?? '').slice(0, 1200),
          req.body?.understood === true,
          String(req.body?.matched ?? '').slice(0, 200),
          Number(req.body?.elapsedMs ?? 0) || null,
        ],
      );
      res.status(201).json({ id: rows[0]?.id ?? null });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/ask-log', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 60)));
      const { rows } = await pool.query(
        `select id, phone, question, answer, understood, matched, elapsed_ms, created_at
           from ask_log order by created_at desc limit $1`,
        [limit],
      );
      const total = await pool.query<{ n: string }>(`select count(*)::text as n from ask_log`);
      const failed = await pool.query<{ n: string }>(`select count(*)::text as n from ask_log where understood = false`);
      res.json({
        total: Number(total.rows[0]?.n ?? 0),
        failed: Number(failed.rows[0]?.n ?? 0),
        entries: rows.map((row: any) => ({
          id: row.id,
          phone: row.phone,
          question: row.question,
          answer: row.answer,
          understood: row.understood,
          matched: row.matched,
          elapsedMs: row.elapsed_ms,
          at: new Date(row.created_at).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/rules', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      const { rows } = await pool.query<any>(`select rule, severity, updated_at, updated_by from rule_settings order by severity, rule`);
      res.json({
        rules: rows.map((row: any) => ({
          rule: row.rule,
          severity: row.severity,
          note: RULE_NOTES[row.rule] ?? '',
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
          updatedBy: row.updated_by ?? null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/rules/:rule', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const severity = String(req.body?.severity ?? '');
      if (!['high', 'medium', 'low'].includes(severity)) {
        res.status(400).json({ code: 'INVALID_SEVERITY', message: 'severity must be high, medium or low' });
        return;
      }
      const { rows } = await pool.query<any>(
        `insert into rule_settings (rule, severity, updated_at, updated_by) values ($1,$2,now(),$3)
         on conflict (rule) do update set severity = excluded.severity, updated_at = now(), updated_by = excluded.updated_by
         returning rule, severity`,
        [req.params.rule, severity, req.user?.phone ?? 'operator'],
      );
      await audit(pool, logger, {
        action: 'RULE_SEVERITY_CHANGED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: req.params.rule,
        detail: { severity },
        ip: req.ip ?? null,
      });
      res.json({ rule: rows[0].rule, severity: rows[0].severity });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ review queue
  // A hold is a question, not a verdict. Every rule hold enters this queue with
  // a state, and an operator decides: release it and the money moves, or confirm
  // it and the account is flagged. The decision is recorded with who and when.
  router.get('/api/admin/queue', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const hours = Math.min(Math.max(Number(req.query.hours ?? 24) || 24, 1), 24 * 30);
      // A held transfer must never be invisible in the queue. If the rules stopped
      // money but no open case points at that transfer, the queue opens the case
      // here, so a missing case cannot hide money again. The held transfer itself
      // is the source of truth for this lane, not the paperwork around it.
      const opened = await pool.query<any>(
        `insert into security_alerts
           (id, user_id, account_number, rule, detail, status, review_state, created_at, customer_name, customer_phone)
         select 'ALH-' || t.id, t.user_id, t.from_account, 'HELD_TRANSFER',
                jsonb_build_object('kind','HELD','transferId',t.id,'amountMinor',t.amount_minor,
                                   'toAccount',t.to_account,'severity','high','backfilled',true,
                                   'reasons', jsonb_build_array('The rules stopped this payment but no case was opened for it.')),
                'open','new', now(), t.from_name, u.phone
           from transfers t
           left join users u on u.id = t.user_id
          where t.status = 'held'
            and not exists (
              select 1 from security_alerts a
               where a.status <> 'closed' and a.detail->>'transferId' = t.id
            )
         returning id, detail->>'transferId' as reference`,
      ).catch(() => ({ rows: [] as any[] }));
      for (const row of (opened.rows ?? [])) {
        await audit(pool, logger, {
          action: 'HELD_CASE_OPENED',
          actorRole: 'system',
          subject: String(row.reference),
          detail: { alertId: row.id, reason: 'held transfer had no open case' },
          ip: null,
        }).catch(() => undefined);
      }
      const { rows } = await pool.query<any>(
        `select a.id, a.account_number, a.rule, a.detail, a.status, a.created_at, a.released_at,
                a.review_state, a.reviewed_at, a.reviewed_by, a.customer_name, a.customer_phone,
                u.full_name, u.phone, u.bank_id
           from security_alerts a
           left join users u on u.id = a.user_id
          where a.status <> 'closed'
            and (a.status = 'open' or a.created_at > now() - ($1 || ' hours')::interval)
          order by a.created_at desc
          limit 200`,
        [String(hours)],
      );
      const alerts = rows.map((row) => ({
        id: row.id,
        accountNumber: row.account_number,
        rule: row.rule,
        status: row.status,
        reviewState: row.review_state ?? 'new',
        createdAt: new Date(row.created_at).toISOString(),
        reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
        reviewedBy: row.reviewed_by ?? null,
        name: row.customer_name ?? row.full_name ?? null,
        phone: row.phone ?? row.customer_phone ?? null,
        bankId: row.bank_id ?? null,
        amountMinor: Number(row.detail?.amountMinor ?? 0),
        toAccount: String(row.detail?.toAccount ?? ''),
        reasons: Array.isArray(row.detail?.reasons) ? row.detail.reasons : [],
        facts: row.detail?.facts ?? null,
        transferId: row.detail?.transferId ?? null,
        lane: row.detail?.kind === 'REVIEW_ONLY' ? 'review' : 'held',
        severity: row.detail?.severity ?? 'high',
      }));
      const counts: Record<string, number> = { new: 0, reviewing: 0, released: 0, confirmed: 0 };
      alerts.forEach((alert) => {
        counts[alert.reviewState] = (counts[alert.reviewState] ?? 0) + 1;
      });
      res.json({ alerts, counts, total: alerts.length, hours, heldTransfers: await heldTransferCount(pool) });
    } catch (err) {
      next(err);
    }
  });

  /** One alert, with the transfers that made it: what the analyst reads before deciding. */
  router.get('/api/admin/alerts/:id/detail', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const { rows } = await pool.query<any>(
        `select a.*, u.full_name, u.phone, u.bank_id from security_alerts a left join users u on u.id = a.user_id where a.id = $1`,
        [req.params.id],
      );
      const alert = rows[0];
      if (!alert) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      const detail = alert.detail ?? {};
      const toAccount = String(detail.toAccount ?? '');
      // The evidence is the case's own rows. This used to pull everything that
      // happened in a time window around the alert, which put a neighbour's
      // payments to the same recipient under someone else's case. A case with no
      // transfer on it now says so instead of borrowing one.
      const caseTransferIds = [
        ...(Array.isArray(detail.transferIds) ? detail.transferIds.map(String) : []),
        ...(detail.transferId ? [String(detail.transferId)] : []),
      ].filter(Boolean);
      const transfers = caseTransferIds.length
        ? await pool.query<any>(
            `select id, reference, from_account, to_account, from_name, to_name, amount_minor, status, created_at, settled_at
               from transfers where id = any($1::text[]) order by created_at asc`,
            [caseTransferIds],
          )
        : { rows: [] as any[] };
      res.json({
        alert: {
          id: alert.id,
          rule: alert.rule,
          accountNumber: alert.account_number,
          status: alert.status,
          reviewState: alert.review_state ?? 'new',
          createdAt: new Date(alert.created_at).toISOString(),
          reviewedAt: alert.reviewed_at ? new Date(alert.reviewed_at).toISOString() : null,
          reviewedBy: alert.reviewed_by ?? null,
          name: alert.full_name ?? null,
          phone: alert.phone ?? null,
          bankId: alert.bank_id ?? null,
          amountMinor: Number(detail.amountMinor ?? 0),
          toAccount,
          reasons: Array.isArray(detail.reasons) ? detail.reasons : [],
          facts: detail.facts ?? null,
          transferId: detail.transferId ?? null,
        },
        transfers: transfers.rows.map((row) => ({
          id: row.id,
          reference: row.reference,
          fromAccount: row.from_account,
          toAccount: row.to_account,
          fromName: row.from_name,
          toName: row.to_name,
          amountMinor: Number(row.amount_minor),
          status: row.status,
          at: new Date(row.settled_at ?? row.created_at).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  const setReview = async (id: string, state: string, actor: any, extra = '') => {
    const { rows } = await pool.query<any>(
      `update security_alerts set review_state = $2, reviewed_at = now(), reviewed_by = $3
        where id = $1 returning *`,
      [id, state, actor?.phone ?? 'operator'],
    );
    return rows[0];
  };

  router.post('/api/admin/alerts/:id/review', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const alert = await setReview(req.params.id, 'reviewing', req.user);
      if (!alert) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      await audit(pool, logger, { action: 'ALERT_REVIEW_STARTED', actorUserId: req.user?.id, actorPhone: req.user?.phone, actorRole: 'admin', subject: req.params.id, detail: {}, ip: req.ip ?? null });
      res.json({ id: alert.id, reviewState: alert.review_state });
    } catch (err) {
      next(err);
    }
  });

  /** Release: the held transfer is sent over the network and settles. The money moves. */
  router.post('/api/admin/alerts/:id/release', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const { rows } = await pool.query<any>(`select * from security_alerts where id = $1`, [req.params.id]);
      const alert = rows[0];
      if (!alert) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      const transferId = alert.detail?.transferId;
      const { rows: transferRows } = await pool.query<any>(`select * from transfers where id = $1`, [transferId ?? '']);
      const transfer = transferRows[0];
      if (!transfer) {
        res.status(409).json({ code: 'NO_HELD_TRANSFER', message: 'This alert has no held transfer to release.' });
        return;
      }
      if (transfer.status !== 'held') {
        res.status(409).json({ code: 'ALREADY_DECIDED', message: `The transfer is already ${transfer.status}.` });
        return;
      }
      const settlement = await network.sendTransfer({
        reference: transfer.reference,
        from: { bankId: transfer.from_bank, accountNumber: transfer.from_account, holderName: transfer.from_name },
        to: { bankId: transfer.to_bank, accountNumber: transfer.to_account },
        amountMinor: Number(transfer.amount_minor),
        currency: transfer.currency ?? 'EGP',
        note: 'released by operator after review',
      } as any);
      if (settlement.status !== 'settled') {
        res.status(502).json({ code: 'RELEASE_FAILED', message: settlement.failureReason ?? 'The network refused the release.' });
        return;
      }
      await pool.query(
        `update transfers set status = 'settled', settled_at = now(), ipn_settlement_id = $2, latency_ms = $3 where id = $1`,
        [transfer.id, settlement.settlementId ?? null, settlement.latencyMs ?? null],
      );
      const updated = await setReview(req.params.id, 'released', req.user);
      await pool.query(`update security_alerts set status = 'released', released_at = now() where id = $1`, [req.params.id]);
      if (alert.account_number) {
        await pool.query(
          `update users set review_state = 'clear', review_reason = null, review_since = null
            where account_number = $1 and review_state = 'flagged'`,
          [alert.account_number],
        ).catch(() => undefined);
      }
      if (alert.account_number) {
        // The flag is what refuses the customer's next payment. Releasing the
        // case has to release it too, or the console reads clear while the
        // transfer path still answers 423 ACCOUNT_FLAGGED.
        await repo.releaseFlag(pool, alert.account_number).catch(() => undefined);
      }
      await audit(pool, logger, {
        action: 'ALERT_RELEASED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: transfer.reference,
        detail: { alertId: req.params.id, transferId: transfer.id, amountMinor: Number(transfer.amount_minor) },
        ip: req.ip ?? null,
      });
      res.json({ id: req.params.id, reviewState: updated.review_state, transfer: { id: transfer.id, status: 'settled' } });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Releasing from the Users screen has to do what releasing from the queue does:
   * send the held transfer over the network, settle it, and only then clear the
   * review. Clearing the flag alone left the money sitting in the hold while the
   * log said the case was released.
   */
  const releaseHeldForUser = async (userId: string, accountNumber: string | null) => {
    const { rows } = await pool.query<any>(
      `select a.id as alert_id, t.*
         from security_alerts a
         join transfers t on t.id = (a.detail->>'transferId')
        where a.status = 'open' and t.status = 'held'
          and (a.user_id = $1 or ($2::text is not null and a.account_number = $2))`,
      [userId, accountNumber],
    );
    const settled: { reference: string; amountMinor: number; transferId: string }[] = [];
    for (const row of rows) {
      try {
        const settlement = await network.sendTransfer({
          reference: row.reference,
          from: { bankId: row.from_bank, accountNumber: row.from_account, holderName: row.from_name },
          to: { bankId: row.to_bank, accountNumber: row.to_account },
          amountMinor: Number(row.amount_minor),
          currency: row.currency ?? 'EGP',
          note: 'released by operator after review',
        } as any);
        if (settlement.status !== 'settled') continue;
        await pool.query(
          `update transfers set status = 'settled', settled_at = now(), ipn_settlement_id = $2, latency_ms = $3 where id = $1`,
          [row.id, settlement.settlementId ?? null, settlement.latencyMs ?? null],
        );
        await pool.query(`update security_alerts set status = 'released', released_at = now() where id = $1`, [row.alert_id]);
        settled.push({ reference: row.reference, amountMinor: Number(row.amount_minor), transferId: row.id });
      } catch {
        // a leg the network refuses stays held; the count shows what moved
      }
    }
    const releasedAccounts = new Set<string>();
    if (accountNumber) releasedAccounts.add(accountNumber);
    for (const row of rows) if (row.from_account) releasedAccounts.add(row.from_account);
    for (const account of releasedAccounts) await repo.releaseFlag(pool, account).catch(() => undefined);
    return settled;
  };

  /** Confirm: the hold stands and the account is flagged for the operator's queue. */
  /**
   * Close: an alert whose customer no longer exists has nobody to release it to.
   * Closing it is an operator decision, it is audited like every other one, and
   * the row stays in the book as evidence.
   */
  router.post('/api/admin/alerts/:id/close', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const { rows } = await pool.query<any>(
        `select a.*, u.id as live_user_id from security_alerts a left join users u on u.id = a.user_id and u.deleted_at is null where a.id = $1`,
        [req.params.id],
      );
      const alert = rows[0];
      if (!alert) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      if (alert.status === 'closed') {
        res.status(409).json({ code: 'ALREADY_CLOSED', message: 'This alert is already closed.' });
        return;
      }
      // A case can be closed when there is nothing left to act on: the customer
      // is gone, or the transfer the alert was raised for no longer exists.
      const { rows: transferRows } = await pool.query<any>(
        `select id, status from transfers where id = $1`,
        [alert.detail?.transferId ?? ''],
      );
      const transfer = transferRows[0] ?? null;
      const transferGone = !transfer;
      if (alert.live_user_id && !transferGone) {
        res.status(409).json({ code: 'CUSTOMER_EXISTS', message: 'The customer still exists, so this alert is released or reviewed rather than closed.' });
        return;
      }
      await pool.query(
        `update security_alerts set status = 'closed', review_state = 'closed', reviewed_at = now(), reviewed_by = $2 where id = $1`,
        [req.params.id, req.user?.phone ?? 'operator'],
      );
      await audit(pool, logger, {
        action: 'ALERT_CLOSED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: req.params.id,
        detail: {
          rule: alert.rule,
          accountNumber: alert.account_number,
          reason: alert.live_user_id ? 'the transfer this alert was raised for no longer exists' : 'customer account no longer exists',
          transferId: alert.detail?.transferId ?? null,
          transferStatus: transfer?.status ?? null,
        },
        ip: req.ip ?? null,
      });
      res.json({ id: req.params.id, status: 'closed' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/alerts/:id/confirm', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const { rows } = await pool.query<any>(`select * from security_alerts where id = $1`, [req.params.id]);
      const alert = rows[0];
      if (!alert) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      const updated = await setReview(req.params.id, 'confirmed', req.user);
      if (alert.account_number) {
        await repo.flagAccount(pool, alert.account_number, alert.id, 'a hold was confirmed by an operator').catch(() => undefined);
        // the operator's queue reads the account row too, so the flag has to be
        // written where Users looks, not only where the transfer path looks
        await pool.query(
          `update users set review_state = 'flagged', review_reason = $2, review_since = now()
            where account_number = $1 and coalesce(review_state, 'clear') <> 'flagged'`,
          [alert.account_number, `${alert.rule} confirmed by an operator`],
        ).catch(() => undefined);
      }
      await audit(pool, logger, {
        action: 'ALERT_CONFIRMED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: alert.account_number ?? req.params.id,
        detail: { alertId: req.params.id, rule: alert.rule },
        ip: req.ip ?? null,
      });
      res.json({ id: req.params.id, reviewState: updated.review_state });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ attack simulator
  // A demonstration tool, and labelled as one: it moves real money between real
  // accounts so the board, the rules and the alerts behave exactly as they do
  // for genuine traffic. Every row it writes carries a SIM note.
  router.get('/api/admin/simulate', requireUser, requireAdmin, async (_req, res) => {
    res.json({ types: ATTACK_TYPES });
  });

  router.post('/api/admin/simulate', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const type = String(req.body?.type ?? '');
      if (!ATTACK_TYPES.some((row) => row.id === type)) {
        res.status(400).json({ code: 'UNKNOWN_ATTACK', message: 'unknown attack type' });
        return;
      }
      let result;
      try {
        // one attack at a time: the previous run's simulated rows would otherwise
        // decide which rule the next one trips, and the demo would show the wrong
        // name against the button that was pressed
        await clearSimulated({ pool, network }).catch(() => undefined);
        result = await runAttack({ pool, network }, type as AttackType);
      } catch (error: any) {
        res.status(409).json({ code: 'SIMULATION_UNAVAILABLE', message: error?.message ?? 'this attack could not run on the current demo data' });
        return;
      }
      await audit(pool, logger, {
        action: 'ATTACK_SIMULATED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: type,
        detail: { legs: result.legs, held: result.held, rule: result.rule },
        ip: req.ip ?? null,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/simulate/clear', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const result = await clearSimulated({ pool, network });
      await audit(pool, logger, {
        action: 'ATTACK_SIMULATION_CLEARED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: 'simulation',
        detail: result,
        ip: req.ip ?? null,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/users', requireUser, requireAdmin, async (req, res, next) => {
    try {
      // the console sends ?search=, older links and the CSV path send ?q=
      const search = String(req.query.q ?? req.query.search ?? '').trim().toLowerCase();
      const users = await repo.listAllUsers(pool);
      const rows = await Promise.all(
        users.map(async (user) => {
          let balanceMinor: number | null = null;
          if (user.bank_id && user.account_number) {
            try {
              const account = await network.account(user.bank_id as BankId, user.account_number);
              balanceMinor = account.balanceMinor;
            } catch {
              balanceMinor = null;
            }
          }
          const card = await findActiveCard(pool, user.id).catch(() => null);
          return {
            id: user.id,
            phone: user.phone,
            email: user.email,
            emailVerified: user.email_verified,
            fullName: user.full_name,
            bankId: user.bank_id,
            bankName: user.bank_id ? bankName(user.bank_id) : 'Operator',
            accountNumber: user.account_number,
            balanceMinor,
            status: user.status,
            role: user.role,
            deleted: Boolean(user.deleted_at),
            createdAt: new Date(user.created_at).toISOString(),
            lastLoginAt: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
            reviewState: user.review_state ?? REVIEW_STATE.clear,
            reviewReason: user.review_reason ?? null,
            reviewSince: user.review_since ? new Date(user.review_since).toISOString() : null,
            lockedUntil: user.locked_until ? new Date(user.locked_until).toISOString() : null,
            failedLogins: user.failed_logins ?? 0,
            card: card ? cardDto(card) : null,
          };
        }),
      );
      const filtered = search
        ? rows.filter((row) => row.phone.includes(search) || row.fullName.toLowerCase().includes(search))
        : rows;
      res.json({ users: filtered, total: filtered.length });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const body = createUserSchema.parse(req.body);
      const user = await createCustomer(
        { pool, network, logger },
        {
          phone: body.phone,
          email: body.email,
          fullName: body.fullName,
          password: body.password,
          bankId: body.bankId ?? 'bank-a',
          openingBalanceMinor: body.openingBalance ? Math.round(body.openingBalance * 100) : 0,
          actor: { id: req.user?.id, phone: req.user?.phone, role: 'admin' },
        },
      );
      res.status(201).json({ user: { id: user.id, phone: user.phone, fullName: user.full_name, role: user.role, status: user.status } });
    } catch (err) {
      if (err instanceof ApiError) {
        res.status(err.status).json({ code: err.code, message: err.message });
        return;
      }
      next(err);
    }
  });

  /**
   * An operator can issue a fresh transfer key for an account and see it. Every
   * real transfer is authorised by the key image the customer holds, and a demo
   * account's address is a placeholder, so the emailed code that normally guards
   * a new key never arrives. This is the documented operator path: an
   * administrator issues the key, the image comes back once, and the issue is
   * written to the audit log against the operator who asked for it.
   */
  router.post('/api/admin/users/:id/transfer-key', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const target = await repo.findUserById(pool, req.params.id);
      if (!target) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such user.' });
        return;
      }
      if (!target.account_number) {
        res.status(409).json({ code: 'NO_ACCOUNT', message: 'That user has no account number yet.' });
        return;
      }
      const issued = await issueTransferKey({ pool, logger }, {
        id: target.id,
        phone: target.phone,
        full_name: target.full_name,
        account_number: target.account_number,
      });
      await audit(pool, logger, {
        action: 'TRANSFER_KEY_ISSUED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: target.phone,
        detail: { keyId: issued.id, forAccount: target.account_number, byOperator: true },
        ip: req.ip ?? null,
      });
      res.json({
        keyId: issued.id,
        phone: target.phone,
        accountNumber: target.account_number,
        issuedAt: issued.issuedAt.toISOString(),
        image: `data:image/png;base64,${issued.image.toString('base64')}`,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/api/admin/users/:id', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const body = statusSchema.parse(req.body);
      const target = await repo.findUserById(pool, req.params.id);
      if (!target) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such user.' });
        return;
      }
      if (target.role === 'admin' && body.status !== 'active') {
        res.status(409).json({ code: 'ADMIN_PROTECTED', message: 'An administrator account cannot be suspended from here.' });
        return;
      }
      const updated = await repo.setUserStatus(pool, target.id, body.status);
      await audit(pool, logger, {
        action: 'ADMIN_USER_STATUS',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: target.phone,
        detail: { from: target.status, to: body.status },
      });
      res.json({ user: { id: updated?.id, status: updated?.status } });
    } catch (err) {
      next(err);
    }
  });

  /**
   * A locked account is released by time alone unless an operator clears it here.
   * The audit row names the operator, the account and what the lock was.
   */
  router.post('/api/admin/users/:id/unlock', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const target = await repo.findUserById(pool, req.params.id);
      if (!target) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such user.' });
        return;
      }
      const lockedUntil = target.locked_until ? new Date(target.locked_until) : null;
      const wasLocked = Boolean(lockedUntil && lockedUntil.getTime() > Date.now());
      if (!wasLocked) {
        res.json({ ok: true, alreadyUnlocked: true });
        return;
      }
      await repo.clearLoginFailures(pool, target.id);
      await audit(pool, logger, {
        action: 'ADMIN_USER_UNLOCKED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: target.phone,
        detail: {
          lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
          failedLogins: target.failed_logins ?? null,
          accountNumber: target.account_number,
        },
      });
      res.json({ ok: true, unlocked: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/admin/users/:id', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const target = await repo.findUserById(pool, req.params.id);
      if (!target) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such user.' });
        return;
      }
      if (target.role === 'admin') {
        res.status(409).json({ code: 'ADMIN_PROTECTED', message: 'Administrator accounts cannot be deleted.' });
        return;
      }
      if (target.deleted_at) {
        res.json({ ok: true, alreadyDeleted: true });
        return;
      }
      await repo.softDeleteUser(pool, target.id);
      await audit(pool, logger, {
        action: 'ADMIN_USER_DELETED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: target.phone,
        detail: { softDelete: true, accountNumber: target.account_number },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  /** The operator's queue: every account that was put into review, with the attempt behind it. */
  router.get('/api/admin/alerts', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      const [rows, identity, held] = await Promise.all([
        openSecurityAlerts(pool),
        repo.listAdminAlerts(pool, 'open'),
        heldTransferCount(pool),
      ]);
      res.json({ alerts: rows.map(securityAlertDto), total: rows.length, identityAlerts: identity, heldTransfers: held });
    } catch (err) {
      next(err);
    }
  });

  /** Identity duplicates are acknowledged one by one; the lock stays until the operator clears it. */
  router.post('/api/admin/alerts/:id/ack', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const ok = await repo.ackAdminAlert(pool, req.params.id);
      if (!ok) {
        res.status(404).json({ code: 'ALERT_NOT_FOUND', message: 'No such alert.' });
        return;
      }
      await audit(pool, logger, {
        action: 'ADMIN_REVIEW_RELEASED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: req.params.id,
        detail: { kind: 'IDENTITY_ALERT_ACK' },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  /** Clearing a review is an operator decision, and it is recorded as one. */
  router.post('/api/admin/users/:id/review', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const body = z.object({ action: z.enum(['release']) }).parse(req.body);
      const target = await repo.findUserById(pool, req.params.id);
      if (!target) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such user.' });
        return;
      }
      let released: { reference: string; amountMinor: number; transferId: string }[] = [];
      if (body.action === 'release') {
        // the same release the queue runs: the transfer goes over the network
        released = await releaseHeldForUser(target.id, target.account_number ?? null);
        await pool.query(
          `update users set review_state = 'clear', review_reason = null, review_since = null where id = $1`,
          [target.id],
        );
        await pool.query(
          `update security_alerts set status = 'released', released_at = now() where user_id = $1 and status = 'open'`,
          [target.id],
        );
        await audit(pool, logger, {
          action: 'ADMIN_REVIEW_RELEASED',
          actorUserId: req.user?.id,
          actorPhone: req.user?.phone,
          actorRole: 'admin',
          subject: target.phone,
          detail: { previousReason: target.review_reason ?? null, releasedTransfers: released.map((row) => row.transferId) },
        });
      }
      res.json({ ok: true, review: { state: REVIEW_STATE.clear }, released, releasedCount: released.length });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Only releasing a review is supported.' });
        return;
      }
      next(err);
    }
  });

  router.get('/api/admin/transfers', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const { pageNumber, pageSize, offset } = page(req);
      const status = String(req.query.status ?? '').trim();
      const search = String(req.query.q ?? '').trim();
      const { rows, total } = await repo.listAllTransfers(pool, { status, search, limit: pageSize, offset });
      res.json({
        transfers: rows.map((row) => ({
          id: row.id,
          reference: row.reference,
          fromName: row.from_name,
          fromBank: bankName(row.from_bank),
          fromAccount: row.from_account,
          toName: row.to_name,
          toBank: bankName(row.to_bank),
          toAccount: row.to_account,
          amountMinor: Number(row.amount_minor),
          currency: row.currency,
          status: row.status,
          failureCode: row.failure_code,
          latencyMs: row.latency_ms,
          createdAt: new Date(row.created_at).toISOString(),
        })),
        page: pageNumber,
        pageSize,
        total,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/logs', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const { pageNumber, pageSize, offset } = page(req);
      const action = String(req.query.action ?? '').trim();
      const search = String(req.query.q ?? '').trim();
      const { rows, total } = await repo.listAudit(pool, { action, search, limit: pageSize, offset });
      res.json({
        logs: rows.map((row) => ({
          id: row.id,
          ts: new Date(row.ts).toISOString(),
          action: row.action,
          actorPhone: row.actor_phone,
          actorRole: row.actor_role,
          subject: row.subject,
          outcome: row.outcome,
          detail: row.detail,
        })),
        page: pageNumber,
        pageSize,
        total,
      });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ reconciliation
  // The bank's own books for the day, the same day recomputed from the transfer
  // ledger, and the difference between them. Nothing is hidden: a variance shows
  // as a variance and the run says whether it balances.
  const dayParam = (value: unknown) => {
    const day = String(value ?? '').trim() || new Date().toISOString().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
  };

  router.get('/api/admin/reconciliation', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const day = dayParam(req.query.day);
      if (!day) {
        res.status(400).json({ code: 'INVALID_DAY', message: 'day must be YYYY-MM-DD' });
        return;
      }
      res.json(await buildReconciliation(pool, network, day));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/reconciliation', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const day = dayParam(req.body?.day);
      if (!day) {
        res.status(400).json({ code: 'INVALID_DAY', message: 'day must be YYYY-MM-DD' });
        return;
      }
      const report = await buildReconciliation(pool, network, day);
      const id = `rec_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      await repo.insertReconciliationRun(pool, {
        id,
        day,
        ranBy: req.user?.id,
        ranByPhone: req.user?.phone,
        balances: report.balances,
        report,
      });
      await audit(pool, logger, {
        action: 'RECONCILIATION_RUN',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: day,
        outcome: report.balances ? 'ok' : 'error',
        detail: { runId: id, balances: report.balances, moneyCreatedMinor: report.system.moneyCreatedMinor },
        ip: req.ip ?? null,
      });
      res.status(201).json({ id, ...report });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/reconciliation/runs', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      const rows = await repo.listReconciliationRuns(pool);
      res.json({
        runs: rows.map((row: any) => ({
          id: row.id,
          day: row.day instanceof Date ? row.day.toISOString().slice(0, 10) : String(row.day),
          ranAt: new Date(row.ran_at).toISOString(),
          ranByPhone: row.ran_by_phone,
          balances: row.balances,
          report: row.report,
        })),
      });
    } catch (err) {
      next(err);
    }
  });


  // ------------------------------------------------------------- CSV exports
  // The day's rows as a file an operator can take away. Same filters as the
  // screens, no paging, and the same data the screen shows.
  const csvCell = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const sendCsv = (res: Response, filename: string, header: string[], rows: unknown[][]) => {
    const body = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  };
  const today = () => new Date().toISOString().slice(0, 10);

  router.get('/api/admin/transfers.csv', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const status = String(req.query.status ?? '').trim();
      const search = String(req.query.q ?? '').trim();
      const { rows } = await repo.listAllTransfers(pool, { status, search, limit: 10000, offset: 0 });
      sendCsv(
        res,
        `transfers-${today()}.csv`,
        ['reference', 'created_at', 'from_name', 'from_bank', 'from_account', 'to_name', 'to_bank', 'to_account', 'amount_minor', 'currency', 'status', 'failure_code', 'latency_ms'],
        rows.map((row) => [
          row.reference,
          new Date(row.created_at).toISOString(),
          row.from_name,
          bankName(row.from_bank),
          row.from_account,
          row.to_name,
          bankName(row.to_bank),
          row.to_account,
          Number(row.amount_minor),
          row.currency,
          row.status,
          row.failure_code ?? '',
          row.latency_ms ?? '',
        ]),
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/logs.csv', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const action = String(req.query.action ?? '').trim();
      const search = String(req.query.q ?? '').trim();
      const { rows } = await repo.listAudit(pool, { action, search, limit: 10000, offset: 0 });
      sendCsv(
        res,
        `audit-log-${today()}.csv`,
        ['ts', 'action', 'actor_phone', 'actor_role', 'subject', 'outcome', 'detail'],
        rows.map((row) => [
          new Date(row.ts).toISOString(),
          row.action,
          row.actor_phone ?? '',
          row.actor_role ?? '',
          row.subject ?? '',
          row.outcome ?? '',
          JSON.stringify(row.detail ?? {}),
        ]),
      );
    } catch (err) {
      next(err);
    }
  });

  /** One stored run, flattened: a summary block then one line per figure. */
  router.get('/api/admin/reconciliation/runs/:id.csv', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const runs = await repo.listReconciliationRuns(pool);
      const run: any = runs.find((row: any) => row.id === req.params.id);
      if (!run) {
        res.status(404).json({ code: 'RUN_NOT_FOUND', message: 'No such reconciliation run.' });
        return;
      }
      const day = run.day instanceof Date ? run.day.toISOString().slice(0, 10) : String(run.day);
      const lines: unknown[][] = [];
      const walk = (value: any, path: string[]) => {
        if (value === null || value === undefined) return;
        if (typeof value !== 'object') {
          lines.push([day, new Date(run.ran_at).toISOString(), run.ran_by_phone ?? '', path.join('.'), String(value)]);
          return;
        }
        if (Array.isArray(value)) {
          value.forEach((item, index) => walk(item, [...path, String(index)]));
          return;
        }
        Object.entries(value).forEach(([key, item]) => walk(item, [...path, key]));
      };
      lines.push([day, new Date(run.ran_at).toISOString(), run.ran_by_phone ?? '', 'summary.books', run.balances ? 'balanced' : 'variance']);
      walk(run.report ?? {}, ['report']);
      sendCsv(res, `reconciliation-${day}.csv`, ['day', 'ran_at', 'ran_by_phone', 'figure', 'value'], lines);
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------- demo controls
  // A pot that has not matured is refused by the release rule, which is the
  // point of the feature - so it cannot be demonstrated on the day it is made.
  // These two routes let an operator age one pot to maturity. They are operator
  // only, they are named DEMO_ in the audit trail, and they do not touch the
  // rule itself: a pot that has not matured is still refused.
  router.get('/api/admin/savings/pots', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `select v.id, v.principal_minor, v.lock_months, v.locked_until, v.status, u.full_name, u.phone
           from savings_vaults v join users u on u.id = v.user_id
          order by v.created_at desc
          limit 200`,
      );
      res.json({
        pots: rows.map((row: any) => ({
          id: row.id,
          customer: row.full_name,
          phone: row.phone,
          principalMinor: Number(row.principal_minor),
          lockMonths: row.lock_months,
          lockedUntil: new Date(row.locked_until).toISOString(),
          status: row.status,
          matured: new Date(row.locked_until).getTime() <= Date.now(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/savings/:id/mature', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const found = await pool.query(`select * from savings_vaults where id = $1`, [req.params.id]);
      const pot: any = found.rows[0];
      if (!pot) {
        res.status(404).json({ code: 'POT_NOT_FOUND', message: 'No such savings pot.' });
        return;
      }
      if (pot.status !== 'locked') {
        res.status(409).json({ code: 'POT_RELEASED', message: 'That pot has already been released.' });
        return;
      }
      await pool.query(`update savings_vaults set locked_until = now() - interval '1 minute' where id = $1`, [pot.id]);
      await audit(pool, logger, {
        action: 'DEMO_POT_MATURED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: pot.id,
        detail: {
          demo: true,
          userId: pot.user_id,
          principalMinor: Number(pot.principal_minor),
          previousLockedUntil: new Date(pot.locked_until).toISOString(),
        },
      });
      res.json({ ok: true, matured: true });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Demo only, the same pattern as maturing a pot: move an account's opening date
   * back past the seven-day line so a walkthrough can show the rules that only
   * speak about young accounts (UNUSUAL_HOUR sits below YOUNG_ACCOUNT_LARGE_TRANSFER
   * in precedence, so a young sender can never surface it). Operator only,
   * labelled a demo action, and audited with the date it moved from.
   */
  router.post('/api/admin/users/:id/age', requireUser, requireAdmin, async (req: any, res, next) => {
    try {
      const days = Math.min(Math.max(Number(req.body?.days ?? 8) || 8, 8), 365);
      const found = await pool.query<any>(
        `select id, phone, full_name, account_number, created_at, role from users where id = $1`,
        [req.params.id],
      );
      const user = found.rows[0];
      if (!user) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No such account.' });
        return;
      }
      if (user.role === 'admin') {
        res.status(409).json({ code: 'ADMIN_PROTECTED', message: 'Administrator accounts are not demo material.' });
        return;
      }
      const previous = new Date(user.created_at).toISOString();
      await pool.query(`update users set created_at = now() - ($2 || ' days')::interval where id = $1`, [user.id, String(days)]);
      await audit(pool, logger, {
        action: 'DEMO_ACCOUNT_AGED',
        actorUserId: req.user?.id,
        actorPhone: req.user?.phone,
        actorRole: 'admin',
        subject: user.account_number ?? user.phone,
        detail: { demo: true, days, previousCreatedAt: previous, userId: user.id },
      });
      res.json({ ok: true, aged: true, days, previousCreatedAt: previous });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
