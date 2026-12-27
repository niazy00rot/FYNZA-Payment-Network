import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';
import { DAILY_LIMIT_MINOR, SEEDED_DAILY_LIMIT_MINOR, SEEDED_PHONES, BANKS, type BankId } from '../shared/config';
import type { NetworkClient } from './bankClient';
import type { UserRow } from './repo';
import { codeHash, OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS } from './otp';

interface Transport {
  isConfigured(): boolean;
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}

export const OTP_PURPOSES = { transfer: 'transfer_confirm', limit: 'limit_change', reset: 'reset_password' } as const;

export function effectiveLimitMinor(user: { phone: string; transfer_limit_minor?: number | string | null }): number {
  if (user.transfer_limit_minor != null) return Number(user.transfer_limit_minor);
  return SEEDED_PHONES.includes(user.phone) ? SEEDED_DAILY_LIMIT_MINOR : DAILY_LIMIT_MINOR;
}

export async function sentTodayMinor(pool: Pool, accountNumber: string): Promise<number> {
  const { rows } = await pool.query<{ total: string | null }>(
    `select coalesce(sum(amount_minor), 0)::text as total
       from transfers
      where from_account = $1 and status = 'settled' and created_at::date = current_date`,
    [accountNumber],
  );
  return Number(rows[0]?.total ?? 0);
}

export async function limitSnapshot(pool: Pool, user: UserRow) {
  const limitMinor = effectiveLimitMinor(user);
  const sentMinor = await sentTodayMinor(pool, user.account_number);
  const reset = new Date();
  reset.setHours(24, 0, 0, 0);
  return {
    limitMinor,
    sentMinor,
    remainingMinor: Math.max(0, limitMinor - sentMinor),
    resetsAt: reset.toISOString(),
    defaultLimitMinor: DAILY_LIMIT_MINOR,
    seededLimitMinor: SEEDED_DAILY_LIMIT_MINOR,
    isCustom: user.transfer_limit_minor != null,
  };
}

export async function issueCode(
  deps: { pool: Pool; logger: Logger; transport: Transport },
  user: UserRow,
  purpose: string,
): Promise<{ ok: true; expiresInSeconds: number; sentTo: string } | { ok: false; status: number; code: string; message: string }> {
  const { pool, logger, transport } = deps;
  if (!user.email) return { ok: false, status: 409, code: 'EMAIL_REQUIRED', message: 'Add an email address to this account before confirming by code.' };
  if (!transport.isConfigured()) return { ok: false, status: 503, code: 'SMTP_NOT_CONFIGURED', message: 'Email delivery is not configured, so no code could be sent.' };
  const recent = await pool.query<{ count: string }>(
    `select count(*)::text as count from otp_codes where phone = $1 and purpose = $2 and created_at > now() - interval '15 minutes'`,
    [user.phone, purpose],
  );
  if (Number(recent.rows[0]?.count ?? 0) >= 5) {
    return { ok: false, status: 429, code: 'OTP_RATE_LIMITED', message: 'Too many codes requested. Try again in a few minutes.' };
  }
  const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
  await pool.query(`insert into otp_codes (id, phone, purpose, code_hash, expires_at, user_id) values ($1,$2,$3,$4,$5,$6)`, [
    `otp_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`,
    user.phone,
    purpose,
    codeHash(user.phone, code),
    expiresAt,
    user.id,
  ]);
  const label =
    purpose === OTP_PURPOSES.limit
      ? 'change your daily transfer limit'
      : purpose === OTP_PURPOSES.reset
        ? 'reset your password'
        : 'confirm a new recipient';
  await transport.send({
    to: user.email,
    subject: `Your FYNZA code to ${label}`,
    text: `Your FYNZA code is ${code}. It expires in ${Math.round(OTP_TTL_SECONDS / 60)} minutes and can be used once.`,
  });
  logger.info(`confirmation code handed to the mail transport for ${user.phone.slice(0, 4)}***`);
  return { ok: true, expiresInSeconds: OTP_TTL_SECONDS, sentTo: user.email.replace(/^(.).*(@.*)$/, '$1***$2') };
}

export async function verifyCode(
  deps: { pool: Pool },
  user: UserRow,
  purpose: string,
  code: string,
): Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }> {
  const { pool } = deps;
  const found = await pool.query<{ id: string; code_hash: string; attempts: number; expired: boolean }>(
    `select id, code_hash, attempts, (expires_at < now()) as expired
       from otp_codes
      where phone = $1 and purpose = $2 and consumed_at is null
      order by created_at desc limit 1`,
    [user.phone, purpose],
  );
  const row = found.rows[0];
  if (!row) return { ok: false, status: 400, code: 'OTP_NOT_FOUND', message: 'No active code. Request a new one.' };
  if (row.expired) return { ok: false, status: 400, code: 'OTP_EXPIRED', message: 'That code has expired. Request a new one.' };
  if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, status: 429, code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many attempts on this code. Request a new one.' };
  if (row.code_hash !== codeHash(user.phone, code)) {
    await pool.query(`update otp_codes set attempts = attempts + 1 where id = $1`, [row.id]);
    return { ok: false, status: 400, code: 'OTP_INVALID', message: 'That code is not correct.' };
  }
  await pool.query(`update otp_codes set consumed_at = now() where id = $1`, [row.id]);
  return { ok: true };
}

export async function hasPaidRecipient(pool: Pool, accountNumber: string, toAccount: string): Promise<boolean> {
  const { rows } = await pool.query<{ count: string }>(
    `select count(*)::text as count from transfers where from_account = $1 and to_account = $2 and status = 'settled' limit 1`,
    [accountNumber, toAccount],
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

export interface BankBook {
  bankId: string;
  bankName: string;
  openingMinor: number;
  debitsMinor: number;
  creditsMinor: number;
  closingMinor: number;
  ledgerDebitsMinor: number;
  ledgerCreditsMinor: number;
  varianceDebitsMinor: number;
  varianceCreditsMinor: number;
  accounts: number;
  balances: boolean;
}

export async function buildReconciliation(pool: Pool, network: NetworkClient, day: string) {
  const banks: BankBook[] = [];
  for (const bankId of Object.keys(BANKS) as BankId[]) {
    const book = await network.bankReconciliation(bankId, day);
    const ledger = await pool.query<{ debits: string | null; credits: string | null }>(
      `select
         coalesce(sum(case when from_bank = $1 then amount_minor end), 0)::text as debits,
         coalesce(sum(case when to_bank = $1 then amount_minor end), 0)::text as credits
        from transfers
       where status = 'settled' and created_at::date = $2::date`,
      [bankId, day],
    );
    const ledgerDebits = Number(ledger.rows[0]?.debits ?? 0);
    const ledgerCredits = Number(ledger.rows[0]?.credits ?? 0);
    banks.push({
      bankId,
      bankName: BANKS[bankId].name,
      openingMinor: book.openingMinor,
      debitsMinor: book.debitsMinor,
      creditsMinor: book.creditsMinor,
      closingMinor: book.closingMinor,
      ledgerDebitsMinor: ledgerDebits,
      ledgerCreditsMinor: ledgerCredits,
      varianceDebitsMinor: book.debitsMinor - ledgerDebits,
      varianceCreditsMinor: book.creditsMinor - ledgerCredits,
      accounts: book.accounts,
      balances:
        book.debitsMinor - ledgerDebits === 0 &&
        book.creditsMinor - ledgerCredits === 0 &&
        book.openingMinor + book.creditsMinor - book.debitsMinor === book.closingMinor,
    });
  }
  const total = (pick: (b: BankBook) => number) => banks.reduce((sum, b) => sum + pick(b), 0);
  const totalOpening = total((b) => b.openingMinor);
  const totalClosing = total((b) => b.closingMinor);
  const totalDebits = total((b) => b.debitsMinor);
  const totalCredits = total((b) => b.creditsMinor);
  return {
    day,
    generatedAt: new Date().toISOString(),
    banks,
    system: {
      openingMinor: totalOpening,
      debitsMinor: totalDebits,
      creditsMinor: totalCredits,
      closingMinor: totalClosing,
      moneyCreatedMinor: totalCredits - totalDebits,
      unchanged: totalClosing === totalOpening && totalCredits === totalDebits,
    },
    balances: banks.every((b) => b.balances) && totalClosing === totalOpening && totalCredits === totalDebits,
  };
}

/* ------------------------------------------------------------------ devices */

/** A readable device label from the User-Agent, enough to recognise a session. */
export function describeDevice(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent;
  const browser =
    /Edg\//.test(ua) ? 'Edge' :
    /OPR\//.test(ua) ? 'Opera' :
    /Chrome\//.test(ua) && !/Chromium/.test(ua) ? 'Chrome' :
    /Firefox\//.test(ua) ? 'Firefox' :
    /Safari\//.test(ua) && /Version\//.test(ua) ? 'Safari' :
    /curl\//i.test(ua) ? 'Command line' : 'Browser';
  const platform =
    /iPhone/.test(ua) ? 'iPhone' :
    /iPad/.test(ua) ? 'iPad' :
    /Android/.test(ua) ? 'Android' :
    /Macintosh|Mac OS X/.test(ua) ? 'macOS' :
    /Windows/.test(ua) ? 'Windows' :
    /Linux/.test(ua) ? 'Linux' : 'Unknown platform';
  return `${browser} on ${platform}`;
}

/** Where a session came from, as far as the source address can tell us. */
export function describeAddress(ip: string | null | undefined): string {
  if (!ip) return 'Unknown location';
  const value = ip.replace(/^::ffff:/, '');
  if (value === '::1' || value === '127.0.0.1') return 'This machine (loopback)';
  if (/^10\./.test(value) || /^192\.168\./.test(value) || /^172\.(1[6-9]|2\d|3[01])\./.test(value)) return 'Private network';
  return `Public address ${value}`;
}
