import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { BANKS, BANK_IDS, type BankId } from '../shared/config';
import type { Pool } from '../shared/db';
import { callJson, internalHeaders, UpstreamError } from '../shared/http';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';

export interface IpnOptions {
  pool: Pool;
  internalKey: string;
  bankUrls: Record<BankId, string>;
  logger: Logger;
}

export interface Settlement {
  settlementId: string;
  reference: string;
  status: 'settled' | 'failed';
  latencyMs: number;
  fromBalanceMinor?: number;
  toBalanceMinor?: number;
  failureCode?: string;
  failureReason?: string;
  fromBank: BankId;
  toBank: BankId;
  createdAt: string;
  completedAt?: string;
}

/** The bank ids, as a zod enum — one source of truth, from the BANKS registry. */
const bankIdEnum = () => z.enum(BANK_IDS as [BankId, ...BankId[]]);

const transferSchema = z.object({
  reference: z.string().min(3).max(64),
  from: z.object({ bankId: bankIdEnum(), accountNumber: z.string().min(4), holderName: z.string().max(120).optional() }),
  to: z.object({ bankId: bankIdEnum(), accountNumber: z.string().min(4) }),
  amountMinor: z.number().int().positive().max(100_000_000),
  currency: z.string().length(3).default('EGP'),
  note: z.string().max(200).optional(),
});

type MessageRow = {
  id: string;
  transfer_ref: string;
  from_bank: BankId;
  to_bank: BankId;
  from_account: string;
  to_account: string;
  amount_minor: string;
  currency: string;
  status: string;
  failure_code: string | null;
  failure_reason: string | null;
  latency_ms: number | null;
  created_at: string;
  completed_at: string | null;
};

function toSettlement(row: MessageRow): Settlement {
  return {
    settlementId: row.id,
    reference: row.transfer_ref,
    status: row.status === 'settled' ? 'settled' : 'failed',
    latencyMs: row.latency_ms ?? 0,
    failureCode: row.failure_code ?? undefined,
    failureReason: row.failure_reason ?? undefined,
    fromBank: row.from_bank,
    toBank: row.to_bank,
    createdAt: new Date(row.created_at).toISOString(),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : undefined,
  };
}

export function createIpnApp(options: IpnOptions): express.Express {
  const { pool, internalKey, bankUrls, logger } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const requireInternal = (req: Request, res: Response, next: NextFunction) => {
    if (req.header('x-internal-key') !== internalKey) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'مفتاح الخدمة غير صالح' });
      return;
    }
    next();
  };
  app.use(requireInternal);

  app.get('/health', async (_req, res) => {
    const banks = await Promise.all(
      (Object.keys(bankUrls) as BankId[]).map(async (id) => {
        const started = Date.now();
        try {
          await callJson(id, `${bankUrls[id]}/health`, { timeoutMs: 1500 });
          return { id, name: BANKS[id].name, status: 'up', latencyMs: Date.now() - started };
        } catch {
          return { id, name: BANKS[id].name, status: 'down', latencyMs: Date.now() - started };
        }
      }),
    );
    res.json({ service: 'ipn', name: 'FYNZA IPN', status: banks.every((b) => b.status === 'up') ? 'ok' : 'degraded', banks });
  });

  // Directory: bank onboarding of accounts (alias / phone directory of the network)
  app.post('/v1/directory', async (req, res) => {
    const body = z
      .object({
        phone: z.string().min(6).max(20),
        fullName: z.string().min(2).max(120),
        bankId: bankIdEnum(),
        accountNumber: z.string().min(4).max(40),
      })
      .parse(req.body);
    await pool.query(
      `insert into directory (phone, full_name, bank_id, account_number)
       values ($1,$2,$3,$4)
       on conflict (phone) do update set full_name = excluded.full_name, bank_id = excluded.bank_id,
         account_number = excluded.account_number, updated_at = now()`,
      [body.phone, body.fullName, body.bankId, body.accountNumber],
    );
    res.status(201).json({ ok: true });
  });

  app.get('/v1/directory', async (_req, res) => {
    const result = await pool.query('select phone, full_name, bank_id, account_number from directory order by created_at nulls last, full_name');
    res.json({ entries: result.rows });
  });

  app.get('/v1/resolve', async (req, res) => {
    const phone = String(req.query.phone ?? '').trim();
    const name = String(req.query.name ?? '').trim();
    if (!phone && !name) {
      res.status(400).json({ code: 'INVALID_QUERY', message: 'أدخل رقم الهاتف أو الاسم' });
      return;
    }
    if (phone) {
      const result = await pool.query('select phone, full_name, bank_id, account_number from directory where phone = $1', [phone]);
      if (!result.rowCount) {
        res.status(404).json({ code: 'RECIPIENT_NOT_FOUND', message: 'لا يوجد حساب بهذا الرقم على الشبكة' });
        return;
      }
      const row = result.rows[0];
      res.json({ phone: row.phone, fullName: row.full_name, bankId: row.bank_id, accountNumber: row.account_number, bankName: BANKS[row.bank_id as BankId].name });
      return;
    }
    const result = await pool.query(
      `select phone, full_name, bank_id, account_number from directory
       where full_name ilike '%' || $1 || '%' or phone like '%' || $1 || '%' or account_number like $1 || '%'
       order by full_name limit 8`,
      [name],
    );
    res.json({
      matches: result.rows.map((row) => ({
        phone: row.phone,
        fullName: row.full_name,
        bankId: row.bank_id,
        accountNumber: row.account_number,
        bankName: BANKS[row.bank_id as BankId].name,
      })),
    });
  });

  async function bankCall<T>(bankId: BankId, path: string, body: unknown, timeoutMs = 6000): Promise<T> {
    return callJson<T>(bankId, `${bankUrls[bankId]}${path}`, { method: 'POST', body, headers: internalHeaders(internalKey), timeoutMs });
  }

  async function settle(input: z.infer<typeof transferSchema>): Promise<Settlement> {
    const existing = await pool.query<MessageRow>('select * from messages where transfer_ref = $1', [input.reference]);
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (row.status === 'settled' || row.status === 'failed') return toSettlement(row);
      // A message in flight: do not double-send. Report as pending failure.
      return toSettlement(row);
    }

    const directory = await pool.query('select bank_id, account_number from directory where account_number = $1', [input.to.accountNumber]);
    if (!directory.rowCount) {
      throw Object.assign(new Error('المستفيد غير مسجل على الشبكة'), { status: 404, code: 'ROUTE_NOT_FOUND' });
    }
    const route = directory.rows[0];
    if (route.bank_id !== input.to.bankId) {
      throw Object.assign(new Error('المستفيد مسجل على بنك آخر'), { status: 409, code: 'ROUTE_MISMATCH' });
    }

    const messageId = newId('ipn');
    const createdAt = new Date();
    await pool.query(
      `insert into messages (id, transfer_ref, from_bank, to_bank, from_account, to_account, amount_minor, currency, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
      [messageId, input.reference, input.from.bankId, input.to.bankId, input.from.accountNumber, input.to.accountNumber, input.amountMinor, input.currency],
    );

    const started = Date.now();
    const fail = async (code: string, reason: string): Promise<Settlement> => {
      const completedAt = new Date();
      await pool.query(`update messages set status = 'failed', failure_code = $2, failure_reason = $3, latency_ms = $4, completed_at = $5 where id = $1`, [
        messageId,
        code,
        reason,
        Date.now() - started,
        completedAt,
      ]);
      logger.warn('transfer failed', { reference: input.reference, code, reason });
      return {
        settlementId: messageId,
        reference: input.reference,
        status: 'failed',
        latencyMs: Date.now() - started,
        failureCode: code,
        failureReason: reason,
        fromBank: input.from.bankId,
        toBank: input.to.bankId,
        createdAt: createdAt.toISOString(),
        completedAt: completedAt.toISOString(),
      };
    };

    let debit: { balanceMinor: number };
    try {
      debit = await bankCall<{ balanceMinor: number }>(input.from.bankId, '/internal/debit', {
        reference: input.reference,
        accountNumber: input.from.accountNumber,
        amountMinor: input.amountMinor,
        currency: input.currency,
        counterpartyName: input.from.holderName,
        counterpartyBank: input.to.bankId,
        note: input.note,
      });
    } catch (err) {
      const e = err as UpstreamError;
      return fail(e.code ?? 'DEBIT_FAILED', e.message ?? 'فشل الخصم من حساب المرسل');
    }

    let credit: { balanceMinor: number };
    try {
      credit = await bankCall<{ balanceMinor: number }>(input.to.bankId, '/internal/credit', {
        reference: input.reference,
        accountNumber: input.to.accountNumber,
        amountMinor: input.amountMinor,
        currency: input.currency,
        counterpartyName: input.from.holderName,
        counterpartyBank: input.from.bankId,
        note: input.note,
      });
    } catch (err) {
      const e = err as UpstreamError;
      try {
        await bankCall(input.from.bankId, '/internal/reverse', {
          reference: input.reference,
          accountNumber: input.from.accountNumber,
          amountMinor: input.amountMinor,
          currency: input.currency,
        });
        logger.warn('debit reversed after credit failure', { reference: input.reference });
      } catch (reverseError) {
        logger.error('CRITICAL: debit reversal failed', { reference: input.reference, error: String(reverseError) });
      }
      return fail(e.code ?? 'CREDIT_FAILED', e.message ?? 'فشل إضافة المبلغ لحساب المستفيد');
    }

    const latencyMs = Date.now() - started;
    const completedAt = new Date();
    await pool.query(`update messages set status = 'settled', latency_ms = $2, completed_at = $3 where id = $1`, [messageId, latencyMs, completedAt]);
    logger.info('transfer settled', { reference: input.reference, latencyMs, from: input.from.bankId, to: input.to.bankId });

    return {
      settlementId: messageId,
      reference: input.reference,
      status: 'settled',
      latencyMs,
      fromBalanceMinor: debit.balanceMinor,
      toBalanceMinor: credit.balanceMinor,
      fromBank: input.from.bankId,
      toBank: input.to.bankId,
      createdAt: createdAt.toISOString(),
      completedAt: completedAt.toISOString(),
    };
  }

  app.post('/v1/transfers', async (req, res) => {
    const body = transferSchema.parse(req.body);
    const settlement = await settle(body);
    res.status(settlement.status === 'settled' ? 200 : 422).json(settlement);
  });

  app.get('/v1/transfers/:reference', async (req, res) => {
    const result = await pool.query<MessageRow>('select * from messages where transfer_ref = $1', [req.params.reference]);
    if (!result.rowCount) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'لا توجد رسالة تحويل بهذا المرجع' });
      return;
    }
    res.json(toSettlement(result.rows[0]));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const anyErr = err as { status?: number; code?: string; message?: string };
    if (err instanceof z.ZodError) {
      res.status(400).json({ code: 'INVALID_REQUEST', message: 'رسالة تحويل غير صالحة', issues: err.issues });
      return;
    }
    if (anyErr?.code && anyErr?.status) {
      res.status(anyErr.status).json({ code: anyErr.code, message: anyErr.message });
      return;
    }
    logger.error('unhandled ipn error', { message: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'خطأ داخلي في شبكة المدفوعات' });
  });

  return app;
}
