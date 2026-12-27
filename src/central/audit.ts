import type { Pool } from '../shared/db';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';

export type AuditAction =
  | 'AUTH_LOGIN'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOGOUT'
  | 'AUTH_REGISTER'
  | 'TRANSFER_CREATED'
  | 'TRANSFER_SETTLED'
  | 'TRANSFER_REFUSED'
  | 'AUTH_LOGIN_BLOCKED'
  | 'AUTH_ACCOUNT_LOCKED'
  | 'SESSION_ENDED'
  | 'TRANSFER_CONFIRMATION_SENT'
  | 'TRANSFER_CONFIRMATION_FAILED'
  | 'LIMIT_CHANGED'
  | 'RECONCILIATION_RUN'
  | 'FRAUD_ALERT'
  | 'DEPOSIT_MADE'
  | 'WITHDRAWAL_REQUESTED'
  | 'WITHDRAWAL_MADE'
  | 'WITHDRAWAL_APPROVED'
  | 'WITHDRAWAL_REJECTED'
  | 'ADMIN_USER_CREATED'
  | 'ADMIN_USER_DELETED'
  | 'ADMIN_USER_STATUS'
  | 'ADMIN_ACCESS_DENIED'
  | 'OTP_REQUESTED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGED'
  | 'IDENTITY_DUPLICATE_LOCKED'
  | 'OTP_VERIFIED'
  | 'OTP_FAILED'
  | 'STATEMENT_EXPORTED'
  | 'IDENTITY_CHECKED'
  | 'CARD_LINKED'
  | 'CARD_CHANGE_BLOCKED'
  | 'ADMIN_REVIEW_RELEASED';

export interface AuditInput {
  actorUserId?: string | null;
  actorPhone?: string | null;
  actorRole?: string;
  action: AuditAction;
  subject?: string | null;
  outcome?: 'ok' | 'denied' | 'error';
  detail?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Writes one row to the persisted audit trail.
 * Never throws: an audit failure must not take a payment down with it.
 */
export async function audit(pool: Pool, logger: Logger, input: AuditInput): Promise<void> {
  try {
    await pool.query(
      `insert into audit_log (id, actor_user_id, actor_phone, actor_role, action, subject, outcome, detail, ip)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        newId('aud'),
        input.actorUserId ?? null,
        input.actorPhone ?? null,
        input.actorRole ?? 'system',
        input.action,
        input.subject ?? null,
        input.outcome ?? 'ok',
        JSON.stringify(input.detail ?? {}),
        input.ip ?? null,
      ],
    );
  } catch (err) {
    logger.warn(`audit write failed for ${input.action}: ${(err as Error).message}`);
  }
}
