# FYNZA — report, deck and demo plan (post-rebuild)

Everything below describes the system as it is built now, not the older TranSec build.
Sources of truth: the running app at https://fynza.100.29.47.11.nip.io, `infra/aws/provision.py`,
`infra/aws/security_tests.py`, and the test suite in `tests/acceptance.test.ts`.

## Facts to cite (verified, do not round up)

| Fact | Value |
| --- | --- |
| Tests | 20 tests, 20 pass, 0 fail, ~4.2 s |
| Live cross-bank transfer | 250 EGP, TS-20261225-XYTXJJ, settlement ipn_118a73dab05f404b8cb063cf, 107 ms |
| Fraud refusal | TS-20261225-XJQA3Y, alert alt_51a0c063260d48c18f35319d, 2 recipients, 300 s window |
| Branded receipts proof | 25 EGP, TS-20261226-MRQEL3, two SMTP hand-offs logged at 00:19:24 |
| Services | 8 containers: postgres, bank-a, bank-b, bank-c, bank-d, bank-e, ipn, central |
| Host | EC2 t3.small, us-east-1, Elastic IP 100.29.47.11, Amazon Linux 2023, Docker + Compose |
| Cost | about 15.8 USD per month (instance + 8 GB gp3 + free Elastic IP while attached) |

## 1. Problem and objective
Instant payment networks move money between independent banks in seconds. The hard part
is not the movement; it is deciding, before the money moves, whether the request is the
account holder's. FYNZA simulates a full network: five banks that never see each other's
data, a clearing network between them, and one central server that faces the customer and
owns the single fraud decision.

## 2. The components and why each exists
1. **Customer app** (React + Vite + Router + Tailwind): sign-in, balance, transfer wizard,
   history, beneficiaries, admin area, email verification. It renders the server's verdict;
   it never decides anything about money or fraud.
2. **Central server** (Express + TypeScript): sessions, registration, transfer orchestration,
   the fraud rule, the audit log, the admin API, transactional email.
3. **The five banks** (one service, five deployments, separate databases): the accounts and
   balances. Neither can read the other's database; all movement goes through the network.
4. **IPN (instant payment network)**: the directory (phone to bank and account) and settlement.
   It is the only party that sees all five banks' instructions for a single transfer.
5. **PostgreSQL**: one instance, six databases (central, bank_a, bank_b, bank_c, bank_d, bank_e, ipn), so isolation
   is enforced by the database boundary rather than by convention.

New in this build: **S3** for identity documents and receipts, **IAM** for least-privilege
access from the instance, **AI** (Bedrock Converse with Comprehend fallback) for a second,
advisory fraud signal.

## 3. The transfer journey (eight steps)
1. The customer confirms amount and recipient in the app.
2. The central server resolves the phone through the IPN directory to a bank and account.
3. It checks the sender's balance at the sender's bank.
4. The fraud rule runs, before any money is reserved.
5. The central server asks the IPN to settle.
6. The IPN debits the sender's bank and credits the recipient's bank in one settlement id.
7. The transfer row is marked settled with its reference and latency.
8. Both parties receive a branded receipt by email; the audit log records the event.

## 4. The fraud rule (unchanged, and why the window is 300 seconds)
One rule: an account that sends to more than one distinct recipient inside a 300 second
window is refused and flagged. 300 seconds is the smallest window that still catches
"one recipient, then another" while a genuine person rarely pays two different people in
under five minutes. It sits behind a `FraudEngine` interface: one function in, one decision
out, no writes and no network calls inside it, so a scored model can replace it without
touching the transfer path. The AI verdict (section 6) is advisory input to this rule, not
a replacement for it.

## 5. Architecture (draw from this, not from imagination)
- One EC2 instance, one security group `fynza-sg` (HTTP in, all egress, no SSH), one
  Elastic IP, Docker Compose running the eight services, Postgres on a named volume.
- The instance carries `fynza-ec2-role` through `fynza-ec2-profile`; the app gets short-lived
  credentials from IMDSv2 and no key is stored on disk.
- Private S3 bucket `fynza-docs-<account>-us-east-1`: four Block Public Access flags,
  AES256 default encryption, a bucket policy that denies any request over plain HTTP, a
  lifecycle rule (30 days to Standard-IA, expire at 365), prefixes `identity/`, `receipts/`,
  `exports/`.
- AI: the transfer's own text and context go to Bedrock Converse; if model access is not
  enabled, Comprehend returns the sentiment and entities instead. Either way the result is a
  structured verdict (risk level plus reason) recorded with the transfer.

## 6. Implementation choices and stack
TypeScript end to end, Express 5, Zod at every boundary, `pg` with explicit SQL (no ORM, so
the isolation between the six databases is visible), React 19 + Vite + Tailwind, bcrypt for
passwords with a scrypt fallback for older rows, nodemailer behind a `MailTransport`
interface, Docker Compose for one-command bring-up, and a seeded seeded world that is ordinary
rows in the same tables as real registrations.

## 7. Tests and results
20 tests: the original 7 acceptance tests plus registration, duplicate phone, duplicate
email, invalid email, wrong password, a normal user refused on every admin route, admin
create and soft delete, admin protection, the audit log recording admin actions, the
account-scoped code reaching the registered address, single use and rate limiting, and the
two branded receipts. Report the real duration from the run.

## 8. Live deployment
URL, the eight services, the seeded customer accounts, the admin account, and the screenshots: sign-in,
home with the money path, the review step, a settled transfer, the fraud refusal, the flagged
account, the admin users table, the audit log, the email verification screen.

## 9. Security
Least privilege by role and by user area; no administrator policy on any of the five area
users; the admin API re-reads the role from the database on every request; passwords hashed;
verification codes stored only as hashes with an expiry, a single-use flag and a rate limit;
S3 private with TLS-only policy; no SSH in the final security group; the audit log is
append-only from the application's point of view.

## 10. The three mandatory security tests
1. S3 object read without permission -> AccessDenied, plus an anonymous GET that returns 403.
2. An IAM action denied by policy -> the network user cannot terminate an instance.
3. A restricted application function reached by an unauthorized account -> a normal customer
   calling `/api/admin/users` gets 403 and the attempt lands in the audit log.
`infra/aws/security_tests.py` runs all three and prints PASS/FAIL with the exact error code.

## 11. Limitations (state them plainly)
Single instance, no replication, no TLS on the address (no domain yet), the AI verdict is
advisory, the fraud window is fixed rather than adaptive, no operator console for reviewing
alerts beyond the admin tables, and the seeded data lives in the same database as real
registrations.

## 12. Future work
Domain and TLS, a second rule set scored by the model, alert review workflow, object storage
for every receipt instead of email only, and a queue between central and the banks.

## Deck (12 slides)
1 Title + URL. 2 Problem. 3 Eight components. 4 Architecture. 5 Transfer journey with the rule
marked. 6 The fraud rule and its window. 7 Replaceable rule (interface). 8 IAM and S3 structure
(least privilege, private bucket). 9 AI in the workflow. 10 Live screenshots (home, review,
fraud refusal). 11 Evidence (tests, latency, security tests). 12 Limits + URL.

## Demo script (Egyptian Arabic, ~4 minutes)
Sign in -> balance and money path -> cross-bank transfer settling -> history -> the fraud
scenario (blocked transfer, flagged account) -> admin area: users, audit log -> what the rule
proves. Mark every click; keep the FYNZA name throughout.
