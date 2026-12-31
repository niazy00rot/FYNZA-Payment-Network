import { createHash, randomBytes, randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import type { Pool } from '../shared/db';
import type { Logger } from '../shared/logger';

/**
 * The transfer key: one image per account, carrying the account's identity in a
 * QR code and a secret token. It replaces the code that used to be emailed for
 * a transfer. The image is never stored: only the SHA-256 of its token, so a
 * leaked database cannot be turned back into a working key, and the image itself
 * lives only on the customer's device.
 */

export interface KeyPayload {
  v: 1;
  accountId: string;
  phone: string;
  name: string;
  token: string;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface IssuedKey {
  id: string;
  image: Buffer;
  issuedAt: Date;
}

/** The image: the code, the holder's name and number under it, and the brand. */
async function renderKeyImage(payload: KeyPayload): Promise<Buffer> {
  const qr = await QRCode.toBuffer(JSON.stringify(payload), {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 520,
    color: { dark: '#0E1B3D', light: '#FFFFFF' },
  });
  const qrData = `data:image/png;base64,${qr.toString('base64')}`;
  const name = payload.name.replace(/[<>&]/g, '');
  const phone = payload.phone.replace(/[<>&]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="900" viewBox="0 0 720 900">
  <rect width="720" height="900" rx="36" fill="#0E1B3D"/>
  <rect x="18" y="18" width="684" height="864" rx="26" fill="#F5F7FC"/>
  <text x="60" y="92" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="34" font-weight="bold" fill="#0E1B3D">FYN</text>
  <text x="128" y="92" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="34" font-weight="bold" fill="#19C29A">ZA</text>
  <text x="660" y="92" text-anchor="end" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="17" fill="#667089">TRANSFER KEY</text>
  <rect x="100" y="130" width="520" height="520" rx="18" fill="#FFFFFF" stroke="#E4E9F2"/>
  <image x="100" y="130" width="520" height="520" href="${qrData}"/>
  <text x="360" y="712" text-anchor="middle" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="34" font-weight="bold" fill="#0E1B3D">${name}</text>
  <text x="360" y="756" text-anchor="middle" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="24" fill="#667089">${phone}</text>
  <text x="360" y="820" text-anchor="middle" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="16" fill="#9AA6C2">This image sends money. Keep it to yourself.</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * A new key for the account. Any earlier key stops working the moment this one
 * exists, so a photograph of an old key cannot be used after a rotation.
 */
export async function issueTransferKey(
  deps: { pool: Pool; logger: Logger },
  user: { id: string; phone: string; full_name: string; account_number: string | null },
): Promise<IssuedKey> {
  const { pool, logger } = deps;
  const token = randomBytes(32).toString('base64url');
  const id = `tkey_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const payload: KeyPayload = {
    v: 1,
    accountId: user.account_number ?? user.id,
    phone: user.phone,
    name: user.full_name,
    token,
  };
  const image = await renderKeyImage(payload);
  await pool.query(`update transfer_keys set superseded_at = now() where user_id = $1 and superseded_at is null`, [user.id]);
  await pool.query(
    `insert into transfer_keys (id, user_id, account_number, token_hash, issued_at) values ($1,$2,$3,$4, now())`,
    [id, user.id, user.account_number, hashToken(token)],
  );
  logger.info('transfer key issued', { userId: user.id, keyId: id });
  return { id, image, issuedAt: new Date() };
}

export async function activeKey(pool: Pool, userId: string): Promise<{ id: string; issuedAt: Date } | null> {
  const { rows } = await pool.query<{ id: string; issued_at: Date }>(
    `select id, issued_at from transfer_keys where user_id = $1 and superseded_at is null order by issued_at desc limit 1`,
    [userId],
  );
  return rows[0] ? { id: rows[0].id, issuedAt: new Date(rows[0].issued_at) } : null;
}

/** The image, back to the payload. No external service: a local QR decode. */
export function decodeKeyImage(bytes: Buffer): { payload: KeyPayload | null; reason: 'OK' | 'NO_CODE' | 'NOT_A_KEY' } {
  let png: PNG;
  try {
    png = PNG.sync.read(bytes);
  } catch {
    return { payload: null, reason: 'NO_CODE' };
  }
  const found = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!found?.data) return { payload: null, reason: 'NO_CODE' };
  try {
    const parsed = JSON.parse(found.data) as KeyPayload;
    if (parsed?.v !== 1 || !parsed.token || !parsed.accountId) return { payload: null, reason: 'NOT_A_KEY' };
    return { payload: parsed, reason: 'OK' };
  } catch {
    return { payload: null, reason: 'NOT_A_KEY' };
  }
}

export type KeyVerdict =
  | { ok: true; keyId: string }
  | { ok: false; code: 'KEY_UNREADABLE' | 'NOT_A_TRANSFER_KEY' | 'KEY_MISMATCH' | 'KEY_WRONG_ACCOUNT' | 'KEY_SUPERSEDED'; message: string };

/**
 * The check the transfer makes: the code has to decode, name this account, and
 * carry the token of the key that is current for it.
 */
export async function verifyTransferKey(
  pool: Pool,
  user: { id: string; account_number: string | null },
  bytes: Buffer,
): Promise<KeyVerdict> {
  const decoded = decodeKeyImage(bytes);
  if (decoded.reason === 'NO_CODE') {
    return {
      ok: false,
      code: 'KEY_UNREADABLE',
      message: 'No code could be read on that image. Use the transfer key picture from your account, unedited, and try again.',
    };
  }
  if (decoded.reason === 'NOT_A_KEY') {
    return { ok: false, code: 'NOT_A_TRANSFER_KEY', message: 'That image is not an FYNZA transfer key.' };
  }
  const payload = decoded.payload!;
  if (user.account_number && payload.accountId !== user.account_number) {
    return { ok: false, code: 'KEY_WRONG_ACCOUNT', message: 'That transfer key belongs to another account.' };
  }
  const { rows } = await pool.query<{ id: string }>(
    `select id from transfer_keys where user_id = $1 and token_hash = $2 and superseded_at is null limit 1`,
    [user.id, hashToken(payload.token)],
  );
  if (rows[0]) return { ok: true, keyId: rows[0].id };
  const known = await pool.query(`select 1 from transfer_keys where user_id = $1 and token_hash = $2 limit 1`, [user.id, hashToken(payload.token)]);
  return known.rowCount
    ? { ok: false, code: 'KEY_SUPERSEDED', message: 'That transfer key has been replaced by a newer one. Download the current key from your account.' }
    : { ok: false, code: 'KEY_MISMATCH', message: 'That transfer key does not belong to this account.' };
}
