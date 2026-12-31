/**
 * The balance PIN and the locked savings wallet.
 *
 * The PIN is a credential: only its hash is stored, wrong attempts are counted
 * and capped, and a locked PIN can only be replaced through an emailed code.
 *
 * Savings money is never written into a column. A deposit is a real debit of the
 * spendable account and a credit of a savings account at the same bank, plus the
 * matching settled transfer row, so the banks' ledgers and central's book still
 * reconcile. A withdrawal is the same movement in reverse, and only after the
 * lock date.
 */
import type { Pool } from 'pg';
import { BANKS, type BankId } from '../shared/config';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { hashPassword, verifyPassword } from './auth';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';

export const PIN_MAX_ATTEMPTS = 5;
export const REVEAL_SECONDS = 30;
export const LOCK_MONTHS = [1, 3, 6, 12] as const;

export function pinLooksValid(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

export function addMonths(from: Date, months: number): Date {
  const date = new Date(from.getTime());
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + months);
  // 31 January + 1 month must land on the last day of February, not March.
  if (date.getUTCDate() < day) date.setUTCDate(0);
  return date;
}

export async function pinState(pool: Pool, userId: string) {
  const { rows } = await pool.query<{ pin_hash: string | null; pin_attempts: number; pin_locked_until: Date | null }>(
    `select pin_hash, pin_attempts, pin_locked_until from users where id = $1`,
    [userId],
  );
  const row = rows[0];
  return {
    set: Boolean(row?.pin_hash),
    attempts: Number(row?.pin_attempts ?? 0),
    lockedUntil: row?.pin_locked_until ? new Date(row.pin_locked_until).toISOString() : null,
    attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - Number(row?.pin_attempts ?? 0)),
  };
}

export async function setPin(pool: Pool, userId: string, pin: string) {
  await pool.query(
    `update users set pin_hash = $2, pin_set_at = now(), pin_attempts = 0, pin_locked_until = null where id = $1`,
    [userId, hashPassword(pin)],
  );
}

export type PinCheck =
  | { ok: true }
  | { ok: false; code: 'PIN_NOT_SET' | 'PIN_LOCKED' | 'PIN_WRONG'; attemptsLeft?: number };

export async function checkPin(pool: Pool, userId: string, pin: string): Promise<PinCheck> {
  const { rows } = await pool.query<{ pin_hash: string | null; pin_attempts: number; pin_locked_until: Date | null }>(
    `select pin_hash, pin_attempts, pin_locked_until from users where id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row?.pin_hash) return { ok: false, code: 'PIN_NOT_SET' };
  if (row.pin_locked_until && new Date(row.pin_locked_until).getTime() > Date.now()) {
    return { ok: false, code: 'PIN_LOCKED', lockedUntil: new Date(row.pin_locked_until) };
  }
  if (verifyPassword(pin, row.pin_hash)) {
    await pool.query(
      `update users set pin_attempts = 0, pin_locked_until = null, pin_verified_at = now() where id = $1`,
      [userId],
    );
    return { ok: true };
  }
  const attempts = Number(row.pin_attempts ?? 0) + 1;
  const locked = attempts >= PIN_MAX_ATTEMPTS;
  await pool.query(
    `update users set pin_attempts = $2, pin_locked_until = case when $3 then now() + interval '1 hour' else pin_locked_until end where id = $1`,
    [userId, attempts, locked],
  );
  if (locked) return { ok: false, code: 'PIN_LOCKED', lockedUntil: new Date(Date.now() + 60 * 60 * 1000) };
  return { ok: false, code: 'PIN_WRONG', attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - attempts) };
}

async function savingsAccountFor(
  deps: { pool: Pool; network: NetworkClient; logger: Logger },
  user: { id: string; phone: string; full_name: string; bank_id: BankId; account_number: string },
): Promise<string> {
  const existing = await deps.pool.query<{ savings_account_number: string | null }>(
    `select savings_account_number from users where id = $1`,
    [user.id],
  );
  const known = existing.rows[0]?.savings_account_number;
  if (known) return known;
  const prefix = { 'bank-a': '1', 'bank-b': '2', 'bank-c': '3', 'bank-d': '4', 'bank-e': '5' }[user.bank_id];
  let created: string | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const candidate = `${prefix}9${String(Math.floor(Math.random() * 1e9)).padStart(10, '0')}`;
    try {
      await deps.network.createAccount(user.bank_id, {
        accountNumber: candidate,
        holderName: `${user.full_name} (savings)`,
        // The bank keeps one account per phone, so the savings account carries a
        // derived phone that nobody can resolve or pay into by accident.
        phone: `sav-${user.phone}`,
      });
      created = candidate;
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }
  await deps.pool.query(`update users set savings_account_number = $2 where id = $1`, [user.id, created]);
  return created as string;
}

export async function depositToSavings(
  deps: { pool: Pool; network: NetworkClient; logger: Logger },
  user: { id: string; phone: string; full_name: string; bank_id: BankId; account_number: string },
  input: { amountMinor: number; lockMonths: number },
): Promise<{ vaultId: string; reference: string; lockedUntil: Date; balanceMinor: number }> {
  if (!(LOCK_MONTHS as readonly number[]).includes(input.lockMonths)) {
    throw Object.assign(new Error('Lock period must be 1, 3, 6 or 12 months.'), { code: 'LOCK_PERIOD_INVALID', status: 400 });
  }
  const account = await deps.network.account(user.bank_id, user.account_number);
  if (account.balanceMinor < input.amountMinor) {
    throw Object.assign(new Error('Not enough spendable balance to move that amount into savings.'), { code: 'INSUFFICIENT_FUNDS', status: 409 });
  }
  const savingsAccount = await savingsAccountFor(deps, user);
  const vaultId = newId('sav');
  const reference = `SAV-${vaultId.slice(-10).toUpperCase()}`;
  const lockedUntil = addMonths(new Date(), input.lockMonths);
  const note = `Locked savings for ${input.lockMonths} month${input.lockMonths === 1 ? '' : 's'}`;

  await deps.network.debit(user.bank_id, {
    accountNumber: user.account_number,
    reference,
    amountMinor: input.amountMinor,
    counterpartyName: 'FYNZA savings',
    counterpartyBank: user.bank_id,
    note,
  });
  try {
    await deps.network.credit(user.bank_id, {
      accountNumber: savingsAccount,
      reference,
      amountMinor: input.amountMinor,
      counterpartyName: user.full_name,
      counterpartyBank: user.bank_id,
      note,
    });
  } catch (err) {
    await deps.network
      .reverseDebit(user.bank_id, { accountNumber: user.account_number, reference, amountMinor: input.amountMinor })
      .catch((reverseErr) => deps.logger.error('savings reversal failed too', { reference, error: String(reverseErr) }));
    throw err;
  }

  await deps.pool.query(
    `insert into savings_vaults (id, user_id, account_number, savings_account_number, principal_minor, lock_months, locked_until, reference)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [vaultId, user.id, user.account_number, savingsAccount, input.amountMinor, input.lockMonths, lockedUntil, reference],
  );
  await repo.insertTransfer(deps.pool, {
    id: newId('trf'),
    reference,
    userId: user.id,
    idempotencyKey: null,
    fromBank: user.bank_id,
    fromAccount: user.account_number,
    fromName: user.full_name,
    toBank: user.bank_id,
    toAccount: savingsAccount,
    toName: 'FYNZA savings',
    toPhone: null,
    amountMinor: input.amountMinor,
    currency: 'EGP',
    note,
    status: 'settled',
    settledAt: new Date(),
  });

  const after = await deps.network.account(user.bank_id, user.account_number);
  return { vaultId, reference, lockedUntil, balanceMinor: after.balanceMinor };
}

export async function releaseSavings(
  deps: { pool: Pool; network: NetworkClient; logger: Logger },
  user: { id: string; phone: string; full_name: string; bank_id: BankId; account_number: string },
  vaultId: string,
): Promise<{ reference: string; balanceMinor: number }> {
  const { rows } = await deps.pool.query<{
    id: string; principal_minor: string; locked_until: Date; status: string; savings_account_number: string;
  }>(
    `select id, principal_minor, locked_until, status, savings_account_number from savings_vaults where id = $1 and user_id = $2`,
    [vaultId, user.id],
  );
  const vault = rows[0];
  if (!vault) throw Object.assign(new Error('No such savings vault.'), { code: 'VAULT_NOT_FOUND', status: 404 });
  if (vault.status !== 'locked') throw Object.assign(new Error('That savings pot has already been released.'), { code: 'VAULT_RELEASED', status: 409 });
  if (new Date(vault.locked_until).getTime() > Date.now()) {
    throw Object.assign(new Error('This savings pot is still locked.'), { code: 'VAULT_LOCKED', status: 423 });
  }
  const amountMinor = Number(vault.principal_minor);
  const reference = `SAVREL-${vault.id.slice(-8).toUpperCase()}`;
  await deps.network.debit(user.bank_id, {
    accountNumber: vault.savings_account_number,
    reference,
    amountMinor,
    counterpartyName: user.full_name,
    counterpartyBank: user.bank_id,
    note: 'Savings released',
  });
  try {
    await deps.network.credit(user.bank_id, {
      accountNumber: user.account_number,
      reference,
      amountMinor,
      counterpartyName: 'FYNZA savings',
      counterpartyBank: user.bank_id,
      note: 'Savings released',
    });
  } catch (err) {
    await deps.network
      .reverseDebit(user.bank_id, { accountNumber: vault.savings_account_number, reference, amountMinor })
      .catch((reverseErr) => deps.logger.error('savings release reversal failed too', { reference, error: String(reverseErr) }));
    throw err;
  }
  await deps.pool.query(`update savings_vaults set status = 'released', released_at = now() where id = $1`, [vault.id]);
  await repo.insertTransfer(deps.pool, {
    id: newId('trf'),
    reference,
    userId: user.id,
    idempotencyKey: null,
    fromBank: user.bank_id,
    fromAccount: vault.savings_account_number,
    fromName: 'FYNZA savings',
    toBank: user.bank_id,
    toAccount: user.account_number,
    toName: user.full_name,
    toPhone: null,
    amountMinor,
    currency: 'EGP',
    note: 'Savings released',
    status: 'settled',
    settledAt: new Date(),
  });
  const after = await deps.network.account(user.bank_id, user.account_number);
  return { reference, balanceMinor: after.balanceMinor };
}

export async function listSavings(pool: Pool, userId: string) {
  const { rows } = await pool.query(
    `select id, principal_minor, lock_months, locked_until, status, created_at, released_at
       from savings_vaults where user_id = $1 order by created_at desc`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id as string,
    principalMinor: Number(row.principal_minor),
    lockMonths: Number(row.lock_months),
    lockedUntil: new Date(row.locked_until).toISOString(),
    status: row.status as string,
    createdAt: new Date(row.created_at).toISOString(),
    releasedAt: row.released_at ? new Date(row.released_at).toISOString() : null,
    locked: row.status === 'locked' && new Date(row.locked_until).getTime() > Date.now(),
  }));
}

export function bankName(bankId: string): string {
  return BANKS[bankId as BankId]?.name ?? bankId;
}
