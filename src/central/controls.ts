import { buildCodeEmail } from './mailer';
import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';
import { DAILY_LIMIT_MINOR, SEEDED_DAILY_LIMIT_MINOR, SEEDED_PHONES, BANKS, type BankId } from '../shared/config';
import type { NetworkClient } from './bankClient';
import type { UserRow } from './repo';
import { codeHash, OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS } from './otp';

interface Transport {
  isConfigured(): boolean;
  send(message: { to: string; subject: string; text: string; html?: string; attachments?: { filename: string; content: Buffer; cid?: string }[] }): Promise<void>;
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
  // Test data only. Accounts flagged is_test_data have the code they were issued
  // captured here, so a QA pass can finish the flow without a real mailbox.
  const { rows: flagRows } = await pool.query(`select is_test_data from users where id = $1`, [user.id]);
  if (flagRows[0]?.is_test_data) {
    await pool.query(
      `insert into qa_code_capture (id, user_id, phone, purpose, code) values ($1,$2,$3,$4,$5)`,
      [`qa_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`, user.id, user.phone, purpose, code],
    );
  }
  const label =
    purpose === OTP_PURPOSES.limit
      ? 'change your daily transfer limit'
      : purpose === OTP_PURPOSES.reset
        ? 'reset your password'
        : 'confirm a new recipient';
  // Same shell, same font, same layout as the sign-up code: only the words change.
  const designed = buildCodeEmail({
    code,
    minutes: Math.round(OTP_TTL_SECONDS / 60),
    purpose: purpose === OTP_PURPOSES.limit ? 'limit_change' : purpose === OTP_PURPOSES.reset ? 'reset_password' : 'new_recipient',
  });
  await transport.send({
    to: user.email,
    subject: `Your FYNZA code to ${label}`,
    text: `Your FYNZA code is ${code}. It expires in ${Math.round(OTP_TTL_SECONDS / 60)} minutes and can be used once.`,
    html: designed.html,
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
  networkMovements: number;
  otherMovements: number;
  otherMinor: number;
  missingRefs: number;
  unexplainedRefs: number;
}

/**
 * The two books only answer the same question when they are asked about the
 * same money. A bank ledger holds the day's funding and opening balances next
 * to the payment network's traffic, while the transfer book holds transfers
 * only, so comparing their totals measured the seed money and reported it as a
 * gap. This compares movements against movements: every transfer the centre
 * settled for the day is looked up in the bank's own ledger by reference, and
 * only those rows are compared. The rest of the ledger - funding, top-ups,
 * demo traffic - is reported separately and never counted as a gap. A transfer
 * that settled in the centre but never reached the bank, or reached it for a
 * different amount, still turns the page red.
 */
export async function buildReconciliation(pool: Pool, network: NetworkClient, day: string) {
  const book = await pool.query<{ reference: string; from_bank: string; to_bank: string; amount_minor: string }>(
    `select reference, from_bank, to_bank, amount_minor
       from transfers
      where status = 'settled' and (created_at at time zone 'UTC')::date = $1::date`,
    [day],
  );

  // families that are not the payment network's own book-keeping
  const isFunding = (ref: string) => /^(SEED-|TOPUP-|FUND-|TREASURY-|SIM)/.test(ref);

  const banks: BankBook[] = [];
  for (const bankId of Object.keys(BANKS) as BankId[]) {
    const ledger: any = await network.bankReconciliation(bankId, day);
    const rows: { ref: string; debitsMinor: number; creditsMinor: number }[] = Array.isArray(ledger?.byRef) ? ledger.byRef : [];
    const expected = book.rows.filter((row) => row.from_bank === bankId || row.to_bank === bankId);
    const expectedRefs = new Set(expected.map((row) => row.reference));
    const seen = new Set(rows.filter((row) => expectedRefs.has(row.ref)).map((row) => row.ref));

    const networkRows = rows.filter((row) => expectedRefs.has(row.ref));
    const bankDebits = networkRows.reduce((sum, row) => sum + Number(row.debitsMinor ?? 0), 0);
    const bankCredits = networkRows.reduce((sum, row) => sum + Number(row.creditsMinor ?? 0), 0);

    const bookDebits = expected.filter((row) => row.from_bank === bankId).reduce((sum, row) => sum + Number(row.amount_minor), 0);
    const bookCredits = expected.filter((row) => row.to_bank === bankId).reduce((sum, row) => sum + Number(row.amount_minor), 0);

    const otherRows = rows.filter((row) => !expectedRefs.has(row.ref) && isFunding(row.ref));
    const unexplained = rows.filter((row) => !expectedRefs.has(row.ref) && !isFunding(row.ref));
    const missing = [...expectedRefs].filter((ref) => !seen.has(ref));

    banks.push({
      bankId,
      bankName: BANKS[bankId].name,
      openingMinor: Number(ledger?.openingMinor ?? 0),
      debitsMinor: bankDebits,
      creditsMinor: bankCredits,
      closingMinor: Number(ledger?.closingMinor ?? 0),
      ledgerDebitsMinor: bookDebits,
      ledgerCreditsMinor: bookCredits,
      varianceDebitsMinor: bookDebits - bankDebits,
      varianceCreditsMinor: bookCredits - bankCredits,
      accounts: Number(ledger?.accounts ?? 0),
      balances: bookDebits - bankDebits === 0 && bookCredits - bankCredits === 0 && missing.length === 0 && unexplained.length === 0,
      networkMovements: networkRows.length,
      otherMovements: otherRows.length,
      otherMinor: otherRows.reduce((sum, row) => sum + Number(row.creditsMinor ?? 0) - Number(row.debitsMinor ?? 0), 0),
      missingRefs: missing.length,
      unexplainedRefs: unexplained.length,
    });
  }

  // Cash is the one thing that legitimately changes the amount of money in the
  // system: a deposit arrives from outside, a withdrawal leaves it.
  const cash = await pool.query<{ deposits: string; deposit_minor: string; withdrawals: string; withdrawal_minor: string }>(
    `select count(*) filter (where from_bank = 'cash')::text as deposits,
            coalesce(sum(case when from_bank = 'cash' then amount_minor end), 0)::text as deposit_minor,
            count(*) filter (where to_bank = 'cash')::text as withdrawals,
            coalesce(sum(case when to_bank = 'cash' then amount_minor end), 0)::text as withdrawal_minor
       from transfers
      where status = 'settled' and (created_at at time zone 'UTC')::date = $1::date`,
    [day],
  );
  const cashInMinor = Number(cash.rows[0]?.deposit_minor ?? 0);
  const cashOutMinor = Number(cash.rows[0]?.withdrawal_minor ?? 0);
  const cashDeposits = Number(cash.rows[0]?.deposits ?? 0);
  const cashWithdrawals = Number(cash.rows[0]?.withdrawals ?? 0);

  const total = (pick: (b: BankBook) => number) => banks.reduce((sum, b) => sum + pick(b), 0);
  const totalDebits = total((b) => b.debitsMinor);
  const totalCredits = total((b) => b.creditsMinor);
  return {
    day,
    generatedAt: new Date().toISOString(),
    basis: 'payment network movements, matched by transfer reference',
    banks,
    system: {
      openingMinor: total((b) => b.openingMinor),
      debitsMinor: totalDebits,
      creditsMinor: totalCredits,
      closingMinor: total((b) => b.closingMinor),
      moneyCreatedMinor: totalCredits - totalDebits,
      cashInMinor,
      cashOutMinor,
      cashDeposits,
      cashWithdrawals,
      cashNetMinor: cashInMinor - cashOutMinor,
      // the change in total money must be exactly the cash that crossed the counter
      cashExplainsGap: totalCredits - totalDebits === cashInMinor - cashOutMinor,
      // money that crossed the counter is explained cash, not money created
      unchanged: totalCredits - totalDebits === cashInMinor - cashOutMinor,
      otherLedgerMinor: total((b) => b.otherMinor),
      otherLedgerMovements: total((b) => b.otherMovements),
    },
    balances:
      banks.every((b) => b.balances) &&
      totalCredits - totalDebits === cashInMinor - cashOutMinor,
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
  return `Network address ${value}, as FYNZA saw it`;
}
