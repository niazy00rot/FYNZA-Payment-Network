import type { Pool } from '../shared/db';
import { withTransaction } from '../shared/db';

export class BankError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BankError';
  }
}

export interface AccountRow {
  account_number: string;
  holder_name: string;
  phone: string;
  balance_minor: string;
  currency: string;
  status: string;
}

export interface AccountView {
  accountNumber: string;
  holderName: string;
  phone: string;
  balanceMinor: number;
  currency: string;
  status: string;
}

export function toAccountView(row: AccountRow): AccountView {
  return {
    accountNumber: row.account_number,
    holderName: row.holder_name,
    phone: row.phone,
    balanceMinor: Number(row.balance_minor),
    currency: row.currency,
    status: row.status,
  };
}

export async function getAccount(pool: Pool, accountNumber: string): Promise<AccountView | null> {
  const res = await pool.query<AccountRow>('select * from accounts where account_number = $1', [accountNumber]);
  return res.rowCount ? toAccountView(res.rows[0]) : null;
}

export async function getAccountByPhone(pool: Pool, phone: string): Promise<AccountView | null> {
  const res = await pool.query<AccountRow>('select * from accounts where phone = $1', [phone]);
  return res.rowCount ? toAccountView(res.rows[0]) : null;
}

export async function listAccounts(pool: Pool): Promise<AccountView[]> {
  const res = await pool.query<AccountRow>('select * from accounts order by created_at asc');
  return res.rows.map(toAccountView);
}

export interface CreateAccountInput {
  accountNumber: string;
  holderName: string;
  phone: string;
  balanceMinor: number;
  currency?: string;
}

export async function createAccount(pool: Pool, input: CreateAccountInput): Promise<{ account: AccountView; created: boolean }> {
  const res = await pool.query<AccountRow>(
    `insert into accounts (account_number, holder_name, phone, balance_minor, currency)
     values ($1, $2, $3, $4, $5)
     on conflict (account_number) do nothing
     returning *`,
    [input.accountNumber, input.holderName, input.phone, input.balanceMinor, input.currency ?? 'EGP'],
  );
  if (res.rowCount) return { account: toAccountView(res.rows[0]), created: true };
  const existing = await getAccount(pool, input.accountNumber);
  if (!existing) throw new BankError(409, 'PHONE_ALREADY_USED', 'هذا الرقم مسجل بالفعل في حساب آخر داخل البنك');
  return { account: existing, created: false };
}

export type EntryDirection = 'debit' | 'credit' | 'debit_reversal';

export interface ApplyEntryInput {
  accountNumber: string;
  transferRef: string;
  direction: EntryDirection;
  amountMinor: number;
  counterpartyName?: string;
  counterpartyBank?: string;
  note?: string;
}

export interface ApplyEntryResult {
  balanceMinor: number;
  duplicate: boolean;
}

/**
 * Applies one movement to an account inside a single database transaction.
 * The ledger's unique constraint makes the call idempotent: replaying the same
 * (reference, direction, account) never moves money twice.
 */
export async function applyEntry(pool: Pool, input: ApplyEntryInput): Promise<ApplyEntryResult> {
  const { accountNumber, transferRef, direction, amountMinor } = input;
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new BankError(400, 'INVALID_AMOUNT', 'المبلغ غير صالح');
  }

  return withTransaction(pool, async (client) => {
    const locked = await client.query<AccountRow>('select * from accounts where account_number = $1 for update', [accountNumber]);
    if (!locked.rowCount) throw new BankError(404, 'ACCOUNT_NOT_FOUND', 'الحساب غير موجود');
    const account = locked.rows[0];

    if (account.status !== 'active') {
      throw new BankError(423, 'ACCOUNT_BLOCKED', 'الحساب موقوف');
    }

    if (direction === 'debit_reversal') {
      const original = await client.query('select 1 from ledger where transfer_ref = $1 and direction = $2 and account_number = $3', [
        transferRef,
        'debit',
        accountNumber,
      ]);
      if (!original.rowCount) return { balanceMinor: Number(account.balance_minor), duplicate: true };
    }

    const signed = direction === 'debit' ? -amountMinor : amountMinor;
    const balance = Number(account.balance_minor);
    if (direction === 'debit' && balance < amountMinor) {
      throw new BankError(409, 'INSUFFICIENT_FUNDS', 'الرصيد غير كافٍ');
    }
    const nextBalance = balance + signed;

    const entry = await client.query(
      `insert into ledger (account_number, transfer_ref, direction, amount_minor, balance_after_minor, counterparty_name, counterparty_bank, note)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (transfer_ref, direction, account_number) do nothing
       returning id`,
      [accountNumber, transferRef, direction, amountMinor, nextBalance, input.counterpartyName ?? null, input.counterpartyBank ?? null, input.note ?? null],
    );

    if (!entry.rowCount) {
      return { balanceMinor: balance, duplicate: true };
    }

    await client.query('update accounts set balance_minor = $1 where account_number = $2', [nextBalance, accountNumber]);
    return { balanceMinor: nextBalance, duplicate: false };
  });
}

export interface LedgerEntry {
  id: number;
  transferRef: string;
  direction: EntryDirection;
  amountMinor: number;
  balanceAfterMinor: number;
  counterpartyName: string | null;
  counterpartyBank: string | null;
  note: string | null;
  createdAt: string;
}

export async function listLedger(pool: Pool, accountNumber: string, limit = 50): Promise<LedgerEntry[]> {
  const res = await pool.query(
    `select id, transfer_ref, direction, amount_minor, balance_after_minor, counterparty_name, counterparty_bank, note, created_at
     from ledger where account_number = $1 order by created_at desc, id desc limit $2`,
    [accountNumber, limit],
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    transferRef: r.transfer_ref,
    direction: r.direction,
    amountMinor: Number(r.amount_minor),
    balanceAfterMinor: Number(r.balance_after_minor),
    counterpartyName: r.counterparty_name,
    counterpartyBank: r.counterparty_bank,
    note: r.note,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/**
 * One day's books, read from the bank's own ledger: opening balance, what moved in
 * and out during the day, and the closing balance the accounts carry now. The
 * central server recomputes the same day from the transfer ledger and compares.
 */
export async function reconcileDay(pool: Pool, day: string): Promise<{
  day: string;
  openingMinor: number;
  debitsMinor: number;
  creditsMinor: number;
  closingMinor: number;
  movements: number;
  accounts: number;
}> {
  const accounts = await pool.query<{ account_number: string; balance_minor: string }>(`select account_number, balance_minor from accounts`);
  const ledger = await pool.query<{ account_number: string; direction: string; amount_minor: string; balance_after_minor: string; created_at: Date }>(
    `select account_number, direction, amount_minor, balance_after_minor, created_at from ledger order by created_at asc`,
  );

  const current = new Map<string, number>();
  for (const row of accounts.rows) current.set(row.account_number, Number(row.balance_minor));

  const allDelta = new Map<string, number>();
  const lastBefore = new Map<string, number>();
  let debits = 0;
  let credits = 0;
  let movements = 0;

  for (const row of ledger.rows) {
    const amount = Number(row.amount_minor);
    const signed = row.direction === 'credit' || row.direction === 'credit_reversal' ? amount : -amount;
    const dayOfRow = new Date(row.created_at).toISOString().slice(0, 10);
    allDelta.set(row.account_number, (allDelta.get(row.account_number) ?? 0) + signed);
    if (dayOfRow < day) lastBefore.set(row.account_number, Number(row.balance_after_minor));
    if (dayOfRow === day) {
      movements += 1;
      if (signed >= 0) credits += signed;
      else debits += -signed;
    }
  }

  let openingTotal = 0;
  let closingTotal = 0;
  for (const [accountNumber, balance] of current) {
    const opening = lastBefore.has(accountNumber)
      ? lastBefore.get(accountNumber)!
      : balance - (allDelta.get(accountNumber) ?? 0);
    openingTotal += opening;
    closingTotal += balance;
  }

  return {
    day,
    openingMinor: openingTotal,
    debitsMinor: debits,
    creditsMinor: credits,
    closingMinor: closingTotal,
    movements,
    accounts: accounts.rowCount ?? 0,
  };
}
