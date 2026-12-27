import type { Pool } from '../shared/db';
import { BANKS, type BankId } from '../shared/config';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { hashPassword, verifyPassword } from './auth';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';

export const SEEDED_PASSWORD = 'Fynza#2026';

interface SeededCustomer {
  phone: string;
  fullName: string;
  bankId: BankId;
  accountNumber: string;
  balanceMinor: number;
}

export const SEEDED_CUSTOMERS: SeededCustomer[] = [
  { phone: '01032137407', fullName: 'Abdallah Nasser', bankId: 'bank-a', accountNumber: '100000000001', balanceMinor: 1_245_075 },
  { phone: '01233445566', fullName: 'Ahmed Samir', bankId: 'bank-a', accountNumber: '100000000002', balanceMinor: 320_000 },
  { phone: '01144556677', fullName: 'Mariam Adel', bankId: 'bank-a', accountNumber: '100000000003', balanceMinor: 890_000 },
  { phone: '01122334455', fullName: 'Sara Mahmoud', bankId: 'bank-b', accountNumber: '200000000001', balanceMinor: 678_050 },
  { phone: '01555667788', fullName: 'Nour Hassan', bankId: 'bank-b', accountNumber: '200000000002', balanceMinor: 415_025 },
  { phone: '01099887766', fullName: 'Karim Fouad', bankId: 'bank-b', accountNumber: '200000000003', balanceMinor: 2_130_000 },
  { phone: '01277889900', fullName: 'Hadir Mostafa', bankId: 'bank-b', accountNumber: '200000000004', balanceMinor: 125_000 },
];

const SEEDED_BENEFICIARIES: { owner: string; phone: string }[] = [
  { owner: '01032137407', phone: '01122334455' },
  { owner: '01032137407', phone: '01099887766' },
  { owner: '01032137407', phone: '01233445566' },
];

/**
 * Creates the seeded world: customers in both banks, their accounts in the IPN
 * directory, app users in the central server, and a few beneficiaries.
 * Idempotent: safe to run on every boot.
 */
export async function seedCustomers(pool: Pool, network: NetworkClient, logger: Logger): Promise<void> {
  const passwordHash = hashPassword(SEEDED_PASSWORD);

  for (const account of SEEDED_CUSTOMERS) {
    await network.createAccount(account.bankId, {
      accountNumber: account.accountNumber,
      holderName: account.fullName,
      phone: account.phone,
      balanceMinor: account.balanceMinor,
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
    // Rotating ADMIN_PASSWORD in the environment rotates the operator password.
    if (!verifyPassword(ADMIN_PASSWORD, existing.password_hash)) {
      await pool.query(`update users set password_hash = $2 where id = $1`, [existing.id, hashPassword(ADMIN_PASSWORD)]);
      logger.info('rotated the admin password from the environment');
    }
    return;
  }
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
