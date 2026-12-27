import { randomInt } from 'node:crypto';
import { BANKS, isBankId, type BankId } from '../shared/config';
import type { Pool } from '../shared/db';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { audit } from './audit';
import { hashPassword, isValidEgyptianMobile, normalizePhone } from './auth';
import type { NetworkClient } from './bankClient';
import * as repo from './repo';
import type { UserRow } from './repo';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface CreateCustomerInput {
  phone: string;
  email?: string;
  fullName: string;
  password: string;
  bankId?: string;
  role?: 'user' | 'admin';
  openingBalanceMinor?: number;
  actor?: { id?: string | null; phone?: string | null; role: string };
}

export interface CreateCustomerDeps {
  pool: Pool;
  network: NetworkClient;
  logger: Logger;
}

/**
 * The bank is the customer's choice at sign-up, never inferred from the phone
 * number: any valid number can open an account at either bank.
 */

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function accountNumberFor(bankId: BankId): string {
  const prefix = bankId === 'bank-a' ? '1' : '2';
  return prefix + String(randomInt(0, 100_000_000_000)).padStart(11, '0');
}

/**
 * Creates a real customer: an account inside the chosen bank, a directory
 * entry on the IPN so other banks can resolve the phone, and a row in the
 * central users table. The password is stored as a one-way hash.
 */
export async function createCustomer(deps: CreateCustomerDeps, input: CreateCustomerInput): Promise<UserRow> {
  const { pool, network, logger } = deps;
  const phone = normalizePhone(input.phone);
  const fullName = input.fullName.trim();

  const email = String(input.email ?? '').trim().toLowerCase();
  const operator = input.role === 'admin';
  if (!isValidEgyptianMobile(phone)) throw new ApiError(400, 'INVALID_PHONE', 'Enter a valid Egyptian mobile number, for example 01012345678.');
  if (!operator && !isValidEmail(email)) throw new ApiError(400, 'INVALID_EMAIL', 'Enter a valid email address.');
  if (fullName.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Enter the account holder name.');
  if (input.password.length < 8) throw new ApiError(400, 'WEAK_PASSWORD', 'The password must be at least 8 characters.');

  const existing = await repo.findUserByPhone(pool, phone);
  if (existing) throw new ApiError(409, 'PHONE_TAKEN', 'This phone number is already registered.');
  if (email) {
    const emailOwner = await repo.findUserByEmail(pool, email);
    if (emailOwner) throw new ApiError(409, 'EMAIL_TAKEN', 'This email address is already registered.');
  }

  const role = input.role === 'admin' ? 'admin' : 'user';
  if (!isBankId(String(input.bankId ?? ''))) {
    throw new ApiError(400, 'BANK_REQUIRED', 'Choose the bank for this account.');
  }
  const bankId: BankId = input.bankId as BankId;
  const passwordHash = hashPassword(input.password);

  // Administrators are operators, not customers: they get no bank account.
  if (role === 'admin') {
    const user = await repo.insertUser(pool, {
      id: newId('usr'),
      phone,
      email: email || null,
      fullName,
      passwordHash,
      bankId: null,
      accountNumber: null,
      role,
    });
    await audit(pool, logger, {
      action: input.actor?.role === 'admin' ? 'ADMIN_USER_CREATED' : 'AUTH_REGISTER',
      actorUserId: input.actor?.id ?? null,
      actorPhone: input.actor?.phone ?? null,
      actorRole: input.actor?.role ?? 'system',
      subject: phone,
      detail: { role, bankId: null },
    });
    return user.user;
  }

  const openingBalanceMinor = input.openingBalanceMinor ?? 0;
  let accountNumber = accountNumberFor(bankId);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await network.createAccount(bankId, {
        accountNumber,
        holderName: fullName,
        phone,
        balanceMinor: openingBalanceMinor,
      });
      break;
    } catch (err) {
      if (attempt === 3) throw err;
      accountNumber = accountNumberFor(bankId);
    }
  }
  await network.registerDirectory({ phone, fullName, bankId, accountNumber });

  const created = await repo.insertUser(pool, {
    id: newId('usr'),
    phone,
    email: email || null,
    fullName,
    passwordHash,
    bankId,
    accountNumber,
    role,
  });
  // An account created by an operator is vouched for by that operator.
  if (input.actor?.role === 'admin') await repo.markEmailVerified(pool, created.user.id);

  await audit(pool, logger, {
    action: input.actor?.role === 'admin' ? 'ADMIN_USER_CREATED' : 'AUTH_REGISTER',
    actorUserId: input.actor?.id ?? null,
    actorPhone: input.actor?.phone ?? null,
    actorRole: input.actor?.role ?? 'system',
    subject: phone,
    detail: { role, bankId, bankName: BANKS[bankId].name, accountNumber, openingBalanceMinor },
  });

  return created.user;
}
