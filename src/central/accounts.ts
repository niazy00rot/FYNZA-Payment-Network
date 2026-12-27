import { randomInt } from 'node:crypto';
import {
  BANKS,
  isBankId,
  SEED_OPENING_MINOR,
  SIGNUP_BONUS_MINOR,
  TREASURY_ACCOUNT_NUMBER,
  TREASURY_BANK_ID,
  TREASURY_HOLDER_NAME,
  type BankId,
} from '../shared/config';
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
  /** Self-registration only: the welcome bonus is a treasury grant, never a stored number. */
  grantSignupBonus?: boolean;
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

/** Account numbers start with the bank's digit: 1 Nile, 2 Horizon, 3 Delta, 4 Pyramid, 5 Sahara. */
const ACCOUNT_PREFIX: Record<BankId, string> = { 'bank-a': '1', 'bank-b': '2', 'bank-c': '3', 'bank-d': '4', 'bank-e': '5' };

function accountNumberFor(bankId: BankId): string {
  const prefix = ACCOUNT_PREFIX[bankId];
  return prefix + String(randomInt(0, 100_000_000_000)).padStart(11, '0');
}

/**
 * Moves money out of the FYNZA treasury into a customer's account as a real
 * pair of ledger entries (debit the treasury, credit the customer), and
 * records the same movement as a settled transfer so it shows in History.
 * This is the only way money enters an account: nobody writes a balance.
 * The reference is unique per account, so a retried grant is a no-op at the
 * bank (the ledger's unique constraint) and is skipped here by the reference
 * check. If the credit fails after the debit, the debit is reversed.
 */
export async function grantFromTreasury(
  deps: CreateCustomerDeps,
  input: { userId: string; bankId: BankId; accountNumber: string; fullName: string; amountMinor: number; note: string },
): Promise<{ grantedMinor: number; reference: string }> {
  const { pool, network, logger } = deps;
  const reference = `FUND-${input.accountNumber}`;
  const existing = await pool.query('select 1 from transfers where reference = $1', [reference]);
  if (existing.rowCount) return { grantedMinor: 0, reference };

  await network.debit(TREASURY_BANK_ID, {
    accountNumber: TREASURY_ACCOUNT_NUMBER,
    reference,
    amountMinor: input.amountMinor,
    counterpartyName: input.fullName,
    counterpartyBank: input.bankId,
    note: input.note,
  });
  try {
    await network.credit(input.bankId, {
      accountNumber: input.accountNumber,
      reference,
      amountMinor: input.amountMinor,
      counterpartyName: TREASURY_HOLDER_NAME,
      counterpartyBank: TREASURY_BANK_ID,
      note: input.note,
    });
  } catch (err) {
    try {
      await network.reverseDebit(TREASURY_BANK_ID, { accountNumber: TREASURY_ACCOUNT_NUMBER, reference, amountMinor: input.amountMinor });
    } catch (reverseErr) {
      logger.error('CRITICAL: treasury grant credit failed and the reversal failed too', {
        reference,
        error: String(reverseErr),
      });
    }
    throw err;
  }

  await repo.insertTransfer(pool, {
    id: newId('trf'),
    reference,
    userId: input.userId,
    idempotencyKey: null,
    fromBank: TREASURY_BANK_ID,
    fromAccount: TREASURY_ACCOUNT_NUMBER,
    fromName: TREASURY_HOLDER_NAME,
    toBank: input.bankId,
    toAccount: input.accountNumber,
    toName: input.fullName,
    toPhone: null,
    amountMinor: input.amountMinor,
    currency: 'EGP',
    note: input.note,
    status: 'settled',
    settledAt: new Date(),
  });
  return { grantedMinor: input.amountMinor, reference };
}

/**
 * Creates a real customer: an account inside the chosen bank, a directory
 * entry on the IPN so other banks can resolve the phone, and a row in the
 * central users table. The password is stored as a one-way hash.
 * A new account starts at zero; its opening money arrives only as a treasury
 * grant (a real transaction), never as a number written into a column.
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
  if (role === 'admin' && (await repo.countAdmins(pool)) >= 1) {
    throw new ApiError(409, 'ADMIN_ALREADY_EXISTS', 'There is already an administrator account. The system has exactly one.');
  }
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
  const bonusMinor = input.grantSignupBonus ? SIGNUP_BONUS_MINOR : 0;
  const grantMinor = openingBalanceMinor + bonusMinor;
  if (!isBankId(String(input.bankId ?? ''))) {
    throw new ApiError(400, 'BANK_REQUIRED', 'Choose the bank for this account.');
  }
  const bankId: BankId = input.bankId as BankId;
  let accountNumber = accountNumberFor(bankId);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await network.createAccount(bankId, {
        accountNumber,
        holderName: fullName,
        phone,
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

  let grantedMinor = 0;
  if (grantMinor > 0) {
    const granted = await grantFromTreasury(deps, {
      userId: created.user.id,
      bankId,
      accountNumber,
      fullName,
      amountMinor: grantMinor,
      note: bonusMinor > 0 && openingBalanceMinor === 0 ? 'Welcome bonus' : 'Opening balance',
    });
    grantedMinor = granted.grantedMinor;
  }

  await audit(pool, logger, {
    action: input.actor?.role === 'admin' ? 'ADMIN_USER_CREATED' : 'AUTH_REGISTER',
    actorUserId: input.actor?.id ?? null,
    actorPhone: input.actor?.phone ?? null,
    actorRole: input.actor?.role ?? 'system',
    subject: phone,
    detail: { role, bankId, bankName: BANKS[bankId].name, accountNumber, openingBalanceMinor, grantedMinor },
  });

  return created.user;
}
