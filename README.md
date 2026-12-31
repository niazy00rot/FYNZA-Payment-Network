# FYNZA — a simulated instant payment network

FYNZA is a graduation project that builds a working instant payment network end to end: a customer
web app, a central server that decides and records, two independent banks, and a network switch that
carries the money between them. It is the same shape as a real instant payment scheme (a transfer
leaves the app, is checked, crosses a switch, is debited at one bank and credited at the other, and
settles in milliseconds), except that everything is simulated. No real bank, no real money, no
payment gateway.

The project was previously called TranSec. The old name survives only in technical identifiers that
are expensive to rename: the Docker image `transec:latest`, the container names, and the database
names (`transec_central`, `transec_bank_a`, `transec_bank_b`, `transec_ipn`). Everywhere a person
looks, it says FYNZA.

A full Arabic description of the project, the demo scenario and the simulation limits is in
[`README.ar.md`](README.ar.md).

---

## 1. What is in this archive

| Path | What it is |
|---|---|
| `src/central/` | **Central server** (port 4000). The only service the app talks to. Owns users, sessions, login lockout, beneficiaries, transfers, the daily limit, the confirmation codes, the audit log, the email receipts, the identity check, the admin API, and the SSE stream that pushes balance changes to the browser. Also serves the built front end. |
| `src/central/rules.ts` | **The fraud rules**: seventeen plain queries over the ledger, each with a severity and a sentence saying what it saw. A hit holds the transfer instead of settling it, opens a case in the console queue and writes an alert; the operator then confirms or releases it. `src/central/fraud/` keeps the first single-rule engine behind the same interface. |
| `src/bank-a/`, `src/bank-b/`, `src/bank-c/`, `src/bank-d/`, `src/bank-e/` | **The five banks** (ports 4201–4205). Each is a separate service with its own database, its own customers, accounts and balances. Nile Bank is A, Horizon Bank is B, Delta Bank is C, Pyramid Bank is D, Sahara Bank is E. They share code through `bank-core` but no data. |
| `src/bank-core/` | Shared bank implementation: schema, repository (balances, debit, credit, day reconciliation), HTTP routes, the internal-key guard. |
| `src/ipn/` | **The network switch** (port 4100). Holds the phone-to-bank directory, receives a transfer, debits the sender's bank, credits the receiver's bank, and reverses the debit if the credit fails. Writes the settlement record. |
| `src/shared/` | Cross-service helpers: money in minor units, database pool, HTTP error shape, ids, logger, config (every environment variable is read here or in the service that owns it). |
| `services/risk/` | **Risk sidecar** (Python, FastAPI). Optional: when `RISK_URL` is set, central asks it to score a pending transfer before the rules decide. It can hold money, never release it, and if it is down or slow the rules decide exactly as before. The trained model is `services/risk/artifacts/model.joblib`. |
| `tts/` | **Arabic speech service**: turns the hold sentence into an mp3 for the console over the Edge TTS websocket, no key and no cloud account, every sentence cached on disk by its hash. |
| `ops/build.sh` | The standard build: prunes the build cache, rebuilds the image and reports disk. |
| `web/` | **Customer app and admin console**. React 19, Vite, React Router, Tailwind v4. All HTTP calls live in `web/src/api.js`; screens in `web/src/pages/`; the shared shell, money-path animation and UI primitives in `web/src/components/`. `web/src/styles.css` holds the design tokens (colour, spacing, type scale, motion) that every screen uses. |
| `tests/` | **Acceptance tests**: 36 tests that run against a real PostgreSQL and real HTTP, covering transfers, fraud, limits, lockout, sessions, reconciliation and email. |
| `scripts/` | One-command local run (`dev-up.mjs`), database creation, an end-to-end browser script, and the Puppeteer screenshot scripts used to capture the live screens. |
| `infra/aws/` | **AWS provisioning and deployment** (Python, boto3): `provision.py` creates the cloud structure, `deploy.py` ships the app, `security_tests.py` proves the boundaries hold, `teardown_old.py` removes a retired stack. See section 7. |
| `infra/postgres/init/` | SQL that creates the six databases on first start of the Postgres container. |
| `docs/schema/` | **The SQL schema of the running system**, one file per database, dumped from the live instance with `pg_dump --schema-only`. |
| `docs/ARCHITECTURE.md` | How the eight parts fit together, the transfer sequence, and the failure paths. |
| `docs/API.md` | The HTTP surface: every endpoint, request, response and error code. |
| `docs/REPORT-PLAN.md` | The structure the written report follows. |
| `docs/demo-script-ar.md` | The spoken demo script (Arabic). |
| `Dockerfile`, `docker-compose.yml` | Build and run the whole stack with one command. |
| `.env.example` | Every environment variable with a working local default. |

Nothing in this archive needs a secret to read it. There is no `.env`, no key, no credential and no
`node_modules` or build output. The live deployment keeps its own `.env` on the server, readable
only by root, and it is never copied into the repository.

---

## 2. Run it locally

Requirements: **Node.js 20 or newer** (tested on 22). Docker is optional, for option A only.

### A. One command, with Docker

```bash
docker compose up --build
```

Then open **http://localhost:4000**. Postgres, all five banks, the switch and the central server all
start; the front end is served by the central server.

### B. One command, without Docker (embedded PostgreSQL)

```bash
npm install
npm run demo
```

This starts a local PostgreSQL (downloaded once into `.data/`), creates the six databases, builds
the front end, and starts the seven services. Open **http://localhost:4000**.

### C. Against a PostgreSQL you already run

```bash
npm install
ADMIN_DATABASE_URL=postgres://user:pass@127.0.0.1:5432/postgres npm run db:create
cp .env.example .env      # then set the four DATABASE_URL_* values
npm run build
npm run start
```

### D. Development mode, with hot reload

```bash
npm run dev
```

The front end runs on **http://localhost:5173** through Vite; the services behave as above.

### Tests

```bash
npm test
```

36 tests, about 15 seconds, run against a real PostgreSQL and real HTTP. They start their own PostgreSQL, start the seven
services over HTTP, and drive them like a client would, so they check the system and not a mock of
it.

---

## 3. Demo accounts

All demo passwords are `Fynza#2026`. They are seeded only when `SEED_DEMO` is not `false`.
Three accounts per bank. Each starts with a 500 EGP opening grant from the FYNZA treasury,
then the seeded transfers below move money between them, so the balances differ — every
balance is the sum of that account's ledger, never a stored number.

| Name | Phone | Bank | Balance after seeding (EGP) |
|---|---|---|---|
| Abdallah Nasser | 01000000000 | Nile Bank | 410.00 |
| Ahmed Samir | 01233445566 | Nile Bank | 515.00 |
| Mariam Adel | 01144556677 | Nile Bank | 615.00 |
| Sara Mahmoud | 01122334455 | Horizon Bank | 475.00 |
| Nour Hassan | 01555667788 | Horizon Bank | 675.00 |
| Karim Fouad | 01099887766 | Horizon Bank | 485.00 |
| Tarek Mahmoud | 01033445566 | Delta Bank | 440.00 |
| Salma Ibrahim | 01155667788 | Delta Bank | 440.00 |
| Mostafa Adel | 01566778899 | Delta Bank | 450.00 |
| Hana Youssef | 01044556677 | Pyramid Bank | 525.00 |
| Omar Sherif | 01255667788 | Pyramid Bank | 485.00 |
| Laila Ahmed | 01177889900 | Pyramid Bank | 490.00 |
| Ziad Hassan | 01055667788 | Sahara Bank | 525.00 |
| Farida Ali | 01577889900 | Sahara Bank | 535.00 |
| Khaled Mahmoud | 01266778899 | Sahara Bank | 435.00 |

A new account opened from the app starts with a **1,000 EGP welcome bonus**, granted from
the same treasury as a real transaction (debit the treasury, credit the new account).

Exactly one admin console account exists, created at startup from `ADMIN_PHONE` and
`ADMIN_PASSWORD`. It is not one of the demo accounts and has no default in a real deployment:
the compose file's fallback is a local development convenience only.

---

## 4. What the system does, and where it lives

Each of these is a real behaviour with a test behind it.

| Behaviour | Where |
|---|---|
| **Instant cross-bank transfer** with idempotency key, per-transfer reference, settlement time in milliseconds, and live balance push over SSE | `src/central/service.ts`, `src/ipn/service.ts`, `src/central/events.ts` |
| **Sign-in by phone or email**: one identifier, either the mobile number or the email address on the account; lockout counts per account whichever was typed | `src/central/app.ts`, `web/src/pages/Login.jsx` |
| **Balances are computed from the ledger, never stored**: a balance is the sum of an account's ledger entries; the treasury account (`900000000001`, Nile Bank) funds every opening grant as a real debit + credit pair | `src/bank-core/repo.ts` (`getBalanceMinor`), `src/central/accounts.ts` (`grantFromTreasury`), `src/central/seed.ts` |
| **Welcome bonus**: a self-registered account starts with 1,000 EGP from the treasury, recorded as a settled transfer so it shows in History | `src/central/accounts.ts`, `src/shared/config.ts` (`SIGNUP_BONUS_MINOR`) |
| **Seventeen fraud rules**: circular flow, rapid drain, smurfing, threshold avoidance, a new beneficiary with a large first payment, a dormant account waking, an unusual hour, repeated failures and the rest. Each is a plain query over the ledger with a severity the operator can change; a high-severity hit holds the money, opens a case and alerts, and nothing moves until an operator confirms or releases it | `src/central/rules.ts`, `src/central/admin.ts`, `web/src/pages/AdminQueue.jsx` |
| **Optional risk model**: central can ask the `services/risk` sidecar to score a pending transfer first; the sidecar may hold, never release, and a sidecar that is down leaves the rules in charge | `src/central/risk.ts`, `services/risk/app.py` |
| **Refused transfers are audited**, including a transfer to a phone number that has no account (`TRANSFER_REFUSED`, reason `RECIPIENT_NOT_FOUND`, with the account and the number tried) | `src/central/audit.ts`, `src/central/service.ts` |
| **Login lockout**: 5 wrong passwords in 300 seconds locks the account for 15 minutes, and 30 failures from one source blocks that source | `src/central/auth.ts`, `src/shared/config.ts` |
| **Daily transfer limit** per account, with the transfer that would exceed it refused; raising the limit needs a code sent to the account's email | `src/central/service.ts`, `src/central/otp.ts`, `web/src/pages/Limits.jsx` |
| **New-recipient confirmation**: the first transfer to an unseen recipient needs a code; after one settled transfer the recipient is remembered | `src/central/service.ts`, `web/src/pages/Transfer.jsx` |
| **Sessions and devices**: every session records device, IP and last seen; the customer can list them, end one, or end all others | `src/central/auth.ts`, `web/src/pages/Sessions.jsx` |
| **Reconciliation report**: the bank sums its own ledger for a day, the central server compares it with its records, and the run is stored with its result | `src/central/controls.ts`, `src/bank-core/repo.ts` (`reconcileDay`), `web/src/pages/AdminReconciliation.jsx` |
| **Identity document check**: the photo goes to private S3, then Amazon Rekognition reads text and faces from it and the result is returned to the customer | `src/central/identity.ts`, `web/src/pages/Identity.jsx` |
| **Branded receipts** for both parties on every settled transfer, with the logo attached inline (CID), sent through SMTP | `src/central/mailer.ts`, `src/central/otp.ts` |
| **Admin console**: the queue of held transfers and review cases with confirm and release, users, transfers, the audit log, alerts, the rules and their severities, reconciliation, and the overview figures | `src/central/admin.ts`, `web/src/pages/Admin*.jsx` |

The customer app has these screens: sign in, register, email verification, home, transfer,
beneficiaries, history, identity, limits, sessions. The admin console has users, transfers, audit
log and reconciliation.

---

## 5. Environment variables

Local defaults come from `.env.example`. Nothing here is a secret in this archive; the live
deployment sets its own values in `/opt/transec/transec/.env` on the server.

**Ports**

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 4000 | Central server, and the front end it serves |
| `IPN_PORT` | 4100 | The network switch |
| `BANK_A_PORT`, `BANK_B_PORT`, `BANK_C_PORT`, `BANK_D_PORT`, `BANK_E_PORT` | 4201–4205 | The five banks |
| `WEB_PORT` | 5173 | Vite dev server |

**Databases and internal auth**

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL_CENTRAL` | local | Central database |
| `DATABASE_URL_BANK_A`, `DATABASE_URL_BANK_B`, `DATABASE_URL_BANK_C`, `DATABASE_URL_BANK_D`, `DATABASE_URL_BANK_E` | local | Each bank's own database |
| `DATABASE_URL_IPN` | local | The switch's database |
| `DATABASE_URL` | — | Set by compose per container; the single URL a service actually uses |
| `ADMIN_DATABASE_URL` | — | Used only by `npm run db:create` to create the six databases |
| `INTERNAL_API_KEY` | `dev-internal-key` | The shared key for service-to-service calls (`x-internal-key`). Must be changed for any real run |
| `BANK_A_URL`, `BANK_B_URL`, `BANK_C_URL`, `BANK_D_URL`, `BANK_E_URL`, `IPN_URL` | compose-internal | Where the central server and the switch find the other services |

**Fraud, login and limits**

| Variable | Default | Meaning |
|---|---|---|
| `FRAUD_WINDOW_SECONDS` | 300 | The fraud window. Deliberate, and the rule depends on it |
| `LOGIN_MAX_ATTEMPTS` | 5 | Wrong passwords before the account locks |
| `LOGIN_WINDOW_SECONDS` | 300 | Window those failures are counted in |
| `LOGIN_LOCK_SECONDS` | 900 | How long the lock lasts |
| `LOGIN_MAX_ATTEMPTS_PER_SOURCE` | 30 | Failures from one IP before that source is blocked |
| `LOGIN_DEMO_EXEMPT` | true | Seeded demo phones never lock, so a demo cannot lock itself out |
| `DAILY_LIMIT_MINOR` | 2,000,000 | Daily transfer limit, in minor units (20,000 EGP) |
| `DEMO_DAILY_LIMIT_MINOR` | 10,000,000 | The limit the seeded demo accounts get (100,000 EGP) |
| `CONFIRM_NEW_RECIPIENT` | true | Require a code for the first transfer to a new recipient |

**Email and codes**

| Variable | Default | Meaning |
|---|---|---|
| `OTP_TRANSPORT` | `smtp` | `smtp` sends real mail; `console` prints codes to the log, for local work |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | — | Mail server |
| `SMTP_USER`, `SMTP_PASS` | — | Mail credentials. Only ever set in the environment, never in the repository |
| `SMTP_FROM` | — | From address on receipts and codes |
| `OTP_PEPPER` | `transec-otp` | Extra input to the code hash. Change it for a real run |
| `EMAIL_VERIFICATION_REQUIRED` | `true` in compose | New accounts must verify their email before using the app |

**Admin, AWS and demo mode**

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN_PHONE` | `01000000001` | The admin console account |
| `ADMIN_PASSWORD` | dev fallback in compose | Rotated at boot when the environment value changes |
| `SEED_DEMO` | true | Create the demo accounts at startup |
| `DEMO_MODE` | true | Enables the demo-only tools (clear a flag, list accounts) |
| `FYNZA_BUCKET` | — | The private S3 bucket identity documents go to. Unset means the identity check refuses politely instead of pretending |
| `AWS_REGION` | us-east-1 | Region for S3 and Rekognition |
| `EMBEDDED_PG_PORT`, `PG_DATA_DIR` | — | Used by the embedded PostgreSQL in `npm run demo` |

AWS credentials for the deploy scripts are read from the environment (`AWS_ACCESS_KEY_ID`,
`AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`), never from a file in the repository.

---

## 6. Database schema

Six databases, one per service, and no service reads another's. The schema files in
`docs/schema/` were dumped from the running system with `pg_dump --schema-only`, so they are the
real current schema, including everything added after the first version:

- `docs/schema/transec_central.sql` — users, sessions, beneficiaries, transfers, alerts, audit log,
  one-time codes, login attempts, daily usage, limits, reconciliation runs
- `docs/schema/transec_bank_a.sql`, `transec_bank_b.sql`, `transec_bank_c.sql`, `transec_bank_d.sql`, `transec_bank_e.sql` — customers, accounts, ledger entries
- `docs/schema/transec_ipn.sql` — the directory, transfer messages, settlement records

At startup each service also applies its own schema module (`src/*/schema.ts`), which is what keeps
a fresh database and an existing one on the same shape.

---

## 7. AWS: what runs, and where it is defined

The application is deployed and live at **https://fynza.100.29.47.11.nip.io** (plain
`http://100.29.47.11` redirects there). It is a real deployment, not a
local demo: the same code in this archive is what answers there.

Every cloud resource is created by a script in `infra/aws/`, so the whole structure can be rebuilt
from an empty account.

| Resource | Defined in | Detail |
|---|---|---|
| **EC2 instance** | launched once, then managed by `deploy.py` | t3.small, us-east-1, Amazon Linux 2023, Docker, app at `/opt/transec/transec` |
| **Elastic IP** | AWS console at launch, referenced in `deploy.py` | 100.29.47.11, so the address survives a restart |
| **Security group `fynza-sg`** | `provision.py` (`ensure_sg`) | Inbound TCP 80 only. No SSH, on purpose: deploys go through SSM, so the box has no open shell port |
| **Private S3 bucket** | `provision.py` (`ensure_bucket`) | `fynza-docs-<account>-us-east-1`: all four Block Public Access flags, AES256 default encryption, a bucket policy that denies plain HTTP, a lifecycle rule (30 days to Standard-IA, expire at 365), and three prefixes: `identity/`, `receipts/`, `exports/` |
| **Instance role** | `provision.py` (`ensure_role`) | `fynza-ec2-role` with one inline least-privilege policy: object access only inside those prefixes, plus exactly three AI calls (`rekognition:DetectText`, `rekognition:DetectFaces`, `comprehend:DetectSentiment`). Attached through `fynza-ec2-profile`, so the app uses it without any stored key |
| **Five IAM users, one per project area** | `provision.py` (`ensure_users`) | `fynza-deploy`, `fynza-storage`, `fynza-ai`, `fynza-network`, `fynza-auditor`, each scoped to its own area. None has admin |
| **Deployment path** | `deploy.py` | Tar the source, upload to `s3://.../exports/deploy/`, then run a shell script on the instance through SSM: pull, `docker build -t transec:latest .`, `docker compose up -d --force-recreate`, health check. No SSH, no open port, no key on the instance |
| **Boundary tests** | `security_tests.py` | Four checks that the limits are real: an S3 read outside the prefixes is denied, an anonymous request is refused, an EC2 call from the app role is not allowed, and a normal user cannot reach the admin API |
| **Retiring a stack** | `teardown_old.py` | Removes a previous project's resources, users last, and refuses to run without `--confirm` |

The app's environment on the server (database URLs, SMTP credentials, the internal key, the admin
password) lives in `/opt/transec/transec/.env`, mode 600, created on the instance. It is not in this
archive and not in the repository.

Running cost of the live deployment is about **$15.8 per month** (t3.small, one Elastic IP, 8 GB
gp3), which is the smallest shape that runs the eight services comfortably.

To rebuild the cloud structure from scratch:

```bash
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... AWS_DEFAULT_REGION=us-east-1
python3 infra/aws/provision.py --account <account-id> --instance <instance-id>
python3 infra/aws/deploy.py
python3 infra/aws/security_tests.py
```

### The three security tests the course asks for

`security_tests.py` runs them against the live account and prints PASS or FAIL with the exact error
code, so the output can go straight into the report. The last run on the live account:

| # | Test | What it proves | Result |
|---|---|---|---|
| 1 | `fynza-auditor` reads an object under `identity/` | S3 access is scoped: a user without object read permission cannot read the bucket | PASS, `AccessDenied` |
| 1b | The same object fetched with no credentials at all | Nothing in the bucket is public | PASS, HTTP 403 |
| 2 | `fynza-network` calls `ec2:TerminateInstances` | IAM is least privilege: an action outside a user's area is denied by policy | PASS, `UnauthorizedOperation` |
| 3 | A normal customer session calls `/api/admin/users` | The application refuses admin endpoints to a non-admin, whatever AWS allows | PASS, HTTP 403 |

The last check is the unauthorised-user case the course describes: the customer is a real signed-in
account with a valid session, and the admin API still answers 403.

---

## 8. Limits of the simulation

The money is simulated completely. The banks and the switch are Express services, not banking
systems. Authentication is a phone number or an email address, a password and a session token:
enough for a demonstration, not for production. Settlement is immediate and local, with no
clearing house and no T+1 cycle. The messages between services are HTTP JSON, named after ISO
20022 messages in the code but not encoded as them. The fraud decision is one deterministic rule,
not a trained model, and the only machine learning in the system is Amazon Rekognition reading an
identity document. Balances are never stored in a column: a balance is always the sum of an
account's ledger entries, and the only money the system issues comes from the FYNZA treasury
account, funded once with an opening credit.

---

## 9. Where to read more

- `docs/ARCHITECTURE.md` — the eight parts, the transfer sequence, the failure and reversal paths.
- `docs/API.md` — the full HTTP surface with every error code.
- `README.ar.md` — the project in Arabic: components, demo scenario, project structure, limits.
- `docs/demo-script-ar.md` — the demo script.
