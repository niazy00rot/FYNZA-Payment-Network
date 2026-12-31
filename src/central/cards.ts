import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Pool } from '../shared/db';
import { newId } from '../shared/ids';
import type { Logger } from '../shared/logger';
import { audit } from './audit';
import type { UserRow } from './repo';

/**
 * Cards, one per account.
 *
 * The product rule is deliberately blunt: an account may hold exactly one
 * card. A second card, or a replacement for the one on file, is not a normal
 * action a customer performs on their own — it is the shape of an account
 * takeover, so the attempt is refused, the account is put into review and an
 * operator sees the alert. Nothing about the card changes.
 *
 * The second rule is name matching: the card holder name has to share at least
 * two tokens with the account holder name, so "Abdallah Nasser" accepts
 * "A. Nasser" and "Abdallah Naser" does not.
 */

export const CARD_RULES = {
  minTokens: 2,
  maxCardsPerAccount: 1,
} as const;

const NAME_STOPWORDS = new Set([
  'mr', 'mrs', 'ms', 'miss', 'dr', 'eng', 'prof', 'bin', 'ibn', 'bint',
  'al', 'el', 'the', 'of', 'and', 'md', 'phd',
]);

/** Lower case, no accents, no punctuation: the tokens a name is compared by. */
export function nameTokens(name: string | null | undefined): string[] {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !NAME_STOPWORDS.has(token));
}

export interface NameMatch {
  ok: boolean;
  matched: string[];
  required: number;
  accountTokens: number;
}

/**
 * Two tokens must appear in both names. An account whose own name carries only
 * one token (a single-word name) cannot reach two, so it needs the one it has.
 */
export function matchHolderName(holderName: string, accountName: string): NameMatch {
  const account = new Set(nameTokens(accountName));
  const matched = [...new Set(nameTokens(holderName))].filter((token) => account.has(token));
  const required = Math.min(CARD_RULES.minTokens, account.size);
  return { ok: account.size > 0 && matched.length >= required, matched, required, accountTokens: account.size };
}

/** Standard Luhn check: a card number that fails it is not a card number. */
export function luhnValid(digits: string): boolean {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

export function cardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard';
  if (/^3[47]/.test(digits)) return 'amex';
  if (/^6(?:011|5)/.test(digits)) return 'discover';
  return 'card';
}

export interface CardRow {
  id: string;
  user_id: string;
  holder_name: string;
  brand: string;
  last4: string;
  exp_month: number | null;
  exp_year: number | null;
  status: string;
  created_at: Date;
  retired_at: Date | null;
  frozen_at: Date | null;
}

export interface SecurityAlertRow {
  id: string;
  user_id: string;
  account_number: string | null;
  rule: string;
  detail: Record<string, unknown>;
  status: string;
  created_at: Date;
  released_at: Date | null;
}

export const CARD_ALERT_RULES = {
  secondCard: 'CARD_SECOND_ADDED',
  replaced: 'CARD_REPLACED',
} as const;

export const REVIEW_STATE = {
  clear: 'clear',
  cardChange: 'card_change',
} as const;

export function cardDto(row: CardRow) {
  return {
    id: row.id,
    holderName: row.holder_name,
    brand: row.brand,
    last4: row.last4,
    masked: `•••• •••• •••• ${row.last4}`,
    expMonth: row.exp_month,
    expYear: row.exp_year,
    status: row.status,
    frozen: Boolean(row.frozen_at),
    frozenAt: row.frozen_at ? new Date(row.frozen_at).toISOString() : null,
    addedAt: new Date(row.created_at).toISOString(),
  };
}

const maskSnapshotPhone = (phone: string) => (phone.length >= 8 ? `${phone.slice(0, 3)}•••••${phone.slice(-2)}` : phone);

export function securityAlertDto(row: SecurityAlertRow & { phone?: string | null; full_name?: string | null; customer_name?: string | null; customer_phone?: string | null }) {
  const livePhone = row.phone ?? null;
  const snapshotPhone = row.customer_phone ?? null;
  return {
    id: row.id,
    rule: row.rule,
    userId: row.user_id,
    phone: livePhone ?? (snapshotPhone ? maskSnapshotPhone(snapshotPhone) : null),
    fullName: row.customer_name ?? row.full_name ?? null,
    accountNumber: row.account_number,
    detail: row.detail,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    lane: (row.detail as Record<string, unknown> | null)?.kind === 'REVIEW_ONLY' ? 'review' : 'held',
    customerGone: !row.full_name,
  };
}

export async function findActiveCard(pool: Pool, userId: string): Promise<CardRow | null> {
  const res = await pool.query<CardRow>(`select * from cards where user_id = $1 and status = 'active' limit 1`, [userId]);
  return res.rows[0] ?? null;
}

export async function listCards(pool: Pool, userId: string): Promise<CardRow[]> {
  const res = await pool.query<CardRow>(`select * from cards where user_id = $1 order by created_at desc`, [userId]);
  return res.rows;
}

export async function openSecurityAlerts(pool: Pool, limit = 100) {
  const res = await pool.query<SecurityAlertRow & { phone: string | null; full_name: string | null }>(
    `select a.*, u.phone, u.full_name
       from security_alerts a
       left join users u on u.id = a.user_id
      where a.status = 'open'
      order by a.created_at desc
      limit $1`,
    [limit],
  );
  return res.rows;
}

export interface CardDeps {
  pool: Pool;
  logger: Logger;
  requireUser: (req: any, res: Response, next: NextFunction) => Promise<void>;
}

const addCardSchema = z.object({
  holderName: z.string().min(2).max(80),
  number: z.string().min(12).max(25),
  expMonth: z.number().int().min(1).max(12).optional(),
  expYear: z.number().int().min(2000).max(2100).optional(),
});

type CardBody = z.infer<typeof addCardSchema>;

interface Attempt {
  userId: string;
  accountNumber: string | null;
  phone: string;
  rule: string;
  action: 'add' | 'replace';
  body: CardBody;
  digits: string;
  existing: CardRow | null;
}

/**
 * The refusal itself: one alert, one review state, one audit line. Written as
 * a single function so "add" and "replace" cannot drift apart.
 */
async function lockAccountForCardChange({ pool, logger }: CardDeps, attempt: Attempt) {
  const alertId = newId('sal');
  await pool.query(
    `insert into security_alerts (id, user_id, account_number, rule, detail, customer_name, customer_phone) values ($1,$2,$3,$4,$5,(select full_name from users where id=$2),(select phone from users where id=$2))`,
    [
      alertId,
      attempt.userId,
      attempt.accountNumber,
      attempt.rule,
      JSON.stringify({
        action: attempt.action,
        attemptedHolderName: attempt.body.holderName,
        attemptedLast4: attempt.digits.slice(-4),
        existingLast4: attempt.existing?.last4 ?? null,
        existingHolderName: attempt.existing?.holder_name ?? null,
        reason: 'ONE_CARD_PER_ACCOUNT',
        reasons: [
          attempt.rule === CARD_ALERT_RULES.replaced
            ? 'Replacing the card on an account that already has one is the same takeover shape, so the change is blocked and the account goes to review.'
            : 'A second card on an account that already has one is how a stolen account is cashed out, so the attempt is blocked and the account goes to review.',
        ],
      }),
    ],
  );
  await pool.query(
    `update users set review_state = $2, review_reason = $3, review_since = coalesce(review_since, now()) where id = $1`,
    [attempt.userId, REVIEW_STATE.cardChange, attempt.rule],
  );
  await audit(pool, logger, {
    action: 'CARD_CHANGE_BLOCKED',
    actorUserId: attempt.userId,
    actorPhone: attempt.phone,
    actorRole: 'user',
    subject: attempt.accountNumber,
    outcome: 'denied',
    detail: { rule: attempt.rule, action: attempt.action, alertId },
  });
  return alertId;
}

function reviewBody(user: { review_state?: string | null; review_reason?: string | null; review_since?: Date | null }) {
  return {
    state: user.review_state ?? REVIEW_STATE.clear,
    reason: user.review_reason ?? null,
    since: user.review_since ? new Date(user.review_since).toISOString() : null,
  };
}

export function createCardRouter(deps: CardDeps): express.Router {
  const { pool, logger, requireUser } = deps;
  const router = express.Router();

  router.get('/api/cards', requireUser, async (req: any, res, next) => {
    try {
      const user: UserRow = req.user;
      const [cards, active] = await Promise.all([listCards(pool, user.id), findActiveCard(pool, user.id)]);
      res.json({
        card: active ? cardDto(active) : null,
        history: cards.filter((card) => card.status !== 'active').map(cardDto),
        limit: CARD_RULES.maxCardsPerAccount,
        review: reviewBody(user),
      });
    } catch (err) {
      next(err);
    }
  });

  /** The one place a card can be added. A second one never lands. */
  const attemptCard = (action: 'add' | 'replace') => async (req: any, res: Response, next: NextFunction) => {
    try {
      const user: UserRow = req.user;
      const body = addCardSchema.parse(req.body);
      const digits = body.number.replace(/[^\d]/g, '');

      if (user.review_state && user.review_state !== REVIEW_STATE.clear) {
        res.status(423).json({
          code: 'ACCOUNT_UNDER_REVIEW',
          message: 'This account is under security review, so the card cannot be changed. An operator will contact you.',
          review: reviewBody(user),
        });
        return;
      }

      const existing = await findActiveCard(pool, user.id);
      if (action === 'replace' && !existing) {
        res.status(409).json({ code: 'NO_CARD_TO_REPLACE', message: 'There is no card on this account to replace. Add one instead.' });
        return;
      }
      if (existing) {
        // The whole point of the rule: refuse, record, lock, review.
        const alertId = await lockAccountForCardChange(deps, {
          userId: user.id,
          accountNumber: user.account_number ?? null,
          phone: user.phone,
          rule: action === 'replace' ? CARD_ALERT_RULES.replaced : CARD_ALERT_RULES.secondCard,
          action,
          body,
          digits,
          existing,
        });
        res.status(423).json({
          code: 'CARD_CHANGE_BLOCKED',
          message:
            action === 'replace'
              ? 'This account already has a card. Replacing it is blocked and the account is now under review.'
              : 'This account already has a card. Adding another is blocked and the account is now under review.',
          alertId,
          review: { state: REVIEW_STATE.cardChange, reason: action === 'replace' ? CARD_ALERT_RULES.replaced : CARD_ALERT_RULES.secondCard },
        });
        return;
      }

      const match = matchHolderName(body.holderName, user.full_name);
      if (!match.ok) {
        await audit(pool, logger, {
          action: 'CARD_CHANGE_BLOCKED',
          actorUserId: user.id,
          actorPhone: user.phone,
          actorRole: 'user',
          subject: user.account_number,
          outcome: 'denied',
          detail: { rule: 'CARD_NAME_MISMATCH', matched: match.matched, required: match.required },
        });
        res.status(422).json({
          code: 'CARD_NAME_MISMATCH',
          message: `The card holder name must match the account name: at least ${match.required} name ${
            match.required === 1 ? 'token' : 'tokens'
          } have to match, and this one matches ${match.matched.length}. Check the name on the card.`,
          matched: match.matched,
          required: match.required,
        });
        return;
      }

      if (!luhnValid(digits)) {
        res.status(400).json({ code: 'INVALID_CARD_NUMBER', message: 'That card number is not valid. Check the digits and try again.' });
        return;
      }

      const card = await pool.query<CardRow>(
        `insert into cards (id, user_id, holder_name, brand, last4, exp_month, exp_year)
         values ($1,$2,$3,$4,$5,$6,$7) returning *`,
        [newId('crd'), user.id, body.holderName.trim(), cardBrand(digits), digits.slice(-4), body.expMonth ?? null, body.expYear ?? null],
      );
      await audit(pool, logger, {
        action: 'CARD_LINKED',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: 'user',
        subject: user.account_number,
        detail: { brand: card.rows[0].brand, last4: card.rows[0].last4 },
      });
      res.status(201).json({ card: cardDto(card.rows[0]), review: reviewBody(user) });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Enter the card holder name, the number and the expiry date.' });
        return;
      }
      next(err);
    }
  };

  router.post('/api/cards', requireUser, attemptCard('add'));
  router.post('/api/cards/replace', requireUser, attemptCard('replace'));

  /**
   * Freezing keeps the card in place: it stays the one card on the account, so
   * the one-card rule and every card lookup still see it. Only the money path
   * is closed while it is frozen.
   */
  const setFrozen = (frozen: boolean) => async (req: any, res: Response, next: NextFunction) => {
    try {
      const user: UserRow = req.user;
      const found = await pool.query<CardRow>(`select * from cards where id = $1 and user_id = $2 limit 1`, [req.params.id, user.id]);
      const card = found.rows[0];
      if (!card) {
        res.status(404).json({ code: 'CARD_NOT_FOUND', message: 'There is no such card on this account.' });
        return;
      }
      if (card.status !== 'active') {
        res.status(409).json({ code: 'CARD_NOT_ACTIVE', message: 'Only the card on the account can be frozen.' });
        return;
      }
      if (Boolean(card.frozen_at) === frozen) {
        res.json({ card: cardDto(card), changed: false });
        return;
      }
      const updated = await pool.query<CardRow>(
        `update cards set frozen_at = case when $2 then now() else null end where id = $1 returning *`,
        [card.id, frozen],
      );
      await audit(pool, logger, {
        action: frozen ? 'CARD_FROZEN' : 'CARD_UNFROZEN',
        actorUserId: user.id,
        actorPhone: user.phone,
        actorRole: user.role,
        subject: card.last4,
        detail: { cardId: card.id, accountNumber: user.account_number ?? null },
      });
      res.json({ card: cardDto(updated.rows[0]), changed: true });
    } catch (err) {
      next(err);
    }
  };

  router.post('/api/cards/:id/freeze', requireUser, setFrozen(true));
  router.post('/api/cards/:id/unfreeze', requireUser, setFrozen(false));

  return router;
}
