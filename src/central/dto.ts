import { bankName } from '../shared/config';
import type { AlertRow, TransferRow, UserRow } from './repo';

export interface UserDto {
  id: string;
  fullName: string;
  phone: string;
  bankId: string;
  bankName: string;
  accountNumber: string;
  maskedAccount: string;
  role: string;
  status: string;
  email: string | null;
  emailVerified: boolean;
  verificationState: 'verified' | 'unverified';
  verifiedAt: string | null;
}

export function userDto(user: UserRow): UserDto {
  return {
    id: user.id,
    fullName: user.full_name,
    phone: user.phone,
    bankId: user.bank_id ?? '',
    bankName: user.bank_id ? bankName(user.bank_id) : 'FYNZA Operations',
    accountNumber: user.account_number ?? '',
    maskedAccount: user.account_number ? `•••• ${user.account_number.slice(-4)}` : '',
    role: user.role ?? 'user',
    status: user.status ?? 'active',
    email: user.email ?? null,
    emailVerified: Boolean(user.email_verified),
    verificationState: (user.verification_state ?? 'verified') as 'verified' | 'unverified',
    verifiedAt: user.verified_at ? new Date(user.verified_at).toISOString() : null,
  };
}

export function transferDto(row: TransferRow, viewerAccount: string) {
  const outgoing = row.from_account === viewerAccount;
  return {
    id: row.id,
    reference: row.reference,
    direction: outgoing ? ('out' as const) : ('in' as const),
    status: row.status,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    note: row.note,
    counterparty: {
      name: outgoing ? row.to_name : row.from_name || 'حساب خارجي',
      phone: outgoing ? row.to_phone : null,
      bankId: outgoing ? row.to_bank : row.from_bank,
      bankName: bankName(outgoing ? row.to_bank : row.from_bank),
    },
    createdAt: new Date(row.created_at).toISOString(),
    settledAt: row.settled_at ? new Date(row.settled_at).toISOString() : null,
    latencyMs: row.latency_ms,
    failureCode: row.failure_code,
    failureReason: row.failure_reason,
    settlementId: row.ipn_settlement_id,
  };
}

export type TransferDto = ReturnType<typeof transferDto>;

export function alertDto(row: AlertRow) {
  return {
    id: row.id,
    accountNumber: row.account_number,
    rule: row.rule,
    distinctRecipients: row.distinct_recipients,
    windowSeconds: row.window_seconds,
    status: row.status,
    transferId: row.transfer_id,
    detail: row.detail,
    createdAt: new Date(row.created_at).toISOString(),
    releasedAt: row.released_at ? new Date(row.released_at).toISOString() : null,
  };
}

export type AlertDto = ReturnType<typeof alertDto>;
