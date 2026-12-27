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
import { createFraudEngine } from './fraud/wiring';
import { ApiError, createCustomer } from './accounts';
import { createAdminRouter } from './admin';
import { SEEDED_PASSWORD } from './seed';
import { REVIEW_STATE, cardDto, createCardRouter, findActiveCard } from './cards';
import { buildReconciliation, describeAddress, describeDevice, effectiveLimitMinor, hasPaidRecipient, issueCode, limitSnapshot, OTP_PURPOSES, sentTodayMinor, verifyCode } from './controls';
import { createHash } from 'node:crypto';
import { audit } from './audit';
import { createConsoleTransport, createOtpRouter, createSmtpTransport } from './otp';
import { buildTransferEmail, logoAttachment } from './mailer';
import { identityStorageAvailable, verifyIdentityDocument } from './identity';
import { buildStatement } from './statements';
import { presignGet, putObject, storageAvailable } from './storage';
import QRCode from 'qrcode';
import type { FraudEngine } from './fraud/engine';
import * as repo from './repo';
import type { UserRow } from './repo';
import {
  TRANSFER_LIMITS,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_WINDOW_SECONDS,
  LOGIN_LOCK_SECONDS,
  LOGIN_MAX_ATTEMPTS_PER_SOURCE,
  LOGIN_DEMO_EXEMPT,
  SEEDED_PHONES,
  CONFIRM_NEW_RECIPIENT,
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
    code: z.string().regex(/^\d{6}$/).optional(),
  })
  .refine((data) => Boolean(data.beneficiaryId || data.phone), { message: 'اختر مستفيداً أو أدخل رقم هاتف', path: ['phone'] });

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
  const fraud: FraudEngine = createFraudEngine({ recentRecipients: (account, since) => repo.recentRecipients(pool, account, since) });

  app.disable('x-powered-by');
  // The identity route carries a photo as base64, so it gets its own, larger body
  // limit. Everything else stays small: no other route needs more than 128 kb.
  app.use('/api/identity/verify', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '128kb' }));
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
    const seededExempt = LOGIN_DEMO_EXEMPT && user !== null && SEEDED_PHONES.includes(user.phone);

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
          accountNumber: z.string().min(6).max(24).optional(),
          identifier: z.string().min(6).max(24).optional(),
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
    const [flag, alerts, card] = await Promise.all([
      repo.getActiveFlag(pool, user.account_number ?? ''),
      repo.listAlertsForAccount(pool, user.account_number ?? ''),
      findActiveCard(pool, user.id),
    ]);
    res.json({
      user: userDto(user),
      balance: { balanceMinor: account.balanceMinor, currency: account.currency, asOf: new Date().toISOString() },
      flagged: Boolean(flag),
      flag: flag ? { reason: flag.reason, flaggedAt: new Date(flag.flagged_at).toISOString(), alertId: flag.alert_id } : null,
      openAlerts: alerts.filter((a) => a.status === 'open').length,
      card: card ? cardDto(card) : null,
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

      // 0b) a recipient this account has never paid needs a code from the registered email
      if (CONFIRM_NEW_RECIPIENT && !(await hasPaidRecipient(pool, user.account_number, recipientAccount))) {
        if (!body.code) {
          const issued = await issueCode({ pool, logger, transport: mailTransport }, user, OTP_PURPOSES.transfer);
          if (!issued.ok) {
            return { status: issued.status as any, body: { code: issued.code, message: issued.message } };
          }
          await audit(pool, logger, {
            action: 'TRANSFER_CONFIRMATION_SENT',
            actorUserId: user.id,
            actorPhone: user.phone,
            actorRole: user.role,
            subject: recipientAccount,
            detail: { amountMinor, toAccount: recipientAccount, reason: 'NEW_RECIPIENT' },
            ip: req.ip ?? null,
          });
          return {
            status: 428 as const,
            body: {
              code: 'CONFIRMATION_REQUIRED',
              message: 'A code was sent to the email on this account. Enter it to send to a new recipient.',
              sentTo: issued.sentTo,
              expiresInSeconds: issued.expiresInSeconds,
              reason: 'NEW_RECIPIENT',
            },
          };
        }
        const verified = await verifyCode({ pool }, user, OTP_PURPOSES.transfer, body.code);
        if (!verified.ok) {
          await audit(pool, logger, {
            action: 'TRANSFER_CONFIRMATION_FAILED',
            actorUserId: user.id,
            actorPhone: user.phone,
            actorRole: user.role,
            subject: recipientAccount,
            outcome: 'denied',
            detail: { code: verified.code, toAccount: recipientAccount },
            ip: req.ip ?? null,
          });
          return { status: verified.status as any, body: { code: verified.code, message: verified.message } };
        }
      }

      // 2) fraud check (plain backend function, isolated behind the FraudEngine interface)
      const decision = await fraud.check({
        accountNumber: user.account_number,
        userId: user.id,
        toAccount: recipientAccount,
        toName: recipientName,
        amountMinor,
        now: new Date(),
      });

      if (!decision.allow) {
        const transfer = await repo.insertTransfer(pool, {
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
          status: 'refused',
        });
        const refused = await repo.markTransferRefused(pool, transfer.id, { code: decision.code, reason: decision.reason });
        const alert = await repo.insertAlert(pool, {
          id: newId('alt'),
          accountNumber: user.account_number,
          userId: user.id,
          rule: decision.rule,
          distinctRecipients: decision.distinctRecipients,
          windowSeconds: decision.windowSeconds,
          transferId: transfer.id,
          detail: { recipients: decision.recipients, relatedTransferIds: decision.relatedTransferIds, amountMinor },
        });
        await repo.flagAccount(pool, user.account_number, alert.id, decision.reason);
        await audit(pool, logger, {
          action: 'FRAUD_ALERT',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: user.account_number,
          outcome: 'denied',
          detail: { alertId: alert.id, rule: decision.rule, distinctRecipients: decision.distinctRecipients, windowSeconds: decision.windowSeconds },
        });
        await audit(pool, logger, {
          action: 'TRANSFER_REFUSED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: refused.reference,
          outcome: 'denied',
          detail: { code: decision.code, amountMinor, toAccount: recipientAccount, transferId: refused.id },
        });

        bus.publish(user.id, { type: 'alert', payload: alertDto(alert) });
        bus.publish(user.id, { type: 'transfer', payload: transferDto(refused, user.account_number) });

        return {
          status: 403 as const,
          body: {
            code: 'FRAUD_BLOCKED',
            message: decision.reason,
            alert: alertDto(alert),
            transfer: transferDto(refused, user.account_number),
          },
        };
      }

      // 3) send it over the IPN
      const reference = transferReference();
      const transfer = await repo.insertTransfer(pool, {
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

  app.get('/api/transfers/:id', requireUser, async (req: AuthedRequest, res) => {
    const row = await repo.findTransferById(pool, String(req.params.id));
    if (!row || (row.from_account !== req.user!.account_number && row.to_account !== req.user!.account_number)) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'التحويل غير موجود' });
      return;
    }
    res.json({ transfer: transferDto(row, req.user!.account_number) });
  });

  app.get('/api/transactions', requireUser, async (req: AuthedRequest, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
    const rows = await repo.listTransfersForAccount(pool, req.user!.account_number, limit);
    res.json({ transactions: rows.map((row) => transferDto(row, req.user!.account_number)) });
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

  // ---------------------------------------------------------------- identity document
  app.post('/api/identity/verify', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          imageBase64: z.string().min(64).max(8_000_000),
          contentType: z.enum(['image/jpeg', 'image/png']).default('image/jpeg'),
        })
        .parse(req.body);
      const user = req.user!;
      const bytes = Buffer.from(body.imageBase64.replace(/^data:[^,]+,/, ''), 'base64');
      if (bytes.length > 5_000_000) {
        res.status(413).json({ code: 'IMAGE_TOO_LARGE', message: 'Keep the photo under 5 MB.' });
        return;
      }
      const verdict = await verifyIdentityDocument(logger, { userId: user.id, bytes, contentType: body.contentType });
      const identity = verdict.identity ?? { nationalId: null, nameNormalized: null, birthDate: null };

      // One identity, one account. The strongest identifier wins: a national ID
      // number is the same person; a name plus a date of birth only counts when
      // both match; a name on its own never locks an account.
      const matches =
        verdict.documentLike && (identity.nationalId || (identity.nameNormalized && identity.birthDate))
          ? await repo.findIdentityMatches(pool, { userId: user.id, ...identity })
          : [];
      const matchingFields = matches.length ? (identity.nationalId ? ['national ID number'] : ['name', 'date of birth']) : [];
      let locked = false;
      let duplicate: Record<string, unknown> | null = null;
      if (matches.length) {
        const other = matches[0];
        await repo.setUserStatus(pool, user.id, 'locked');
        locked = true;
        duplicate = {
          accountNumber: other.accountNumber,
          phone: other.phone,
          fullName: other.fullName,
          matchingFields,
          nationalId: identity.nationalId,
        };
        await repo.createAdminAlert(pool, {
          id: newId('alt'),
          kind: 'IDENTITY_DUPLICATE',
          severity: 'high',
          userId: user.id,
          accountNumber: user.account_number ?? null,
          counterpartUserId: other.userId,
          counterpartAccountNumber: other.accountNumber ?? null,
          matchingFields,
          detail: {
            nationalId: identity.nationalId,
            name: identity.nameNormalized,
            birthDate: identity.birthDate,
            lockedAccount: user.phone,
            firstAccount: other.phone,
          },
        });
        await audit(pool, logger, {
          action: 'IDENTITY_DUPLICATE_LOCKED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: user.role,
          subject: other.accountNumber ?? other.phone,
          outcome: 'denied',
          detail: { matchingFields, nationalId: identity.nationalId, name: identity.nameNormalized, birthDate: identity.birthDate, lockedAccount: user.account_number, otherAccount: other.accountNumber },
        });
      } else if (verdict.documentLike && identity.nameNormalized) {
        // Same name, no matching number: an operator should look, nobody is locked.
        const overlaps = await repo.findNameOverlaps(pool, { userId: user.id, nameNormalized: identity.nameNormalized });
        if (overlaps.length) {
          await repo.createAdminAlert(pool, {
            id: newId('alt'),
            kind: 'IDENTITY_NAME_OVERLAP',
            severity: 'medium',
            userId: user.id,
            accountNumber: user.account_number ?? null,
            counterpartUserId: overlaps[0].userId,
            counterpartAccountNumber: overlaps[0].accountNumber ?? null,
            matchingFields: ['name'],
            detail: { name: identity.nameNormalized, birthDate: identity.birthDate, otherBirthDate: overlaps[0].birthDate },
          });
        }
      }

      await repo.insertIdentityDocument(pool, {
        id: newId('idn'),
        userId: user.id,
        accountNumber: user.account_number ?? null,
        storageKey: verdict.key,
        nationalId: identity.nationalId,
        nameNormalized: identity.nameNormalized,
        birthDate: identity.birthDate,
        engine: verdict.engine,
        documentLike: verdict.documentLike,
      });

      await audit(pool, logger, {
        action: 'IDENTITY_CHECKED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: verdict.key ?? 'identity',
        outcome: verdict.documentLike ? 'ok' : 'denied',
        detail: {
          engine: verdict.engine,
          textLines: verdict.textLines,
          faces: verdict.faces,
          stored: verdict.stored,
          nationalIdRead: Boolean(identity.nationalId),
          locked,
        },
      });
      res.json({ verification: { ...verdict, locked, duplicate }, storageAvailable: identityStorageAvailable() });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------- one-time codes
  app.use(createOtpRouter({ pool, logger, transport: mailTransport }));
  app.use(createCardRouter({ pool, logger, requireUser }));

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
    logger.error('unhandled central error', { message: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'خطأ داخلي في الخادم' });
  });

  return app;
}

export { hashPassword };
