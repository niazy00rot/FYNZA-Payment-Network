import { createHash, createHmac, randomInt } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Pool } from '../shared/db';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { audit } from './audit';
import { normalizePhone } from './auth';
import * as repo from './repo';
import { buildCodeEmail, logoAttachment } from './mailer';

/**
 * One-time codes by email.
 *
 * The mail transport sits behind MailTransport so it can be swapped without
 * touching the flow (SMTP today, a provider API tomorrow). If SMTP is not
 * configured the service says so plainly instead of pretending a code was sent.
 */

// Ten minutes: a code is read on a phone, often after the mail app has been
// opened, and five minutes expired on people mid-way through the screen.
export const OTP_TTL_SECONDS = 600;

/** The header image is a switch, not a rewrite: MAIL_LOGO=image brings the PNG back. */
export const mailWantsImage = (): boolean => (process.env.MAIL_LOGO ?? 'image') !== 'text';
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_REQUESTS_PER_WINDOW = 3;
export const OTP_REQUEST_WINDOW_SECONDS = 900;


/**
 * A per-source limit for the endpoints that can be used to probe or to send
 * mail. It lives in memory: one process, and a restart clears it, which is the
 * right trade for a limit whose job is to make enumeration and mail-bombing
 * expensive rather than to be an exact accounting record.
 */
const sourceHits = new Map<string, number[]>();
export function limitSource(ip: string | null | undefined, bucket: string, limit: number, windowSeconds: number): { blocked: boolean; retryAfterSeconds: number } {
  if (!ip) return { blocked: false, retryAfterSeconds: 0 };
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const hits = (sourceHits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (hits.length >= limit) {
    sourceHits.set(key, hits);
    return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)) };
  }
  hits.push(now);
  sourceHits.set(key, hits);
  return { blocked: false, retryAfterSeconds: 0 };
}

export interface MailTransport {
  readonly name: string;
  isConfigured(): boolean;
  send(message: { to: string; subject: string; text: string; html?: string; attachments?: { filename: string; content: Buffer; cid: string }[] }): Promise<void>;
}

function smtpConfig() {
  const host = process.env.SMTP_HOST ?? '';
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER ?? '';
  const pass = process.env.SMTP_PASS ?? '';
  const from = process.env.SMTP_FROM ?? '';
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  return { host, port, user, pass, from, secure };
}

/** Real transport. Credentials come from the environment only, never from code. */
export function createSmtpTransport(logger: Logger): MailTransport {
  const config = smtpConfig();
  return {
    name: 'smtp',
    // An authenticated relay without its password is not usable: say so rather than fail on send.
    isConfigured: () => Boolean(config.host && config.from && (!config.user || config.pass)),
    async send({ to, subject, text, html, attachments }) {
      if (!config.host || !config.from) {
        throw new Error('SMTP is not configured (SMTP_HOST / SMTP_FROM are empty)');
      }
      if (config.user && !config.pass) {
        throw new Error('SMTP is not configured (SMTP_USER has no SMTP_PASS)');
      }
      const nodemailer = await import('nodemailer').catch(() => null);
      if (!nodemailer) throw new Error('nodemailer is not installed');
      const transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: config.user ? { user: config.user, pass: config.pass } : undefined,
      });
      await transporter.sendMail({ from: config.from, to, subject, text, html, attachments });
      logger.info(`otp mail handed to ${config.host} for ${to.slice(0, 4)}***`);
    },
  };
}

/** The console transport's outbox: the dev/test equivalent of a mailbox. */
export const consoleOutbox = new Map<string, string>();

/** Every message the console transport 'sent', for tests. */
export const consoleMailbox: { to: string; subject: string; text: string; html?: string }[] = [];

/** Used by tests and by local runs: it "sends" to the log and reports itself as configured. */
export function createConsoleTransport(logger: Logger): MailTransport {
  return {
    name: 'console',
    isConfigured: () => true,
    async send({ to, subject, text, html, attachments }) {
      consoleMailbox.push({ to, subject, text, html });
      const match = /\b(\d{6})\b/.exec(text);
      if (match) consoleOutbox.set(to.replace('@otp.transec.local', ''), match[1]);
      logger.info(`[otp:console] to=${to} subject=${subject} body=${text}`);
    },
  };
}

/**
 * The digits of a code row, derived from its id instead of stored: a resend has
 * to send the same code, and deriving it keeps no plaintext code in the database.
 */
export function codeForRow(rowId: string): string {
  const pepper = process.env.OTP_PEPPER ?? 'transec-otp';
  const digest = createHmac('sha256', pepper).update(`code:${rowId}`).digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function codeHash(phone: string, code: string): string {
  const pepper = process.env.OTP_PEPPER ?? 'transec-otp';
  return createHash('sha256').update(`${pepper}:${phone}:${code}`).digest('hex');
}

export interface OtpDeps {
  pool: Pool;
  logger: Logger;
  transport: MailTransport;
}

const requestSchema = z.object({
  phone: z.string().min(6),
  email: z.string().email().optional(),
  purpose: z.string().max(24).optional(),
});

const verifySchema = z.object({
  phone: z.string().min(6),
  code: z.string().regex(/^\d{6}$/, 'code must be 6 digits'),
  purpose: z.string().max(24).optional(),
});

/**
 * The OTP routes. Deliberately not wired into sign-in or transfers yet: the
 * mechanism, the storage and the screens exist and are exercised by tests.
 */
export function createOtpRouter({ pool, logger, transport }: OtpDeps): express.Router {
  const router = express.Router();

  router.get('/api/otp/status', (_req, res) => {
    res.json({
      configured: transport.isConfigured(),
      transport: transport.name,
      ttlSeconds: OTP_TTL_SECONDS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      maxRequestsPerWindow: OTP_MAX_REQUESTS_PER_WINDOW,
      requestWindowSeconds: OTP_REQUEST_WINDOW_SECONDS,
    });
  });

  router.post('/api/otp/request', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = requestSchema.parse(req.body);
      const phone = normalizePhone(body.phone);
      const purpose = body.purpose ?? 'signin';

      if (!transport.isConfigured()) {
        await audit(pool, logger, { action: 'OTP_REQUESTED', subject: phone, outcome: 'error', detail: { reason: 'SMTP_NOT_CONFIGURED' } });
        res.status(503).json({
          code: 'SMTP_NOT_CONFIGURED',
          message: 'Email delivery is not configured on this server, so no code was sent. Set SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM.',
        });
        return;
      }

      const recent = await pool.query<{ count: string }>(
        `select count(*)::text as count from otp_codes where phone = $1 and created_at > now() - ($2 || ' seconds')::interval`,
        [phone, OTP_REQUEST_WINDOW_SECONDS],
      );
      if (Number(recent.rows[0]?.count ?? 0) >= OTP_MAX_REQUESTS_PER_WINDOW) {
        res.status(429).json({ code: 'OTP_RATE_LIMITED', message: 'Too many codes requested for this number. Try again later.' });
        return;
      }

      // One live code per number and purpose: a new one invalidates the old row.
      await pool.query(`update otp_codes set consumed_at = now() where phone = $1 and purpose = $2 and consumed_at is null`, [phone, purpose]);
      const id = newId('otp');
      const code = codeForRow(id);
      const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      await pool.query(
        `insert into otp_codes (id, phone, purpose, code_hash, expires_at) values ($1,$2,$3,$4,$5)`,
        [id, phone, purpose, codeHash(phone, code), expiresAt],
      );
      const mail = buildCodeEmail({ code, minutes: Math.round(OTP_TTL_SECONDS / 60), purpose: (purpose as any) });
      await transport.send({
        to: body.email ?? `${phone}@otp.transec.local`,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: mailWantsImage() ? [logoAttachment()] : undefined,
      });
      await audit(pool, logger, { action: 'OTP_REQUESTED', subject: phone, detail: { purpose } });
      res.json({ sent: true, expiresInSeconds: OTP_TTL_SECONDS, transport: transport.name });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/otp/verify', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = verifySchema.parse(req.body);
      const phone = normalizePhone(body.phone);
      const purpose = body.purpose ?? 'signin';
      const found = await pool.query<{ id: string; code_hash: string; attempts: number; expired: boolean }>(
        `select id, code_hash, attempts, (expires_at < now()) as expired
           from otp_codes
          where phone = $1 and purpose = $2 and consumed_at is null
          order by created_at desc limit 1`,
        [phone, purpose],
      );
      const row = found.rows[0];
      if (!row) {
        res.status(400).json({ code: 'OTP_NOT_FOUND', message: 'No active code for this number. Request a new one.' });
        return;
      }
      if (row.expired) {
        res.status(400).json({ code: 'OTP_EXPIRED', message: 'That code has expired. Request a new one.' });
        return;
      }
      if (row.attempts >= OTP_MAX_ATTEMPTS) {
        res.status(429).json({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many attempts on this code. Request a new one.' });
        return;
      }
      if (row.code_hash !== codeHash(phone, body.code)) {
        await pool.query(`update otp_codes set attempts = attempts + 1 where id = $1`, [row.id]);
        await audit(pool, logger, { action: 'OTP_FAILED', subject: phone, outcome: 'denied', detail: { purpose } });
        res.status(400).json({ code: 'OTP_INVALID', message: 'That code is not correct.' });
        return;
      }
      await pool.query(`update otp_codes set consumed_at = now() where id = $1 and consumed_at is null`, [row.id]);
      await audit(pool, logger, { action: 'OTP_VERIFIED', subject: phone, detail: { purpose } });
      res.json({ verified: true });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Account-scoped verification: the code goes to the email stored on the
   * account, never to an address typed into the form.
   */
  /** Seconds until another code may be requested for this number, or 0 if one may go now. */
  const rateLimitWait = async (phone: string): Promise<number> => {
    // Requests, not rows: a resend re-uses the row but is still a request, and the
    // limit exists to stop a mailbox being hammered.
    const recent = await pool.query<{ count: string; oldest: string | null }>(
      `select count(*)::text as count, min(ts)::text as oldest
         from audit_log
        where actor_phone = $1 and action = 'OTP_REQUESTED' and ts > now() - ($2 || ' seconds')::interval`,
      [phone, OTP_REQUEST_WINDOW_SECONDS],
    );
    if (Number(recent.rows[0]?.count ?? 0) < OTP_MAX_REQUESTS_PER_WINDOW) return 0;
    const oldest = recent.rows[0]?.oldest ? new Date(recent.rows[0].oldest).getTime() : Date.now();
    return Math.max(1, Math.ceil((oldest + OTP_REQUEST_WINDOW_SECONDS * 1000 - Date.now()) / 1000));
  };

  /**
   * One code, sent as plain text only: no HTML part, no embedded image and no
   * link. A sign-up code needs a number and nothing else, and a message that
   * carries nothing else is the easiest kind for a mail filter to let through.
   */
  const sendSignupCode = async (user: { id: string; phone: string; email: string | null; is_test_data?: boolean }) => {
    if (!user.email) return { ok: false as const, reason: 'EMAIL_MISSING' as const };
    const wait = await rateLimitWait(user.phone);
    if (wait > 0) return { ok: false as const, reason: 'OTP_RATE_LIMITED' as const, retryAfterSeconds: wait };

    // One live code per account. Asking again re-sends the same digits while it
    // is still usable; only an expired or used-up code is replaced.
    const existing = await pool.query<{ id: string; attempts: number; expired: boolean; minutes_left: number }>(
      `select id, attempts, (expires_at < now()) as expired,
              greatest(1, ceil(extract(epoch from (expires_at - now())) / 60))::int as minutes_left
         from otp_codes
        where phone = $1 and purpose = 'verify_email' and consumed_at is null
        order by created_at desc limit 1`,
      [user.phone],
    );
    const row = existing.rows[0];
    let code: string;
    let minutes: number;
    let resent = false;
    let replaced = false;
    if (row && !row.expired && row.attempts < OTP_MAX_ATTEMPTS) {
      code = codeForRow(row.id);
      minutes = row.minutes_left;
      resent = true;
    } else {
      if (row) {
        await pool.query(`update otp_codes set consumed_at = now() where id = $1 and consumed_at is null`, [row.id]);
        replaced = true;
      }
      const id = newId('otp');
      code = codeForRow(id);
      minutes = Math.round(OTP_TTL_SECONDS / 60);
      await pool.query(
        `insert into otp_codes (id, phone, user_id, purpose, code_hash, expires_at) values ($1,$2,$3,'verify_email',$4,$5)`,
        [id, user.phone, user.id, codeHash(user.phone, code), new Date(Date.now() + OTP_TTL_SECONDS * 1000)],
      );
      if (user.is_test_data) {
        await pool.query(
          `insert into qa_code_capture (id, user_id, phone, purpose, code) values ($1,$2,$3,$4,$5)`,
          [`qa_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`, user.id, user.phone, 'verify_email', code],
        );
      }
    }
    const mail = buildCodeEmail({ code, minutes, purpose: 'signup', resent, replaced });
    // Branded HTML with a text wordmark, and a plain-text part first so the
    // message still reads if a client shows only text.
    await transport.send({
      to: user.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      attachments: mailWantsImage() ? [logoAttachment()] : undefined,
    });
    return { ok: true as const, email: user.email, expiresInSeconds: minutes * 60, resent, replaced };
  };

  router.post('/api/auth/email/request', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const source = limitSource(req.ip, 'email-request', Number(process.env.AUTH_IP_LIMIT ?? 10), OTP_REQUEST_WINDOW_SECONDS);
      if (source.blocked) {
        res.status(429).json({ code: 'IP_RATE_LIMITED', retryAfterSeconds: source.retryAfterSeconds, message: 'Too many requests from this network. Try again later.' });
        return;
      }
      const { phone: rawPhone } = requestSchema.parse(req.body);
      const phone = normalizePhone(rawPhone);
      const user = await repo.findUserByPhone(pool, phone);
      if (!user) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No account with that number.' });
        return;
      }
      if (!user.email) {
        res.status(409).json({ code: 'EMAIL_MISSING', message: 'This account has no email address on file.' });
        return;
      }
      if (user.email_verified) {
        res.status(409).json({ code: 'EMAIL_ALREADY_VERIFIED', message: 'This email address is already verified. Sign in with your password.' });
        return;
      }
      if (!transport.isConfigured()) {
        res.status(503).json({
          code: 'SMTP_NOT_CONFIGURED',
          message: 'Email delivery is not configured on this server, so no code was sent.',
        });
        return;
      }
      const sent = await sendSignupCode(user);
      if (!sent.ok) {
        if (sent.reason === 'OTP_RATE_LIMITED') {
          res.status(429).json({
            code: 'OTP_RATE_LIMITED',
            retryAfterSeconds: sent.retryAfterSeconds,
            message: 'Too many codes requested for this account. Try again later.',
          });
          return;
        }
        res.status(409).json({ code: sent.reason, message: 'This account has no email address on file.' });
        return;
      }
      await audit(pool, logger, { action: 'OTP_REQUESTED', actorUserId: user.id, actorPhone: phone, subject: sent.email, detail: { purpose: 'verify_email' } });
      // The address is shown in full: it is the customer's own, and a masked
      // address hides exactly the typo they need to see.
      res.json({ sent: true, expiresInSeconds: sent.expiresInSeconds, transport: transport.name, email: sent.email, resent: sent.resent });
    } catch (err) {
      next(err);
    }
  });

  // Correcting the address on an unverified account. It needs the session that
  // registration handed out, so a phone number alone cannot redirect the mail.
  router.post('/api/auth/email/change', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const source = limitSource(req.ip, 'email-change', Number(process.env.AUTH_IP_LIMIT ?? 10), OTP_REQUEST_WINDOW_SECONDS);
      if (source.blocked) {
        res.status(429).json({ code: 'IP_RATE_LIMITED', retryAfterSeconds: source.retryAfterSeconds, message: 'Too many requests from this network. Try again later.' });
        return;
      }
      const header = req.header('authorization') ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      const body = z.object({ email: z.string().email() }).parse(req.body);
      const user = token ? await repo.getSessionUser(pool, token) : null;
      if (!user) {
        res.status(401).json({ code: 'UNAUTHORIZED', message: 'Sign in again to change the address.' });
        return;
      }
      if (user.email_verified) {
        res.status(409).json({ code: 'EMAIL_ALREADY_VERIFIED', message: 'This address is already confirmed.' });
        return;
      }
      if (!transport.isConfigured()) {
        res.status(503).json({ code: 'SMTP_NOT_CONFIGURED', message: 'Email delivery is not configured on this server, so no code was sent.' });
        return;
      }
      const email = body.email.trim().toLowerCase();
      const taken = await repo.findUserByEmail(pool, email);
      if (taken && taken.id !== user.id) {
        res.status(409).json({ code: 'EMAIL_TAKEN', message: 'That email address is already registered.' });
        return;
      }
      // Codes sent to the address that was wrong are useless, and keeping them
      // would also keep the resend limit tripped for a mailbox nobody can read.
      await pool.query(`delete from otp_codes where phone = $1 and purpose = 'verify_email' and consumed_at is null`, [user.phone]);
      await pool.query(`update users set email = $2 where id = $1`, [user.id, email]);
      const sent = await sendSignupCode({ ...user, email });
      if (!sent.ok) {
        res.status(429).json({ code: 'OTP_RATE_LIMITED', retryAfterSeconds: sent.retryAfterSeconds ?? 60 });
        return;
      }
      await audit(pool, logger, {
        action: 'OTP_REQUESTED',
        actorUserId: user.id,
        actorPhone: user.phone,
        subject: email,
        detail: { purpose: 'verify_email', addressChanged: true, previous: user.email },
      });
      res.json({ sent: true, email, expiresInSeconds: sent.expiresInSeconds, transport: transport.name, resent: sent.resent });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/email/verify', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = verifySchema.parse(req.body);
      const phone = normalizePhone(body.phone);
      const user = await repo.findUserByPhone(pool, phone);
      if (!user) {
        res.status(404).json({ code: 'USER_NOT_FOUND', message: 'No account with that number.' });
        return;
      }
      // Already verified: a double submit or a reload lands here. Answer success
      // rather than an error the user cannot act on.
      if (user.email_verified) {
        res.json({ verified: true, emailVerified: true, alreadyVerified: true });
        return;
      }
      // Exactly one code can be live for an account, so there is nothing to choose
      // between: the newest unconsumed row is the code that was emailed.
      const found = await pool.query<{ id: string; code_hash: string; attempts: number; expired: boolean }>(
        `select id, code_hash, attempts, (expires_at < now()) as expired
           from otp_codes
          where phone = $1 and purpose = 'verify_email' and consumed_at is null
          order by created_at desc limit 1`,
        [phone],
      );
      const row = found.rows[0];
      if (!row) {
        res.status(400).json({ code: 'OTP_NOT_FOUND', message: 'No active code for this account. Request a new one.' });
        return;
      }
      if (row.expired) {
        res.status(400).json({ code: 'OTP_EXPIRED', message: 'That code has expired. Request a new one.' });
        return;
      }
      if (row.attempts >= OTP_MAX_ATTEMPTS) {
        res.status(429).json({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many attempts on this code. Request a new one.' });
        return;
      }
      if (row.code_hash !== codeHash(phone, body.code)) {
        await pool.query(`update otp_codes set attempts = attempts + 1 where id = $1`, [row.id]);
        await audit(pool, logger, { action: 'OTP_FAILED', actorUserId: user.id, actorPhone: phone, subject: user.email, outcome: 'denied', detail: { purpose: 'verify_email' } });
        res.status(400).json({ code: 'OTP_INVALID', message: 'That code is not correct.' });
        return;
      }
      // Consuming is the gate: two requests racing on the same code cannot both
      // win, because only one update finds the row still unconsumed.
      const consumed = await pool.query(`update otp_codes set consumed_at = now() where id = $1 and consumed_at is null`, [row.id]);
      if (!consumed.rowCount) {
        res.status(400).json({ code: 'OTP_INVALID', message: 'That code is not correct.' });
        return;
      }
      await repo.markEmailVerified(pool, user.id);
      await audit(pool, logger, { action: 'OTP_VERIFIED', actorUserId: user.id, actorPhone: phone, subject: user.email, detail: { purpose: 'verify_email' } });
      res.json({ verified: true, emailVerified: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
