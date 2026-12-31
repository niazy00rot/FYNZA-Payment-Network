import type { Pool, PoolClient } from '../shared/db';
import type { RecentRecipient } from './fraud/engine';

export interface UserRow {
  id: string;
  phone: string;
  email: string | null;
  email_verified: boolean;
  full_name: string;
  password_hash: string;
  bank_id: string;
  account_number: string;
  role: string;
  status: string;
  deleted_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  transfer_limit_minor: string | null;
  failed_logins: number;
  last_failed_login_at: Date | null;
  locked_until: Date | null;
  review_state?: string | null;
  review_reason?: string | null;
  review_since?: Date | null;
  verification_state?: string | null;
  verified_at?: Date | null;
  verification_name?: string | null;
}

export interface BeneficiaryRow {
  id: string;
  user_id: string;
  name: string;
  phone: string | null;
  bank_id: string;
  account_number: string;
  created_at: Date;
}

export interface TransferRow {
  id: string;
  reference: string;
  user_id: string;
  idempotency_key: string | null;
  from_bank: string;
  from_account: string;
  from_name: string;
  to_bank: string;
  to_account: string;
  to_name: string;
  to_phone: string | null;
  amount_minor: string;
  currency: string;
  note: string | null;
  status: 'pending' | 'settled' | 'refused' | 'failed' | 'held';
  failure_code: string | null;
  failure_reason: string | null;
  ipn_settlement_id: string | null;
  latency_ms: number | null;
  created_at: Date;
  settled_at: Date | null;
}

export interface AlertRow {
  id: string;
  account_number: string;
  user_id: string | null;
  rule: string;
  distinct_recipients: number;
  window_seconds: number;
  transfer_id: string | null;
  detail: Record<string, unknown>;
  status: 'open' | 'released';
  created_at: Date;
  released_at: Date | null;
}

export async function findUserByPhone(pool: Pool, phone: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>('select * from users where phone = $1', [phone]);
  return res.rowCount ? res.rows[0] : null;
}

export async function findUserById(pool: Pool, id: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>('select * from users where id = $1', [id]);
  return res.rowCount ? res.rows[0] : null;
}

export async function findUserByAccount(pool: Pool, accountNumber: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>('select * from users where account_number = $1', [accountNumber]);
  return res.rowCount ? res.rows[0] : null;
}

export async function listUsers(pool: Pool): Promise<UserRow[]> {
  const res = await pool.query<UserRow>('select * from users order by created_at asc');
  return res.rows;
}

export interface CreateUserInput {
  id: string;
  phone: string;
  email?: string | null;
  fullName: string;
  passwordHash: string;
  bankId: string | null;
  accountNumber: string | null;
  role?: 'user' | 'admin';
}

export async function insertUser(pool: Pool, input: CreateUserInput): Promise<{ user: UserRow; created: boolean }> {
  const res = await pool.query<UserRow>(
    `insert into users (id, phone, email, full_name, password_hash, bank_id, account_number, role)
     values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (phone) do nothing
     returning *`,
    [input.id, input.phone, input.email ?? null, input.fullName, input.passwordHash, input.bankId, input.accountNumber, input.role ?? 'user'],
  );
  if (res.rowCount) return { user: res.rows[0], created: true };
  const existing = await findUserByPhone(pool, input.phone);
  if (!existing) throw new Error('failed to insert user');
  return { user: existing, created: false };
}

export async function createSession(pool: Pool, token: string, userId: string, expiresAt: Date): Promise<void> {
  await pool.query('insert into sessions (token, user_id, expires_at) values ($1,$2,$3)', [token, userId, expiresAt]);
}

export async function getSessionUser(pool: Pool, token: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(
    `select u.* from sessions s join users u on u.id = s.user_id
     where s.token = $1 and s.expires_at > now()
       and u.deleted_at is null
       and u.status = 'active'`,
    [token],
  );
  return res.rowCount ? res.rows[0] : null;
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query('delete from sessions where token = $1', [token]);
}

export async function listBeneficiaries(pool: Pool, userId: string): Promise<BeneficiaryRow[]> {
  const res = await pool.query<BeneficiaryRow>('select * from beneficiaries where user_id = $1 order by created_at asc', [userId]);
  return res.rows;
}

export async function findBeneficiary(pool: Pool, userId: string, id: string): Promise<BeneficiaryRow | null> {
  const res = await pool.query<BeneficiaryRow>('select * from beneficiaries where user_id = $1 and id = $2', [userId, id]);
  return res.rowCount ? res.rows[0] : null;
}

export async function upsertBeneficiary(pool: Pool, input: { id: string; userId: string; name: string; phone: string | null; bankId: string; accountNumber: string }): Promise<BeneficiaryRow> {
  const res = await pool.query<BeneficiaryRow>(
    `insert into beneficiaries (id, user_id, name, phone, bank_id, account_number)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (user_id, account_number) do update set name = excluded.name, phone = coalesce(excluded.phone, beneficiaries.phone)
     returning *`,
    [input.id, input.userId, input.name, input.phone, input.bankId, input.accountNumber],
  );
  return res.rows[0];
}

export async function updateBeneficiary(
  pool: Pool,
  userId: string,
  id: string,
  values: { name: string; phone: string | null; bankId: string; accountNumber: string },
): Promise<BeneficiaryRow | null> {
  const res = await pool.query<BeneficiaryRow>(
    `update beneficiaries set name = $3, phone = $4, bank_id = $5, account_number = $6
      where id = $1 and user_id = $2
      returning *`,
    [id, userId, values.name, values.phone, values.bankId, values.accountNumber],
  );
  return res.rowCount ? res.rows[0] : null;
}

export async function deleteBeneficiary(pool: Pool, userId: string, id: string): Promise<boolean> {
  const res = await pool.query('delete from beneficiaries where user_id = $1 and id = $2', [userId, id]);
  return (res.rowCount ?? 0) > 0;
}

export async function recentRecipients(pool: Pool, accountNumber: string, since: Date): Promise<RecentRecipient[]> {
  const res = await pool.query(
    // Demo history (SEED-) and treasury grants (FUND-) are not the customer's own
    // behaviour, so they must not start a fraud clock on a freshly loaded account.
    `select to_account, to_name, id, created_at from transfers
     where from_account = $1 and created_at >= $2 and status in ('settled','pending')
       and reference not like 'SEED-%' and reference not like 'FUND-%'
     order by created_at desc`,
    [accountNumber, since],
  );
  return res.rows.map((r) => ({ accountNumber: r.to_account, name: r.to_name, transferId: r.id, createdAt: new Date(r.created_at).toISOString() }));
}

export interface InsertTransferInput {
  id: string;
  reference: string;
  userId: string;
  idempotencyKey: string | null;
  fromBank: string;
  fromAccount: string;
  fromName: string;
  toBank: string;
  toAccount: string;
  toName: string;
  toPhone: string | null;
  amountMinor: number;
  currency: string;
  note: string | null;
  status: 'pending' | 'settled' | 'refused' | 'failed' | 'held';
  settledAt?: Date | null;
}

export async function insertTransfer(pool: Pool, input: InsertTransferInput): Promise<TransferRow> {
  const res = await pool.query<TransferRow>(
    `insert into transfers (id, reference, user_id, idempotency_key, from_bank, from_account, from_name, to_bank, to_account, to_name, to_phone, amount_minor, currency, note, status, settled_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     returning *`,
    [
      input.id,
      input.reference,
      input.userId,
      input.idempotencyKey,
      input.fromBank,
      input.fromAccount,
      input.fromName,
      input.toBank,
      input.toAccount,
      input.toName,
      input.toPhone,
      input.amountMinor,
      input.currency,
      input.note,
      input.status,
      input.settledAt ?? null,
    ],
  );
  return res.rows[0];
}

/** How many live operator accounts exist. The system is built for exactly one. */
export async function countAdmins(pool: Pool): Promise<number> {
  const res = await pool.query<{ count: string }>(`select count(*)::text as count from users where role = 'admin' and deleted_at is null`);
  return Number(res.rows[0]?.count ?? 0);
}

export async function listAdmins(pool: Pool): Promise<UserRow[]> {
  const res = await pool.query<UserRow>(`select * from users where role = 'admin' and deleted_at is null order by created_at asc`);
  return res.rows;
}

export async function findTransferByIdempotencyKey(pool: Pool, userId: string, key: string): Promise<TransferRow | null> {
  const res = await pool.query<TransferRow>('select * from transfers where user_id = $1 and idempotency_key = $2', [userId, key]);
  return res.rowCount ? res.rows[0] : null;
}

export async function findTransferById(pool: Pool, id: string): Promise<TransferRow | null> {
  const res = await pool.query<TransferRow>('select * from transfers where id = $1', [id]);
  return res.rowCount ? res.rows[0] : null;
}

export async function settleTransfer(
  pool: Pool,
  id: string,
  data: { ipnSettlementId: string; latencyMs: number },
): Promise<TransferRow> {
  const res = await pool.query<TransferRow>(
    `update transfers set status = 'settled', ipn_settlement_id = $2, latency_ms = $3, settled_at = now()
     where id = $1 returning *`,
    [id, data.ipnSettlementId, data.latencyMs],
  );
  return res.rows[0];
}

export async function failTransfer(pool: Pool, id: string, data: { code: string; reason: string; latencyMs?: number }): Promise<TransferRow> {
  const res = await pool.query<TransferRow>(
    `update transfers set status = 'failed', failure_code = $2, failure_reason = $3, latency_ms = $4 where id = $1 returning *`,
    [id, data.code, data.reason, data.latencyMs ?? null],
  );
  return res.rows[0];
}

export async function markTransferRefused(pool: Pool, id: string, data: { code: string; reason: string }): Promise<TransferRow> {
  const res = await pool.query<TransferRow>(
    `update transfers set status = 'refused', failure_code = $2, failure_reason = $3 where id = $1 returning *`,
    [id, data.code, data.reason],
  );
  return res.rows[0];
}

export async function listTransfersForAccount(pool: Pool, accountNumber: string, limit = 50): Promise<TransferRow[]> {
  const res = await pool.query<TransferRow>(
    `select * from transfers where from_account = $1 or to_account = $1 order by created_at desc limit $2`,
    [accountNumber, limit],
  );
  return res.rows;
}

export async function insertAlert(
  pool: Pool,
  input: {
    id: string;
    accountNumber: string;
    userId: string;
    rule: string;
    distinctRecipients: number;
    windowSeconds: number;
    transferId: string;
    detail: Record<string, unknown>;
  },
): Promise<AlertRow> {
  const res = await pool.query<AlertRow>(
    `insert into fraud_alerts (id, account_number, user_id, rule, distinct_recipients, window_seconds, transfer_id, detail)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [input.id, input.accountNumber, input.userId, input.rule, input.distinctRecipients, input.windowSeconds, input.transferId, JSON.stringify(input.detail)],
  );
  return res.rows[0];
}

export async function flagAccount(pool: Pool, accountNumber: string, alertId: string, reason: string): Promise<void> {
  await pool.query(
    `insert into account_flags (account_number, alert_id, reason)
     values ($1,$2,$3)
     on conflict (account_number) do update set alert_id = excluded.alert_id, reason = excluded.reason, flagged_at = now(), released_at = null`,
    [accountNumber, alertId, reason],
  );
}

export async function getActiveFlag(pool: Pool, accountNumber: string): Promise<{ account_number: string; alert_id: string | null; reason: string | null; flagged_at: Date } | null> {
  const res = await pool.query('select account_number, alert_id, reason, flagged_at from account_flags where account_number = $1 and released_at is null', [accountNumber]);
  return res.rowCount ? res.rows[0] : null;
}

export async function listAlertsForAccount(pool: Pool, accountNumber: string): Promise<AlertRow[]> {
  const res = await pool.query<AlertRow>('select * from fraud_alerts where account_number = $1 order by created_at desc limit 50', [accountNumber]);
  return res.rows;
}

export async function findAlert(pool: Pool, id: string): Promise<AlertRow | null> {
  const res = await pool.query<AlertRow>('select * from fraud_alerts where id = $1', [id]);
  return res.rowCount ? res.rows[0] : null;
}

export async function releaseAlert(pool: Pool, id: string): Promise<AlertRow | null> {
  const res = await pool.query<AlertRow>(`update fraud_alerts set status = 'released', released_at = now() where id = $1 returning *`, [id]);
  return res.rowCount ? res.rows[0] : null;
}

export async function releaseFlag(pool: Pool, accountNumber: string): Promise<void> {
  await pool.query('update account_flags set released_at = now() where account_number = $1 and released_at is null', [accountNumber]);
}

export async function clearSeedState(pool: Pool, accountNumbers: string[]): Promise<void> {
  await pool.query('update account_flags set released_at = now() where account_number = any($1::text[]) and released_at is null', [accountNumbers]);
  await pool.query(`update fraud_alerts set status = 'released', released_at = now() where account_number = any($1::text[]) and status = 'open'`, [accountNumbers]);
  await pool.query(`delete from transfers where (from_account = any($1::text[]) or to_account = any($1::text[])) and created_at > now() - interval '1 day'`, [
    accountNumbers,
  ]);
}

/** Serialises transfer attempts per account so two parallel requests cannot both pass the fraud check. */
export async function withAccountLock<T>(pool: Pool, accountNumber: string, fn: () => Promise<T>): Promise<T> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('select pg_advisory_lock(hashtext($1))', [`transec:${accountNumber}`]);
    return await fn();
  } finally {
    try {
      await client.query('select pg_advisory_unlock(hashtext($1))', [`transec:${accountNumber}`]);
    } finally {
      client.release();
    }
  }
}

export interface AuditRow {
  id: string;
  ts: Date;
  actor_user_id: string | null;
  actor_phone: string | null;
  actor_role: string;
  action: string;
  subject: string | null;
  outcome: string;
  detail: Record<string, unknown>;
  ip: string | null;
}

export async function listAllUsers(pool: Pool): Promise<UserRow[]> {
  const res = await pool.query<UserRow>(`select * from users order by created_at asc`);
  return res.rows;
}

export async function softDeleteUser(pool: Pool, id: string): Promise<void> {
  await pool.query(`update users set deleted_at = now(), status = 'closed' where id = $1`, [id]);
  await pool.query(`delete from sessions where user_id = $1`, [id]);
}

export async function setUserStatus(pool: Pool, id: string, status: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(`update users set status = $2 where id = $1 returning *`, [id, status]);
  if (status !== 'active') await pool.query(`delete from sessions where user_id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function touchLastLogin(pool: Pool, id: string): Promise<void> {
  await pool.query(`update users set last_login_at = now() where id = $1`, [id]);
}

export async function listAllTransfers(
  pool: Pool,
  options: { status?: string; search?: string; limit: number; offset: number },
): Promise<{ rows: TransferRow[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (options.status) {
    params.push(options.status);
    where.push(`status = $${params.length}`);
  }
  if (options.search) {
    params.push(`%${options.search}%`);
    where.push(
      `(reference ilike $${params.length} or from_account ilike $${params.length} or to_account ilike $${params.length} or from_name ilike $${params.length} or to_name ilike $${params.length})`,
    );
  }
  const clause = where.length ? `where ${where.join(' and ')}` : '';
  const totalRes = await pool.query<{ count: string }>(`select count(*)::text as count from transfers ${clause}`, params);
  params.push(options.limit, options.offset);
  const rows = await pool.query<TransferRow>(
    `select * from transfers ${clause} order by created_at desc limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return { rows: rows.rows, total: Number(totalRes.rows[0]?.count ?? 0) };
}

export async function listAudit(
  pool: Pool,
  options: { action?: string; search?: string; limit: number; offset: number },
): Promise<{ rows: AuditRow[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (options.action) {
    params.push(options.action);
    where.push(`action = $${params.length}`);
  }
  if (options.search) {
    params.push(`%${options.search}%`);
    where.push(`(subject ilike $${params.length} or actor_phone ilike $${params.length} or action ilike $${params.length})`);
  }
  const clause = where.length ? `where ${where.join(' and ')}` : '';
  const totalRes = await pool.query<{ count: string }>(`select count(*)::text as count from audit_log ${clause}`, params);
  params.push(options.limit, options.offset);
  const rows = await pool.query<AuditRow>(
    `select * from audit_log ${clause} order by ts desc limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return { rows: rows.rows, total: Number(totalRes.rows[0]?.count ?? 0) };
}


export async function findUserByEmail(pool: Pool, email: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(`select * from users where lower(email) = lower($1) limit 1`, [email]);
  return res.rows[0] ?? null;
}

export async function markEmailVerified(pool: Pool, id: string): Promise<void> {
  await pool.query(`update users set email_verified = true, email_verified_at = now() where id = $1`, [id]);
}

// ------------------------------------------------------------------ login lockout

export async function recordLoginAttempt(pool: Pool, input: { phone: string | null; ip: string | null; outcome: string }): Promise<void> {
  await pool.query(`insert into login_attempts (id, phone, ip, outcome) values ($1, $2, $3, $4)`, [
    `lat_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`,
    input.phone,
    input.ip,
    input.outcome,
  ]);
}

export async function countRecentFailures(pool: Pool, by: { phone?: string | null; ip?: string | null }, since: Date): Promise<number> {
  if (by.phone) {
    const { rows } = await pool.query<{ count: string }>(
      `select count(*)::text as count from login_attempts where phone = $1 and outcome = 'failed' and created_at >= $2`,
      [by.phone, since],
    );
    return Number(rows[0]?.count ?? 0);
  }
  const { rows } = await pool.query<{ count: string }>(
    `select count(*)::text as count from login_attempts where ip = $1 and outcome = 'failed' and created_at >= $2`,
    [by.ip, since],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function lockUser(pool: Pool, id: string, until: Date, failures: number): Promise<void> {
  await pool.query(`update users set failed_logins = $2, last_failed_login_at = now(), locked_until = $3 where id = $1`, [id, failures, until]);
}

export async function noteFailedLogin(pool: Pool, id: string, failures: number): Promise<void> {
  await pool.query(`update users set failed_logins = $2, last_failed_login_at = now() where id = $1`, [id, failures]);
}

export async function clearLoginFailures(pool: Pool, id: string): Promise<void> {
  await pool.query(`update users set failed_logins = 0, locked_until = null where id = $1 and (failed_logins <> 0 or locked_until is not null)`, [id]);
}

// ------------------------------------------------------------------ sessions

export async function createSessionWithDevice(
  pool: Pool,
  input: { token: string; userId: string; expiresAt: Date; userAgent: string | null; ip: string | null },
): Promise<void> {
  await pool.query(
    `insert into sessions (token, user_id, expires_at, user_agent, ip, last_seen_at) values ($1,$2,$3,$4,$5, now())`,
    [input.token, input.userId, input.expiresAt, input.userAgent, input.ip],
  );
}

export interface SessionRow {
  token: string;
  created_at: Date;
  expires_at: Date;
  user_agent: string | null;
  ip: string | null;
  last_seen_at: Date | null;
}

export async function listSessions(pool: Pool, userId: string): Promise<SessionRow[]> {
  const { rows } = await pool.query<SessionRow>(
    `select token, created_at, expires_at, user_agent, ip, last_seen_at
       from sessions where user_id = $1 and expires_at > now()
      order by coalesce(last_seen_at, created_at) desc`,
    [userId],
  );
  return rows;
}

export async function touchSession(pool: Pool, token: string): Promise<void> {
  await pool.query(`update sessions set last_seen_at = now() where token = $1 and (last_seen_at is null or last_seen_at < now() - interval '60 seconds')`, [token]);
}

export async function deleteSessionByToken(pool: Pool, userId: string, token: string): Promise<boolean> {
  const result = await pool.query(`delete from sessions where token = $1 and user_id = $2`, [token, userId]);
  return (result.rowCount ?? 0) > 0;
}

export async function deleteAllSessions(pool: Pool, userId: string): Promise<number> {
  const result = await pool.query(`delete from sessions where user_id = $1`, [userId]);
  return result.rowCount ?? 0;
}

export async function deleteOtherSessions(pool: Pool, userId: string, keepToken: string): Promise<number> {
  const result = await pool.query(`delete from sessions where user_id = $1 and token <> $2`, [userId, keepToken]);
  return result.rowCount ?? 0;
}

export async function setTransferLimit(pool: Pool, userId: string, limitMinor: number | null): Promise<void> {
  await pool.query(`update users set transfer_limit_minor = $2 where id = $1`, [userId, limitMinor]);
}

export async function insertReconciliationRun(pool: Pool, input: { id: string; day: string; ranBy: string; ranByPhone: string; balances: boolean; report: unknown }): Promise<void> {
  await pool.query(
    `insert into reconciliation_runs (id, day, ran_by, ran_by_phone, balances, report) values ($1,$2,$3,$4,$5,$6)`,
    [input.id, input.day, input.ranBy, input.ranByPhone, input.balances, JSON.stringify(input.report)],
  );
}

export async function listReconciliationRuns(pool: Pool, limit = 30) {
  const { rows } = await pool.query(
    `select id, day, ran_at, ran_by_phone, balances, report from reconciliation_runs order by ran_at desc limit $1`,
    [limit],
  );
  return rows;
}

/* ------------------------------------------------------------ mule controls */

export interface IdentityDocumentInput {
  id: string;
  userId: string;
  accountNumber: string | null;
  storageKey: string | null;
  nationalId: string | null;
  nameNormalized: string | null;
  birthDate: string | null;
  engine: string;
  documentLike?: boolean;
}

export interface IdentityMatchRow {
  userId: string;
  accountNumber: string | null;
  phone: string;
  fullName: string;
  nationalId: string | null;
  nameNormalized: string | null;
  birthDate: string | null;
}

export async function insertIdentityDocument(pool: Pool, input: IdentityDocumentInput): Promise<void> {
  await pool.query(
    `insert into identity_documents (id, user_id, account_number, storage_key, national_id, name_normalized, birth_date, engine, document_like)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [input.id, input.userId, input.accountNumber, input.storageKey, input.nationalId, input.nameNormalized, input.birthDate, input.engine, input.documentLike ?? false],
  );
}

/**
 * Two rules, strongest first: the same national ID number on two accounts is the
 * same person; a name plus a date of birth is only treated as the same person
 * when both match. A name on its own never locks anything.
 */
export async function findIdentityMatches(
  pool: Pool,
  input: { userId: string; nationalId: string | null; nameNormalized: string | null; birthDate: string | null },
): Promise<IdentityMatchRow[]> {
  const res = await pool.query(
    `select d.user_id, d.account_number, d.national_id, d.name_normalized, d.birth_date, u.phone, u.full_name
       from identity_documents d join users u on u.id = d.user_id
      where d.user_id <> $1
        and ( ($2::text is not null and d.national_id = $2)
           or ($3::text is not null and $4::text is not null and d.name_normalized = $3 and d.birth_date = $4) )
      order by d.created_at desc
      limit 5`,
    [input.userId, input.nationalId, input.nameNormalized, input.birthDate],
  );
  return res.rows.map((r: any) => ({
    userId: r.user_id,
    accountNumber: r.account_number,
    phone: r.phone,
    fullName: r.full_name,
    nationalId: r.national_id,
    nameNormalized: r.name_normalized,
    birthDate: r.birth_date,
  }));
}

/** Name-only overlap: never a lock, only something an operator should look at. */
export async function findNameOverlaps(
  pool: Pool,
  input: { userId: string; nameNormalized: string | null },
): Promise<IdentityMatchRow[]> {
  if (!input.nameNormalized) return [];
  const res = await pool.query(
    `select d.user_id, d.account_number, d.national_id, d.name_normalized, d.birth_date, u.phone, u.full_name
       from identity_documents d join users u on u.id = d.user_id
      where d.user_id <> $1 and d.name_normalized = $2
      limit 5`,
    [input.userId, input.nameNormalized],
  );
  return res.rows.map((r: any) => ({
    userId: r.user_id,
    accountNumber: r.account_number,
    phone: r.phone,
    fullName: r.full_name,
    nationalId: r.national_id,
    nameNormalized: r.name_normalized,
    birthDate: r.birth_date,
  }));
}

export interface AdminAlertInput {
  id: string;
  kind: string;
  severity?: string;
  userId: string | null;
  accountNumber: string | null;
  counterpartUserId: string | null;
  counterpartAccountNumber: string | null;
  matchingFields: string[];
  detail: Record<string, unknown>;
}

export async function createAdminAlert(pool: Pool, input: AdminAlertInput): Promise<void> {
  // One open alert per duplicate pair: a person retrying the same document is the
  // same fact, not a second one. A reviewed alert can be raised again later.
  await pool.query(
    `insert into admin_alerts (id, kind, severity, user_id, account_number, counterpart_user_id, counterpart_account_number, matching_fields, detail)
     select $1,$2,$3,$4,$5,$6,$7,$8,$9
      where not exists (
        select 1 from admin_alerts
         where kind = $2 and user_id = $4 and counterpart_account_number = $7 and status = 'open')`,
    [
      input.id,
      input.kind,
      input.severity ?? 'high',
      input.userId,
      input.accountNumber,
      input.counterpartUserId,
      input.counterpartAccountNumber,
      input.matchingFields,
      JSON.stringify(input.detail ?? {}),
    ],
  );
}

export async function listAdminAlerts(pool: Pool, status = 'open'): Promise<any[]> {
  const res = await pool.query(
    `select a.*, u.full_name as user_name, u.phone as user_phone,
            c.full_name as counterpart_name, c.phone as counterpart_phone
       from admin_alerts a
       left join users u on u.id = a.user_id
       left join users c on c.id = a.counterpart_user_id
      where ($1 = 'all' or a.status = $1)
      order by a.created_at desc
      limit 50`,
    [status],
  );
  return res.rows.map((r: any) => ({
    id: r.id,
    kind: r.kind,
    severity: r.severity,
    status: r.status,
    userId: r.user_id,
    accountNumber: r.account_number,
    counterpartAccountNumber: r.counterpart_account_number,
    userName: r.user_name,
    userPhone: r.user_phone,
    counterpartName: r.counterpart_name,
    counterpartPhone: r.counterpart_phone,
    matchingFields: r.matching_fields ?? [],
    detail: r.detail ?? {},
    createdAt: new Date(r.created_at).toISOString(),
    acknowledgedAt: r.acknowledged_at ? new Date(r.acknowledged_at).toISOString() : null,
  }));
}

export async function ackAdminAlert(pool: Pool, id: string): Promise<boolean> {
  const res = await pool.query(`update admin_alerts set status = 'acknowledged', acknowledged_at = now() where id = $1`, [id]);
  return Boolean(res.rowCount);
}

/** True once the account has a document the reader accepted. */
export async function hasVerifiedIdentity(pool: Pool, userId: string): Promise<boolean> {
  const res = await pool.query(`select 1 from identity_documents where user_id = $1 and document_like = true limit 1`, [userId]);
  return Boolean(res.rowCount);
}

/* ------------------------------------------------------ account verification */

export async function setVerificationState(pool: Pool, userId: string, state: string): Promise<void> {
  await pool.query(`update users set verification_state = $2 where id = $1`, [userId, state]);
}

export async function markAccountVerified(
  pool: Pool,
  input: { userId: string; name: string; engine: string },
): Promise<void> {
  await pool.query(
    `update users set verification_state = 'verified', verified_at = now(), verification_name = $2, verification_engine = $3 where id = $1`,
    [input.userId, input.name, input.engine],
  );
}

export async function findUserByAccountNumber(pool: Pool, accountNumber: string): Promise<UserRow | null> {
  const { rows } = await pool.query<UserRow>(`select * from users where account_number = $1 and deleted_at is null limit 1`, [accountNumber]);
  return rows[0] ?? null;
}

export async function isAccountVerified(pool: Pool, userId: string): Promise<boolean> {
  const { rows } = await pool.query<{ state: string }>(`select coalesce(verification_state,'verified') as state from users where id = $1`, [userId]);
  return (rows[0]?.state ?? 'verified') === 'verified';
}
