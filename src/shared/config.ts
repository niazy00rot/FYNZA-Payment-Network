export type BankId = 'bank-a' | 'bank-b';

export interface BankMeta {
  id: BankId;
  name: string;
  shortName: string;
  accent: string;
  urlEnv: 'BANK_A_URL' | 'BANK_B_URL';
}

export const BANKS: Record<BankId, BankMeta> = {
  'bank-a': { id: 'bank-a', name: 'Nile Bank', shortName: 'Nile', accent: '#0E7490', urlEnv: 'BANK_A_URL' },
  'bank-b': { id: 'bank-b', name: 'Horizon Bank', shortName: 'Horizon', accent: '#6D28D9', urlEnv: 'BANK_B_URL' },
};

export const BANK_IDS: BankId[] = ['bank-a', 'bank-b'];

export const CURRENCY = 'EGP';

export const TRANSFER_LIMITS = {
  minMinor: 100,
  maxMinor: 5_000_000,
};

export const FRAUD_WINDOW_SECONDS = Number(process.env.FRAUD_WINDOW_SECONDS ?? 300);
export const FRAUD_MAX_DISTINCT_RECIPIENTS = 1;

export const DEMO_MODE = process.env.DEMO_MODE !== 'false';

export const NETWORK_NAME = 'FYNZA IPN';

export function isBankId(value: string): value is BankId {
  return value === 'bank-a' || value === 'bank-b';
}

export function bankName(id: string): string {
  return isBankId(id) ? BANKS[id].name : id;
}

/**
 * Login lockout. Five wrong passwords for the same account inside five minutes
 * lock that account for fifteen minutes. All three numbers are configurable, and
 * the seeded customer accounts are exempt so a working session can never lock itself out.
 */
export const LOGIN_MAX_ATTEMPTS = Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5);
export const LOGIN_WINDOW_SECONDS = Number(process.env.LOGIN_WINDOW_SECONDS ?? 300);
export const LOGIN_LOCK_SECONDS = Number(process.env.LOGIN_LOCK_SECONDS ?? 900);
export const LOGIN_MAX_ATTEMPTS_PER_SOURCE = Number(process.env.LOGIN_MAX_ATTEMPTS_PER_SOURCE ?? 30);
export const LOGIN_DEMO_EXEMPT = process.env.LOGIN_DEMO_EXEMPT !== 'false';
export const SEEDED_PHONES = ['01000000000', '01233445566', '01144556677', '01122334455', '01555667788', '01099887766', '01277889900', '01000000001'];

/** Daily transfer allowance per account, in minor units (piastres). */
export const DAILY_LIMIT_MINOR = Number(process.env.DAILY_LIMIT_MINOR ?? 2_000_000); // 20,000 EGP
export const SEEDED_DAILY_LIMIT_MINOR = Number(process.env.SEEDED_DAILY_LIMIT_MINOR ?? 10_000_000); // 100,000 EGP
export const CONFIRM_NEW_RECIPIENT = process.env.CONFIRM_NEW_RECIPIENT !== 'false';
