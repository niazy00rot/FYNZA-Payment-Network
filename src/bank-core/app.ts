import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { BankId } from '../shared/config';
import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';
import { applyEntry, BankError, createAccount, getAccount, getAccountByPhone, listAccounts, listLedger, reconcileDay } from './repo';

export interface BankAppOptions {
  bankId: BankId;
  bankName: string;
  pool: Pool;
  internalKey: string;
  logger: Logger;
}

// The treasury is funded once with a very large opening credit, so the cap
// sits far above any single user transfer (those are capped separately by
// TRANSFER_LIMITS at the central server).
const amountSchema = z.number().int().positive().max(100_000_000_000);

const movementSchema = z.object({
  reference: z.string().min(3).max(64),
  accountNumber: z.string().min(4).max(40),
  amountMinor: amountSchema,
  currency: z.string().length(3).default('EGP'),
  counterpartyName: z.string().max(120).optional(),
  counterpartyBank: z.string().max(40).optional(),
  note: z.string().max(200).optional(),
});

export function createBankApp(options: BankAppOptions): express.Express {
  const { bankId, bankName, pool, internalKey, logger } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', async (_req, res) => {
    const count = await pool.query('select count(*)::int as n from accounts');
    res.json({ service: bankId, bankName, status: 'ok', accounts: count.rows[0].n, uptimeSeconds: Math.round(process.uptime()) });
  });

  const requireInternal = (req: Request, res: Response, next: NextFunction) => {
    if (req.header('x-internal-key') !== internalKey) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'مفتاح الخدمة غير صالح' });
      return;
    }
    next();
  };

  app.use('/internal', requireInternal);

  app.get('/internal/accounts', async (_req, res) => {
    res.json({ accounts: await listAccounts(pool) });
  });

  app.get('/internal/accounts/:accountNumber', async (req, res) => {
    const account = await getAccount(pool, req.params.accountNumber);
    if (!account) throw new BankError(404, 'ACCOUNT_NOT_FOUND', 'الحساب غير موجود');
    res.json(account);
  });

  app.get('/internal/lookup', async (req, res) => {
    const phone = String(req.query.phone ?? '').trim();
    if (!phone) throw new BankError(400, 'INVALID_PHONE', 'رقم الهاتف مطلوب');
    const account = await getAccountByPhone(pool, phone);
    if (!account) throw new BankError(404, 'ACCOUNT_NOT_FOUND', 'لا يوجد حساب بهذا الرقم');
    res.json(account);
  });

  app.post('/internal/accounts', async (req, res) => {
    const body = z
      .object({
        accountNumber: z.string().min(4).max(40),
        holderName: z.string().min(2).max(120),
        phone: z.string().min(6).max(20),
      })
      .parse(req.body);
    const result = await createAccount(pool, body);
    res.status(result.created ? 201 : 200).json({ ...result.account, created: result.created });
  });

  const movement = (direction: 'debit' | 'credit' | 'debit_reversal') => async (req: Request, res: Response) => {
    const body = movementSchema.parse(req.body);
    const result = await applyEntry(pool, {
      accountNumber: body.accountNumber,
      transferRef: body.reference,
      direction,
      amountMinor: body.amountMinor,
      counterpartyName: body.counterpartyName,
      counterpartyBank: body.counterpartyBank,
      note: body.note,
    });
    res.json({ ...result, accountNumber: body.accountNumber, reference: body.reference, direction });
  };

  app.post('/internal/debit', movement('debit'));
  app.post('/internal/credit', movement('credit'));
  app.post('/internal/reverse', movement('debit_reversal'));

  app.get('/internal/reconciliation', async (req, res) => {
    const day = String(req.query.day ?? new Date().toISOString().slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      res.status(400).json({ code: 'INVALID_DAY', message: 'day must be YYYY-MM-DD' });
      return;
    }
    res.json(await reconcileDay(pool, day));
  });

  app.get('/internal/accounts/:accountNumber/ledger', async (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
    res.json({ entries: await listLedger(pool, req.params.accountNumber, limit) });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BankError) {
      res.status(err.status).json({ code: err.code, message: err.message });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ code: 'INVALID_REQUEST', message: 'بيانات غير صالحة', issues: err.issues });
      return;
    }
    logger.error('unhandled bank error', { message: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'خطأ داخلي في البنك' });
  });

  return app;
}
