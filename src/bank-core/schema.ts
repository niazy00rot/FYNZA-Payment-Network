export const BANK_SCHEMA = `
create table if not exists accounts (
  account_number   text primary key,
  holder_name      text not null,
  phone            text not null unique,
  currency         text not null default 'EGP',
  status           text not null default 'active',
  created_at       timestamptz not null default now()
);

-- Balances are never stored: an account's balance is always the sum of its
-- ledger entries (credits and debit reversals positive, debits negative).
-- This drops the column on databases created before the change.
alter table accounts drop column if exists balance_minor;

create table if not exists ledger (
  id                  bigserial primary key,
  account_number      text not null references accounts(account_number),
  transfer_ref        text not null,
  direction           text not null check (direction in ('debit','credit','debit_reversal')),
  amount_minor        bigint not null check (amount_minor > 0),
  balance_after_minor bigint not null,
  counterparty_name   text,
  counterparty_bank   text,
  note                text,
  created_at          timestamptz not null default now(),
  constraint ledger_entry_once unique (transfer_ref, direction, account_number)
);

create index if not exists ledger_account_idx on ledger (account_number, created_at desc);
`;
