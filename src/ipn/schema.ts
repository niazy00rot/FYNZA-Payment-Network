export const IPN_SCHEMA = `
create table if not exists directory (
  phone          text primary key,
  full_name      text not null,
  bank_id        text not null,
  account_number text not null unique,
  updated_at     timestamptz not null default now()
);

create index if not exists directory_name_idx on directory (lower(full_name));

create table if not exists messages (
  id            text primary key,
  transfer_ref  text not null unique,
  from_bank     text not null,
  to_bank       text not null,
  from_account  text not null,
  to_account    text not null,
  amount_minor  bigint not null,
  currency      text not null,
  status        text not null,
  failure_code  text,
  failure_reason text,
  latency_ms    int,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
`;
