export const CENTRAL_SCHEMA = `
create table if not exists users (
  id            text primary key,
  phone         text not null unique,
  full_name     text not null,
  password_hash text not null,
  bank_id       text not null,
  account_number text not null unique,
  created_at    timestamptz not null default now()
);

create table if not exists sessions (
  token      text primary key,
  user_id    text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists beneficiaries (
  id             text primary key,
  user_id        text not null references users(id) on delete cascade,
  name           text not null,
  phone          text,
  bank_id        text not null,
  account_number text not null,
  created_at     timestamptz not null default now(),
  unique (user_id, account_number)
);

create table if not exists transfers (
  id             text primary key,
  reference      text not null unique,
  user_id        text not null references users(id),
  idempotency_key text,
  from_bank      text not null,
  from_account   text not null,
  from_name      text not null default '',
  to_bank        text not null,
  to_account     text not null,
  to_name        text not null,
  to_phone       text,
  amount_minor   bigint not null check (amount_minor > 0),
  currency       text not null default 'EGP',
  note           text,
  status         text not null check (status in ('pending','settled','refused','failed')),
  failure_code   text,
  failure_reason text,
  ipn_settlement_id text,
  latency_ms     int,
  created_at     timestamptz not null default now(),
  settled_at     timestamptz
);

create unique index if not exists transfers_idempotency_idx on transfers (user_id, idempotency_key) where idempotency_key is not null;
create index if not exists transfers_from_idx on transfers (from_account, created_at desc);
create index if not exists transfers_to_idx on transfers (to_account, created_at desc);

create table if not exists fraud_alerts (
  id                  text primary key,
  account_number      text not null,
  user_id             text,
  rule                text not null,
  distinct_recipients int not null,
  window_seconds      int not null,
  transfer_id         text,
  detail              jsonb not null default '{}'::jsonb,
  status              text not null default 'open' check (status in ('open','released')),
  created_at          timestamptz not null default now(),
  released_at         timestamptz
);

create index if not exists fraud_alerts_account_idx on fraud_alerts (account_number, created_at desc);

create table if not exists account_flags (
  account_number text primary key,
  alert_id       text,
  reason         text,
  flagged_at     timestamptz not null default now(),
  released_at    timestamptz
);
`;

/**
 * Accounts, roles, audit trail and one-time codes.
 * Added on top of the original schema; every statement is idempotent so an
 * existing database upgrades in place without losing data.
 */
export const CENTRAL_SCHEMA_EXT = `
-- A transfer can now be held for a security check instead of settling.
alter table transfers drop constraint if exists transfers_status_check;
alter table transfers add constraint transfers_status_check
  check (status in ('pending','settled','refused','failed','held'));
alter table users add column if not exists role text not null default 'user';
alter table users add column if not exists status text not null default 'active';
alter table users add column if not exists deleted_at timestamptz;
alter table users add column if not exists last_login_at timestamptz;
alter table users alter column bank_id drop not null;
alter table users alter column account_number drop not null;

create table if not exists audit_log (
  id            text primary key,
  ts            timestamptz not null default now(),
  actor_user_id text,
  actor_phone   text,
  actor_role    text not null default 'system',
  action        text not null,
  subject       text,
  outcome       text not null default 'ok',
  detail        jsonb not null default '{}'::jsonb,
  ip            text
);

create index if not exists audit_log_ts_idx on audit_log (ts desc);
create index if not exists audit_log_action_idx on audit_log (action, ts desc);

create table if not exists otp_codes (
  id          text primary key,
  phone       text not null,
  purpose     text not null default 'signin',
  code_hash   text not null,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  attempts    int not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists otp_codes_phone_idx on otp_codes (phone, created_at desc);

alter table users add column if not exists email text;
alter table users add column if not exists email_verified boolean not null default false;
alter table users add column if not exists email_verified_at timestamptz;
create unique index if not exists users_email_unique on users (lower(email)) where email is not null;
alter table otp_codes add column if not exists user_id text;

alter table sessions add column if not exists user_agent text;
alter table sessions add column if not exists ip text;
alter table sessions add column if not exists last_seen_at timestamptz;

-- daily limit per account (null = the platform default) and reconciliation runs
alter table users add column if not exists transfer_limit_minor bigint;

create table if not exists reconciliation_runs (
  id          text primary key,
  day         date not null,
  ran_at      timestamptz not null default now(),
  ran_by      text,
  ran_by_phone text,
  balances    boolean not null,
  report      jsonb not null
);
create index if not exists reconciliation_runs_day_idx on reconciliation_runs (day desc, ran_at desc);

-- login lockout
alter table users add column if not exists failed_logins int not null default 0;
alter table users add column if not exists last_failed_login_at timestamptz;
alter table users add column if not exists locked_until timestamptz;

create table if not exists login_attempts (
  id         text primary key,
  phone      text,
  ip         text,
  outcome    text not null,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_phone_idx on login_attempts (phone, created_at desc);
create index if not exists login_attempts_ip_idx on login_attempts (ip, created_at desc);

-- ---------------------------------------------------------------- cards
-- One active card per account. The unique index is the last line of defence:
-- the service refuses a second card long before it could ever be written.
create table if not exists cards (
  id          text primary key,
  user_id     text not null references users(id) on delete cascade,
  holder_name text not null,
  brand       text not null default 'unknown',
  last4       text not null,
  exp_month   int,
  exp_year    int,
  status      text not null default 'active' check (status in ('active','retired','blocked')),
  created_at  timestamptz not null default now(),
  retired_at  timestamptz
);
create unique index if not exists cards_one_active_per_account on cards (user_id) where status = 'active';

-- Account review: set when something needs an operator's eyes (a second card).
alter table users add column if not exists review_state text not null default 'clear';
alter table users add column if not exists review_reason text;
alter table users add column if not exists review_since timestamptz;

create table if not exists security_alerts (
  id             text primary key,
  user_id        text not null,
  account_number text,
  rule           text not null,
  detail         jsonb not null default '{}'::jsonb,
  status         text not null default 'open' check (status in ('open','released')),
  created_at     timestamptz not null default now(),
  released_at    timestamptz
);
create index if not exists security_alerts_user_idx on security_alerts (user_id, created_at desc);
create index if not exists security_alerts_status_idx on security_alerts (status, created_at desc);
alter table security_alerts add column if not exists review_state text not null default 'new';
alter table security_alerts add column if not exists reviewed_at timestamptz;
alter table security_alerts add column if not exists reviewed_by text;
create index if not exists security_alerts_review_idx on security_alerts (review_state, created_at desc);
alter table security_alerts add column if not exists customer_name text;
alter table security_alerts add column if not exists customer_phone text;
alter table security_alerts drop constraint if exists security_alerts_status_check;
alter table security_alerts add constraint security_alerts_status_check check (status in ('open','released','closed'));

-- What operators actually ask the console, and what it answered. The box parses
-- in the page, so this is the only record of the questions it could not answer.
create table if not exists ask_log (
  id         text primary key,
  user_id    text,
  phone      text,
  question   text not null,
  answer     text,
  understood boolean not null default true,
  matched    text,
  elapsed_ms integer,
  created_at timestamptz not null default now()
);
create index if not exists ask_log_created_idx on ask_log (created_at desc);

-- How hard a rule bites. A value an operator can see and change, not something
-- buried in code: high stops the money, medium lets it move and raises an alert
-- for review, low only writes to the log.
create table if not exists rule_settings (
  rule       text primary key,
  severity   text not null default 'medium' check (severity in ('high','medium','low')),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into rule_settings (rule, severity) values
  ('MANY_SENDERS_ONE_ACCOUNT', 'high'),
  ('YOUNG_ACCOUNT_LARGE_TRANSFER', 'high'),
  ('CIRCULAR_FLOW', 'high'),
  ('SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS', 'high'),
  ('SMURFING', 'medium'),
  ('PASS_THROUGH', 'medium'),
  ('DORMANT_ACCOUNT_WAKES', 'medium'),
  ('REPEATED_ROUTE', 'medium'),
  ('UNUSUAL_HOUR', 'medium'),
  ('REPEATED_FAILURES', 'medium'),
  ('RAPID_DRAIN', 'high'),
  ('SAME_DAY_CLUSTER', 'high'),
  ('THRESHOLD_AVOIDANCE', 'medium'),
  ('NEW_BENEFICIARY_LARGE_FIRST', 'medium'),
  ('REPEATED_IDENTICAL_AMOUNT', 'medium'),
  ('CARD_SECOND_ADDED', 'high'),
  ('CARD_REPLACED', 'high'),
  ('PROBE_BURST', 'medium')
on conflict (rule) do nothing;
`;

export const IDENTITY_SCHEMA = `
-- Transfer keys: one image per account, carrying a QR payload with a secret
-- token. Only the SHA-256 of the token is kept, never the image.
create table if not exists transfer_keys (
  id             text primary key,
  user_id        text not null,
  account_number text,
  token_hash     text not null,
  issued_at      timestamptz not null default now(),
  superseded_at  timestamptz
);
-- The balance PIN (a credential: hash only) and the locked savings wallet.
alter table users add column if not exists pin_hash text;
alter table users add column if not exists pin_set_at timestamptz;
alter table users add column if not exists pin_attempts int not null default 0;
alter table users add column if not exists pin_locked_until timestamptz;
alter table users add column if not exists pin_verified_at timestamptz;
alter table users add column if not exists savings_account_number text;

create table if not exists savings_vaults (
  id                     text primary key,
  user_id                text not null,
  account_number         text not null,
  savings_account_number text not null,
  principal_minor        bigint not null check (principal_minor > 0),
  lock_months            int not null check (lock_months in (1,3,6,12)),
  locked_until           timestamptz not null,
  reference              text not null unique,
  status                 text not null default 'locked' check (status in ('locked','released')),
  created_at             timestamptz not null default now(),
  released_at            timestamptz
);
create index if not exists savings_vaults_user_idx on savings_vaults (user_id, created_at desc);

create index if not exists transfer_keys_user_idx on transfer_keys (user_id, issued_at desc);
create index if not exists transfer_keys_hash_idx on transfer_keys (token_hash);
-- Account verification: a new account can neither send nor receive until a card
-- in the holder's name has been read and matched. Existing rows are verified, so
-- the seeded demo accounts keep working.
alter table users add column if not exists verification_state text not null default 'verified';
alter table users add column if not exists verified_at timestamptz;
alter table users add column if not exists verification_name text;
alter table users add column if not exists verification_engine text;
create table if not exists identity_documents (
  id              text primary key,
  user_id         text not null,
  account_number  text,
  storage_key     text,
  national_id     text,
  name_normalized text,
  birth_date      text,
  engine          text,
  created_at      timestamptz not null default now()
);
alter table identity_documents add column if not exists document_like boolean not null default false;
create index if not exists identity_documents_national_idx on identity_documents (national_id);
create index if not exists identity_documents_name_idx on identity_documents (name_normalized, birth_date);

create table if not exists admin_alerts (
  id                          text primary key,
  kind                        text not null,
  severity                    text not null default 'high',
  user_id                     text,
  account_number              text,
  counterpart_user_id         text,
  counterpart_account_number  text,
  matching_fields             text[] not null default '{}',
  detail                      jsonb not null default '{}'::jsonb,
  status                      text not null default 'open',
  created_at                  timestamptz not null default now(),
  acknowledged_at             timestamptz
);
create index if not exists admin_alerts_status_idx on admin_alerts (status, created_at desc);

do $$ begin
  create unique index if not exists users_email_unique on users (lower(email)) where email is not null;
exception when others then null; end $$;
-- Test data only. Accounts flagged is_test_data have the code they were issued
-- recorded server-side so the automated suite can finish a code flow. There is
-- no route, no admin screen and no way to read it for a real account; the code
-- still verifies against the same hash as every other account.
alter table users add column if not exists is_test_data boolean not null default false;

create table if not exists qa_code_capture (
  id          text primary key,
  user_id     text,
  phone       text not null,
  purpose     text not null,
  code        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists qa_code_capture_phone_idx on qa_code_capture (phone, created_at desc);

-- ---------------------------------------------------------------- cards
-- One active card per account. The service refuses a second card long before
-- this index could ever be needed; it is the last line of defence.
create table if not exists cards (
  id          text primary key,
  user_id     text not null references users(id) on delete cascade,
  holder_name text not null,
  brand       text not null default 'unknown',
  last4       text not null,
  exp_month   int,
  exp_year    int,
  status      text not null default 'active' check (status in ('active','retired','blocked')),
  created_at  timestamptz not null default now(),
  retired_at  timestamptz
);
create unique index if not exists cards_one_active_per_account on cards (user_id) where status = 'active';

-- Account review: set when something needs an operator's eyes (a second card).
alter table users add column if not exists review_state text not null default 'clear';
alter table users add column if not exists review_reason text;
alter table users add column if not exists review_since timestamptz;
`;
