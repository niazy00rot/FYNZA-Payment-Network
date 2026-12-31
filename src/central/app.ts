import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { BANKS, BANK_IDS, DEMO_MODE, type BankId } from '../shared/config';
import type { Pool } from '../shared/db';
import { UpstreamError } from '../shared/http';
import { newId, sessionToken, transferReference } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { toMinor } from '../shared/money';
import { hashPassword, isValidEgyptianMobile, normalizePhone, verifyPassword } from './auth';
import { NetworkClient } from './bankClient';
import { alertDto, transferDto, userDto } from './dto';
import { EventBus } from './events';
import { ApiError, createCustomer } from './accounts';
import { createAdminRouter } from './admin';
import { SEEDED_PASSWORD } from './seed';
import { createCardRouter, REVIEW_STATE } from './cards';
import { buildReconciliation, describeAddress, describeDevice, effectiveLimitMinor, issueCode, limitSnapshot, OTP_PURPOSES, sentTodayMinor, verifyCode } from './controls';
import { createHash } from 'node:crypto';
import { audit } from './audit';
import { OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS, codeForRow, codeHash, createConsoleTransport, createOtpRouter, createSmtpTransport } from './otp';
import { buildCodeEmail } from './mailer';
import { buildTransferEmail, logoAttachment } from './mailer';
import { activeKey, issueTransferKey, verifyTransferKey } from './transferKey';
import { recordHold } from './holds';
import { evaluateRules } from './rules';
import { LOCK_MONTHS, REVEAL_SECONDS, checkPin, depositToSavings, listSavings, pinLooksValid, pinState, releaseSavings, setPin } from './savings';
import { buildStatement } from './statements';
import { presignGet, putObject, storageAvailable } from './storage';
import QRCode from 'qrcode';
import * as repo from './repo';
import type { UserRow } from './repo';
import {
  SIGNUP_BONUS_MINOR,
  TRANSFER_LIMITS,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_WINDOW_SECONDS,
  LOGIN_LOCK_SECONDS,
  LOGIN_MAX_ATTEMPTS_PER_SOURCE,
  LOGIN_DEMO_EXEMPT,
  SEEDED_PHONES,
} from '../shared/config';

export interface CentralOptions {
  pool: Pool;
  network: NetworkClient;
  logger: Logger;
  webDist?: string;
  sessionDays?: number;
}

interface AuthedRequest extends Request {
  user?: UserRow;
  token?: string;
}

const loginSchema = z
  .object({
    phone: z.string().min(6).optional(),
    email: z.string().min(6).optional(),
    password: z.string().min(4).max(128),
  })
  .refine((data) => data.phone || data.email, { message: 'Enter your mobile number or email address.' });

const registerSchema = z.object({
  phone: z.string().min(6),
  email: z.string().email(),
  fullName: z.string().min(2).max(80),
  password: z.string().min(8).max(128),
  bankId: z.enum(BANK_IDS as [BankId, ...BankId[]], { message: 'Choose the bank for this account.' }),
});

const FIELD_LABELS: Record<string, string> = {
  phone: 'mobile number',
  email: 'email address',
  fullName: 'full name',
  password: 'password',
  bankId: 'bank',
};

/** Turns a schema rejection into one sentence that names the field to fix. */
function describeZodIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  const field = String(issue?.path?.[0] ?? '');
  const label = FIELD_LABELS[field];
  if (!label) return 'Check the details you entered and try again.';
  return `Check the ${label}: ${issue.message}.`;
}

/** name@example.com -> na***@example.com */
function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [name, domain] = email.split('@');
  if (!domain) return null;
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`;
}

async function resolveIdentifier(pool: Pool, raw: string): Promise<UserRow | null> {
  const value = raw.replace(/\s/g, '');
  // The sign-in field takes a mobile number or an email address, so the reset
  // flow has to resolve either one: the customer types it once, not twice.
  if (value.includes('@')) return repo.findUserByEmail(pool, value);
  if (!/^[0-9]{6,24}$/.test(value)) return null;
  if (/^01[0-9]{9}$/.test(value)) {
    const byPhone = await repo.findUserByPhone(pool, value);
    if (byPhone) return byPhone;
  }
  return repo.findUserByAccount(pool, value);
}

const transferSchema = z
  .object({
    amount: z.number().positive(),
    note: z.string().max(140).optional(),
    beneficiaryId: z.string().optional(),
    phone: z.string().optional(),
    currency: z.string().optional(),
    keyImage: z.string().min(64).max(8_000_000).optional(),
  })
  .refine((data) => Boolean(data.beneficiaryId || data.phone), { message: 'اختر مستفيداً أو أدخل رقم هاتف', path: ['phone'] })
  .refine((data) => !data.currency || data.currency.toUpperCase() === 'EGP', { message: 'هذه الحسابات بالجنيه المصري فقط', path: ['currency'] });

let busRef: EventBus | null = null;
export function closeCentralEvents() {
  busRef?.close();
}

export function createCentralApp(options: CentralOptions): express.Express {
  const { pool, network, logger, webDist, sessionDays = 7 } = options;
  const app = express();
  // behind Caddy: X-Forwarded-Proto decides http vs https
  app.set('trust proxy', 1);
  // One mail transport for everything: verification codes and transfer receipts.
  const mailTransport = process.env.OTP_TRANSPORT === 'console' ? createConsoleTransport(logger) : createSmtpTransport(logger);
  const bus = new EventBus(logger);
  busRef = bus;

  app.disable('x-powered-by');
  // The identity route carries a photo as base64, so it gets its own, larger body
  // limit. Everything else stays small: no other route needs more than 128 kb.
  app.use('/api/identity/verify', express.json({ limit: '8mb' }));
  app.use('/api/transfers', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '128kb' }));

  // A cheap per-address ceiling in front of /api/. No operator clicking through
  // the console will reach the general bucket; register and forgot get a tight
  // one because they are the cheapest routes to hammer. A refused request answers
  // 429 in the same shape the OTP path already uses, with retryAfterSeconds.
  const rateBuckets = new Map<string, { tokens: number; updated: number }>();
  const takeToken = (key: string, capacity: number, perSecond: number) => {
    const now = Date.now();
    const bucket = rateBuckets.get(key) ?? { tokens: capacity, updated: now };
    bucket.tokens = Math.min(capacity, bucket.tokens + ((now - bucket.updated) / 1000) * perSecond);
    bucket.updated = now;
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      rateBuckets.set(key, bucket);
      return { ok: true, retryAfterSeconds: 0 };
    }
    rateBuckets.set(key, bucket);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / perSecond)) };
  };
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    if (rateBuckets.size > 5000) rateBuckets.clear();
    const address = req.ip ?? 'unknown';
    const tight = req.path === '/auth/register' || req.path === '/auth/forgot';
    const verdict = tight
      ? takeToken(`tight:${address}:${req.path}`, 20, 20 / 600)
      : takeToken(`api:${address}`, 600, 10);
    if (!verdict.ok) {
      res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        retryAfterSeconds: verdict.retryAfterSeconds,
        message: 'Too many requests from this network. Try again later.',
      });
      return;
    }
    next();
  });
  app.use((req, _res, next) => {
    if (req.path.startsWith('/api/') && !req.path.startsWith('/api/events')) {
      logger.debug(`${req.method} ${req.path}`);
    }
    next();
  });

  const requireUser = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'يجب تسجيل الدخول أولاً' });
      return;
    }
    const user = await repo.getSessionUser(pool, token);
    if (user) void repo.touchSession(pool, token).catch(() => undefined);
    if (!user) {
      // A token that does not resolve is an attack signal, not just an expired
      // session: record it so the console can see someone guessing tokens.
      await audit(pool, logger, {
        action: 'AUTH_TOKEN_INVALID',
        subject: `${token.slice(0, 6)}…`,
        outcome: 'denied',
        detail: { reason: 'SESSION_NOT_FOUND', path: req.originalUrl?.split('?')[0] ?? null, ip: req.ip ?? null },
        ip: req.ip ?? null,
      });
      res.status(401).json({ code: 'SESSION_EXPIRED', message: 'انتهت الجلسة، سجّل الدخول مرة أخرى' });
      return;
    }
    if (user.deleted_at) {
      res.status(401).json({ code: 'ACCOUNT_DELETED', message: 'This account has been deleted.' });
      return;
    }
    if (user.status !== 'active') {
      res.status(403).json({ code: 'ACCOUNT_SUSPENDED', message: 'This account is not active.' });
      return;
    }
    req.user = user;
    req.token = token;
    next();
  };

  // Authorisation is decided here, on every request, from the database row.
  const requireAdmin = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (req.user?.role !== 'admin') {
      await audit(pool, logger, {
        action: 'ADMIN_ACCESS_DENIED',
        actorUserId: req.user?.id ?? null,
        actorPhone: req.user?.phone ?? null,
        actorRole: req.user?.role ?? 'user',
        subject: `${req.method} ${req.path}`,
        outcome: 'denied',
      });
      res.status(403).json({ code: 'FORBIDDEN', message: 'Administrator access is required.' });
      return;
    }
    next();
  };

  app.get('/health', async (_req, res) => {
    const network_health = await network.health().catch(() => null);
    res.json({ service: 'central', status: 'ok', network: network_health, liveClients: bus.size });
  });

  // ---------------------------------------------------------------- auth
  app.post('/api/auth/login', async (req, res) => {
    const body = loginSchema.parse(req.body);
    // One identifier: a mobile number or an email address. The `phone` field
    // is kept for the web app, which still sends it; a value with '@' is
    // looked up as an email, anything else as a phone number.
    const identifier = (body.email ?? body.phone ?? '').trim();
    const isEmail = identifier.includes('@');
    const ip = req.ip ?? null;
    const now = Date.now();
    const windowStart = new Date(now - LOGIN_WINDOW_SECONDS * 1000);
    const user = isEmail ? await repo.findUserByEmail(pool, identifier) : await repo.findUserByPhone(pool, normalizePhone(identifier));
    // Lockout counts per account, whatever identifier was typed: failures on
    // the email and on the phone of the same account count together.
    const failureKey = user?.phone ?? identifier;
    // Seeded demo accounts are NOT exempt: a supervisor signs in with exactly these
    // numbers, so the lockout has to bite on them like it does on any other account.
    const seededExempt = false;

    // A single source hammering the login route, whatever accounts it tries.
    if (ip) {
      const sourceFailures = await repo.countRecentFailures(pool, { ip }, windowStart);
      if (sourceFailures >= LOGIN_MAX_ATTEMPTS_PER_SOURCE) {
        await audit(pool, logger, {
          action: 'AUTH_LOGIN_BLOCKED',
          actorRole: 'anonymous',
          subject: failureKey,
          outcome: 'denied',
          detail: { reason: 'SOURCE_LIMIT', failures: sourceFailures, windowSeconds: LOGIN_WINDOW_SECONDS },
          ip,
        });
        res.status(429).json({
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Too many failed sign-in attempts from this network. Try again in a few minutes.',
          retryAfterSeconds: LOGIN_WINDOW_SECONDS,
        });
        return;
      }
    }

    // Locked account: answer with the reason and the wait, not a generic failure.
    if (user?.locked_until && new Date(user.locked_until).getTime() > now) {
      const retryAfter = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - now) / 1000));
      await repo.recordLoginAttempt(pool, { phone: failureKey, ip, outcome: 'locked' });
      await audit(pool, logger, {
        action: 'AUTH_LOGIN_BLOCKED',
        actorUserId: user.id,
        actorPhone: user.phone,
        subject: failureKey,
        outcome: 'denied',
        detail: { reason: 'ACCOUNT_LOCKED', retryAfterSeconds: retryAfter },
        ip,
      });
      res.status(429).json({
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed attempts. This account is locked for ${Math.ceil(retryAfter / 60)} more minute(s).`,
        retryAfterSeconds: retryAfter,
      });
      return;
    }

    if (!user || !verifyPassword(body.password, user.password_hash)) {
      await repo.recordLoginAttempt(pool, { phone: failureKey, ip, outcome: 'failed' });
      let failures = 0;
      let locked = false;
      if (user) {
        failures = await repo.countRecentFailures(pool, { phone: failureKey }, windowStart);
        if (failures >= LOGIN_MAX_ATTEMPTS && !seededExempt) {
          const until = new Date(now + LOGIN_LOCK_SECONDS * 1000);
          await repo.lockUser(pool, user.id, until, failures);
          locked = true;
          await audit(pool, logger, {
            action: 'AUTH_ACCOUNT_LOCKED',
            actorUserId: user.id,
            actorPhone: user.phone,
            subject: failureKey,
            outcome: 'denied',
            detail: { failures, windowSeconds: LOGIN_WINDOW_SECONDS, lockSeconds: LOGIN_LOCK_SECONDS, maxAttempts: LOGIN_MAX_ATTEMPTS },
            ip,
          });
        } else {
          await repo.noteFailedLogin(pool, user.id, failures);
        }
      }
      await audit(pool, logger, {
        action: 'AUTH_LOGIN_FAILED',
        actorPhone: failureKey,
        actorRole: 'anonymous',
        subject: failureKey,
        outcome: 'denied',
        detail: { attempts: failures, locked },
        ip,
      });
      if (locked) {
        res.status(429).json({
          code: 'ACCOUNT_LOCKED',
          message: `Too many failed attempts. This account is locked for ${Math.ceil(LOGIN_LOCK_SECONDS / 60)} minutes.`,
          retryAfterSeconds: LOGIN_LOCK_SECONDS,
          attempts: failures,
        });
        return;
      }
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        message: 'بيانات الدخول غير صحيحة',
        attemptsRemaining: user && !seededExempt ? Math.max(0, LOGIN_MAX_ATTEMPTS - failures) : null,
      });
      return;
    }

    if (user.deleted_at || user.status !== 'active') {
      await audit(pool, logger, {
        action: 'AUTH_LOGIN_FAILED',
        actorUserId: user.id,
        actorPhone: user.phone,
        subject: failureKey,
        outcome: 'denied',
        detail: { reason: user.deleted_at ? 'ACCOUNT_DELETED' : user.status },
      });
      res.status(403).json({
        code: user.deleted_at ? 'ACCOUNT_DELETED' : 'ACCOUNT_SUSPENDED',
        message: user.deleted_at ? 'This account has been deleted.' : 'This account is not active.',
      });
      return;
    }
    if (process.env.EMAIL_VERIFICATION_REQUIRED === 'true' && user.role !== 'admin' && !user.email_verified) {
      await audit(pool, logger, {
        action: 'AUTH_LOGIN_FAILED',
        actorUserId: user.id,
        actorPhone: user.phone,
        subject: failureKey,
        outcome: 'denied',
        detail: { reason: 'EMAIL_NOT_VERIFIED' },
      });
      res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Verify the email address on this account before signing in.',
      });
      return;
    }
    await repo.clearLoginFailures(pool, user.id);
    await repo.recordLoginAttempt(pool, { phone: failureKey, ip, outcome: 'success' });
    const token = sessionToken();
    const expiresAt = new Date(Date.now() + sessionDays * 24 * 60 * 60 * 1000);
    await repo.createSessionWithDevice(pool, {
      token,
      userId: user.id,
      expiresAt,
      userAgent: req.header('user-agent') ?? null,
      ip,
    });
    await repo.touchLastLogin(pool, user.id);
    await audit(pool, logger, {
      action: 'AUTH_LOGIN',
      actorUserId: user.id,
      actorPhone: user.phone,
      actorRole: user.role,
      subject: user.phone,
      ip,
    });
    const account = user.bank_id && user.account_number ? await network.account(user.bank_id as BankId, user.account_number) : null;
    res.json({
      token,
      user: userDto(user),
      balance: account ? { balanceMinor: account.balanceMinor, currency: account.currency } : null,
    });
  });

  // ---------------------------------------------------------------- registration
  /**
   * Registration creates the account but no session: an account that has not
   * confirmed its email cannot sign in, so it cannot hold a live token either.
   * The client sends the user to the verification screen and, once the code is
   * accepted, to sign-in.
   */
  app.post('/api/auth/register', async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const user = await createCustomer(
        { pool, network, logger },
        {
          phone: body.phone,
          email: body.email,
          fullName: body.fullName,
          password: body.password,
          bankId: body.bankId,
          openingBalanceMinor: 0,
          grantSignupBonus: true,
          actor: { role: 'user' },
        },
      );
      // Every account gets its transfer key at sign-up, so the first transfer
      // never waits on anything.
      try {
        await issueTransferKey({ pool, logger }, user);
      } catch (err) {
        logger.warn('transfer key could not be issued at registration', { error: String(err) });
      }
      const account = user.bank_id && user.account_number ? await network.account(user.bank_id as BankId, user.account_number) : null;
      const verificationRequired = process.env.EMAIL_VERIFICATION_REQUIRED === 'true';
      res.status(201).json({
        user: userDto(user),
        balance: account ? { balanceMinor: account.balanceMinor, currency: account.currency } : null,
        openingBalanceMinor: account ? account.balanceMinor : 0,
        verification: {
          required: verificationRequired && !user.email_verified,
          emailVerified: Boolean(user.email_verified),
          email: maskEmail(user.email),
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        res.status(err.status).json({ code: err.code, message: err.message });
        return;
      }
      if (err instanceof z.ZodError) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: describeZodIssue(err) });
        return;
      }
      next(err);
    }
  });

  // ---------------------------------------------------------------- password reset
  // One answer for every request: whether a number has an account is never revealed.
  const RESET_PURPOSE = OTP_PURPOSES.reset;
  const forgotAnswer = (expiresInSeconds: number) => ({
    sent: true,
    expiresInSeconds,
    message: 'If that account number exists, a code is on its way to the email on the account.',
  });

  app.post('/api/auth/forgot', async (req, res, next) => {
    try {
      const body = z
        .object({ accountNumber: z.string().min(6).max(24).optional(), identifier: z.string().min(6).max(24).optional() })
        .parse(req.body);
      const accountNumber = (body.identifier ?? body.accountNumber ?? '').replace(/\s/g, '');
      const user = await resolveIdentifier(pool, accountNumber);
      if (!user || !user.email) {
        await audit(pool, logger, {
          action: 'PASSWORD_RESET_REQUESTED',
          actorRole: 'anonymous',
          subject: accountNumber,
          outcome: 'denied',
          detail: { reason: user ? 'NO_EMAIL_ON_ACCOUNT' : 'NO_ACCOUNT' },
          ip: req.ip ?? null,
        });
        res.json(forgotAnswer(300));
        return;
      }
      const issued = await issueCode({ pool, logger, transport: mailTransport }, user, RESET_PURPOSE);
      await audit(pool, logger, {
        action: 'PASSWORD_RESET_REQUESTED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: 'anonymous',
        subject: accountNumber,
        detail: { issued: issued.ok, reason: issued.ok ? undefined : issued.code },
        ip: req.ip ?? null,
      });
      // Once a code has really been issued the screen may say which mailbox it
      // went to, masked, so the user can recognise their own address. Nothing
      // about the account is revealed before that point.
      res.json(
        issued.ok
          ? { ...forgotAnswer(issued.expiresInSeconds), email: maskEmail(user.email ?? '') }
          : forgotAnswer(300),
      );
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset', async (req, res, next) => {
    try {
      const body = z
        .object({
          accountNumber: z.string().min(6).max(120).optional(),
          identifier: z.string().min(6).max(120).optional(),
          code: z.string().regex(/^\d{6}$/),
          password: z.string().min(8).max(128),
        })
        .parse(req.body);
      const accountNumber = (body.identifier ?? body.accountNumber ?? '').replace(/\s/g, '');
      const user = await resolveIdentifier(pool, accountNumber);
      if (!user) {
        res.status(400).json({ code: 'OTP_INVALID', message: 'That code is not correct.' });
        return;
      }
      const check = await verifyCode({ pool }, user, RESET_PURPOSE, body.code);
      if (!check.ok) {
        res.status(check.status).json({ code: check.code, message: check.message });
        return;
      }
      await pool.query(`update users set password_hash = $2 where id = $1`, [user.id, hashPassword(body.password)]);
      await issueTransferKey({ pool, logger }, user);
      const ended = await repo.deleteAllSessions(pool, user.id);
      await audit(pool, logger, {
        action: 'PASSWORD_RESET',
        actorUserId: user.id,
        actorPhone: user.phone,
        subject: accountNumber,
        detail: { sessionsEnded: ended },
        ip: req.ip ?? null,
      });
      res.json({ ok: true, sessionsEnded: ended });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', requireUser, async (req: AuthedRequest, res) => {
    if (req.token) await repo.deleteSession(pool, req.token);
    await audit(pool, logger, {
      action: 'AUTH_LOGOUT',
      actorUserId: req.user?.id ?? null,
      actorPhone: req.user?.phone ?? null,
      actorRole: req.user?.role ?? 'user',
    });
    res.json({ ok: true });
  });

  // --------------------------------------------------------- password change
  // A signed-in customer proves the password they have, then sets a new one. The
  // rules are the registration rules, and every other session ends with the
  // change: taking a password back from a device you no longer hold is the whole
  // point of this screen.
  const changePasswordSchema = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
  });

  /** Mirrors web/src/lib/password.js: eight characters, and a capital or a digit. */
  const breaksPasswordRule = (value: string): boolean => {
    const hasCase = /[a-z]/.test(value) && /[A-Z]/.test(value);
    return value.length < 8 || !(hasCase || /\d/.test(value));
  };

  app.post('/api/me/password', requireUser, async (req: AuthedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'PASSWORD_RULE' });
      return;
    }
    const user = req.user!;
    const { currentPassword, newPassword } = parsed.data;
    const refuse = async (code: string) => {
      await audit(pool, logger, {
        action: 'PASSWORD_CHANGED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: user.account_number,
        outcome: 'denied',
        detail: { reason: code },
        ip: req.ip ?? null,
      });
      res.status(400).json({ code });
    };
    // A session that was stolen should not also be a free password oracle.
    const denials = await pool.query<{ count: string }>(
      `select count(*)::text as count from audit_log
        where actor_user_id = $1 and action = 'PASSWORD_CHANGED' and outcome = 'denied'
          and ts > now() - interval '15 minutes'`,
      [user.id],
    );
    if (Number(denials.rows[0]?.count ?? 0) >= 5) {
      res.status(429).json({ code: 'PASSWORD_ATTEMPTS', retryAfterSeconds: 900 });
      return;
    }
    if (!verifyPassword(currentPassword, user.password_hash)) {
      await refuse('PASSWORD_CURRENT_INVALID');
      return;
    }
    if (verifyPassword(newPassword, user.password_hash)) {
      await refuse('PASSWORD_UNCHANGED');
      return;
    }
    if (breaksPasswordRule(newPassword)) {
      await refuse('PASSWORD_TOO_WEAK');
      return;
    }
    await pool.query(`update users set password_hash = $2 where id = $1`, [user.id, hashPassword(newPassword)]);
    // A password change retires the transfer key: a stolen picture stops working.
    await issueTransferKey({ pool, logger }, user);
    const ended = req.token ? await repo.deleteOtherSessions(pool, user.id, req.token) : 0;
    await audit(pool, logger, {
      action: 'PASSWORD_CHANGED',
      actorUserId: user.id,
      actorPhone: user.phone,
      actorRole: user.role,
      subject: user.account_number,
      detail: { sessionsEnded: ended },
      ip: req.ip ?? null,
    });
    res.json({ ok: true, sessionsEnded: ended });
  });

  // ---------------------------------------------------------------- profile
  app.get('/api/me', requireUser, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const account =
      user.bank_id && user.account_number
        ? await network.account(user.bank_id as BankId, user.account_number)
        : { balanceMinor: 0, currency: 'EGP' };
    const [flag, alerts] = await Promise.all([
      repo.getActiveFlag(pool, user.account_number ?? ''),
      repo.listAlertsForAccount(pool, user.account_number ?? ''),
    ]);
    res.json({
      user: userDto(user),
      balance: { balanceMinor: account.balanceMinor, currency: account.currency, asOf: new Date().toISOString() },
      flagged: Boolean(flag),
      flag: flag ? { reason: flag.reason, flaggedAt: new Date(flag.flagged_at).toISOString(), alertId: flag.alert_id } : null,
      openAlerts: alerts.filter((a) => a.status === 'open').length,
      review: {
        state: user.review_state ?? REVIEW_STATE.clear,
        reason: user.review_reason ?? null,
        since: user.review_since ? new Date(user.review_since).toISOString() : null,
      },
    });
  });

  // ---------------------------------------------------------------- network status
  app.get('/api/network', requireUser, async (_req, res) => {
    const health = await network.health();
    res.json({ ...health, banks: health.banks.map((b) => ({ ...b, name: BANKS[b.id as BankId]?.name ?? b.name })) });
  });

  // ---------------------------------------------------------------- directory
  app.get('/api/resolve', requireUser, async (req, res) => {
    const phone = String(req.query.phone ?? '').trim();
    const name = String(req.query.name ?? '').trim();
    if (phone) {
      const found = await network.resolvePhone(normalizePhone(phone));
      if (!found) {
        res.status(404).json({ code: 'RECIPIENT_NOT_FOUND', message: 'لا يوجد حساب بهذا الرقم على شبكة المدفوعات' });
        return;
      }
      res.json({ recipient: found });
      return;
    }
    if (name) {
      const matches = await network.searchByName(name);
      res.json({ matches });
      return;
    }
    await audit(pool, logger, {
      action: 'SEARCH_REJECTED',
      actorUserId: (req as any).user?.id ?? null,
      actorPhone: (req as any).user?.phone ?? null,
      subject: String(req.query.phone ?? req.query.name ?? req.query.query ?? '').slice(0, 80),
      outcome: 'denied',
      detail: { reason: 'INVALID_QUERY', ip: req.ip ?? null },
      ip: req.ip ?? null,
    });
    res.status(400).json({ code: 'INVALID_QUERY', message: 'أدخل رقماً أو اسماً للبحث' });
  });

  // ---------------------------------------------------------------- beneficiaries
  app.get('/api/beneficiaries', requireUser, async (req: AuthedRequest, res) => {
    const rows = await repo.listBeneficiaries(pool, req.user!.id);
    res.json({
      beneficiaries: rows.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        bankId: row.bank_id,
        bankName: BANKS[row.bank_id as BankId]?.name ?? row.bank_id,
        accountNumber: row.account_number,
        maskedAccount: `•••• ${row.account_number.slice(-4)}`,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  });

  app.post('/api/beneficiaries', requireUser, async (req: AuthedRequest, res) => {
    const body = z.object({ phone: z.string().min(6) }).parse(req.body);
    const phone = normalizePhone(body.phone);
    if (!isValidEgyptianMobile(phone)) {
      res.status(400).json({ code: 'INVALID_PHONE', message: 'رقم هاتف غير صالح' });
      return;
    }
    const recipient = await network.resolvePhone(phone);
    if (!recipient) {
      res.status(404).json({ code: 'RECIPIENT_NOT_FOUND', message: 'لا يوجد حساب بهذا الرقم على شبكة المدفوعات' });
      return;
    }
    if (recipient.accountNumber === req.user!.account_number) {
      res.status(400).json({ code: 'SELF_TRANSFER', message: 'لا يمكن إضافة حسابك كمستفيد' });
      return;
    }
    const row = await repo.upsertBeneficiary(pool, {
      id: newId('ben'),
      userId: req.user!.id,
      name: recipient.fullName,
      phone: recipient.phone,
      bankId: recipient.bankId,
      accountNumber: recipient.accountNumber,
    });
    res.status(201).json({
      beneficiary: {
        id: row.id,
        name: row.name,
        phone: row.phone,
        bankId: row.bank_id,
        bankName: BANKS[row.bank_id as BankId]?.name ?? row.bank_id,
        accountNumber: row.account_number,
        maskedAccount: `•••• ${row.account_number.slice(-4)}`,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  });

  /** A saved number can be pointed at a different account; the network decides who it is. */
  app.patch('/api/beneficiaries/:id', requireUser, async (req: AuthedRequest, res) => {
    const body = z.object({ phone: z.string().min(6) }).parse(req.body);
    const phone = normalizePhone(body.phone);
    if (!isValidEgyptianMobile(phone)) {
      res.status(400).json({ code: 'INVALID_PHONE', message: 'رقم هاتف غير صالح' });
      return;
    }
    const recipient = await network.resolvePhone(phone);
    if (!recipient) {
      res.status(404).json({ code: 'RECIPIENT_NOT_FOUND', message: 'لا يوجد حساب بهذا الرقم على شبكة المدفوعات' });
      return;
    }
    if (recipient.accountNumber === req.user!.account_number) {
      res.status(400).json({ code: 'SELF_TRANSFER', message: 'لا يمكن إضافة حسابك كمستفيد' });
      return;
    }
    const row = await repo.updateBeneficiary(pool, req.user!.id, String(req.params.id), {
      name: recipient.fullName,
      phone: recipient.phone,
      bankId: recipient.bankId,
      accountNumber: recipient.accountNumber,
    });
    if (!row) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'المستفيد غير موجود' });
      return;
    }
    res.json({
      beneficiary: {
        id: row.id,
        name: row.name,
        phone: row.phone,
        bankId: row.bank_id,
        bankName: BANKS[row.bank_id as BankId]?.name ?? row.bank_id,
        accountNumber: row.account_number,
        maskedAccount: `•••• ${row.account_number.slice(-4)}`,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  });

  app.delete('/api/beneficiaries/:id', requireUser, async (req: AuthedRequest, res) => {
    const removed = await repo.deleteBeneficiary(pool, req.user!.id, String(req.params.id));
    if (!removed) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'المستفيد غير موجود' });
      return;
    }
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- transfers
  app.post('/api/transfers', requireUser, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const ip = req.ip ?? null;
    const body = transferSchema.parse(req.body);
    const amountMinor = toMinor(body.amount);
    const idempotencyKey = (req.header('idempotency-key') ?? '').trim() || null;

    // Two requests can arrive together with the same key: both miss the lookup
    // above, one insert wins and the other hits the unique index. The loser must
    // answer with the transfer that won, not a 500.
    const insertTransferOnce = async (input: Parameters<typeof repo.insertTransfer>[1]) => {
      try {
        return await repo.insertTransfer(pool, input);
      } catch (err: any) {
        if (input.idempotencyKey && (err?.code === '23505' || err?.constraint?.includes('idempotency'))) {
          const existing = await repo.findTransferByIdempotencyKey(pool, input.userId, input.idempotencyKey);
          if (existing) return existing;
        }
        throw err;
      }
    };

    if (amountMinor < TRANSFER_LIMITS.minMinor) {
      res.status(400).json({ code: 'AMOUNT_TOO_SMALL', message: 'أقل مبلغ للتحويل هو 1.00 ج.م' });
      return;
    }
    if (amountMinor > TRANSFER_LIMITS.maxMinor) {
      res.status(400).json({ code: 'AMOUNT_TOO_LARGE', message: 'أقصى مبلغ للتحويل الواحد هو 50,000.00 ج.م' });
      return;
    }

    if (idempotencyKey) {
      const existing = await repo.findTransferByIdempotencyKey(pool, user.id, idempotencyKey);
      if (existing) {
        const account = await network.account(user.bank_id as BankId, user.account_number);
        res.json({ transfer: transferDto(existing, user.account_number), balance: { balanceMinor: account.balanceMinor, currency: account.currency } });
        return;
      }
    }

    let recipientName: string;
    let recipientPhone: string | null = null;
    let recipientBank: BankId;
    let recipientAccount: string;

    if (body.beneficiaryId) {
      const beneficiary = await repo.findBeneficiary(pool, user.id, body.beneficiaryId);
      if (!beneficiary) {
        res.status(404).json({ code: 'BENEFICIARY_NOT_FOUND', message: 'المستفيد غير موجود' });
        return;
      }
      const fresh = await network.resolvePhone(beneficiary.phone ?? '');
      recipientName = fresh?.fullName ?? beneficiary.name;
      recipientPhone = beneficiary.phone;
      recipientBank = (fresh?.bankId ?? beneficiary.bank_id) as BankId;
      recipientAccount = fresh?.accountNumber ?? beneficiary.account_number;
    } else {
      const phone = normalizePhone(body.phone ?? '');
      if (!isValidEgyptianMobile(phone)) {
        res.status(400).json({ code: 'INVALID_PHONE', message: 'رقم هاتف غير صالح' });
        return;
      }
      const recipient = await network.resolvePhone(phone);
      if (!recipient) {
        await audit(pool, logger, {
          action: 'TRANSFER_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: phone,
          outcome: 'denied',
          detail: { reason: 'RECIPIENT_NOT_FOUND', toPhone: phone, amountMinor },
          ip: req.ip ?? null,
        });
        res.status(404).json({ code: 'RECIPIENT_NOT_FOUND', message: 'لا يوجد حساب بهذا الرقم على شبكة المدفوعات' });
        return;
      }
      recipientName = recipient.fullName;
      recipientPhone = recipient.phone;
      recipientBank = recipient.bankId;
      recipientAccount = recipient.accountNumber;
    }

    if (recipientAccount === user.account_number) {
      res.status(400).json({ code: 'SELF_TRANSFER', message: 'لا يمكنك التحويل إلى حسابك نفسه' });
      return;
    }

    const outcome = await repo.withAccountLock(pool, user.account_number, async () => {
      const flag = await repo.getActiveFlag(pool, user.account_number);
      if (flag) {
        const alert = flag.alert_id ? await repo.findAlert(pool, flag.alert_id) : null;
        return {
          status: 423 as const,
          body: {
            code: 'ACCOUNT_FLAGGED',
            message: 'التحويلات موقوفة على هذا الحساب للمراجعة الأمنية. راجع التنبيهات.',
            alert: alert ? alertDto(alert) : null,
          },
        };
      }

      // An account in review does not move money until an operator clears it.
      if (user.review_state && user.review_state !== REVIEW_STATE.clear) {
        return {
          status: 423 as const,
          body: {
            code: 'ACCOUNT_UNDER_REVIEW',
            message: 'This account is under security review, so transfers are paused until an operator clears it.',
            review: { state: user.review_state, reason: user.review_reason ?? null },
          },
        };
      }

      // 0) daily allowance: refused before anything moves
      const limitMinor = effectiveLimitMinor(user);
      const alreadySent = await sentTodayMinor(pool, user.account_number);
      if (alreadySent + amountMinor > limitMinor) {
        const reset = new Date();
        reset.setHours(24, 0, 0, 0);
        await audit(pool, logger, {
          action: 'TRANSFER_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: user.account_number,
          outcome: 'denied',
          detail: { code: 'DAILY_LIMIT_EXCEEDED', amountMinor, limitMinor, sentMinor: alreadySent },
        });
        return {
          status: 409 as const,
          body: {
            code: 'DAILY_LIMIT_EXCEEDED',
            message: 'This transfer is more than the allowance left for today.',
            limitMinor,
            sentMinor: alreadySent,
            remainingMinor: Math.max(0, limitMinor - alreadySent),
            resetsAt: reset.toISOString(),
          },
        };
      }

      // 1) balance check against the source bank (authoritative balance lives there)
      const account = await network.account(user.bank_id as BankId, user.account_number);
      if (account.balanceMinor < amountMinor) {
        return {
          status: 409 as const,
          body: { code: 'INSUFFICIENT_FUNDS', message: 'الرصيد غير كافٍ لإتمام التحويل', balanceMinor: account.balanceMinor },
        };
      }

      // The transfer key stands where the emailed code used to be: the picture
      // carries this account's identity and a token only the current key holds.
      if (!body.keyImage) {
        return {
          status: 428 as const,
          body: {
            code: 'KEY_REQUIRED',
            message: 'Upload your FYNZA transfer key image to send this transfer.',
            keyPage: '/key',
          },
        };
      }
      const keyCheck = await verifyTransferKey(pool, user, Buffer.from(body.keyImage.replace(/^data:[^,]+,/, ''), 'base64'));
      if (!keyCheck.ok) {
        await audit(pool, logger, {
          action: 'TRANSFER_KEY_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: recipientAccount,
          outcome: 'denied',
          detail: { code: keyCheck.code, amountMinor, toAccount: recipientAccount },
          ip: req.ip ?? null,
        });
        return { status: 403 as const, body: { code: keyCheck.code, message: keyCheck.message } };
      }
      await audit(pool, logger, {
        action: 'TRANSFER_KEY_ACCEPTED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: recipientAccount,
        detail: { keyId: keyCheck.keyId, amountMinor, toAccount: recipientAccount },
        ip: req.ip ?? null,
      });

      // 2) the rules decide. There is no second engine and no model in this path:
      // every decision a customer meets comes from the rules an operator can see
      // and change on the settings page. The old distinct-recipients engine used
      // to refuse transfers here and flag accounts before these rules were asked,
      // which meant a payment could be blocked by something nobody could inspect.
      // 2b) the rules. One call, and it is the same code the simulator runs, so a
      // real payment is judged by exactly the rules an operator can see and
      // change on the settings page. High stops the money here. Medium lets it
      // settle and leaves a case for review afterwards. Low is written down and
      // nothing else happens.
      const accountAgeDays = (Date.now() - new Date(user.created_at).getTime()) / 86_400_000;
      const ruleHit = await evaluateRules({
        pool,
        fromAccount: user.account_number,
        toAccount: recipientAccount,
        amountMinor,
        accountAgeDays,
      });

      if (ruleHit && ruleHit.severity === 'high') {
        const held = await insertTransferOnce({
          id: newId('trf'),
          reference: transferReference(),
          userId: user.id,
          idempotencyKey,
          fromBank: user.bank_id,
          fromAccount: user.account_number,
          fromName: user.full_name,
          toBank: recipientBank,
          toAccount: recipientAccount,
          toName: recipientName,
          toPhone: recipientPhone,
          amountMinor,
          currency: 'EGP',
          note: body.note ?? null,
          status: 'held',
        });
        const alert = await recordHold(pool, {
          userId: user.id,
          accountNumber: user.account_number,
          transferId: held.id,
          amountMinor,
          toAccount: recipientAccount,
          rule: ruleHit.rule,
          reasons: [ruleHit.reason],
          transferIds: ruleHit.transferIds,
          facts: ruleHit.facts,
          facts: ruleHit.facts,
          severity: 'high',
        });
        await audit(pool, logger, {
          action: 'RISK_HELD',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: held.reference,
          outcome: 'denied',
          detail: { alertId: alert.id, rule: ruleHit.rule, reasons: [ruleHit.reason], amountMinor, toAccount: recipientAccount },
          ip: req.ip ?? null,
        });
        bus.publish(user.id, { type: 'transfer', payload: transferDto(held, user.account_number) });
        return {
          status: 202 as const,
          body: {
            code: 'TRANSFER_HELD',
            message: 'This transfer is held for a security check. An operator reviews it, and nothing has left your account yet.',
            risk: { rule: ruleHit.rule, reasons: [ruleHit.reason] },
            transfer: transferDto(held, user.account_number),
          },
        };
      }

      if (ruleHit && ruleHit.severity === 'low') {
        await audit(pool, logger, {
          action: 'RISK_LOGGED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: user.account_number,
          detail: { rule: ruleHit.rule, reasons: [ruleHit.reason], amountMinor, toAccount: recipientAccount },
          ip: req.ip ?? null,
        });
      }

      // 3) send it over the IPN
      const reference = transferReference();
      const transfer = await insertTransferOnce({
        id: newId('trf'),
        reference,
        userId: user.id,
        idempotencyKey,
        fromBank: user.bank_id,
        fromAccount: user.account_number,
        fromName: user.full_name,
        toBank: recipientBank,
        toAccount: recipientAccount,
        toName: recipientName,
        toPhone: recipientPhone,
        amountMinor,
        currency: 'EGP',
        note: body.note ?? null,
        status: 'pending',
      });

      let settlement;
      try {
        settlement = await network.sendTransfer({
          reference,
          from: { bankId: user.bank_id as BankId, accountNumber: user.account_number, holderName: user.full_name },
          to: { bankId: recipientBank, accountNumber: recipientAccount },
          amountMinor,
          currency: 'EGP',
          note: body.note,
        });
      } catch (err) {
        const upstream = err as UpstreamError;
        const failed = await repo.failTransfer(pool, transfer.id, {
          code: upstream.code ?? 'NETWORK_ERROR',
          reason: upstream.message ?? 'تعذر إتمام التحويل على شبكة المدفوعات',
        });
        await audit(pool, logger, {
          action: 'TRANSFER_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: failed.reference,
          outcome: 'error',
          detail: { code: failed.failure_code, amountMinor, transferId: failed.id },
        });
        bus.publish(user.id, { type: 'transfer', payload: transferDto(failed, user.account_number) });
        return {
          status: 502 as const,
          body: { code: failed.failure_code, message: failed.failure_reason, transfer: transferDto(failed, user.account_number) },
        };
      }

      if (settlement.status !== 'settled') {
        const failed = await repo.failTransfer(pool, transfer.id, {
          code: settlement.failureCode ?? 'SETTLEMENT_FAILED',
          reason: settlement.failureReason ?? 'لم يتم تسوية التحويل',
          latencyMs: settlement.latencyMs,
        });
        await audit(pool, logger, {
          action: 'TRANSFER_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: failed.reference,
          outcome: 'error',
          detail: { code: failed.failure_code, amountMinor, transferId: failed.id },
        });
        bus.publish(user.id, { type: 'transfer', payload: transferDto(failed, user.account_number) });
        return {
          status: 422 as const,
          body: { code: failed.failure_code, message: failed.failure_reason, transfer: transferDto(failed, user.account_number) },
        };
      }

      const settled = await repo.settleTransfer(pool, transfer.id, { ipnSettlementId: settlement.settlementId, latencyMs: settlement.latencyMs });
      await audit(pool, logger, {
        action: 'TRANSFER_SETTLED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: settled.reference,
        detail: {
          transferId: settled.id,
          amountMinor,
          fromBank: settled.from_bank,
          toBank: settled.to_bank,
          settlementId: settlement.settlementId,
          latencyMs: settlement.latencyMs,
        },
      });
      if (ruleHit && ruleHit.severity === 'medium') {
        const alert = await recordHold(pool, {
          userId: user.id,
          accountNumber: user.account_number,
          transferId: settled.id,
          amountMinor,
          toAccount: recipientAccount,
          rule: ruleHit.rule,
          reasons: [ruleHit.reason],
          transferIds: ruleHit.transferIds,
          facts: ruleHit.facts,
          severity: 'medium',
          kind: 'REVIEW_ONLY',
        });
        await audit(pool, logger, {
          action: 'RISK_FLAGGED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: settled.reference,
          detail: { alertId: alert.id, rule: ruleHit.rule, reasons: [ruleHit.reason], amountMinor, toAccount: recipientAccount },
          ip: req.ip ?? null,
        });
        bus.publish(user.id, { type: 'alert', payload: { id: alert.id, rule: ruleHit.rule, severity: 'medium', transferId: settled.id, amountMinor, kind: 'REVIEW_ONLY' } });
      }

      const senderBalance = await network.account(user.bank_id as BankId, user.account_number);

      bus.publish(user.id, { type: 'transfer', payload: transferDto(settled, user.account_number) });
      bus.publish(user.id, { type: 'balance', payload: { balanceMinor: senderBalance.balanceMinor, currency: senderBalance.currency } });

      const recipientUser = await repo.findUserByAccount(pool, recipientAccount);

      // Receipts to both parties. Fire and forget: mail never delays or blocks a payment.
      const money = (minor: number) => (minor / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const shared = {
        amount: money(amountMinor),
        currency: 'EGP',
        reference: settled.reference,
        status: 'Settled',
        fromBank: BANKS[settled.from_bank as BankId]?.name ?? settled.from_bank,
        toBank: BANKS[settled.to_bank as BankId]?.name ?? settled.to_bank,
        fromAccount: settled.from_account,
        toAccount: settled.to_account,
        when: new Date(settled.settled_at ?? settled.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }),
        note: settled.note,
      };
      const receipts = [];
      if (user.email) {
        receipts.push(
          mailTransport.send({
            to: user.email,
            attachments: [logoAttachment()],
            ...buildTransferEmail({
              ...shared,
              kind: 'debit',
              partyName: user.full_name,
              counterpartyName: settled.to_name,
              balanceAfter: `${money(senderBalance.balanceMinor)} EGP`,
            }),
          }),
        );
      }
      if (recipientUser?.email) {
        receipts.push(
          mailTransport.send({
            to: recipientUser.email,
            attachments: [logoAttachment()],
            ...buildTransferEmail({
              ...shared,
              kind: 'credit',
              partyName: recipientUser.full_name,
              counterpartyName: settled.from_name || user.full_name,
            }),
          }),
        );
      }
      if (receipts.length) {
        void Promise.allSettled(receipts).then((results) => {
          results.forEach((result, index) => {
            if (result.status === 'rejected') logger.warn(`transfer receipt ${index} failed: ${(result.reason as Error)?.message ?? 'unknown'}`);
          });
        });
      }

      if (recipientUser) {
        const recipientBalance = await network.account(recipientUser.bank_id as BankId, recipientUser.account_number);
        bus.publish(recipientUser.id, { type: 'transfer', payload: transferDto(settled, recipientUser.account_number) });
        bus.publish(recipientUser.id, { type: 'balance', payload: { balanceMinor: recipientBalance.balanceMinor, currency: recipientBalance.currency } });
      }

      return {
        status: 201 as const,
        body: {
          transfer: transferDto(settled, user.account_number),
          balance: { balanceMinor: senderBalance.balanceMinor, currency: senderBalance.currency },
          settlement: { id: settlement.settlementId, latencyMs: settlement.latencyMs },
        },
      };
    });

    res.status(outcome.status).json(outcome.body);
  });


// Walking transfer ids that are not yours is a probe, and one probe is noise:
// what matters is a burst. This counts the denials this account has collected
// and raises one review alert when the burst crosses the line, so the queue
// learns about it without an operator watching the audit log.
const PROBE_WINDOW_MINUTES = 10;
const PROBE_THRESHOLD = 5;

async function raiseProbeBurstAlert(
  pool: Pool,
  logger: Logger,
  input: { userId: string; accountNumber: string | null; phone: string },
): Promise<void> {
  const counted = await pool.query<{ n: string }>(
    `select count(*)::text as n from audit_log
      where action = 'TRANSFER_PROBE_DENIED' and actor_phone = $1
        and ts > now() - interval '10 minutes'`,
    [input.phone],
  );
  const probes = Number(counted.rows[0]?.n ?? 0);
  if (probes < PROBE_THRESHOLD) return;
  const open = await pool.query(
    `select 1 from security_alerts where rule = 'PROBE_BURST' and customer_phone = $1
      and status = 'open' and created_at > now() - interval '10 minutes' limit 1`,
    [input.phone],
  );
  if (open.rowCount) return;
  await pool.query(
    `insert into security_alerts (id, user_id, account_number, rule, detail, customer_name, customer_phone)
     values ($1,$2,$3,$4,$5,(select full_name from users where id=$2),(select phone from users where id=$2))`,
    [
      newId('sal'),
      input.userId,
      input.accountNumber,
      'PROBE_BURST',
      JSON.stringify({
        kind: 'REVIEW_ONLY',
        rule: 'PROBE_BURST',
        facts: { probes, windowMinutes: PROBE_WINDOW_MINUTES },
        reasons: ['this account asked for transfer ids it does not own, repeatedly, inside ten minutes'],
        severity: 'medium',
        simulated: false,
      }),
    ],
  );
  logger.warn('probe burst alert raised', { phone: input.phone, probes });
}

  app.get('/api/transfers/:id', requireUser, async (req: AuthedRequest, res) => {
    const row = await repo.findTransferById(pool, String(req.params.id));
    if (!row || (row.from_account !== req.user!.account_number && row.to_account !== req.user!.account_number)) {
      // Walking transfer ids is a probe: log it against the requester.
      await audit(pool, logger, {
        action: 'TRANSFER_PROBE_DENIED',
        actorUserId: req.user!.id,
        actorPhone: req.user!.phone,
        subject: String(req.params.id),
        outcome: 'denied',
        detail: { reason: row ? 'NOT_OWNER' : 'NOT_FOUND', ip: req.ip ?? null },
        ip: req.ip ?? null,
      });
      await raiseProbeBurstAlert(pool, logger, {
        userId: req.user!.id,
        accountNumber: req.user!.account_number ?? null,
        phone: req.user!.phone,
      });
      res.status(404).json({ code: 'NOT_FOUND', message: 'التحويل غير موجود' });
      return;
    }
    res.json({ transfer: transferDto(row, req.user!.account_number) });
  });

  /** How long one PIN entry keeps the history readable on the server. */
  const HISTORY_UNLOCK_MINUTES = 5;

  const historyUnlocked = async (user: any): Promise<boolean> => {
    const { rows } = await pool.query<{ fresh: boolean }>(
      `select coalesce(pin_verified_at > now() - ($2 || ' minutes')::interval, false) as fresh from users where id = $1`,
      [user.id, String(HISTORY_UNLOCK_MINUTES)],
    );
    return Boolean(rows[0]?.fresh);
  };

  app.get('/api/transactions', requireUser, async (req: AuthedRequest, res) => {
    const user = req.user!;
    // The customer's own history is behind the same PIN as the balance.
    if (!(await historyUnlocked(user))) {
      res.status(403).json({ code: 'PIN_REQUIRED', message: 'Enter your 4-digit PIN to see your history.' });
      return;
    }
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
    const rows = await repo.listTransfersForAccount(pool, user.account_number, limit);
    // Whole-period aggregate over the ledger, not a sum of the page above.
    const summary = await pool.query<{ out_minor: string; in_minor: string; n: string; open_n: string }>(
      `select
         coalesce(sum(case when from_account = $1 then amount_minor::numeric end), 0)::text as out_minor,
         coalesce(sum(case when to_account = $1 then amount_minor::numeric end), 0)::text as in_minor,
         count(*)::text as n,
         count(*) filter (where status <> 'settled')::text as open_n
       from transfers
       where (from_account = $1 or to_account = $1) and created_at >= now() - interval '30 days'`,
      [user.account_number],
    );
    const sm = summary.rows[0] ?? { out_minor: '0', in_minor: '0', n: '0', open_n: '0' };
    res.json({
      transactions: rows.map((row) => transferDto(row, user.account_number)),
      summary: {
        windowDays: 30,
        outMinor: Math.round(Number(sm.out_minor) || 0),
        inMinor: Math.round(Number(sm.in_minor) || 0),
        count: Number(sm.n) || 0,
        openCount: Number(sm.open_n) || 0,
      },
    });
  });

  // ---------------------------------------------------------------- deposits & withdrawals
  const cashSchema = z.object({ amount: z.number().positive().max(1_000_000), note: z.string().max(140).optional() });

  function cashReference(prefix: string) {
    return `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  async function recordCashMovement(input: {
    userId: string;
    bankId: BankId;
    accountNumber: string;
    holderName: string;
    amountMinor: number;
    note?: string | null;
    kind: 'deposit' | 'withdrawal';
    status: 'pending' | 'settled';
    reference: string;
  }) {
    const deposit = input.kind === 'deposit';
    await pool.query(
      `insert into transfers (id, reference, user_id, from_bank, from_account, from_name, to_bank, to_account, to_name, to_phone, amount_minor, currency, note, status, settled_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,null,$10,'EGP',$11,$12,$13)`,
      [
        newId('trf'),
        input.reference,
        input.userId,
        deposit ? 'cash' : input.bankId,
        deposit ? 'CASH' : input.accountNumber,
        deposit ? 'Cash deposit' : input.holderName,
        deposit ? input.bankId : 'cash',
        deposit ? input.accountNumber : 'CASH',
        deposit ? input.holderName : 'Cash withdrawal',
        input.amountMinor,
        input.note ?? null,
        input.status,
        input.status === 'settled' ? new Date() : null,
      ],
    );
  }

  function cashEmail(input: {
    to: string;
    kind: 'deposit' | 'withdrawal';
    partyName: string;
    amountMinor: number;
    reference: string;
    status: string;
    balanceAfterMinor?: number;
    note?: string | null;
  }) {
    const money = (minor: number) => (minor / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return mailTransport.send({
      to: input.to,
      attachments: [logoAttachment()],
      ...buildTransferEmail({
        amount: money(input.amountMinor),
        currency: 'EGP',
        reference: input.reference,
        status: input.status,
        fromBank: input.kind === 'deposit' ? 'FYNZA cash desk' : 'Nile Bank',
        toBank: input.kind === 'deposit' ? 'Nile Bank' : 'FYNZA cash desk',
        fromAccount: input.kind === 'deposit' ? 'CASH' : 'account',
        toAccount: input.kind === 'deposit' ? 'account' : 'CASH',
        when: new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }),
        note: input.note ?? undefined,
        kind: input.kind === 'deposit' ? 'credit' : 'debit',
        partyName: input.partyName,
        counterpartyName: input.kind === 'deposit' ? 'Cash deposit' : 'Cash withdrawal',
        balanceAfter: input.balanceAfterMinor === undefined ? undefined : `${money(input.balanceAfterMinor)} EGP`,
      }),
    });
  }

  app.post('/api/me/deposit', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const body = cashSchema.parse(req.body);
      if (user.status !== 'active') {
        res.status(403).json({ code: 'ACCOUNT_FLAGGED', message: 'This account cannot move money right now.' });
        return;
      }
      if (user.review_state && user.review_state !== REVIEW_STATE.clear) {
        res.status(423).json({
          code: 'ACCOUNT_UNDER_REVIEW',
          message: 'This account is under security review, so cash movements are paused until an operator clears it.',
          review: { state: user.review_state, reason: user.review_reason ?? null },
        });
        return;
      }
      const amountMinor = Math.round(body.amount * 100);
      const reference = cashReference('DP');
      const credited = await network.credit(user.bank_id as BankId, {
        accountNumber: user.account_number,
        reference,
        amountMinor,
        counterpartyName: 'Cash deposit',
        note: body.note,
      });
      await recordCashMovement({
        userId: user.id,
        bankId: user.bank_id as BankId,
        accountNumber: user.account_number,
        holderName: user.full_name,
        amountMinor,
        note: body.note,
        kind: 'deposit',
        status: 'settled',
        reference,
      });
      bus.publish(user.id, { type: 'balance', payload: { balanceMinor: credited.balanceAfterMinor, currency: credited.currency } });
      await audit(pool, logger, {
        action: 'DEPOSIT_MADE',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: reference,
        detail: { amountMinor },
        ip: req.ip ?? null,
      });
      if (user.email) {
        void cashEmail({
          to: user.email,
          kind: 'deposit',
          partyName: user.full_name,
          amountMinor,
          reference,
          status: 'Settled',
          balanceAfterMinor: credited.balanceAfterMinor,
          note: body.note,
        }).catch((err) => logger.warn(`deposit receipt failed: ${(err as Error)?.message ?? 'unknown'}`));
      }
      res.status(201).json({ reference, amountMinor, balanceMinor: credited.balanceAfterMinor, status: 'settled' });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/withdraw', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const body = cashSchema.parse(req.body);
      if (user.status !== 'active') {
        res.status(403).json({ code: 'ACCOUNT_FLAGGED', message: 'This account cannot move money right now.' });
        return;
      }
      if (user.review_state && user.review_state !== REVIEW_STATE.clear) {
        res.status(423).json({
          code: 'ACCOUNT_UNDER_REVIEW',
          message: 'This account is under security review, so cash movements are paused until an operator clears it.',
          review: { state: user.review_state, reason: user.review_reason ?? null },
        });
        return;
      }
      const amountMinor = Math.round(body.amount * 100);
      const limitMinor = effectiveLimitMinor(user);
      if (amountMinor > limitMinor) {
        res.status(409).json({
          code: 'ABOVE_WITHDRAWAL_LIMIT',
          message: 'ABOVE_WITHDRAWAL_LIMIT',
          limitMinor,
        });
        return;
      }
      const account = await network.account(user.bank_id as BankId, user.account_number);
      if (amountMinor > account.balanceMinor) {
        res.status(409).json({ code: 'INSUFFICIENT_FUNDS', message: 'INSUFFICIENT_FUNDS' });
        return;
      }
      const reference = cashReference('WD');
      const debited = await network.debit(user.bank_id as BankId, {
        accountNumber: user.account_number,
        reference,
        amountMinor,
        counterpartyName: 'Cash withdrawal',
        note: body.note,
      });
      await recordCashMovement({
        userId: user.id,
        bankId: user.bank_id as BankId,
        accountNumber: user.account_number,
        holderName: user.full_name,
        amountMinor,
        note: body.note,
        kind: 'withdrawal',
        status: 'settled',
        reference,
      });
      bus.publish(user.id, { type: 'balance', payload: { balanceMinor: debited.balanceAfterMinor, currency: debited.currency } });
      await audit(pool, logger, {
        action: 'WITHDRAWAL_MADE',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: reference,
        detail: { amountMinor, limitMinor },
        ip: req.ip ?? null,
      });
      if (user.email) {
        void cashEmail({
          to: user.email,
          kind: 'withdrawal',
          partyName: user.full_name,
          amountMinor,
          reference,
          status: 'Settled',
          balanceAfterMinor: debited.balanceAfterMinor,
          note: body.note,
        }).catch((err) => logger.warn(`withdrawal receipt failed: ${(err as Error)?.message ?? 'unknown'}`));
      }
      res.status(201).json({ reference, amountMinor, balanceMinor: debited.balanceAfterMinor, status: 'settled', limitMinor });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------- statement export
  app.post('/api/me/statement', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const days = Math.min(Math.max(Number(req.body?.days ?? 30) || 30, 1), 90);
      const to = new Date();
      const from = new Date(to.getTime() - days * 86_400_000);
      if (!storageAvailable()) {
        res.status(503).json({ code: 'STORAGE_UNAVAILABLE', message: 'Statement storage is not configured on this server.' });
        return;
      }
      const rows = (await repo.listTransfersForAccount(pool, user.account_number, 400)).filter(
        (row) => new Date(row.created_at) >= from,
      );
      const account = await network.account(user.bank_id as BankId, user.account_number);
      const generatedAt = new Date();
      const pdf = buildStatement({
        fullName: user.full_name,
        accountNumber: user.account_number,
        bankName: BANKS[user.bank_id as BankId]?.name ?? user.bank_id,
        phone: user.phone,
        balanceMinor: account.balanceMinor,
        rows,
        generatedAt,
        from,
        to,
      });
      const key = `receipts/${user.id}/statements/statement-${generatedAt.toISOString().replace(/[:.]/g, '-')}.pdf`;
      await putObject(key, pdf, 'application/pdf');
      const url = await presignGet(key, 900);
      await audit(pool, logger, {
        action: 'STATEMENT_EXPORTED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: key,
        detail: { rows: rows.length, days, bytes: pdf.length },
        ip: req.ip ?? null,
      });
      res.json({ url, key, expiresInSeconds: 900, rows: rows.length, bytes: pdf.length, from: from.toISOString(), to: to.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------- receive by QR
  app.get('/api/me/qr', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const origin = process.env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.get('host')}`;
      const payload = `${origin}/transfer?to=${encodeURIComponent(user.phone)}&bank=${encodeURIComponent(user.bank_id)}&name=${encodeURIComponent(user.full_name)}`;
      const svg = await QRCode.toString(payload, {
        type: 'svg',
        margin: 1,
        width: 280,
        errorCorrectionLevel: 'M',
        color: { dark: '#0E1B3D', light: '#FFFFFF' },
      });
      res.json({ payload, svg, accountNumber: user.account_number, bankId: user.bank_id, bankName: BANKS[user.bank_id as BankId]?.name ?? user.bank_id, name: user.full_name });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------- alerts
  app.get('/api/alerts', requireUser, async (req: AuthedRequest, res) => {
    const rows = await repo.listAlertsForAccount(pool, req.user!.account_number);
    const flag = await repo.getActiveFlag(pool, req.user!.account_number);
    res.json({
      alerts: rows.map(alertDto),
      flagged: Boolean(flag),
      flag: flag ? { reason: flag.reason, flaggedAt: new Date(flag.flagged_at).toISOString(), alertId: flag.alert_id } : null,
    });
  });

  app.post('/api/alerts/:id/release', requireUser, async (req: AuthedRequest, res) => {
    if (!DEMO_MODE) {
      res.status(403).json({ code: 'FORBIDDEN', message: 'رفع الإيقاف متاح لفريق العمليات فقط' });
      return;
    }
    const alert = await repo.findAlert(pool, String(req.params.id));
    if (!alert || alert.account_number !== req.user!.account_number) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'التنبيه غير موجود' });
      return;
    }
    const released = await repo.releaseAlert(pool, alert.id);
    await repo.releaseFlag(pool, alert.account_number);
    if (released) bus.publish(req.user!.id, { type: 'alert.released', payload: alertDto(released) });
    res.json({ alert: released ? alertDto(released) : null, flagged: false });
  });

  // ---------------------------------------------------------------- demo helpers
  app.get('/api/demo/accounts', async (_req, res) => {
    if (!DEMO_MODE) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'وضع العرض غير مفعّل' });
      return;
    }
    const users = await repo.listUsers(pool);
    const accounts = await Promise.all(
      users.map(async (user) => {
        try {
          const account = await network.account(user.bank_id as BankId, user.account_number);
          return {
            phone: user.phone,
            fullName: user.full_name,
            bankId: user.bank_id,
            bankName: BANKS[user.bank_id as BankId]?.name ?? user.bank_id,
            balanceMinor: account.balanceMinor,
            password: SEEDED_PASSWORD,
          };
        } catch {
          return null;
        }
      }),
    );
    res.json({ accounts: accounts.filter(Boolean) });
  });

  app.post('/api/demo/reset', requireUser, async (req: AuthedRequest, res) => {
    if (!DEMO_MODE) {
      res.status(403).json({ code: 'FORBIDDEN', message: 'وضع العرض غير مفعّل' });
      return;
    }
    const users = await repo.listUsers(pool);
    const accountNumbers = users.map((u) => u.account_number);
    await repo.clearSeedState(pool, accountNumbers);
    for (const user of users) {
      const account = await network.account(user.bank_id as BankId, user.account_number);
      bus.publish(user.id, { type: 'balance', payload: { balanceMinor: account.balanceMinor, currency: account.currency } });
    }
    res.json({ ok: true, clearedAccounts: accountNumbers.length });
  });

  // ---------------------------------------------------------------- live events
  app.get('/api/events', async (req, res) => {
    const token = String(req.query.token ?? '');
    const user = token ? await repo.getSessionUser(pool, token) : null;
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'جلسة غير صالحة' });
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'hello', payload: { userId: user.id } })}\n\n`);
    const unsubscribe = bus.subscribe(user.id, res);
    req.on('close', () => {
      unsubscribe();
    });
  });

  /**
   * The image that authorises a transfer. Issued once per account, downloadable
   * at any time while it is current, and replaceable on demand. The image is
   * built here and sent; nothing about it is stored except the token's hash.
   */
  const sendKey = async (res: Response, user: any, fresh: boolean) => {
    const current = await activeKey(pool, user.id);
    if (!fresh && current) {
      // Re-downloading: the token cannot be read back from its hash, so a
      // download re-issues only when the caller asks for a new key.
      res.json({ exists: true, keyId: current.id, issuedAt: current.issuedAt.toISOString() });
      return;
    }
    const issued = await issueTransferKey({ pool, logger }, user);
    await audit(pool, logger, {
      action: 'TRANSFER_KEY_ISSUED',
      actorUserId: user.id,
      actorPhone: user.phone,
      actorRole: user.role,
      subject: issued.id,
      detail: { rotated: Boolean(current) },
    });
    res.json({
      exists: true,
      keyId: issued.id,
      issuedAt: issued.issuedAt.toISOString(),
      image: `data:image/png;base64,${issued.image.toString('base64')}`,
    });
  };

  app.get('/api/me/key', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      await sendKey(res, req.user!, false);
    } catch (err) {
      next(err);
    }
  });

  /**
   * Demo only. The customer app needs a key image to walk a transfer on a phone
   * that has never held one, and the real path needs an emailed code the seeded
   * addresses cannot receive. With DEMO_MODE off this route is never registered,
   * so a real deployment cannot probe it. It serves the signed-in customer's own
   * key and nothing else, rotates the previous image, and logs itself as a demo
   * fetch so the audit trail reads honestly.
   */
  if (DEMO_MODE) {
    app.get('/api/me/key/demo', requireUser, async (req: AuthedRequest, res, next) => {
      try {
        const user = req.user!;
        if (!user.account_number || user.role === 'admin') {
          res.status(404).json({ code: 'NOT_A_CUSTOMER', message: 'No customer account on this session.' });
          return;
        }
        const before = await activeKey(pool, user.id);
        await sendKey(res, user, true);
        try {
          await audit(pool, logger, {
            action: 'DEMO_KEY_FETCH',
            actorUserId: user.id,
            actorPhone: user.phone,
            actorRole: user.role,
            subject: user.account_number,
            detail: { demoMode: true, rotatedFrom: before ? before.id : null, forAccount: user.account_number },
            ip: req.ip ?? null,
          });
        } catch (auditErr) {
          logger.warn('demo key fetch could not be audited', { error: String(auditErr) });
        }
      } catch (err) {
        next(err);
      }
    });
  }

  /**
   * Asking for a key is asking for a new picture that can move money, so it costs
   * a code by email first. The old key stays live until the code is confirmed:
   * a half-finished request must never lock a customer out of their own account.
   */
  /** One emailed code, whichever action asked for it. */
  const sendEmailCode = async (user: any, purpose: 'key_issue' | 'pin_reset') => {
    if (!user.email) {
      return {
        ok: false as const,
        status: 409,
        code: 'EMAIL_REQUIRED',
        message: 'Add an email address to your account first: the code is sent there.',
      };
    }
    const rowId = newId('otp');
    const code = codeForRow(rowId);
    await pool.query(`update otp_codes set consumed_at = now() where phone = $1 and purpose = $2 and consumed_at is null`, [user.phone, purpose]);
    await pool.query(
      `insert into otp_codes (id, phone, user_id, purpose, code_hash, expires_at)
       values ($1,$2,$3,$4,$5, now() + ($6 || ' seconds')::interval)`,
      [rowId, user.phone, user.id, purpose, codeHash(user.phone, code), String(OTP_TTL_SECONDS)],
    );
    // Test data only. Accounts flagged is_test_data have the code they were issued
    // captured here, so a QA pass can finish the flow without a real mailbox.
    const { rows: flagRows } = await pool.query(`select is_test_data from users where id = $1`, [user.id]);
    if (flagRows[0]?.is_test_data) {
      await pool.query(
        `insert into qa_code_capture (id, user_id, phone, purpose, code) values ($1,$2,$3,$4,$5)`,
        [`qa_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`, user.id, user.phone, purpose, code],
      );
    }
    const mailPurpose = purpose === 'pin_reset' ? 'pin_reset' : 'key';
    const mail = buildCodeEmail({ code, minutes: Math.round(OTP_TTL_SECONDS / 60), purpose: mailPurpose as any });
    await mailTransport.send({ to: user.email, subject: mail.subject, text: mail.text, html: mail.html, attachments: [logoAttachment()] });
    await audit(pool, logger, {
      action: 'OTP_REQUESTED',
      actorUserId: user.id,
      actorPhone: user.phone,
      actorRole: user.role,
      subject: user.email,
      detail: { purpose },
    });
    const [name, domain] = String(user.email).split('@');
    return {
      ok: true as const,
      sent: true,
      to: `${String(name).slice(0, 2)}${'*'.repeat(Math.max(1, String(name).length - 2))}@${domain}`,
      expiresInSeconds: OTP_TTL_SECONDS,
    };
  };

  /** Verifies and burns a live code for one purpose. */
  const consumeEmailCode = async (user: any, purpose: string, code: string) => {
    const { rows } = await pool.query(
      `select id, code_hash, attempts, expires_at from otp_codes
        where phone = $1 and purpose = $2 and consumed_at is null
        order by created_at desc limit 1`,
      [user.phone, purpose],
    );
    const row = rows[0];
    if (!row || new Date(row.expires_at).getTime() < Date.now() || Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
      await audit(pool, logger, {
        action: 'OTP_FAILED', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
        subject: purpose, outcome: 'denied', detail: { reason: 'EXPIRED_OR_MISSING' },
      });
      return { ok: false as const, code: 'OTP_EXPIRED', message: 'That code has expired. Ask for a new one.' };
    }
    if (codeHash(user.phone, code) !== row.code_hash) {
      await pool.query(`update otp_codes set attempts = attempts + 1 where id = $1`, [row.id]);
      await audit(pool, logger, {
        action: 'OTP_FAILED', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
        subject: purpose, outcome: 'denied', detail: { reason: 'WRONG_CODE' },
      });
      return { ok: false as const, code: 'OTP_INVALID', message: 'That code is not right. Check the email and try again.' };
    }
    await pool.query(`update otp_codes set consumed_at = now() where id = $1`, [row.id]);
    await audit(pool, logger, {
      action: 'OTP_VERIFIED', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
      subject: purpose, detail: { purpose },
    });
    return { ok: true as const };
  };

  app.post('/api/me/key/request', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const outcome = await sendEmailCode(req.user!, 'key_issue');
      if (!outcome.ok) {
        res.status(outcome.status).json({ code: outcome.code, message: outcome.message });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  const keyIssueSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

  app.post('/api/me/key', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'OTP_REQUIRED', message: 'Enter the 6-digit code we emailed you before a new key is issued.' });
        return;
      }
      const verified = await consumeEmailCode(user, 'key_issue', parsed.data.code);
      if (!verified.ok) {
        res.status(400).json({ code: verified.code, message: verified.message });
        return;
      }
      await sendKey(res, user, true);
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------- the balance PIN
  const pinSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });

  app.get('/api/me/pin', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      res.json(await pinState(pool, req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/pin', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = pinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'PIN_FORMAT', message: 'The PIN is four digits.' });
        return;
      }
      const state = await pinState(pool, user.id);
      if (state.set) {
        res.status(409).json({ code: 'PIN_ALREADY_SET', message: 'A PIN is already set. Use "forgot PIN" to replace it.' });
        return;
      }
      await setPin(pool, user.id, parsed.data.pin);
      await audit(pool, logger, {
        action: 'PIN_SET', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
        subject: user.account_number, detail: { firstTime: true }, ip: req.ip ?? null,
      });
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/pin/verify', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = pinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'PIN_FORMAT', message: 'The PIN is four digits.' });
        return;
      }
      const result = await checkPin(pool, user.id, parsed.data.pin);
      if (!result.ok) {
        await audit(pool, logger, {
          action: 'PIN_FAILED', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
          subject: user.account_number, outcome: 'denied',
          detail: { code: result.code, attemptsLeft: result.attemptsLeft ?? 0 }, ip: req.ip ?? null,
        });
        const lockedUntil = 'lockedUntil' in result ? (result as any).lockedUntil ?? null : null;
        const lockedMinutes = lockedUntil ? Math.max(1, Math.round((new Date(lockedUntil).getTime() - Date.now()) / 60000)) : 60;
        res.status(result.code === 'PIN_NOT_SET' ? 409 : 403).json({
          code: result.code,
          message:
            result.code === 'PIN_NOT_SET'
              ? 'Set a 4-digit PIN first.'
              : result.code === 'PIN_LOCKED'
                ? `The PIN is locked for the next ${lockedMinutes} minutes. Reset it with a code sent to your email, or wait and try again.`
                : `That PIN is not right. ${result.attemptsLeft ?? 0} attempts left before it locks.`,
          attemptsLeft: result.code === 'PIN_LOCKED' ? 0 : (result.attemptsLeft ?? 0),
          lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null,
        });
        return;
      }
      res.json({ ok: true, revealSeconds: REVEAL_SECONDS });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Demo only. A walkthrough cannot know the demo customer's PIN, and a PIN screen
   * that dead-ends the demo is worse than no screen at all. With DEMO_MODE off this
   * route is never registered. It unlocks history for the signed-in customer's own
   * account and nothing else, refuses operator sessions, and logs itself so the
   * audit trail reads honestly. The PIN gate itself is unchanged for every other
   * account.
   */
  if (DEMO_MODE) {
    app.post('/api/me/pin/demo', requireUser, async (req: AuthedRequest, res, next) => {
      try {
        const user = req.user!;
        if (!user.account_number || user.role === 'admin') {
          res.status(404).json({ code: 'NOT_A_CUSTOMER', message: 'No customer account on this session.' });
          return;
        }
        await pool.query(
          `update users set pin_verified_at = now(), pin_attempts = 0, pin_locked_until = null where id = $1`,
          [user.id],
        );
        try {
          await audit(pool, logger, {
            action: 'DEMO_PIN_UNLOCK',
            actorUserId: user.id,
            actorPhone: user.phone,
            actorRole: user.role,
            subject: user.account_number,
            detail: { demoMode: true, forAccount: user.account_number, unlockMinutes: HISTORY_UNLOCK_MINUTES },
            ip: req.ip ?? null,
          });
        } catch (auditErr) {
          logger.warn('demo pin unlock could not be audited', { error: String(auditErr) });
        }
        res.json({ ok: true, revealSeconds: HISTORY_UNLOCK_MINUTES * 60 });
      } catch (err) {
        next(err);
      }
    });
  }

  app.post('/api/me/pin/otp/request', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const outcome = await sendEmailCode(req.user!, 'pin_reset');
      if (!outcome.ok) {
        res.status(outcome.status).json({ code: outcome.code, message: outcome.message });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/pin/reset', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = z.object({ code: z.string().regex(/^\d{6}$/), pin: z.string().regex(/^\d{4}$/) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'PIN_FORMAT', message: 'Enter the 6-digit code and a 4-digit PIN.' });
        return;
      }
      const verified = await consumeEmailCode(user, 'pin_reset', parsed.data.code);
      if (!verified.ok) {
        res.status(400).json({ code: verified.code, message: verified.message });
        return;
      }
      await setPin(pool, user.id, parsed.data.pin);
      await audit(pool, logger, {
        action: 'PIN_RESET', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
        subject: user.account_number, detail: {}, ip: req.ip ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------- savings wallet
  app.get('/api/me/savings', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const vaults = await listSavings(pool, req.user!.id);
      // The amounts are not in this payload: they need the PIN.
      res.json({
        count: vaults.length,
        lockedCount: vaults.filter((vault) => vault.locked).length,
        nextUnlock: vaults.filter((vault) => vault.locked).map((vault) => vault.lockedUntil).sort()[0] ?? null,
        vaults: vaults.map(({ id, lockMonths, lockedUntil, status, locked, createdAt }) => ({
          id, lockMonths, lockedUntil, status, locked, createdAt,
        })),
        lockPeriods: LOCK_MONTHS,
        revealSeconds: REVEAL_SECONDS,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/savings/reveal', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = pinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'PIN_FORMAT', message: 'The PIN is four digits.' });
        return;
      }
      const result = await checkPin(pool, user.id, parsed.data.pin);
      if (!result.ok) {
        res.status(403).json({
          code: result.code,
          message: result.code === 'PIN_NOT_SET' ? 'Set a 4-digit PIN first.' : result.code === 'PIN_LOCKED' ? 'Too many wrong attempts. Reset the PIN with a code sent to your email.' : 'That PIN is not right.',
          attemptsLeft: result.attemptsLeft ?? 0,
        });
        return;
      }
      const [vaults, account] = await Promise.all([
        listSavings(pool, user.id),
        network.account(user.bank_id as BankId, user.account_number),
      ]);
      res.json({ vaults, balanceMinor: account.balanceMinor, revealSeconds: REVEAL_SECONDS });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/savings', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const parsed = z.object({
        amount: z.number().positive(),
        lockMonths: z.number().int().refine((value) => (LOCK_MONTHS as readonly number[]).includes(value), { message: 'Pick 1, 3, 6 or 12 months.' }),
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'SAVINGS_INPUT', message: 'Choose an amount and a lock period of 1, 3, 6 or 12 months.' });
        return;
      }
      const amountMinor = Math.round(parsed.data.amount * 100);
      if (amountMinor < 100) {
        res.status(400).json({ code: 'AMOUNT_TOO_SMALL', message: 'The smallest amount you can lock away is 1.00 EGP.' });
        return;
      }
      try {
        const outcome = await depositToSavings({ pool, network, logger }, user as any, { amountMinor, lockMonths: parsed.data.lockMonths });
        await audit(pool, logger, {
          action: 'SAVINGS_DEPOSIT', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
          subject: outcome.vaultId, detail: { amountMinor, lockMonths: parsed.data.lockMonths, reference: outcome.reference },
          ip: req.ip ?? null,
        });
        res.status(201).json({
          vaultId: outcome.vaultId,
          reference: outcome.reference,
          lockedUntil: outcome.lockedUntil.toISOString(),
          balanceMinor: outcome.balanceMinor,
        });
      } catch (err) {
        const failure = err as { code?: string; status?: number; message?: string };
        if (failure.code && failure.status) {
          res.status(failure.status).json({ code: failure.code, message: failure.message });
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/me/savings/:id/release', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      try {
        const vaultId = String(req.params.id);
        const outcome = await releaseSavings({ pool, network, logger }, user as any, vaultId);
        await audit(pool, logger, {
          action: 'SAVINGS_RELEASE', actorUserId: user.id, actorPhone: user.phone, actorRole: user.role,
          subject: vaultId, detail: { reference: outcome.reference }, ip: req.ip ?? null,
        });
        res.json({ reference: outcome.reference, balanceMinor: outcome.balanceMinor });
      } catch (err) {
        const failure = err as { code?: string; status?: number; message?: string };
        if (failure.code && failure.status) {
          res.status(failure.status).json({ code: failure.code, message: failure.message });
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------- one-time codes
  app.use(createOtpRouter({ pool, logger, transport: mailTransport }));

  // ---------------------------------------------------------------- admin area
  // ---------------------------------------------------------------- limits and devices
  app.get('/api/me/limit', requireUser, async (req: AuthedRequest, res) => {
    res.json(await limitSnapshot(pool, req.user!));
  });

  app.post('/api/me/limit/request', requireUser, async (req: AuthedRequest, res) => {
    const limitMinor = Math.round(Number(req.body?.limitMinor));
    if (!Number.isFinite(limitMinor) || limitMinor < 10_000 || limitMinor > 100_000_000) {
      res.status(400).json({ code: 'INVALID_LIMIT', message: 'Choose a limit between 100 and 1,000,000 EGP.' });
      return;
    }
    const issued = await issueCode({ pool, logger, transport: mailTransport }, req.user!, OTP_PURPOSES.limit);
    if (!issued.ok) {
      res.status(issued.status).json({ code: issued.code, message: issued.message });
      return;
    }
    res.json({ sent: true, sentTo: issued.sentTo, expiresInSeconds: issued.expiresInSeconds, pendingLimitMinor: limitMinor });
  });

  app.post('/api/me/limit/confirm', requireUser, async (req: AuthedRequest, res) => {
    const limitMinor = Math.round(Number(req.body?.limitMinor));
    const code = String(req.body?.code ?? '');
    if (!Number.isFinite(limitMinor) || limitMinor < 10_000 || limitMinor > 100_000_000) {
      res.status(400).json({ code: 'INVALID_LIMIT', message: 'Choose a limit between 100 and 1,000,000 EGP.' });
      return;
    }
    const verified = await verifyCode({ pool }, req.user!, OTP_PURPOSES.limit, code);
    if (!verified.ok) {
      res.status(verified.status).json({ code: verified.code, message: verified.message });
      return;
    }
    const before = effectiveLimitMinor(req.user!);
    await repo.setTransferLimit(pool, req.user!.id, limitMinor);
    await audit(pool, logger, {
      action: 'LIMIT_CHANGED',
      actorUserId: req.user!.id,
      actorPhone: req.user!.phone,
      actorRole: req.user!.role,
      subject: req.user!.account_number,
      detail: { fromMinor: before, toMinor: limitMinor },
      ip: req.ip ?? null,
    });
    const updated = await repo.findUserById(pool, req.user!.id);
    res.json({ limit: await limitSnapshot(pool, updated!) });
  });

  const sessionId = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 16);

  app.get('/api/me/sessions', requireUser, async (req: AuthedRequest, res) => {
    const header = req.header('authorization') ?? '';
    const currentToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const rows = await repo.listSessions(pool, req.user!.id);
    res.json({
      sessions: rows.map((row) => ({
        id: sessionId(row.token),
        current: row.token === currentToken,
        device: describeDevice(row.user_agent),
        userAgent: row.user_agent,
        location: describeAddress(row.ip),
        ip: row.ip,
        signedInAt: new Date(row.created_at).toISOString(),
        lastSeenAt: new Date(row.last_seen_at ?? row.created_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
      })),
    });
  });

  app.post('/api/me/sessions/:id/end', requireUser, async (req: AuthedRequest, res) => {
    const header = req.header('authorization') ?? '';
    const currentToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const rows = await repo.listSessions(pool, req.user!.id);
    const target = rows.find((row) => sessionId(row.token) === req.params.id);
    if (!target) {
      res.status(404).json({ code: 'SESSION_NOT_FOUND', message: 'That session is already closed.' });
      return;
    }
    if (target.token === currentToken) {
      res.status(400).json({ code: 'CURRENT_SESSION', message: 'Sign out to end the session you are using.' });
      return;
    }
    await repo.deleteSessionByToken(pool, req.user!.id, target.token);
    await audit(pool, logger, {
      action: 'SESSION_ENDED',
      actorUserId: req.user!.id,
      actorPhone: req.user!.phone,
      actorRole: req.user!.role,
      subject: sessionId(target.token),
      detail: { device: describeDevice(target.user_agent), ip: target.ip, scope: 'one' },
      ip: req.ip ?? null,
    });
    res.json({ ended: true, id: sessionId(target.token) });
  });

  app.post('/api/me/sessions/end-others', requireUser, async (req: AuthedRequest, res) => {
    const header = req.header('authorization') ?? '';
    const currentToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const removed = await repo.deleteOtherSessions(pool, req.user!.id, currentToken);
    await audit(pool, logger, {
      action: 'SESSION_ENDED',
      actorUserId: req.user!.id,
      actorPhone: req.user!.phone,
      actorRole: req.user!.role,
      subject: req.user!.account_number,
      detail: { scope: 'all-others', count: removed },
      ip: req.ip ?? null,
    });
    res.json({ ended: removed });
  });

  // the card rule is enforced here, and the customer screen reads it from here
  app.use(createCardRouter({ pool, logger, requireUser }));
  app.use(createAdminRouter({ pool, logger, network, requireUser, requireAdmin }));

  // ---------------------------------------------------------------- static app
  const dist = path.resolve(webDist ?? path.join(process.cwd(), 'web/dist'));
  if (existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path === '/health') return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      res.status(400).json({ code: 'INVALID_REQUEST', message: 'بيانات غير صالحة', issues: err.issues });
      return;
    }
    if (err instanceof UpstreamError) {
      res.status(502).json({ code: err.code, message: `تعذر الوصول إلى ${err.service}` });
      return;
    }
    // A connection the pool could not hand out is capacity, not a bug in the
    // request: answer 503 with a retry hint so the caller knows to come back.
    const poolErr = err as { code?: string; message?: string };
    if (poolErr?.message?.includes('timeout exceeded when trying to connect') || poolErr?.code === 'ETIMEDOUT') {
      logger.warn('database pool exhausted', { message: poolErr?.message ?? '' });
      res.setHeader('Retry-After', '2');
      res.status(503).json({
        code: 'SERVICE_BUSY',
        retryAfterSeconds: 2,
        message: 'The platform is busy right now. Try again in a moment.',
      });
      return;
    }
    // A body the parser refused (too large, or not the shape it promised) is the
    // caller's mistake, not ours: answer 413/400 instead of a 500 the caller
    // cannot act on. An oversized key image was the case that found this.
    const bodyErr = err as { type?: string; status?: number; statusCode?: number };
    if (bodyErr?.type === 'entity.too.large' || bodyErr?.status === 413 || bodyErr?.statusCode === 413) {
      res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', message: 'That upload is larger than this endpoint accepts.' });
      return;
    }
    if (bodyErr?.type === 'entity.parse.failed' || bodyErr?.status === 400) {
      res.status(400).json({ code: 'INVALID_BODY', message: 'The request body could not be read.' });
      return;
    }
    logger.error('unhandled central error', { message: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'خطأ داخلي في الخادم' });
  });

  return app;
}

export { hashPassword };
