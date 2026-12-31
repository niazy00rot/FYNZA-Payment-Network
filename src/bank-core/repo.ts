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

/** Signed amount of one ledger entry: debits negative, everything else positive. */
function signedAmount(direction: string, amountMinor: number): number {
  return direction === 'debit' ? -amountMinor : amountMinor;
}

function signedAmountSql(directionColumn: string, amountColumn: string): string {
  return `case when ${directionColumn} = 'debit' then -${amountColumn} else ${amountColumn} end`;
}

/** Anything with a query method: a pool, or a transaction client. */
type Queryable = Pick<Pool, 'query'>;

/**
 * The one place a balance is ever computed: the sum of an account's ledger
 * entries. There is no balance column anywhere — a balance is a fact derived
 * from movements, so it can never drift from the ledger.
 */
export async function getBalanceMinor(db: Queryable, accountNumber: string): Promise<number> {
  const res = await db.query<{ total: string | null }>(
    `select coalesce(sum(${signedAmountSql('direction', 'amount_minor')}), 0)::text as total
       from ledger where account_number = $1`,
    [accountNumber],
  );
  return Number(res.rows[0]?.total ?? 0);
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
  const res = await pool.query<Omit<AccountRow, 'balance_minor'>>('select account_number, holder_name, phone, currency, status from accounts where account_number = $1', [accountNumber]);
  if (!res.rowCount) return null;
  const balanceMinor = await getBalanceMinor(pool, accountNumber);
  return toAccountView({ ...res.rows[0], balance_minor: String(balanceMinor) });
}

export async function getAccountByPhone(pool: Pool, phone: string): Promise<AccountView | null> {
  const res = await pool.query<Omit<AccountRow, 'balance_minor'>>('select account_number, holder_name, phone, currency, status from accounts where phone = $1', [phone]);
  if (!res.rowCount) return null;
  const balanceMinor = await getBalanceMinor(pool, res.rows[0].account_number);
  return toAccountView({ ...res.rows[0], balance_minor: String(balanceMinor) });
}

export async function listAccounts(pool: Pool): Promise<AccountView[]> {
  const res = await pool.query<AccountRow>(
    `select a.account_number, a.holder_name, a.phone,
            coalesce(sum(${signedAmountSql('l.direction', 'l.amount_minor')}), 0)::text as balance_minor,
            a.currency, a.status
       from accounts a
       left join ledger l on l.account_number = a.account_number
      group by a.account_number, a.holder_name, a.phone, a.currency, a.status, a.created_at
      order by a.created_at asc`,
  );
  return res.rows.map(toAccountView);
}

export interface CreateAccountInput {
  accountNumber: string;
  holderName: string;
  phone: string;
  currency?: string;
}

export async function createAccount(pool: Pool, input: CreateAccountInput): Promise<{ account: AccountView; created: boolean }> {
  const res = await pool.query<Omit<AccountRow, 'balance_minor'>>(
    `insert into accounts (account_number, holder_name, phone, currency)
     values ($1, $2, $3, $4)
     on conflict (account_number) do nothing
     returning account_number, holder_name, phone, currency, status`,
    [input.accountNumber, input.holderName, input.phone, input.currency ?? 'EGP'],
  );
  if (res.rowCount) return { account: toAccountView({ ...res.rows[0], balance_minor: '0' }), created: true };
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
    const locked = await client.query<Omit<AccountRow, 'balance_minor'>>('select account_number, holder_name, phone, currency, status from accounts where account_number = $1 for update', [accountNumber]);
    if (!locked.rowCount) throw new BankError(404, 'ACCOUNT_NOT_FOUND', 'الحساب غير موجود');
    const account = locked.rows[0];

    if (account.status !== 'active') {
      throw new BankError(423, 'ACCOUNT_BLOCKED', 'الحساب موقوف');
    }

    // The balance is the ledger, read inside the same transaction: the row
    // lock above serialises concurrent movements on this account, so the
    // sum cannot change under us between the check and the insert.
    const balance = await getBalanceMinor(client, accountNumber);

    if (direction === 'debit_reversal') {
      const original = await client.query('select 1 from ledger where transfer_ref = $1 and direction = $2 and account_number = $3', [
        transferRef,
        'debit',
        accountNumber,
      ]);
      if (!original.rowCount) return { balanceMinor: balance, duplicate: true };
    }

    const signed = signedAmount(direction, amountMinor);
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
 * One day's books, read from the bank's own ledger only: opening balance,
 * what moved in and out during the day, and the closing balance. Every
 * balance here is a sum of ledger entries — the accounts table holds no
 * money. The central server recomputes the same day from the transfer
 * ledger and compares.
 */
export async function reconcileDay(pool: Pool, day: string): Promise<{
  day: string;
  openingMinor: number;
  debitsMinor: number;
  creditsMinor: number;
  closingMinor: number;
  movements: number;
  accounts: number;
  /** The day's movements split by transfer reference, so the centre can compare
   *  the same movements it recorded instead of two different populations. */
  byRef: { ref: string; debitsMinor: number; creditsMinor: number }[];
}> {
  const accounts = await pool.query<{ account_number: string }>(`select account_number from accounts`);
  const ledger = await pool.query<{ account_number: string; direction: string; amount_minor: string; transfer_ref: string; created_at: Date }>(
    `select account_number, direction, amount_minor, transfer_ref, created_at from ledger order by created_at asc`,
  );

  const opening = new Map<string, number>();
  const closing = new Map<string, number>();
  for (const row of accounts.rows) {
    opening.set(row.account_number, 0);
    closing.set(row.account_number, 0);
  }

  let debits = 0;
  let credits = 0;
  let movements = 0;
  const byRef = new Map<string, { debitsMinor: number; creditsMinor: number }>();

  for (const row of ledger.rows) {
    const signed = signedAmount(row.direction, Number(row.amount_minor));
    closing.set(row.account_number, (closing.get(row.account_number) ?? 0) + signed);
    const dayOfRow = new Date(row.created_at).toISOString().slice(0, 10);
    if (dayOfRow < day) {
      opening.set(row.account_number, (opening.get(row.account_number) ?? 0) + signed);
    } else if (dayOfRow === day) {
      movements += 1;
      if (signed >= 0) credits += signed;
      else debits += -signed;
      const bucket = byRef.get(row.transfer_ref) ?? { debitsMinor: 0, creditsMinor: 0 };
      if (signed >= 0) bucket.creditsMinor += signed;
      else bucket.debitsMinor += -signed;
      byRef.set(row.transfer_ref, bucket);
    }
  }

  let openingTotal = 0;
  let closingTotal = 0;
  for (const accountNumber of opening.keys()) {
    openingTotal += opening.get(accountNumber) ?? 0;
    closingTotal += closing.get(accountNumber) ?? 0;
  }

  return {
    day,
    openingMinor: openingTotal,
    debitsMinor: debits,
    creditsMinor: credits,
    closingMinor: closingTotal,
    movements,
    accounts: accounts.rowCount ?? 0,
    byRef: [...byRef.entries()].map(([ref, value]) => ({ ref, ...value })),
  };
}
