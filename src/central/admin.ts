import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { BankId } from '../shared/config';
import { BANK_IDS, bankName } from '../shared/config';
import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';
import { ApiError, createCustomer } from './accounts';
import { audit } from './audit';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';
import { buildReconciliation } from './controls';
import { REVIEW_STATE, cardDto, findActiveCard, openSecurityAlerts, securityAlertDto } from './cards';
import { newId } from '../shared/ids';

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

  router.get('/api/admin/overview', requireUser, requireAdmin, async (_req, res, next) => {
    try {
      // Order matters: the names below are assigned positionally.
      const [users, transfers, alerts, logs, security] = await Promise.all([
        pool.query<{ count: string }>(`select count(*)::text as count from users where deleted_at is null`),
        pool.query<{ count: string }>(`select count(*)::text as count from transfers`),
        pool.query<{ count: string }>(`select count(*)::text as count from fraud_alerts where status = 'open'`),
        pool.query<{ count: string }>(`select count(*)::text as count from audit_log`),
        pool.query<{ count: string }>(`select count(*)::text as count from security_alerts where status = 'open'`),
      ]);
      res.json({
        users: Number(users.rows[0]?.count ?? 0),
        transfers: Number(transfers.rows[0]?.count ?? 0),
        openAlerts: Number(alerts.rows[0]?.count ?? 0),
        openSecurityAlerts: Number(security.rows[0]?.count ?? 0),
        auditEntries: Number(logs.rows[0]?.count ?? 0),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/users', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const search = String(req.query.q ?? '').trim().toLowerCase();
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
      const [rows, identity] = await Promise.all([openSecurityAlerts(pool), repo.listAdminAlerts(pool, 'open')]);
      res.json({ alerts: rows.map(securityAlertDto), total: rows.length, identityAlerts: identity });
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
      if (body.action === 'release') {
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
          detail: { previousReason: target.review_reason ?? null },
        });
      }
      res.json({ ok: true, review: { state: REVIEW_STATE.clear } });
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


  return router;
}
