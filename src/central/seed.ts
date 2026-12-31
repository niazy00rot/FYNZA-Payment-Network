import type { Pool } from '../shared/db';
import {
  BANKS,
  SEED_OPENING_MINOR,
  TREASURY_ACCOUNT_NUMBER,
  TREASURY_BANK_ID,
  TREASURY_FUNDING_MINOR,
  TREASURY_HOLDER_NAME,
  TREASURY_PHONE,
  type BankId,
} from '../shared/config';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { hashPassword, verifyPassword } from './auth';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';
import { grantFromTreasury } from './accounts';
import { activeKey, issueTransferKey } from './transferKey';

export const SEEDED_PASSWORD = 'Fynza#2026';

interface SeededCustomer {
  phone: string;
  fullName: string;
  bankId: BankId;
  accountNumber: string;
}

export const SEEDED_CUSTOMERS: SeededCustomer[] = [
  { phone: '01000000000', fullName: 'Abdallah Nasser', bankId: 'bank-a', accountNumber: '100000000001' },
  { phone: '01233445566', fullName: 'Ahmed Samir', bankId: 'bank-a', accountNumber: '100000000002' },
  { phone: '01144556677', fullName: 'Mariam Adel', bankId: 'bank-a', accountNumber: '100000000003' },
  { phone: '01122334455', fullName: 'Sara Mahmoud', bankId: 'bank-b', accountNumber: '200000000001' },
  { phone: '01555667788', fullName: 'Nour Hassan', bankId: 'bank-b', accountNumber: '200000000002' },
  { phone: '01099887766', fullName: 'Karim Fouad', bankId: 'bank-b', accountNumber: '200000000003' },
  { phone: '01033445566', fullName: 'Tarek Mahmoud', bankId: 'bank-c', accountNumber: '300000000001' },
  { phone: '01155667788', fullName: 'Salma Ibrahim', bankId: 'bank-c', accountNumber: '300000000002' },
  { phone: '01566778899', fullName: 'Mostafa Adel', bankId: 'bank-c', accountNumber: '300000000003' },
  { phone: '01044556677', fullName: 'Hana Youssef', bankId: 'bank-d', accountNumber: '400000000001' },
  { phone: '01255667788', fullName: 'Omar Sherif', bankId: 'bank-d', accountNumber: '400000000002' },
  { phone: '01177889900', fullName: 'Laila Ahmed', bankId: 'bank-d', accountNumber: '400000000003' },
  { phone: '01055667788', fullName: 'Ziad Hassan', bankId: 'bank-e', accountNumber: '500000000001' },
  { phone: '01577889900', fullName: 'Farida Ali', bankId: 'bank-e', accountNumber: '500000000002' },
  { phone: '01266778899', fullName: 'Khaled Mahmoud', bankId: 'bank-e', accountNumber: '500000000003' },
];

const SEEDED_BENEFICIARIES: { owner: string; phone: string }[] = [
  { owner: '01000000000', phone: '01122334455' },
  { owner: '01000000000', phone: '01099887766' },
  { owner: '01000000000', phone: '01233445566' },
];

/**
 * Seeded transfers between the demo accounts, in execution order. Every
 * account takes part in at least two of them, in both directions, including
 * cross-bank ones — so each History page shows real activity and the
 * balances differ from the 500 EGP opening grant.
 *
 * Deliberate limit: the accounts the acceptance tests transfer FROM
 * (Abdallah, Ahmed, Mariam, Nour, Karim) only ever send to the one
 * recipient their test uses — or to nobody at all. A seeded transfer to a
 * second distinct recipient would trip the fraud rule for the test's own
 * first transfer, because the rule counts the last 300 seconds.
 *
 * Post-seed balances (EGP): Abdallah 410, Ahmed 515, Mariam 615, Sara 475,
 * Nour 675, Karim 485, Tarek 440, Salma 440, Mostafa 450, Hana 525,
 * Omar Sherif 485, Laila 490, Ziad 525, Farida 535, Khaled 435.
 * Abdallah stays above the 250 EGP the demo script sends to Sara, and
 * Mariam never sends in the seeds, so the demo's fraud scene still works.
 */
const SEEDED_TRANSFERS: { from: string; to: string; amountMinor: number; note: string }[] = [
  { from: '01000000000', to: '01122334455', amountMinor: 15_000, note: 'تجربة تحويل بين بنكين' },
  { from: '01122334455', to: '01000000000', amountMinor: 6_000, note: 'رد جزء من التحويل' },
  { from: '01233445566', to: '01099887766', amountMinor: 4_000, note: 'تحويل شخصي' },
  { from: '01099887766', to: '01233445566', amountMinor: 5_500, note: 'سداد' },
  { from: '01122334455', to: '01555667788', amountMinor: 12_000, note: 'هدية' },
  { from: '01122334455', to: '01144556677', amountMinor: 7_500, note: 'هدية' },
  { from: '01033445566', to: '01122334455', amountMinor: 8_000, note: 'تحويل بين بنكين' },
  { from: '01155667788', to: '01055667788', amountMinor: 9_000, note: 'تحويل بين بنكين' },
  { from: '01055667788', to: '01044556677', amountMinor: 6_500, note: 'تحويل بين بنكين' },
  { from: '01044556677', to: '01177889900', amountMinor: 4_000, note: 'تحويل شخصي' },
  { from: '01177889900', to: '01566778899', amountMinor: 5_000, note: 'تحويل بين بنكين' },
  { from: '01566778899', to: '01577889900', amountMinor: 7_000, note: 'تحويل بين بنكين' },
  { from: '01577889900', to: '01266778899', amountMinor: 3_500, note: 'تحويل شخصي' },
  { from: '01266778899', to: '01255667788', amountMinor: 4_500, note: 'تحويل بين بنكين' },
  { from: '01255667788', to: '01033445566', amountMinor: 6_000, note: 'تحويل بين بنكين' },
  { from: '01033445566', to: '01144556677', amountMinor: 4_000, note: 'هدية' },
  { from: '01266778899', to: '01555667788', amountMinor: 5_500, note: 'تحويل شخصي' },
  { from: '01566778899', to: '01155667788', amountMinor: 3_000, note: 'تحويل بين بنكين' },
];

/**
 * The treasury is the only account whose money is issued, not earned: one
 * opening credit funds it, and every opening grant is a debit out of it.
 * It lives in bank-a, is not a user, is not in the IPN directory, and can
 * never receive a transfer from the app.
 */
async function ensureTreasury(pool: Pool, network: NetworkClient, logger: Logger): Promise<void> {
  await network.createAccount(TREASURY_BANK_ID, {
    accountNumber: TREASURY_ACCOUNT_NUMBER,
    holderName: TREASURY_HOLDER_NAME,
    phone: TREASURY_PHONE,
  });
  const reference = 'TREASURY-FUNDING';
  const existing = await pool.query('select 1 from transfers where reference = $1', [reference]);
  if (existing.rowCount) return;

  const admin = await repo.findUserByPhone(pool, ADMIN_PHONE);
  if (!admin) throw new Error('seed: the admin account must exist before the treasury is funded');
  await network.credit(TREASURY_BANK_ID, {
    accountNumber: TREASURY_ACCOUNT_NUMBER,
    reference,
    amountMinor: TREASURY_FUNDING_MINOR,
    counterpartyName: 'FYNZA System',
    note: 'Treasury funding',
  });
  // The funding is money entering the system, recorded like a cash deposit
  // so the reconciliation still balances: bank credits and central credits
  // both see the same amount on the same day.
  await repo.insertTransfer(pool, {
    id: newId('trf'),
    reference,
    userId: admin.id,
    idempotencyKey: null,
    fromBank: 'cash',
    fromAccount: 'SYSTEM',
    fromName: 'FYNZA System',
    toBank: TREASURY_BANK_ID,
    toAccount: TREASURY_ACCOUNT_NUMBER,
    toName: TREASURY_HOLDER_NAME,
    toPhone: null,
    amountMinor: TREASURY_FUNDING_MINOR,
    currency: 'EGP',
    note: 'Treasury funding',
    status: 'settled',
    settledAt: new Date(),
  });
  logger.info('treasury funded', { account: TREASURY_ACCOUNT_NUMBER, amountMinor: TREASURY_FUNDING_MINOR });
}

/**
 * Creates the seeded world: the treasury, customers in the five banks, their
 * accounts in the IPN directory, app users in the central server, opening
 * grants from the treasury, transfers between the accounts, and a few
 * beneficiaries. Idempotent: safe to run on every boot — every grant and
 * transfer is keyed by a stable reference and skipped when it already
 * exists.
 */
export async function seedCustomers(pool: Pool, network: NetworkClient, logger: Logger): Promise<void> {
  const passwordHash = hashPassword(SEEDED_PASSWORD);

  await ensureTreasury(pool, network, logger);

  const byPhone = new Map<string, { user: Awaited<ReturnType<typeof repo.findUserByPhone>>; bankId: BankId; accountNumber: string }>();
  for (const account of SEEDED_CUSTOMERS) {
    await network.createAccount(account.bankId, {
      accountNumber: account.accountNumber,
      holderName: account.fullName,
      phone: account.phone,
    });
    await network.registerDirectory({
      phone: account.phone,
      fullName: account.fullName,
      bankId: account.bankId,
      accountNumber: account.accountNumber,
    });
    const seeded = await repo.insertUser(pool, {
      id: newId('usr'),
      phone: account.phone,
      email: `${account.phone}@fynza.local`,
      fullName: account.fullName,
      passwordHash,
      bankId: account.bankId,
      accountNumber: account.accountNumber,
    });
    // Seeded customers are trusted out of the box so a first sign-in never stalls.
    await pool.query(`update users set email_verified = true, email_verified_at = now() where id = $1`, [seeded.user.id]);
    await grantFromTreasury(
      { pool, network, logger },
      {
        userId: seeded.user.id,
        bankId: account.bankId,
        accountNumber: account.accountNumber,
        fullName: account.fullName,
        amountMinor: SEED_OPENING_MINOR,
        note: 'Opening balance',
      },
    );
    // Seeded accounts get a transfer key too, once; a rotation is never undone.
    // A rendering problem here must never stop the seed from finishing.
    try {
      if (!(await activeKey(pool, seeded.user.id))) {
        await issueTransferKey({ pool, logger }, seeded.user);
      }
    } catch (err) {
      logger.warn('transfer key could not be issued for a seeded account', { phone: account.phone, error: String(err) });
    }
    byPhone.set(account.phone, { user: seeded.user, bankId: account.bankId, accountNumber: account.accountNumber });
  }

  for (let i = 0; i < SEEDED_TRANSFERS.length; i += 1) {
    const item = SEEDED_TRANSFERS[i];
    const reference = `SEED-${String(i + 1).padStart(2, '0')}`;
    const already = await pool.query('select 1 from transfers where reference = $1', [reference]);
    if (already.rowCount) continue;
    const sender = byPhone.get(item.from);
    const recipient = byPhone.get(item.to);
    if (!sender?.user || !recipient?.user) continue;
    const settlement = await network.sendTransfer({
      reference,
      from: { bankId: sender.bankId, accountNumber: sender.accountNumber, holderName: sender.user.full_name },
      to: { bankId: recipient.bankId, accountNumber: recipient.accountNumber },
      amountMinor: item.amountMinor,
      currency: 'EGP',
      note: item.note,
    });
    if (settlement.status !== 'settled') {
      logger.warn('seeded transfer did not settle', { reference, status: settlement.status });
      continue;
    }
    await repo.insertTransfer(pool, {
      id: newId('trf'),
      reference,
      userId: sender.user.id,
      idempotencyKey: null,
      fromBank: sender.bankId,
      fromAccount: sender.accountNumber,
      fromName: sender.user.full_name,
      toBank: recipient.bankId,
      toAccount: recipient.accountNumber,
      toName: recipient.user.full_name,
      toPhone: recipient.user.phone,
      amountMinor: item.amountMinor,
      currency: 'EGP',
      note: item.note,
      status: 'settled',
      settledAt: new Date(),
    });
  }

  for (const item of SEEDED_BENEFICIARIES) {
    const owner = await repo.findUserByPhone(pool, item.owner);
    const target = await repo.findUserByPhone(pool, item.phone);
    if (!owner || !target) continue;
    await repo.upsertBeneficiary(pool, {
      id: newId('ben'),
      userId: owner.id,
      name: target.full_name,
      phone: target.phone,
      bankId: target.bank_id,
      accountNumber: target.account_number,
    });
  }

  const banks = Object.values(BANKS).map((bank) => bank.name).join(' و');
  // The demo customers come with months of history, so their accounts are dated
  // like it: a rule that treats "an account younger than a week" as a risk does
  // not fire on a customer who has been here since the summer.
  try {
    await pool.query(
      `update users set created_at = now() - interval '120 days'
        where phone = any($1) and created_at > now() - interval '1 day'`,
      [SEEDED_CUSTOMERS.map((customer) => customer.phone)],
    );
  } catch (err) {
    logger.warn('could not backdate the demo accounts', { error: err instanceof Error ? err.message : String(err) });
  }

  logger.info('customer records ready', { accounts: SEEDED_CUSTOMERS.length, banks });
}


export const ADMIN_PHONE = process.env.ADMIN_PHONE ?? '01000000001';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin#2026';

/** The operator account: same users table as customers, role = admin, no bank account. */
export async function seedAdmin(pool: Pool, logger: Logger): Promise<void> {
  const existing = await repo.findUserByPhone(pool, ADMIN_PHONE);
  if (existing) {
    if (existing.full_name !== 'FYNZA Operations') {
      await pool.query(`update users set full_name = 'FYNZA Operations' where id = $1`, [existing.id]);
    }
    if (existing.role !== 'admin') {
      await pool.query(`update users set role = 'admin', email_verified = true where id = $1`, [existing.id]);
      logger.info('promoted existing account to admin');
    }
    // The operator password lives in the database: it is set from the console
    // (Security -> Password) and a restart must not put the old one back. The
    // environment value seeds the account when it is first created, and
    // ADMIN_PASSWORD_ROTATE=1 still forces the password back to the env value.
    if (process.env.ADMIN_PASSWORD_ROTATE === '1' && !verifyPassword(ADMIN_PASSWORD, existing.password_hash)) {
      await pool.query(`update users set password_hash = $2 where id = $1`, [existing.id, hashPassword(ADMIN_PASSWORD)]);
      logger.info('rotated the admin password from the environment');
    }
  } else {
    await repo.insertUser(pool, {
      id: newId('usr'),
      phone: ADMIN_PHONE,
      fullName: 'FYNZA Operations',
      passwordHash: hashPassword(ADMIN_PASSWORD),
      bankId: null,
      accountNumber: null,
      role: 'admin',
    });
    logger.info(`seeded admin account ${ADMIN_PHONE}`);
  }

  // The ADMIN_PHONE account is always an administrator. Any other operator is
  // left exactly as it is: a demo console may have two people who can sign in,
  // and a boot must not quietly take access away from one of them.
}
