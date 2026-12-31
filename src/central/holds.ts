/**
 * A held transfer: one row in the operator queue, with the rule that decided it
 * and the reasons a person can read. No model, no score: the rules decide.
 */
import type { Pool } from 'pg';
import { newId } from '../shared/ids';

export interface HoldInput {
  userId: string;
  accountNumber: string;
  transferId: string;
  amountMinor: number;
  toAccount: string;
  rule: string;
  reasons: string[];
  transferIds?: string[];
  /** What the rule counted, as numbers, so the case can be stated in Arabic
   *  from the same values the rule used instead of translating its sentence. */
  facts?: Record<string, number | string>;
  simulated?: boolean;
  /** The other rules this transfer matched, recorded with the case. */
  alsoMatched?: { rule: string; severity: string; reason: string }[];
  kind?: 'RULE_HOLD' | 'REVIEW_ONLY';
  severity?: string;
}

export async function recordHold(pool: Pool, input: HoldInput) {
  const id = newId('sal');
  const detail = {
    kind: input.kind ?? 'RULE_HOLD',
    severity: input.severity ?? 'high',
    rule: input.rule,
    transferId: input.transferId,
    amountMinor: input.amountMinor,
    toAccount: input.toAccount,
    reasons: input.reasons,
    ...(input.facts ? { facts: input.facts } : {}),
    ...(input.alsoMatched?.length ? { alsoMatched: input.alsoMatched } : {}),
    ...(input.transferIds?.length ? { transferIds: input.transferIds } : {}),
    simulated: input.simulated === true,
  };
  const { rows } = await pool.query(
    `insert into security_alerts (id, user_id, account_number, rule, detail, customer_name, customer_phone)
     values ($1,$2,$3,$4,$5,(select full_name from users where id=$2),(select phone from users where id=$2)) returning *`,
    [id, input.userId, input.accountNumber, input.rule, JSON.stringify(detail)],
  );
  return rows[0];
}
