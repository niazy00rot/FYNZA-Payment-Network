/**
 * The risk model, as seen from central.
 *
 * The sidecar can only ever HOLD a transfer. It never releases one, and when it
 * is slow, broken or not deployed at all this returns null: the caller then
 * carries on with the rules that were already checked, so a dead sidecar can
 * never stop the app moving money.
 */
import type { Pool } from 'pg';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';

export interface RiskScore {
  score: number;
  threshold: number;
  held: boolean;
  reasons: string[];
  model: string;
  latencyMs: number;
}

interface HistoryRow {
  created_at: Date;
  to_account: string;
  amount_minor: string;
}

const HISTORY_LIMIT = 128;
const TIMEOUT_MS = Number(process.env.RISK_TIMEOUT_MS ?? 1500);

export function riskUrl(): string | null {
  const url = (process.env.RISK_URL ?? '').trim();
  return url ? url.replace(/\/+$/, '') : null;
}

/** The sender's recent transfers, oldest first: what the model reads as history. */
export async function recentHistory(pool: Pool, accountNumber: string) {
  const { rows } = await pool.query<HistoryRow>(
    `select created_at, to_account, amount_minor
       from transfers
      where from_account = $1 and status in ('settled','held')
      order by created_at desc
      limit $2`,
    [accountNumber, HISTORY_LIMIT],
  );
  return rows
    .map((row) => ({
      ts: new Date(row.created_at).toISOString(),
      counterparty: row.to_account,
      amount: Number(row.amount_minor) / 100,
    }))
    .reverse();
}

export async function scoreTransfer(
  pool: Pool,
  logger: Logger,
  input: {
    accountNumber: string;
    toAccount: string;
    amountMinor: number;
    srcBank: string;
    dstBank: string;
    now?: Date;
  },
): Promise<RiskScore | null> {
  const base = riskUrl();
  if (!base) return null;
  const started = Date.now();
  try {
    const history = await recentHistory(pool, input.accountNumber);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const response = await fetch(`${base}/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        account: input.accountNumber,
        counterparty: input.toAccount,
        amount: input.amountMinor / 100,
        currency: 'EGP',
        ts: (input.now ?? new Date()).toISOString(),
        src_bank: input.srcBank,
        dst_bank: input.dstBank,
        history,
      }),
    });
    clearTimeout(timer);
    if (!response.ok) {
      logger.warn('risk sidecar refused the request', { status: response.status });
      return null;
    }
    const body = (await response.json()) as RiskScore;
    if (typeof body?.score !== 'number' || typeof body?.held !== 'boolean') {
      logger.warn('risk sidecar returned an unexpected body', { body });
      return null;
    }
    logger.info('risk score', { score: body.score, held: body.held, ms: Date.now() - started });
    return body;
  } catch (err) {
    // Down, slow, or unreachable: the rules already ran, so the app carries on.
    logger.warn('risk sidecar unavailable, falling back to the rules', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/**
 * A hold is one transfer row plus one row in the operator queue. It does not
 * flag the account: the rules do that, and a model hold should cost the
 * customer a delay, not their access.
 */
export async function recordRiskHold(
  pool: Pool,
  input: {
    userId: string;
    accountNumber: string;
    transferId: string;
    amountMinor: number;
    toAccount: string;
    risk: RiskScore;
    decidedBy?: string;
  },
) {
  const id = newId('sal');
  const detail = {
    kind: 'RISK_MODEL_HOLD',
    transferId: input.transferId,
    amountMinor: input.amountMinor,
    toAccount: input.toAccount,
    score: input.risk.score,
    threshold: input.risk.threshold,
    reasons: input.risk.reasons,
    model: input.risk.model,
    decidedBy: input.decidedBy ?? 'MODEL_THRESHOLD',
  };
  const { rows } = await pool.query(
    `insert into security_alerts (id, user_id, account_number, rule, detail, customer_name, customer_phone)
     values ($1,$2,$3,$4,$5,(select full_name from users where id=$2),(select phone from users where id=$2)) returning *`,
    [id, input.userId, input.accountNumber, 'RISK_MODEL_HOLD', JSON.stringify(detail)],
  );
  return rows[0];
}
