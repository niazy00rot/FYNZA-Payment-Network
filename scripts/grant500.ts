/**
 * One-off goodwill credit: 500 EGP to every customer account.
 *
 * Money never lands by writing a balance. Each grant is a real treasury debit
 * and a real credit at the customer's bank, plus the matching settled transfer
 * row, so the banks' ledgers and central's book still reconcile afterwards.
 * The reference FUND500-<account> makes a second run a no-op per account.
 *
 * Run inside the central container:
 *   node node_modules/tsx/dist/cli.mjs scripts/grant500.ts
 */
import {
  BANKS,
  BANK_IDS,
  TREASURY_ACCOUNT_NUMBER,
  TREASURY_BANK_ID,
  TREASURY_HOLDER_NAME,
  type BankId,
} from '../src/shared/config';
import { createPool } from '../src/shared/db';
import { newId } from '../src/shared/ids';
import { createLogger } from '../src/shared/logger';
import { NetworkClient } from '../src/central/bankClient';
import * as repo from '../src/central/repo';

const AMOUNT_MINOR = 500_00; // 500.00 EGP
const NOTE = 'FYNZA goodwill credit';
const OPERATOR_PHONES = ['01010943355']; // the operations account, held back on purpose

const logger = createLogger('grant500');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const pool = createPool(databaseUrl);
const bankUrls = Object.fromEntries(
  BANK_IDS.map((id) => [id, process.env[BANKS[id].urlEnv] ?? `http://127.0.0.1:${BANKS[id].port}`]),
) as Record<BankId, string>;
const network = new NetworkClient(bankUrls, process.env.IPN_URL ?? 'http://127.0.0.1:4100', process.env.INTERNAL_API_KEY ?? 'dev-internal-key');

const summary = {
  amountEgp: AMOUNT_MINOR / 100,
  candidates: 0,
  credited: 0,
  alreadyCredited: 0,
  heldBack: [] as { phone: string; name: string }[],
  failed: [] as { phone: string; error: string }[],
  samples: [] as { phone: string; name: string; before: number; after: number }[],
};

const { rows: users } = await pool.query<{
  id: string;
  phone: string;
  full_name: string;
  bank_id: BankId;
  account_number: string;
  role: string;
}>(
  `select id, phone, full_name, bank_id, account_number, role
     from users
    where deleted_at is null and account_number is not null and bank_id is not null
    order by phone`,
);
summary.candidates = users.length;

for (const user of users) {
  if (OPERATOR_PHONES.includes(user.phone)) {
    summary.heldBack.push({ phone: user.phone, name: user.full_name });
    continue;
  }
  const reference = `FUND500-${user.account_number}`;
  const existing = await pool.query('select 1 from transfers where reference = $1', [reference]);
  if (existing.rowCount) {
    summary.alreadyCredited += 1;
    continue;
  }
  try {
    const before = await network.account(user.bank_id, user.account_number);
    await network.debit(TREASURY_BANK_ID, {
      accountNumber: TREASURY_ACCOUNT_NUMBER,
      reference,
      amountMinor: AMOUNT_MINOR,
      counterpartyName: user.full_name,
      counterpartyBank: user.bank_id,
      note: NOTE,
    });
    try {
      await network.credit(user.bank_id, {
        accountNumber: user.account_number,
        reference,
        amountMinor: AMOUNT_MINOR,
        counterpartyName: TREASURY_HOLDER_NAME,
        counterpartyBank: TREASURY_BANK_ID,
        note: NOTE,
      });
    } catch (err) {
      await network
        .reverseDebit(TREASURY_BANK_ID, { accountNumber: TREASURY_ACCOUNT_NUMBER, reference, amountMinor: AMOUNT_MINOR })
        .catch((reverseErr) => logger.error('reversal failed too', { reference, error: String(reverseErr) }));
      throw err;
    }
    await repo.insertTransfer(pool, {
      id: newId('trf'),
      reference,
      userId: user.id,
      idempotencyKey: null,
      fromBank: TREASURY_BANK_ID,
      fromAccount: TREASURY_ACCOUNT_NUMBER,
      fromName: TREASURY_HOLDER_NAME,
      toBank: user.bank_id,
      toAccount: user.account_number,
      toName: user.full_name,
      toPhone: null,
      amountMinor: AMOUNT_MINOR,
      currency: 'EGP',
      note: NOTE,
      status: 'settled',
      settledAt: new Date(),
    });
    const after = await network.account(user.bank_id, user.account_number);
    summary.credited += 1;
    if (summary.samples.length < 5) {
      summary.samples.push({
        phone: user.phone,
        name: user.full_name,
        before: before.balanceMinor / 100,
        after: after.balanceMinor / 100,
      });
    }
  } catch (err) {
    summary.failed.push({ phone: user.phone, error: err instanceof Error ? err.message : String(err) });
  }
}

console.log(JSON.stringify(summary, null, 2));
await pool.end();
