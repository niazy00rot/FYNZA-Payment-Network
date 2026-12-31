import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rmSync } from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { startBank } from '../src/bank-core/service';
import { startIpn } from '../src/ipn/service';
import { startCentral } from '../src/central/service';
import { codeForRow, consoleMailbox, consoleOutbox } from '../src/central/otp';
import { TREASURY_FUNDING_MINOR } from '../src/shared/config';

// The tests use the console mail transport: the real one needs live SMTP credentials.
process.env.OTP_TRANSPORT = 'console';

const PG_PORT = 55440 + Math.floor(Math.random() * 100);
const DATA_DIR = `/tmp/transec-test-pg-${process.pid}-${PG_PORT}`;
const INTERNAL_KEY = 'test-internal-key';

let postgres: EmbeddedPostgres;
let central: Awaited<ReturnType<typeof startCentral>>;
let bankA: Awaited<ReturnType<typeof startBank>>;
let bankB: Awaited<ReturnType<typeof startBank>>;
let bankC: Awaited<ReturnType<typeof startBank>>;
let bankD: Awaited<ReturnType<typeof startBank>>;
let bankE: Awaited<ReturnType<typeof startBank>>;
let ipn: Awaited<ReturnType<typeof startIpn>>;

async function api(path: string, init: RequestInit = {}, token?: string): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${central.url}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}



/** The transfer key image for a session, issued once per test run and cached. */
const keyCache = new Map<string, string>();
async function keyFor(token: string): Promise<string> {
  const cached = keyCache.get(token);
  if (cached) return cached;
  const issued = await issueKey(token);
  assert.ok(issued.body?.image, 'the server issued a transfer key image');
  keyCache.set(token, issued.body.image as string);
  return issued.body.image as string;
}

/** A key is issued only after the emailed code is confirmed. */
async function issueKey(token: string, phone?: string) {
  const requested = await api('/api/me/key/request', { method: 'POST' }, token);
  assert.equal(requested.status, 200, `the key code was not sent: ${JSON.stringify(requested.body)}`);
  // The digits are derived from the code row, so the test never has to parse mail.
  const client = new pg.Client({ connectionString: `postgres://transec:transec@127.0.0.1:${PG_PORT}/t_central` });
  await client.connect();
  let code: string;
  try {
    const { rows } = await client.query(
      `select id from otp_codes where purpose = 'key_issue' and consumed_at is null order by created_at desc limit 1`,
    );
    assert.ok(rows[0], 'a key code row exists');
    code = codeForRow(rows[0].id as string);
  } finally {
    await client.end();
  }
  return api('/api/me/key', { method: 'POST', body: JSON.stringify({ code }) }, token);
}

/** A transfer that carries the account's key image, the way the app does. */
async function postTransfer(token: string, body: Record<string, unknown>) {
  return api('/api/transfers', { method: 'POST', body: JSON.stringify({ ...body, keyImage: await keyFor(token) }) }, token);
}

/** Every transfer in these tests carries the account's key image. */
async function transferCall(token: string, payload: RequestInit & { body: string }, _email?: string) {
  const body = JSON.parse(payload.body as string);
  return api('/api/transfers', { ...payload, body: JSON.stringify({ ...body, keyImage: await keyFor(token) }) }, token);
}


/** The history endpoint is behind the PIN; tests open it the way the app does. */
async function unlockHistory(phone: string): Promise<void> {
  const client = new pg.Client({ connectionString: `postgres://transec:transec@127.0.0.1:${PG_PORT}/t_central` });
  await client.connect();
  try {
    await client.query(`update users set pin_verified_at = now() where phone = $1`, [phone]);
  } finally {
    await client.end();
  }
}

async function login(phone: string): Promise<{ token: string; userId: string }> {
  const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'Fynza#2026' }) });
  assert.equal(result.status, 200, `login failed for ${phone}: ${JSON.stringify(result.body)}`);
  return { token: result.body.token, userId: result.body.user.id };
}

async function bankAccount(url: string, accountNumber: string) {
  const response = await fetch(`${url}/internal/accounts/${accountNumber}`, { headers: { 'x-internal-key': INTERNAL_KEY } });
  return response.json() as Promise<{ balanceMinor: number; holderName: string }>;
}

/** The ledger entries of one bank account, as the bank service reports them. */
async function bankLedger(url: string, accountNumber: string): Promise<any[]> {
  const response = await fetch(`${url}/internal/accounts/${accountNumber}/ledger`, { headers: { 'x-internal-key': INTERNAL_KEY } });
  assert.equal(response.status, 200, `bank ledger ${accountNumber}`);
  const body = await response.json() as any;
  return body.entries;
}

/** A balance derived from the ledger: credits and debit reversals add, debits subtract. */
function ledgerBalance(ledger: any[]): number {
  return ledger.reduce((sum, entry) => sum + (entry.direction === 'debit' ? -entry.amountMinor : entry.amountMinor), 0);
}

before(async () => {
  postgres = new EmbeddedPostgres({ databaseDir: DATA_DIR, user: 'transec', password: 'transec', port: PG_PORT, persistent: false });
  await postgres.initialise();
  await postgres.start();
  for (const name of ['central', 'bank_a', 'bank_b', 'bank_c', 'bank_d', 'bank_e', 'ipn']) await postgres.createDatabase(`t_${name}`);

  const base = `postgres://transec:transec@127.0.0.1:${PG_PORT}`;
  bankA = await startBank('bank-a', { port: 0, databaseUrl: `${base}/t_bank_a`, internalKey: INTERNAL_KEY });
  bankB = await startBank('bank-b', { port: 0, databaseUrl: `${base}/t_bank_b`, internalKey: INTERNAL_KEY });
  bankC = await startBank('bank-c', { port: 0, databaseUrl: `${base}/t_bank_c`, internalKey: INTERNAL_KEY });
  bankD = await startBank('bank-d', { port: 0, databaseUrl: `${base}/t_bank_d`, internalKey: INTERNAL_KEY });
  bankE = await startBank('bank-e', { port: 0, databaseUrl: `${base}/t_bank_e`, internalKey: INTERNAL_KEY });
  const bankUrls = { 'bank-a': bankA.url, 'bank-b': bankB.url, 'bank-c': bankC.url, 'bank-d': bankD.url, 'bank-e': bankE.url };
  ipn = await startIpn({ port: 0, databaseUrl: `${base}/t_ipn`, internalKey: INTERNAL_KEY, bankUrls });
  central = await startCentral({
    port: 0,
    databaseUrl: `${base}/t_central`,
    internalKey: INTERNAL_KEY,
    bankUrls,
    ipnUrl: ipn.url,
    seed: true,
    webDist: '/nonexistent',
  });
});

after(async () => {
  await central?.close();
  await ipn?.close();
  await bankA?.close();
  await bankB?.close();
  await bankC?.close();
  await bankD?.close();
  await bankE?.close();
  await postgres?.stop();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

test('acceptance 1: a transfer from bank A to bank B settles in seconds and shows in the recipient balance', async () => {
  const sender = await login('01044556677');
  const before = await api('/api/me', {}, sender.token);
  assert.equal(before.status, 200);

  const recipientBefore = await bankAccount(bankB.url, '200000000001');
  const started = Date.now();
  const result = await transferCall(
    sender.token,
    {
      method: 'POST',
      body: JSON.stringify({ amount: 250, phone: '01122334455', note: 'تجربة تحويل بين بنكين' }),
      headers: { 'idempotency-key': `acc1-${started}` },
    },
    '01044556677@fynza.local',
  );
  const elapsed = Date.now() - started;

  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.transfer.status, 'settled');
  assert.ok(elapsed < 5000, `transfer took ${elapsed}ms`);
  assert.ok(result.body.transfer.latencyMs < 5000, `settlement took ${result.body.transfer.latencyMs}ms`);

  const recipientAfter = await bankAccount(bankB.url, '200000000001');
  assert.equal(recipientAfter.balanceMinor, recipientBefore.balanceMinor + 25_000, 'recipient balance must grow by the transfer');

  const meAfter = await api('/api/me', {}, sender.token);
  assert.equal(meAfter.body.balance.balanceMinor, before.body.balance.balanceMinor - 25_000, 'sender balance must drop');

  await unlockHistory('01044556677');
  const history = await api('/api/transactions', {}, sender.token);
  const found = history.body.transactions.find((t: any) => t.reference === result.body.transfer.reference);
  assert.ok(found, 'transfer must be in the sender history');
  assert.equal(found.counterparty.bankId, 'bank-b');

  const recipient = await login('01122334455');
  await unlockHistory('01122334455');
  const recipientHistory = await api('/api/transactions', {}, recipient.token);
  assert.ok(
    recipientHistory.body.transactions.some((t: any) => t.reference === result.body.transfer.reference && t.direction === 'in'),
    'transfer must appear in the recipient history as incoming',
  );
});

test('acceptance 2: sending to 3 different accounts inside a minute stops the transfers and raises an alert', async () => {
  const attacker = await login('01144556677');
  const first = await transferCall(attacker.token, { method: 'POST', body: JSON.stringify({ amount: 10, phone: '01122334455' }) }, '01144556677@fynza.local');
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const نورBefore = await bankAccount(bankB.url, '200000000002');
  const second = await transferCall(attacker.token, { method: 'POST', body: JSON.stringify({ amount: 10, phone: '01555667788' }) }, '01144556677@fynza.local');
  assert.equal(second.status, 403, JSON.stringify(second.body));
  assert.equal(second.body.code, 'FRAUD_BLOCKED');
  assert.ok(second.body.alert, 'the refusal must carry a fraud alert');
  assert.ok(second.body.alert.distinctRecipients >= 2);

  const third = await transferCall(attacker.token, { method: 'POST', body: JSON.stringify({ amount: 10, phone: '01033445566' }) }, '01144556677@fynza.local');
  assert.equal(third.status, 423, JSON.stringify(third.body));
  assert.equal(third.body.code, 'ACCOUNT_FLAGGED');

  const نورAfter = await bankAccount(bankB.url, '200000000002');
  assert.equal(نورAfter.balanceMinor, نورBefore.balanceMinor, 'a refused transfer must not move money');

  const alerts = await api('/api/alerts', {}, attacker.token);
  assert.equal(alerts.status, 200);
  assert.equal(alerts.body.flagged, true);
  assert.ok(alerts.body.alerts.length >= 1);
  assert.equal(alerts.body.alerts[0].status, 'open');
  assert.equal(alerts.body.alerts[0].rule, 'SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS');

  const me = await api('/api/me', {}, attacker.token);
  assert.equal(me.body.flagged, true);
});

test('acceptance 3: one ordinary transfer passes with no alert', async () => {
  const user = await login('01233445566');
  const result = await transferCall(user.token, { method: 'POST', body: JSON.stringify({ amount: 50, phone: '01099887766' }) }, '01233445566@fynza.local');
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.transfer.status, 'settled');

  const alerts = await api('/api/alerts', {}, user.token);
  assert.equal(alerts.body.alerts.length, 0, 'no alert for a single normal transfer');
  assert.equal(alerts.body.flagged, false);
});

test('a transfer bigger than the balance is rejected before it leaves the app', async () => {
  const user = await login('01233445566');
  const result = await transferCall(user.token, { method: 'POST', body: JSON.stringify({ amount: 4800, phone: '01099887766' }) }, '01233445566@fynza.local');
  assert.equal(result.status, 409, JSON.stringify(result.body));
  assert.equal(result.body.code, 'INSUFFICIENT_FUNDS');
});

test('the same idempotency key never moves money twice', async () => {
  const user = await login('01099887766');
  const before = await bankAccount(bankB.url, '200000000003');
  const key = `idem-${Date.now()}`;
  const payload = { method: 'POST' as const, body: JSON.stringify({ amount: 20, phone: '01233445566' }), headers: { 'idempotency-key': key } };
  const first = await transferCall(user.token, payload, '01099887766@fynza.local');
  const second = await transferCall(user.token, payload, '01099887766@fynza.local');
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.transfer.reference, first.body.transfer.reference);
  const after = await bankAccount(bankB.url, '200000000003');
  assert.equal(after.balanceMinor, before.balanceMinor - 2000, 'only one debit');
});

test('you cannot transfer to your own account', async () => {
  const user = await login('01099887766');
  const result = await transferCall(user.token, { method: 'POST', body: JSON.stringify({ amount: 20, phone: '01099887766' }) }, '01099887766@fynza.local');
  assert.equal(result.status, 400);
  assert.equal(result.body.code, 'SELF_TRANSFER');
});

test('a recipient can be found by name and added as a beneficiary', async () => {
  const user = await login('01000000000');
  const search = await api('/api/resolve?name=Tarek', {}, user.token);
  assert.equal(search.status, 200);
  assert.ok(search.body.matches.length >= 1);
  assert.equal(search.body.matches[0].bankId, 'bank-c');

  const added = await api('/api/beneficiaries', { method: 'POST', body: JSON.stringify({ phone: '01033445566' }) }, user.token);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.beneficiary.name, 'Tarek Mahmoud');
});

// ---------------------------------------------------------------------------
// Accounts, roles, admin area, audit trail and one-time codes
// ---------------------------------------------------------------------------


/** The card reader needs Rekognition; the tests that only need an open account mark it verified here. */
async function markVerified(phone: string): Promise<void> {
  const client = new pg.Client({ connectionString: `postgres://transec:transec@127.0.0.1:${PG_PORT}/t_central` });
  await client.connect();
  try {
    await client.query(`update users set verification_state = 'verified', verified_at = now() where phone = $1`, [phone]);
  } finally {
    await client.end();
  }
}

async function register(phone: string, fullName: string, password: string, email = `${phone}@example.test`, bankId = 'bank-a') {
  return api('/api/auth/register', { method: 'POST', body: JSON.stringify({ phone, fullName, password, email, bankId }) });
}

async function adminLogin(): Promise<string> {
  const result = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ phone: '01000000001', password: 'Admin#2026' }),
  });
  assert.equal(result.status, 200, `admin login failed: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.user.role, 'admin');
  return result.body.token;
}

test('registration creates a real bank account with a 1,000 EGP welcome bonus from the treasury', async () => {
  const result = await register('01011112222', 'New Customer', 'StrongPass1');
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.user.phone, '01011112222');
  assert.equal(result.body.user.role, 'user');
  assert.equal(result.body.balance.balanceMinor, 100_000, 'the reported balance is the 1,000 EGP bonus');
  assert.equal(result.body.openingBalanceMinor, 100_000, 'the opening balance is the real value, not zero');
  const account = await bankAccount(bankA.url, result.body.user.accountNumber);
  assert.equal(account.balanceMinor, 100_000);
  assert.equal(account.holderName, 'New Customer');

  // The bonus is a real ledger movement: the balance is the sum of the entries.
  const ledger = await bankLedger(bankA.url, result.body.user.accountNumber);
  assert.equal(ledgerBalance(ledger), 100_000, 'the balance is exactly the sum of the ledger');
  assert.equal(ledger.length, 1, 'one entry: the treasury credit');
  assert.equal(ledger[0].transferRef, `FUND-${result.body.user.accountNumber}`);

  // And it is a settled transfer in History, from the treasury.
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01011112222', password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200);
  await unlockHistory('01011112222');
  const history = await api('/api/transactions', {}, signedIn.body.token);
  assert.equal(history.body.transactions.length, 1);
  assert.equal(history.body.transactions[0].amountMinor, 100_000);
  assert.equal(history.body.transactions[0].counterparty.name, 'FYNZA Treasury');
});

test('login works with the email address as well as the phone number', async () => {
  const phone = '01077770012';
  const email = `${phone}@example.test`;
  const registered = await register(phone, 'Email Login', 'StrongPass1', email);
  assert.equal(registered.status, 201, JSON.stringify(registered.body));

  const byEmail = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'StrongPass1' }) });
  assert.equal(byEmail.status, 200, JSON.stringify(byEmail.body));
  assert.equal(byEmail.body.user.id, registered.body.user.id, 'the same account signs in by email');
  assert.ok(byEmail.body.token, 'a token is issued');

  const byPhone = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(byPhone.status, 200, JSON.stringify(byPhone.body));
  assert.equal(byPhone.body.user.id, registered.body.user.id, 'the same account signs in by phone');

  // A wrong password via email is the same generic refusal as via phone.
  const wrong = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'wrong-password' }) });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.code, 'INVALID_CREDENTIALS');
  assert.equal(wrong.body.message, 'بيانات الدخول غير صحيحة');

  // An unknown email does not reveal that the account does not exist.
  const unknown = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'nobody@example.test', password: 'StrongPass1' }) });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.code, 'INVALID_CREDENTIALS');
});

test('a new signup ends with a 1,000 EGP balance that is exactly the sum of its ledger', async () => {
  const created = await register('01077770011', 'Ledger Proof', 'StrongPass1', 'ledger.proof@example.test', 'bank-b');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const account = await bankAccount(bankB.url, created.body.user.accountNumber);
  const ledger = await bankLedger(bankB.url, created.body.user.accountNumber);
  assert.equal(account.balanceMinor, 100_000);
  assert.equal(ledgerBalance(ledger), account.balanceMinor, 'balance == SUM(ledger)');

  // The treasury lost exactly the bonus it granted, and its balance is ledger-derived too.
  const treasury = await bankAccount(bankA.url, '900000000001');
  const treasuryLedger = await bankLedger(bankA.url, '900000000001');
  assert.equal(ledgerBalance(treasuryLedger), treasury.balanceMinor, 'the treasury balance is also ledger-derived');
  assert.ok(treasuryLedger.some((entry: any) => entry.direction === 'credit' && entry.transferRef === 'TREASURY-FUNDING'), 'the funding credit is in the ledger');
});

test('every seeded account balance equals the sum of its ledger entries', async () => {
  const seeded: Array<[string, string]> = [
    ['bank-a', '100000000001'], ['bank-a', '100000000002'], ['bank-a', '100000000003'],
    ['bank-b', '200000000001'], ['bank-b', '200000000002'], ['bank-b', '200000000003'],
    ['bank-c', '300000000001'], ['bank-c', '300000000002'], ['bank-c', '300000000003'],
    ['bank-d', '400000000001'], ['bank-d', '400000000002'], ['bank-d', '400000000003'],
    ['bank-e', '500000000001'], ['bank-e', '500000000002'], ['bank-e', '500000000003'],
  ];
  const bankUrls: Record<string, string> = { 'bank-a': bankA.url, 'bank-b': bankB.url, 'bank-c': bankC.url, 'bank-d': bankD.url, 'bank-e': bankE.url };
  for (const [bank, accountNumber] of seeded) {
    const url = bankUrls[bank];
    const account = await bankAccount(url, accountNumber);
    const ledger = await bankLedger(url, accountNumber);
    assert.ok(ledger.length >= 3, `${accountNumber} has its opening grant plus seeded transfers`);
    assert.equal(ledgerBalance(ledger), account.balanceMinor, `${accountNumber}: balance == SUM(ledger)`);
  }
});

test('all five banks are reachable through the network status', async () => {
  const user = await login('01000000000');
  const network = await api('/api/network', {}, user.token);
  assert.equal(network.status, 200, JSON.stringify(network.body));
  assert.equal(network.body.banks.length, 5, 'five banks in the network');
  assert.deepEqual(
    network.body.banks.map((b: any) => b.id),
    ['bank-a', 'bank-b', 'bank-c', 'bank-d', 'bank-e'],
  );
  for (const bank of network.body.banks) {
    assert.equal(bank.status, 'up', `${bank.id} is up`);
  }
  assert.equal(network.body.status, 'ok');
});

test('a cross-bank transfer into the new Sahara Bank settles', async () => {
  // An operator opens the account with an opening balance, so it is verified and
  // funded without touching the card reader.
  const admin = await adminLogin();
  const phone = `0105555${String(Date.now()).slice(-4)}`;
  const opened = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone, email: `${phone}@example.test`, fullName: 'Bank E Sender', password: 'StrongPass1', bankId: 'bank-c', openingBalance: 100 }),
  }, admin);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));

  const recipientBefore = await bankAccount(bankE.url, '500000000001');
  const result = await transferCall(
    signedIn.body.token,
    { method: 'POST', body: JSON.stringify({ amount: 20, phone: '01055667788' }) },
    `${phone}@example.test`,
  );
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.transfer.status, 'settled');
  assert.equal(result.body.transfer.counterparty.bankId, 'bank-e');
  assert.equal(result.body.transfer.counterparty.bankName, 'Sahara Bank');

  const recipientAfter = await bankAccount(bankE.url, '500000000001');
  assert.equal(recipientAfter.balanceMinor, recipientBefore.balanceMinor + 2_000, 'Sahara Bank balance grows by the transfer');
});

test('the customer chooses the bank, not the phone prefix', async () => {
  const horizon = await register('01088887777', 'Horizon Chooser', 'StrongPass1', 'horizon.chooser@example.test', 'bank-b');
  assert.equal(horizon.status, 201, JSON.stringify(horizon.body));
  assert.equal(horizon.body.user.bankId, 'bank-b');
  const nile = await register('01588887777', 'Nile Chooser', 'StrongPass1', 'nile.chooser@example.test', 'bank-a');
  assert.equal(nile.status, 201, JSON.stringify(nile.body));
  assert.equal(nile.body.user.bankId, 'bank-a');
  const missing = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ phone: '01088886666', fullName: 'No Bank', password: 'StrongPass1', email: 'nobank@example.test' }),
  });
  assert.equal(missing.status, 400);
});

test('a duplicate phone number is rejected', async () => {
  const first = await register('01033334444', 'First Person', 'StrongPass1');
  assert.equal(first.status, 201);
  const second = await register('01033334444', 'Second Person', 'StrongPass1', 'other@example.test');
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'PHONE_TAKEN');
});

test('a duplicate email address is rejected, and a bad one is refused', async () => {
  const first = await register('01066667777', 'Email One', 'StrongPass1', 'shared@example.test');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await register('01066668888', 'Email Two', 'StrongPass1', 'shared@example.test');
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'EMAIL_TAKEN');
  const invalid = await register('01066669999', 'Email Three', 'StrongPass1', 'not-an-email');
  assert.equal(invalid.status, 400);
});

test('registration opens no session, and the code sent to the account email verifies it', async () => {
  const created = await register('01044445555', 'Verify Me', 'StrongPass1', 'verify.me@example.test');
  assert.equal(created.status, 201);
  assert.equal(created.body.user.emailVerified, false);
  assert.equal(created.body.token, undefined, 'registration must not hand out a session before the email is confirmed');
  assert.equal(created.body.verification.emailVerified, false);
  const sent = await api('/api/auth/email/request', { method: 'POST', body: JSON.stringify({ phone: '01044445555' }) });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const code = consoleOutbox.get('verify.me@example.test');
  assert.ok(code, 'the code was sent to the registered address');
  const verified = await api('/api/auth/email/verify', { method: 'POST', body: JSON.stringify({ phone: '01044445555', code }) });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  const repeat = await api('/api/auth/email/verify', { method: 'POST', body: JSON.stringify({ phone: '01044445555', code }) });
  assert.equal(repeat.status, 200, 'a repeated submit after a successful verification is not an error');
  const already = await api('/api/auth/email/request', { method: 'POST', body: JSON.stringify({ phone: '01044445555' }) });
  assert.equal(already.status, 409);
  assert.equal(already.body.code, 'EMAIL_ALREADY_VERIFIED');
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01044445555', password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const me = await api('/api/me', {}, signedIn.body.token);
  assert.equal(me.body.user.emailVerified, true);
});

test('a wrong password is rejected and no session is issued', async () => {
  const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01000000000', password: 'wrong-password' }) });
  assert.equal(result.status, 401);
  assert.equal(result.body.code, 'INVALID_CREDENTIALS');
  assert.equal(result.body.token, undefined);
});

test('a normal user cannot reach any admin endpoint', async () => {
  const user = await login('01233445566');
  for (const path of ['/api/admin/users', '/api/admin/logs', '/api/admin/transfers', '/api/admin/overview']) {
    const result = await api(path, {}, user.token);
    assert.equal(result.status, 403, `${path} should refuse a normal user, got ${result.status}`);
    assert.equal(result.body.code, 'FORBIDDEN');
  }
  const create = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone: '01099998888', fullName: 'Sneaky', password: 'StrongPass1' }),
  }, user.token);
  assert.equal(create.status, 403);
});

test('an admin creates a user, the user signs in, and the admin soft-deletes them', async () => {
  const admin = await adminLogin();
  const created = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone: '01055556666', email: 'admin.made@example.test', fullName: 'Admin Made', password: 'StrongPass1', bankId: 'bank-b' }),
  }, admin);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const userId = created.body.user.id;

  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01055556666', password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.user.bankId, 'bank-b');

  const removed = await api(`/api/admin/users/${userId}`, { method: 'DELETE' }, admin);
  assert.equal(removed.status, 200);

  const afterDelete = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01055556666', password: 'StrongPass1' }) });
  assert.equal(afterDelete.status, 403);
  assert.equal(afterDelete.body.code, 'ACCOUNT_DELETED');

  const list = await api('/api/admin/users', {}, admin);
  const row = list.body.users.find((u: any) => u.id === userId);
  assert.ok(row, 'the row stays for audit');
  assert.equal(row.deleted, true);
});

test('an admin account cannot be deleted or suspended from the admin area', async () => {
  const admin = await adminLogin();
  const list = await api('/api/admin/users', {}, admin);
  const adminRow = list.body.users.find((u: any) => u.role === 'admin');
  assert.ok(adminRow);
  const remove = await api(`/api/admin/users/${adminRow.id}`, { method: 'DELETE' }, admin);
  assert.equal(remove.status, 409);
  assert.equal(remove.body.code, 'ADMIN_PROTECTED');
  const suspend = await api(`/api/admin/users/${adminRow.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'suspended' }) }, admin);
  assert.equal(suspend.status, 409);
});

test('the audit log records sign-ins, admin actions and transfers', async () => {
  const admin = await adminLogin();
  const created = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone: '01077778888', email: 'audited@example.test', fullName: 'Audited User', password: 'StrongPass1' }),
  }, admin);
  assert.equal(created.status, 201);
  const logs = await api('/api/admin/logs?pageSize=100', {}, admin);
  assert.equal(logs.status, 200);
  const actions = logs.body.logs.map((l: any) => l.action);
  assert.ok(actions.includes('AUTH_LOGIN'), 'sign-ins are logged');
  assert.ok(actions.includes('ADMIN_USER_CREATED'), 'admin creates are logged');
  const adminEntry = logs.body.logs.find((l: any) => l.action === 'ADMIN_USER_CREATED' && l.subject === '01077778888');
  assert.ok(adminEntry, 'the entry names the subject');
  assert.equal(adminEntry.actorRole, 'admin');
  const filtered = await api('/api/admin/logs?action=ADMIN_USER_CREATED', {}, admin);
  assert.ok(filtered.body.logs.every((l: any) => l.action === 'ADMIN_USER_CREATED'));
  assert.ok(filtered.body.total >= 1);
});

test('one-time codes: requested, verified once, and rate limited', async () => {
  process.env.OTP_TRANSPORT = 'console';
  const status = await api('/api/otp/status');
  assert.equal(status.body.configured, true);
  const phone = '01299990000';
  const sent = await api('/api/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const code = consoleOutbox.get(phone);
  assert.ok(code && /^\d{6}$/.test(code), 'a six digit code was generated');
  const wrong = await api('/api/otp/verify', { method: 'POST', body: JSON.stringify({ phone, code: '000000' === code ? '111111' : '000000' }) });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'OTP_INVALID');
  const ok = await api('/api/otp/verify', { method: 'POST', body: JSON.stringify({ phone, code }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.verified, true);
  const reuse = await api('/api/otp/verify', { method: 'POST', body: JSON.stringify({ phone, code }) });
  assert.equal(reuse.status, 400, 'a code is single use');
  await api('/api/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
  await api('/api/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
  const limited = await api('/api/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, 'OTP_RATE_LIMITED');
});

test('email delivery reports honestly when SMTP is not configured', async () => {
  const { createSmtpTransport } = await import('../src/central/otp');
  const transport = createSmtpTransport({ info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any);
  assert.equal(transport.isConfigured(), false, 'no SMTP_HOST means not configured');
});

test('a settled transfer emails both the sender and the recipient a branded receipt', async () => {
  const stamp = String(Date.now()).slice(-8);
  const senderPhone = `010${stamp}`;
  const targetPhone = `011${stamp}`;
  const admin = await adminLogin();
  const sender = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone: senderPhone, email: `receipt.sender.${stamp}@example.test`, fullName: 'Receipt Sender', password: 'StrongPass1', bankId: 'bank-a', openingBalance: 500 }),
  }, admin);
  assert.equal(sender.status, 201, JSON.stringify(sender.body));
  const target = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone: targetPhone, email: `receipt.target.${stamp}@example.test`, fullName: 'Receipt Target', password: 'StrongPass1', bankId: 'bank-b' }),
  }, admin);
  assert.equal(target.status, 201, JSON.stringify(target.body));

  const session = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: senderPhone, password: 'StrongPass1' }) });
  assert.equal(session.status, 200);
  const before = consoleMailbox.length;
  const transfer = await transferCall(session.body.token, { method: 'POST', body: JSON.stringify({ amount: 5, phone: targetPhone }) }, `receipt.sender.${stamp}@example.test`);
  assert.equal(transfer.status, 201, JSON.stringify(transfer.body).slice(0, 300));
  assert.equal(transfer.body.transfer.status, 'settled');
  await new Promise((resolve) => setTimeout(resolve, 500));

  const sent = consoleMailbox.slice(before).filter((mail) => mail.subject.startsWith('FYNZA: '));
  assert.equal(sent.length, 2, `expected two receipts, got ${sent.length}`);
  const debit = sent.find((mail) => mail.subject.includes('sent to'));
  const credit = sent.find((mail) => mail.subject.includes('received from'));
  assert.ok(debit, 'the sender gets a debit receipt');
  assert.ok(credit, 'the recipient gets a credit receipt');
  assert.equal(debit.to, `receipt.sender.${stamp}@example.test`);
  assert.equal(credit.to, `receipt.target.${stamp}@example.test`);
  assert.ok(debit.subject.includes(transfer.body.transfer.reference), 'the subject carries the reference');
  const html = debit.html ?? '';
  assert.ok(html.includes('#0E1B3D'), 'the header uses the FYNZA navy');
  assert.ok(html.includes('#E5484D'), 'a debit receipt is marked in the FYNZA red');
  assert.ok((credit.html ?? '').includes('#19C29A'), 'a credit receipt is marked in the FYNZA green');
  assert.ok(html.includes('cid:fynza-logo@fynza'), 'the logo travels as a CID attachment, not a remote image');
  assert.ok(html.includes('FYN'), 'the FYNZA wordmark is in the body');
  assert.ok(html.includes(transfer.body.transfer.reference), 'the reference appears in the body');
});

// ---------------------------------------------------------------------------
// Login lockout: five wrong passwords lock the account, the seeded world never locks
// ---------------------------------------------------------------------------

test('five wrong passwords lock the account, the right password is refused while locked, and the lock is audited', async () => {
  const phone = `010888${String(Date.now()).slice(-5)}`;
  const created = await register(phone, 'Lock Target', 'StrongPass1', 'lock.target@example.test');
  assert.equal(created.status, 201, JSON.stringify(created.body));

  let last: { status: number; body: any } | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    last = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'wrong-password' }) });
  }
  assert.equal(last?.status, 429, JSON.stringify(last?.body));
  assert.equal(last?.body.code, 'ACCOUNT_LOCKED');
  assert.ok(last!.body.retryAfterSeconds > 0, 'the answer says how long to wait');

  const withRightPassword = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(withRightPassword.status, 429);
  assert.equal(withRightPassword.body.code, 'ACCOUNT_LOCKED');

  const admin = await adminLogin();
  const logs = await api('/api/admin/logs?action=AUTH_ACCOUNT_LOCKED', {}, admin);
  assert.equal(logs.status, 200, JSON.stringify(logs.body));
  const entry = logs.body.logs.find((row: any) => row.subject === phone);
  assert.ok(entry, 'the lockout is written to the audit log');
  assert.equal(entry.detail.maxAttempts, 5);
  assert.equal(entry.detail.lockSeconds, 900);
});

test('the seeded customer accounts never lock themselves out', async () => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01000000000', password: 'wrong-password' }) });
  }
  const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01000000000', password: 'Fynza#2026' }) });
  assert.equal(result.status, 200, JSON.stringify(result.body));
});

// ---------------------------------------------------------------------------
// Controls: unknown recipient, new-recipient code, daily limit, devices, books
// ---------------------------------------------------------------------------

test('a transfer to a number with no account is refused and written to the audit log', async () => {
  const user = await login('01000000000');
  const before = await api('/api/me', {}, user.token);
  const result = await postTransfer(user.token, { amount: 5, phone: '01599998888' });
  assert.equal(result.status, 404);
  assert.equal(result.body.code, 'RECIPIENT_NOT_FOUND');
  const after = await api('/api/me', {}, user.token);
  assert.equal(after.body.balance.balanceMinor, before.body.balance.balanceMinor, 'no money moved');

  const admin = await adminLogin();
  const logs = await api('/api/admin/logs?q=01599998888&pageSize=20', {}, admin);
  const entry = logs.body.logs.find((row: any) => row.action === 'TRANSFER_REFUSED' && row.subject === '01599998888');
  assert.ok(entry, 'the refused attempt is in the audit log');
  assert.equal(entry.detail.reason, 'RECIPIENT_NOT_FOUND');
});

test('a transfer to a new recipient goes through with no code at all', async () => {
  const sender = await login('01555667788');
  const payload = { method: 'POST' as const, body: JSON.stringify({ amount: 7, phone: '01033445566' }) };

  const first = await postTransfer(sender.token, { amount: 7, phone: '01033445566' });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.transfer.status, 'settled', 'no confirmation code stands in the way');

  const second = await postTransfer(sender.token, { amount: 7, phone: '01033445566' });
  assert.equal(second.status, 201, 'and a repeat transfer asks for nothing either');
});

test('the daily limit refuses the transfer that would exceed it, and changing the limit needs a code', async () => {
  const phone = `0109999${String(Date.now()).slice(-4)}`;
  const created = await register(phone, 'Limit Person', 'StrongPass1', `${phone}@example.test`);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await markVerified(phone);
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const token = signedIn.body.token;

  const asked = await api('/api/me/limit/request', { method: 'POST', body: JSON.stringify({ limitMinor: 10_000 }) }, token);
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  const code = consoleOutbox.get(`${phone}@example.test`);
  assert.ok(code, 'the limit code reached the address');
  const confirmed = await api('/api/me/limit/confirm', { method: 'POST', body: JSON.stringify({ limitMinor: 10_000, code }) }, token);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.limit.limitMinor, 10_000);

  const tooBig = await postTransfer(token, { amount: 150, phone: '01122334455' });
  assert.equal(tooBig.status, 409, JSON.stringify(tooBig.body));
  assert.equal(tooBig.body.code, 'DAILY_LIMIT_EXCEEDED');
  assert.equal(tooBig.body.limitMinor, 10_000);
  assert.equal(tooBig.body.sentMinor, 0);
  assert.ok(tooBig.body.resetsAt, 'the answer says when the allowance resets');

  const admin = await adminLogin();
  const logs = await api('/api/admin/logs?action=LIMIT_CHANGED', {}, admin);
  assert.ok(logs.body.logs.some((row: any) => row.subject === created.body.user.accountNumber || row.actorPhone === phone), 'the limit change is audited');
});

test('a session can be listed and ended, and the ended token is refused afterwards', async () => {
  const first = await login('01099887766');
  const second = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01099887766', password: 'Fynza#2026' }), headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/120' } });
  assert.equal(second.status, 200);

  const list = await api('/api/me/sessions', {}, first.token);
  assert.equal(list.status, 200);
  assert.ok(list.body.sessions.length >= 2, 'both sessions are listed');
  const current = list.body.sessions.find((row: any) => row.current);
  assert.ok(current, 'the session in use is marked');
  const other = list.body.sessions.find((row: any) => !row.current);
  assert.ok(other, 'another session is visible');
  assert.ok(/Chrome/.test(other.device), 'the device is described');

  const ended = await api(`/api/me/sessions/${other.id}/end`, { method: 'POST' }, first.token);
  assert.equal(ended.status, 200, JSON.stringify(ended.body));

  const after = await api('/api/me/sessions', {}, first.token);
  assert.equal(after.body.sessions.length, list.body.sessions.length - 1);
});

test('a young account sending a large transfer is held by the rule and shows in the operator queue', async () => {
  const admin = await adminLogin();
  const phone = `0104444${String(Date.now()).slice(-4)}`;
  const opened = await api('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ phone, email: `${phone}@example.test`, fullName: 'Young Sender', password: 'StrongPass1', bankId: 'bank-a', openingBalance: 5000 }),
  }, admin);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const signin = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  const token = signin.body.token as string;

  // a small transfer from the same young account is ordinary and settles
  const small = await postTransfer(token, { amount: 5, phone: '01122334455' });
  assert.equal(small.status, 201, JSON.stringify(small.body));

  // a large one is held by the rule, with no model in the path at all
  const large = await postTransfer(token, { amount: 4500, phone: '01122334455' });
  assert.equal(large.status, 202, JSON.stringify(large.body));
  assert.equal(large.body.code, 'TRANSFER_HELD');
  assert.equal(large.body.transfer.status, 'held');
  assert.equal(large.body.risk.rule, 'NEW_ACCOUNT_LARGE_TRANSFER');
  assert.match(large.body.risk.reasons[0], /days old and this transfer is at or above the 2,000 EGP/);

  const queue = await api('/api/admin/alerts', {}, admin);
  const alert = queue.body.alerts.find((row: any) => row.rule === 'NEW_ACCOUNT_LARGE_TRANSFER' && row.phone === phone);
  assert.ok(alert, 'the hold is in the operator queue');
  assert.equal(alert.detail.rule, 'NEW_ACCOUNT_LARGE_TRANSFER');

  // an established account sending the same amount is not held by this rule
  const old = await login('01000000000');
  const fromOld = await postTransfer(old.token, { amount: 4500, phone: '01122334455' });
  assert.notEqual(fromOld.body.code, 'TRANSFER_HELD', JSON.stringify(fromOld.body).slice(0, 200));
});

test('the reconciliation for today balances and the run is stored', async () => {
  const admin = await adminLogin();
  const day = new Date().toISOString().slice(0, 10);
  const preview = await api(`/api/admin/reconciliation?day=${day}`, {}, admin);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.equal(preview.body.banks.length, 5);
  for (const bank of preview.body.banks) {
    assert.equal(bank.varianceDebitsMinor, 0, `${bank.bankName} debit variance`);
    assert.equal(bank.varianceCreditsMinor, 0, `${bank.bankName} credit variance`);
  }
  // The only money the system ever issued is the one-time treasury funding.
  assert.equal(preview.body.system.moneyCreatedMinor, TREASURY_FUNDING_MINOR);

  const stored = await api('/api/admin/reconciliation', { method: 'POST', body: JSON.stringify({ day }) }, admin);
  assert.equal(stored.status, 201, JSON.stringify(stored.body));
  const runs = await api('/api/admin/reconciliation/runs', {}, admin);
  assert.ok(runs.body.runs.some((run: any) => run.id === stored.body.id), 'the run is stored');
});

// ---------------------------------------------------------------------------
// Cards: one per account, holder name matching, and the operator's review queue
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Password reset and password change (ported onto Muse's tree)
// ---------------------------------------------------------------------------

test('forgot password: a code reaches the account email and sets a new password', async () => {
  const phone = '01088885555';
  const email = 'reset.me@example.test';
  const created = await register(phone, 'Reset Me', 'StrongPass1', email);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  consoleOutbox.delete(email);
  const asked = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ identifier: phone }) });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal(asked.body.sent, true);
  const code = consoleOutbox.get(email);
  assert.ok(code, 'the reset code reached the registered address');
  const weak = await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ identifier: phone, code, password: 'short' }) });
  assert.equal(weak.status, 400, 'a password under the rule is refused');
  const reset = await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ identifier: phone, code, password: 'BrandNew1' }) });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  const oldPassword = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(oldPassword.status, 401, 'the old password no longer works');
  const newPassword = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'BrandNew1' }) });
  assert.equal(newPassword.status, 200, JSON.stringify(newPassword.body));
  const unknown = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ identifier: '01000009999' }) });
  assert.equal(unknown.status, 200, 'an unknown account gets the same answer, so nothing is revealed');
});

test('change password: the current password is required and every other session ends', async () => {
  const phone = '01088884444';
  const created = await register(phone, 'Change Me', 'StrongPass1');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const first = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const second = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const wrong = await api('/api/me/password', { method: 'POST', body: JSON.stringify({ currentPassword: 'nope', newPassword: 'Another1' }) }, second.body.token);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'PASSWORD_CURRENT_INVALID');
  const changed = await api('/api/me/password', { method: 'POST', body: JSON.stringify({ currentPassword: 'StrongPass1', newPassword: 'Another1' }) }, second.body.token);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.sessionsEnded, 1, 'the other session was ended');
  const kept = await api('/api/me', {}, second.body.token);
  assert.equal(kept.status, 200, 'the session that changed the password stays signed in');
  const ended = await api('/api/me', {}, first.body.token);
  assert.equal(ended.status, 401, 'the other session is signed out');
  const fresh = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'Another1' }) });
  assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
});

// ---------------------------------------------------------------------------
// The verification gate: nothing moves and no bonus until a card in the name
// ---------------------------------------------------------------------------




// ---------------------------------------------------------------------------
// The transfer key image replaces the emailed code
// ---------------------------------------------------------------------------

test('a transfer needs the account key image: the right one passes, an unreadable one is refused, a retired one stops working', async () => {
  const user = await login('01000000000');
  // No code, no key: the image is issued only after the emailed code is confirmed.
  const withoutCode = await api('/api/me/key', { method: 'POST', body: JSON.stringify({ code: '000000' }) }, user.token);
  assert.equal(withoutCode.status, 400, JSON.stringify(withoutCode.body));
  const first = await issueKey(user.token);
  assert.ok(first.body?.image, 'the server issues an image');
  const image = first.body.image as string;

  const noKey = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01233445566' }) }, user.token);
  assert.equal(noKey.status, 428);
  assert.equal(noKey.body.code, 'KEY_REQUIRED', 'a transfer without the image asks for it');

  const ok = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01233445566', keyImage: image }) }, user.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.transfer.status, 'settled');

  const junk = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01233445566', keyImage: `data:image/png;base64,${Buffer.alloc(400, 7).toString('base64')}` }) }, user.token);
  assert.equal(junk.status, 403);
  assert.equal(junk.body.code, 'KEY_UNREADABLE', 'an image with no code is a retake, not a failure');

  // A new key retires the old picture.
  const second = await issueKey(user.token);
  assert.ok(second.body?.image);
  const retired = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01233445566', keyImage: image }) }, user.token);
  assert.equal(retired.status, 403);
  assert.equal(retired.body.code, 'KEY_SUPERSEDED', 'the picture from before the rotation stops working');
  const current = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01233445566', keyImage: second.body.image }) }, user.token);
  assert.equal(current.status, 201, 'the current key works');
});
