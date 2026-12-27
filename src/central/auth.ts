import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * bcrypt with a per-hash salt. The prefix records the algorithm, so older
 * scrypt hashes keep verifying and can be upgraded on the next sign-in.
 */
export function hashPassword(password: string): string {
  return `bcrypt$${bcrypt.hashSync(password, 10)}`;
}

export function needsRehash(stored: string): boolean {
  return !stored.startsWith('bcrypt$');
}

export function verifyPassword(password: string, stored: string): boolean {
  if (stored.startsWith('bcrypt$')) {
    try {
      return bcrypt.compareSync(password, stored.slice('bcrypt$'.length));
    } catch {
      return false;
    }
  }
  const [algorithm, salt, hash] = stored.split('$');
  if (algorithm !== 'scrypt' || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/** Normalises Egyptian mobile numbers: +20 10 3213 7407 -> 01000000000 */
export function normalizePhone(raw: string): string {
  let value = raw.replace(/[^\d+]/g, '');
  if (value.startsWith('+20')) value = `0${value.slice(3)}`;
  else if (value.startsWith('0020')) value = `0${value.slice(4)}`;
  else if (value.startsWith('20') && value.length === 12) value = `0${value.slice(2)}`;
  return value;
}

export function isValidEgyptianMobile(phone: string): boolean {
  return /^01[0125]\d{8}$/.test(phone);
}

export function maskAccount(accountNumber: string): string {
  return `•••• ${accountNumber.slice(-4)}`;
}

export function formatPhone(phone: string): string {
  if (phone.length === 11) return `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`;
  return phone;
}
