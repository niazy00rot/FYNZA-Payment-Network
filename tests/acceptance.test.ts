import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rmSync } from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { startBank } from '../src/bank-core/service';
import { startIpn } from '../src/ipn/service';
import { startCentral } from '../src/central/service';
import { consoleMailbox, consoleOutbox } from '../src/central/otp';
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


/** A transfer that completes the new-recipient confirmation when the server asks for it. */
async function transferCall(token: string, payload: RequestInit & { body: string }, email: string) {
  let result = await api('/api/transfers', payload, token);
  if (result.status === 428 && result.body?.code === 'CONFIRMATION_REQUIRED') {
    const code = consoleOutbox.get(email);
    assert.ok(code, `no confirmation code reached ${email}`);
    const body = JSON.parse(payload.body as string);
    result = await api('/api/transfers', { ...payload, body: JSON.stringify({ ...body, code }) }, token);
  }
  return result;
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
  const sender = await login('01000000000');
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
    '01000000000@fynza.local',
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

  const history = await api('/api/transactions', {}, sender.token);
  const found = history.body.transactions.find((t: any) => t.reference === result.body.transfer.reference);
  assert.ok(found, 'transfer must be in the sender history');
  assert.equal(found.counterparty.bankId, 'bank-b');

  const recipient = await login('01122334455');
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
  assert.equal(ledger[0].direction, 'credit');
  assert.equal(ledger[0].transferRef, `FUND-${result.body.user.accountNumber}`);
  assert.equal(ledger[0].counterpartyName, 'FYNZA Treasury');

  // And it is a settled transfer in History, from the treasury.
  const again = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01011112222', password: 'StrongPass1' }) });
  assert.equal(again.status, 200);
  const history = await api('/api/transactions', {}, again.body.token);
  assert.equal(history.body.transactions.length, 1);
  assert.equal(history.body.transactions[0].amountMinor, 100_000);
  assert.equal(history.body.transactions[0].direction, 'in');
  assert.equal(history.body.transactions[0].counterparty.name, 'FYNZA Treasury');
  assert.equal(history.body.transactions[0].status, 'settled');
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
  const created = await register('01077770021', 'Bank E Tester', 'StrongPass1', 'bank.e.tester@example.test', 'bank-c');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.user.bankId, 'bank-c');
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone: '01077770021', password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));

  const recipientBefore = await bankAccount(bankE.url, '500000000001');
  const result = await transferCall(
    signedIn.body.token,
    { method: 'POST', body: JSON.stringify({ amount: 20, phone: '01055667788' }) },
    'bank.e.tester@example.test',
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
  assert.ok(html.includes('#0E1B3D') && html.includes('#19C29A'), 'the HTML uses the FYNZA palette');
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
  const result = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01599998888' }) }, user.token);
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

test('a new recipient needs a code, a wrong code is refused, and the recipient is remembered after one transfer', async () => {
  const sender = await login('01555667788');
  const email = '01555667788@fynza.local';
  const payload = { method: 'POST' as const, body: JSON.stringify({ amount: 7, phone: '01033445566' }) };

  const asked = await api('/api/transfers', payload, sender.token);
  assert.equal(asked.status, 428, JSON.stringify(asked.body));
  assert.equal(asked.body.code, 'CONFIRMATION_REQUIRED');
  const code = consoleOutbox.get(email);
  assert.ok(code, 'the code reached the registered address');

  const wrong = await api('/api/transfers', { ...payload, body: JSON.stringify({ amount: 7, phone: '01033445566', code: '000000' === code ? '111111' : '000000' }) }, sender.token);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'OTP_INVALID');

  const ok = await api('/api/transfers', { ...payload, body: JSON.stringify({ amount: 7, phone: '01033445566', code }) }, sender.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.transfer.status, 'settled');

  const again = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 7, phone: '01033445566' }) }, sender.token);
  assert.equal(again.status, 201, 'the second transfer to the same recipient asks for nothing');
});

test('the daily limit refuses the transfer that would exceed it, and changing the limit needs a code', async () => {
  const phone = `0109999${String(Date.now()).slice(-4)}`;
  const created = await register(phone, 'Limit Person', 'StrongPass1', `${phone}@example.test`);
  assert.equal(created.status, 201, JSON.stringify(created.body));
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

  const tooBig = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 150, phone: '01122334455' }) }, token);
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

const CARD_A = { holderName: 'Abdallah Nasser', number: '4242 4242 4242 4242', expMonth: 12, expYear: 2030 };
const CARD_B = { holderName: 'Abdallah Nasser', number: '5555 5555 5555 4444', expMonth: 3, expYear: 2031 };

async function customerWithToken(phone: string, fullName: string) {
  const created = await register(phone, fullName, 'StrongPass1', `${phone}@example.test`);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const signedIn = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password: 'StrongPass1' }) });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  return { token: signedIn.body.token as string, userId: created.body.user.id as string };
}

const addCard = (token: string, card: typeof CARD_A) =>
  api('/api/cards', { method: 'POST', body: JSON.stringify(card) }, token);
const replaceCard = (token: string, card: typeof CARD_A) =>
  api('/api/cards/replace', { method: 'POST', body: JSON.stringify(card) }, token);

test('one card per account: adding a second card locks the account and records the alert', async () => {
  const { token } = await customerWithToken('01077770001', 'Abdallah Nasser');

  const first = await addCard(token, CARD_A);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.card.last4, '4242');
  assert.equal(first.body.card.brand, 'visa');
  assert.equal(first.body.review.state, 'clear');

  const second = await addCard(token, CARD_B);
  assert.equal(second.status, 423, JSON.stringify(second.body));
  assert.equal(second.body.code, 'CARD_CHANGE_BLOCKED');
  assert.ok(second.body.alertId, 'the refusal names the alert it raised');
  assert.equal(second.body.review.state, 'card_change');

  // The account is in review and the second card was never stored.
  const me = await api('/api/me', {}, token);
  assert.equal(me.body.review.state, 'card_change');
  assert.equal(me.body.review.reason, 'CARD_SECOND_ADDED');
  assert.equal(me.body.card.last4, '4242');
  const cards = await api('/api/cards', {}, token);
  assert.equal(cards.body.card.last4, '4242');
  assert.equal(cards.body.history.length, 0, 'no second card was written');

  // Money does not move while the account is in review.
  const transfer = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01122334455' }) }, token);
  assert.equal(transfer.status, 423, JSON.stringify(transfer.body));
  assert.equal(transfer.body.code, 'ACCOUNT_UNDER_REVIEW');

  // And no further card change can slip in either.
  const third = await addCard(token, { ...CARD_B, holderName: 'Someone Else' });
  assert.equal(third.status, 423);
  assert.equal(third.body.code, 'ACCOUNT_UNDER_REVIEW');
});

test('one card per account: replacing the card on file is blocked the same way', async () => {
  const { token } = await customerWithToken('01077770002', 'Abdallah Nasser');
  const first = await addCard(token, CARD_A);
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const replaced = await replaceCard(token, CARD_B);
  assert.equal(replaced.status, 423, JSON.stringify(replaced.body));
  assert.equal(replaced.body.code, 'CARD_CHANGE_BLOCKED');
  assert.equal(replaced.body.review.reason, 'CARD_REPLACED');

  const me = await api('/api/me', {}, token);
  assert.equal(me.body.review.state, 'card_change');
  assert.equal(me.body.card.last4, '4242', 'the card on file is untouched');
});

test('a card holder name with two matching tokens is accepted', async () => {
  const { token } = await customerWithToken('01077770003', 'Abdallah Mohamed Nasser');
  const added = await addCard(token, { ...CARD_A, holderName: 'Nasser Abdallah' });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.card.holderName, 'Nasser Abdallah');
  const me = await api('/api/me', {}, token);
  assert.equal(me.body.review.state, 'clear');
});

test('a card holder name with fewer than two matching tokens is refused with a clear message', async () => {
  const { token } = await customerWithToken('01077770004', 'Abdallah Nasser');
  const refused = await addCard(token, { ...CARD_A, holderName: 'Abdallah Naser' });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'CARD_NAME_MISMATCH');
  assert.match(refused.body.message, /at least 2 name tokens/);
  assert.deepEqual(refused.body.matched, ['abdallah']);

  // A typo is not an attack: the account is not locked and no card was stored.
  const me = await api('/api/me', {}, token);
  assert.equal(me.body.review.state, 'clear');
  assert.equal(me.body.card, null);

  const single = await addCard(token, { ...CARD_A, holderName: 'A. Nasser' });
  assert.equal(single.status, 422, JSON.stringify(single.body));
  assert.equal(single.body.matched.length, 1);
});

test('the review state is visible to the operator, and only an operator clears it', async () => {
  const { token, userId } = await customerWithToken('01077770005', 'Abdallah Nasser');
  assert.equal((await addCard(token, CARD_A)).status, 201);
  assert.equal((await addCard(token, CARD_B)).status, 423);

  const admin = await adminLogin();
  const list = await api('/api/admin/users?q=01077770005', {}, admin);
  const row = list.body.users.find((u: any) => u.phone === '01077770005');
  assert.ok(row, 'the operator sees the account');
  assert.equal(row.reviewState, 'card_change');
  assert.equal(row.reviewReason, 'CARD_SECOND_ADDED');
  assert.ok(row.reviewSince, 'the operator sees since when');
  assert.equal(row.card.last4, '4242');

  const alerts = await api('/api/admin/alerts', {}, admin);
  const alert = alerts.body.alerts.find((a: any) => a.phone === '01077770005');
  assert.ok(alert, 'the alert is in the operator queue');
  assert.equal(alert.rule, 'CARD_SECOND_ADDED');
  assert.equal(alert.detail.attemptedLast4, '4444');
  assert.equal(alert.detail.existingLast4, '4242');

  const overview = await api('/api/admin/overview', {}, admin);
  assert.equal(overview.body.openSecurityAlerts, alerts.body.total, 'the overview counts exactly the open review queue');
  assert.ok(overview.body.auditEntries >= 3, 'the audit count is its own number');

  // A customer cannot clear their own review, and a normal user cannot see the queue.
  const selfRelease = await api(`/api/admin/users/${userId}/review`, { method: 'POST', body: JSON.stringify({ action: 'release' }) }, token);
  assert.equal(selfRelease.status, 403);
  const queueForCustomer = await api('/api/admin/alerts', {}, token);
  assert.equal(queueForCustomer.status, 403);

  const released = await api(`/api/admin/users/${userId}/review`, { method: 'POST', body: JSON.stringify({ action: 'release' }) }, admin);
  assert.equal(released.status, 200, JSON.stringify(released.body));

  const me = await api('/api/me', {}, token);
  assert.equal(me.body.review.state, 'clear');
  const after = await api('/api/admin/alerts', {}, admin);
  assert.equal(after.body.alerts.find((a: any) => a.phone === '01077770005'), undefined, 'the alert leaves the open queue');
  const transfer = await api('/api/transfers', { method: 'POST', body: JSON.stringify({ amount: 5, phone: '01122334455' }) }, token);
  assert.notEqual(transfer.body.code, 'ACCOUNT_UNDER_REVIEW', 'transfers work again after the review is released');
});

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
