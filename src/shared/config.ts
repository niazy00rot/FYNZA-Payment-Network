export type BankId = 'bank-a' | 'bank-b' | 'bank-c' | 'bank-d' | 'bank-e';

export interface BankMeta {
  id: BankId;
  name: string;
  shortName: string;
  accent: string;
  port: number;
  urlEnv: 'BANK_A_URL' | 'BANK_B_URL' | 'BANK_C_URL' | 'BANK_D_URL' | 'BANK_E_URL';
}

export const BANKS: Record<BankId, BankMeta> = {
  'bank-a': { id: 'bank-a', name: 'Nile Bank', shortName: 'Nile', accent: '#0E7490', port: 4201, urlEnv: 'BANK_A_URL' },
  'bank-b': { id: 'bank-b', name: 'Horizon Bank', shortName: 'Horizon', accent: '#6D28D9', port: 4202, urlEnv: 'BANK_B_URL' },
  'bank-c': { id: 'bank-c', name: 'Delta Bank', shortName: 'Delta', accent: '#047857', port: 4203, urlEnv: 'BANK_C_URL' },
  'bank-d': { id: 'bank-d', name: 'Pyramid Bank', shortName: 'Pyramid', accent: '#B45309', port: 4204, urlEnv: 'BANK_D_URL' },
  'bank-e': { id: 'bank-e', name: 'Sahara Bank', shortName: 'Sahara', accent: '#BE185D', port: 4205, urlEnv: 'BANK_E_URL' },
};

export const BANK_IDS: BankId[] = ['bank-a', 'bank-b', 'bank-c', 'bank-d', 'bank-e'];

export const CURRENCY = 'EGP';

export const TRANSFER_LIMITS = {
  minMinor: 100,
  maxMinor: 5_000_000,
};

export const FRAUD_WINDOW_SECONDS = Number(process.env.FRAUD_WINDOW_SECONDS ?? 300);
export const FRAUD_MAX_DISTINCT_RECIPIENTS = 1;

/**
 * Money that the system itself issues. Every new account is funded from the
 * FYNZA treasury account (bank-a, account 900000000001) as a real pair of
 * ledger entries — debit the treasury, credit the new account — so a balance
 * is always the sum of an account's ledger, never a stored number.
 * Single source of truth: flip an amount here and every grant follows.
 */
export const SIGNUP_BONUS_MINOR = 100_000; // 1,000 EGP, the welcome bonus for a self-registered account
export const SEED_OPENING_MINOR = 50_000; // 500 EGP, the opening grant for each seeded demo account
export const TREASURY_FUNDING_MINOR = 10_000_000_000; // 100,000,000 EGP, issued once to the treasury
export const TREASURY_BANK_ID: BankId = 'bank-a';
export const TREASURY_ACCOUNT_NUMBER = '900000000001';
export const TREASURY_PHONE = '01000000009';
export const TREASURY_HOLDER_NAME = 'FYNZA Treasury';

export const DEMO_MODE = process.env.DEMO_MODE !== 'false';

export const NETWORK_NAME = 'FYNZA IPN';

export function isBankId(value: string): value is BankId {
  return (BANK_IDS as string[]).includes(value);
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
export const SEEDED_PHONES = [
  '01000000000',
  '01233445566',
  '01144556677',
  '01122334455',
  '01555667788',
  '01099887766',
  '01033445566',
  '01155667788',
  '01566778899',
  '01044556677',
  '01255667788',
  '01177889900',
  '01055667788',
  '01577889900',
  '01266778899',
  '01000000001',
];

/** Daily transfer allowance per account, in minor units (piastres). */
export const DAILY_LIMIT_MINOR = Number(process.env.DAILY_LIMIT_MINOR ?? 2_000_000); // 20,000 EGP
export const SEEDED_DAILY_LIMIT_MINOR = Number(process.env.SEEDED_DAILY_LIMIT_MINOR ?? 10_000_000); // 100,000 EGP
export const CONFIRM_NEW_RECIPIENT = process.env.CONFIRM_NEW_RECIPIENT !== 'false';
