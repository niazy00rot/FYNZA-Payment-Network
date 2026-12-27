import { createHash, randomInt } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Pool } from '../shared/db';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { audit } from './audit';
import { normalizePhone } from './auth';
import * as repo from './repo';

/**
 * One-time codes by email.
 *
 * The mail transport sits behind MailTransport so it can be swapped without
 * touching the flow (SMTP today, a provider API tomorrow). If SMTP is not
 * configured the service says so plainly instead of pretending a code was sent.
 */

export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_REQUESTS_PER_WINDOW = 3;
export const OTP_REQUEST_WINDOW_SECONDS = 900;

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

      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      // One active code per number and purpose.
      await pool.query(`update otp_codes set consumed_at = now() where phone = $1 and purpose = $2 and consumed_at is null`, [phone, purpose]);
      await pool.query(
        `insert into otp_codes (id, phone, purpose, code_hash, expires_at) values ($1,$2,$3,$4,$5)`,
        [newId('otp'), phone, purpose, codeHash(phone, code), expiresAt],
      );
      await transport.send({
        to: body.email ?? `${phone}@otp.transec.local`,
        subject: 'Your FYNZA verification code',
        text: `Your FYNZA code is ${code}. It expires in ${Math.round(OTP_TTL_SECONDS / 60)} minutes and can be used once.`,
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
  router.post('/api/auth/email/request', async (req: Request, res: Response, next: NextFunction) => {
    try {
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
        res.status(409).json({
          code: 'EMAIL_ALREADY_VERIFIED',
          message: 'This email address is already verified. Sign in with your password.',
        });
        return;
      }
      if (!transport.isConfigured()) {
        res.status(503).json({
          code: 'SMTP_NOT_CONFIGURED',
          message: 'Email delivery is not configured on this server, so no code was sent.',
        });
        return;
      }
      const recent = await pool.query<{ count: string }>(
        `select count(*)::text as count from otp_codes where phone = $1 and purpose = 'verify_email' and created_at > now() - ($2 || ' seconds')::interval`,
        [phone, OTP_REQUEST_WINDOW_SECONDS],
      );
      if (Number(recent.rows[0]?.count ?? 0) >= OTP_MAX_REQUESTS_PER_WINDOW) {
        res.status(429).json({ code: 'OTP_RATE_LIMITED', message: 'Too many codes requested for this account. Try again later.' });
        return;
      }
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      // One active code per account: issuing a new one retires the previous one.
      await pool.query(
        `update otp_codes set consumed_at = now() where phone = $1 and purpose = 'verify_email' and consumed_at is null`,
        [phone],
      );
      await pool.query(
        `insert into otp_codes (id, phone, user_id, purpose, code_hash, expires_at) values ($1,$2,$3,'verify_email',$4,$5)`,
        [newId('otp'), phone, user.id, codeHash(phone, code), new Date(Date.now() + OTP_TTL_SECONDS * 1000)],
      );
      await transport.send({
        to: user.email,
        subject: 'Your FYNZA verification code',
        text: `Your FYNZA code is ${code}. It expires in ${Math.round(OTP_TTL_SECONDS / 60)} minutes and can be used once.`,
      });
      await audit(pool, logger, { action: 'OTP_REQUESTED', actorUserId: user.id, actorPhone: phone, subject: user.email, detail: { purpose: 'verify_email' } });
      const [name, domain] = user.email.split('@');
      const masked = `${name.slice(0, 2)}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`;
      res.json({ sent: true, expiresInSeconds: OTP_TTL_SECONDS, transport: transport.name, email: masked });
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
      // Already verified (a double submit, or a reload): answer success instead of an error.
      if (user.email_verified) {
        res.json({ verified: true, emailVerified: true, alreadyVerified: true });
        return;
      }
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
      await pool.query(`update otp_codes set consumed_at = now() where id = $1 and consumed_at is null`, [row.id]);
      await repo.markEmailVerified(pool, user.id);
      // Nothing else on this account may stay usable after verification.
      await pool.query(
        `update otp_codes set consumed_at = now() where phone = $1 and purpose = 'verify_email' and consumed_at is null`,
        [phone],
      );
      await audit(pool, logger, { action: 'OTP_VERIFIED', actorUserId: user.id, actorPhone: phone, subject: user.email, detail: { purpose: 'verify_email' } });
      res.json({ verified: true, emailVerified: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
