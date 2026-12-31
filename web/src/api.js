/**
 * Every API call lives in this one file.
 * - The public shape matches the agreed API contract (login / meAccount / lookup /
 *   beneficiaries / createTransfer / transfers / events).
 * - Two transports: "live" talks to the real server, "mock" runs on demo data
 *   with no backend at all.
 * - The frontend only renders the server verdict; it never decides about fraud.
 */

const TOKEN_KEY = 'transec.token';
const MODE_KEY = 'transec.mode';

export const REASONS = {
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  RECIPIENT_NOT_FOUND: 'RECIPIENT_NOT_FOUND',
  BANK_UNAVAILABLE: 'BANK_UNAVAILABLE',
  FRAUD_SUSPECTED: 'FRAUD_SUSPECTED',
  ACCOUNT_FLAGGED: 'ACCOUNT_FLAGGED',
  DAILY_LIMIT_EXCEEDED: 'DAILY_LIMIT_EXCEEDED',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_UNDER_REVIEW: 'ACCOUNT_UNDER_REVIEW',
  IDENTITY_REQUIRED: 'IDENTITY_REQUIRED',
  OTP_INVALID: 'OTP_INVALID',
  RISK_HELD: 'RISK_HELD',
  OTP_EXPIRED: 'OTP_EXPIRED',
  SELF_TRANSFER: 'SELF_TRANSFER',
  TRANSFER_KEY_REFUSED: 'TRANSFER_KEY_REFUSED',
};

export const REASON_TEXT = {
  INSUFFICIENT_FUNDS: 'Not enough balance. Lower the amount or use an account with more funds.',
  RECIPIENT_NOT_FOUND: 'That account is not on the payment network. Check the number and try again.',
  BANK_UNAVAILABLE: 'The recipient bank is unavailable right now. Wait a moment and try again.',
  FRAUD_SUSPECTED: 'Transfer rejected: this account sent money to more than one recipient in a short window. That is the pattern of an account takeover, and the account has been flagged for review.',
  ACCOUNT_FLAGGED: 'This account is under security review. Transfers are blocked until the review is complete.',
  DAILY_LIMIT_EXCEEDED: 'This transfer is more than the allowance left for today.',
  ACCOUNT_LOCKED: 'This account is locked: the identity document on it matches another account. Contact support to resolve it.',
  ACCOUNT_UNDER_REVIEW: 'This account is under security review, so transfers are paused until an operator clears it.',
  IDENTITY_REQUIRED: 'Confirm your identity before sending to a new recipient. One document and a photo of yourself, then this transfer goes through.',
  OTP_INVALID: 'That code is not correct. Check the email and enter it again.',
  OTP_EXPIRED: 'That code has expired. Ask for a new one.',
  SELF_TRANSFER: 'That is your own account. Choose a different recipient.',
  TRANSFER_KEY_REFUSED: 'That transfer key image does not match this account, so the payment was not sent. Get a fresh key from Home and upload the new picture as it is.',
};

export const IDENTITY_ERROR_TEXT = {
  IMAGE_TOO_LARGE: 'That photo is too large. Keep it under 5 MB and take it again.',
  INVALID_REQUEST: 'The photo could not be read. Choose a JPEG or PNG and try again.',
  UNAUTHORIZED: 'Your session ended. Sign in again and run the check.',
  INTERNAL_ERROR: 'The check did not finish. Nothing was saved on your account. Try again.',
  HTTP_413: 'That photo is too large. Keep it under 5 MB and take it again.',
  HTTP_401: 'Your session ended. Sign in again and run the check.',
  HTTP_500: 'The check did not finish. Nothing was saved on your account. Try again.',
};

export function identityErrorText(error) {
  return IDENTITY_ERROR_TEXT[error?.code] ?? 'The check did not finish. Try again in a moment.';
}

// The console speaks Arabic and the customer app speaks English, so a raw
// server sentence may only reach a customer screen when it is already English.
const ARABIC = /[\u0600-\u06FF]/;
export function serverSaidEnglish(error) {
  const said = error?.body?.message;
  return typeof said === 'string' && said.trim() && !ARABIC.test(said) ? said : null;
}

// The server names an account it cannot resolve in Arabic; the customer app
// shows this label instead, at the one boundary every list passes through.
const COUNTERPARTY_FALLBACKS = { 'حساب خارجي': 'External account' };
const counterpartyName = (name) => {
  const text = String(name ?? '').trim();
  if (!text) return 'External account';
  return COUNTERPARTY_FALLBACKS[text] ?? text;
};

export function getMode() {
  if (import.meta.env.VITE_MOCK === 'true') return 'mock';
  return localStorage.getItem(MODE_KEY) === 'mock' ? 'mock' : 'live';
}

export function setMode(mode) {
  localStorage.setItem(MODE_KEY, mode);
  if (mode === 'mock') localStorage.removeItem(TOKEN_KEY);
}

export function isLoggedIn() {
  return getMode() === 'mock' ? Boolean(localStorage.getItem('transec.mock.session')) : Boolean(localStorage.getItem(TOKEN_KEY));
}

function token() {
  return localStorage.getItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token() ? { authorization: `Bearer ${token()}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error('Request failed');
    error.code = data?.code ?? `HTTP_${response.status}`;
    error.status = response.status;
    error.body = data;
    throw error;
  }
  return data;
}

/** Pull a CSV the server builds, and hand it to the browser as a download. */
export async function downloadCsv(path, fallbackName) {
  const response = await fetch(path, { headers: token() ? { authorization: `Bearer ${token()}` } : {} });
  if (!response.ok) {
    let data = null;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    const error = new Error(data?.message ?? 'The file could not be downloaded.');
    error.code = data?.code ?? `HTTP_${response.status}`;
    error.status = response.status;
    throw error;
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const name = match ? match[1] : fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/* ------------------------------------------------------------------ mock */
const MOCK_LATENCY = 650;

function createMockWorld() {
  const accounts = [
    { accountNumber: '01000000000', name: 'Abdallah Nasser', bank: 'Nile Bank', balance: 410, status: 'active' },
    { accountNumber: '01233445566', name: 'Ahmed Samir', bank: 'Nile Bank', balance: 515, status: 'active' },
    { accountNumber: '01144556677', name: 'Mariam Adel', bank: 'Nile Bank', balance: 615, status: 'active' },
    { accountNumber: '01122334455', name: 'Sara Mahmoud', bank: 'Horizon Bank', balance: 475, status: 'active' },
    { accountNumber: '01555667788', name: 'Nour Hassan', bank: 'Horizon Bank', balance: 675, status: 'active' },
    { accountNumber: '01099887766', name: 'Karim Fouad', bank: 'Horizon Bank', balance: 485, status: 'active' },
    { accountNumber: '01033445566', name: 'Tarek Mahmoud', bank: 'Delta Bank', balance: 440, status: 'active' },
    { accountNumber: '01155667788', name: 'Salma Ibrahim', bank: 'Delta Bank', balance: 440, status: 'active' },
    { accountNumber: '01566778899', name: 'Mostafa Adel', bank: 'Delta Bank', balance: 450, status: 'active' },
    { accountNumber: '01044556677', name: 'Hana Youssef', bank: 'Pyramid Bank', balance: 525, status: 'active' },
    { accountNumber: '01255667788', name: 'Omar Sherif', bank: 'Pyramid Bank', balance: 485, status: 'active' },
    { accountNumber: '01177889900', name: 'Laila Ahmed', bank: 'Pyramid Bank', balance: 490, status: 'active' },
    { accountNumber: '01055667788', name: 'Ziad Hassan', bank: 'Sahara Bank', balance: 525, status: 'active' },
    { accountNumber: '01577889900', name: 'Farida Ali', bank: 'Sahara Bank', balance: 535, status: 'active' },
    { accountNumber: '01266778899', name: 'Khaled Mahmoud', bank: 'Sahara Bank', balance: 435, status: 'active' },
  ];
  const me = accounts[0];
  const now = Date.now();
  const transfers = [
    { transferId: 'trf_mock_1', direction: 'in', counterparty: 'Karim Fouad', bank: 'Horizon Bank', amount: 500, status: 'completed', createdAt: new Date(now - 26 * 3600e3).toISOString(), reference: 'TS-20261225-A1B2C3', note: 'Personal transfer' },
    { transferId: 'trf_mock_2', direction: 'out', counterparty: 'Sara Mahmoud', bank: 'Horizon Bank', amount: 250, status: 'completed', createdAt: new Date(now - 22 * 3600e3).toISOString(), reference: 'TS-20261225-D4E5F6', note: 'October rent' },
    { transferId: 'trf_mock_3', direction: 'out', counterparty: 'Ahmed Samir', bank: 'Nile Bank', amount: 120, status: 'completed', createdAt: new Date(now - 3 * 86400e3).toISOString(), reference: 'TS-20261222-G7H8I9' },
    { transferId: 'trf_mock_4', direction: 'out', counterparty: 'Mariam Adel', bank: 'Nile Bank', amount: 900, status: 'rejected', reason: 'FRAUD_SUSPECTED', createdAt: new Date(now - 4 * 86400e3).toISOString(), reference: 'TS-20261221-J1K2L3' },
  ];
  const beneficiaries = [
    { id: 'ben_1', accountNumber: '01122334455', name: 'Sara Mahmoud', bank: 'Horizon Bank' },
    { id: 'ben_2', accountNumber: '01099887766', name: 'Karim Fouad', bank: 'Horizon Bank' },
    { id: 'ben_3', accountNumber: '01233445566', name: 'Ahmed Samir', bank: 'Nile Bank' },
  ];
  return { accounts, me, transfers, beneficiaries, flagged: false, seen: new Map() };
}

const WORLD_KEY = 'transec.mock.world';

function loadWorld() {
  try {
    const raw = localStorage.getItem(WORLD_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return { ...data, seen: new Map(data.seen ?? []) };
  } catch {
    return null;
  }
}

function saveWorld() {
  try {
    localStorage.setItem(WORLD_KEY, JSON.stringify({ ...world, seen: [...world.seen.entries()] }));
  } catch {
    /* ignore quota */
  }
}

let world = loadWorld() ?? createMockWorld();
let mockListeners = new Set();

function mockEmit(event) {
  for (const listener of mockListeners) listener(event);
}

function mockReset() {
  localStorage.removeItem(WORLD_KEY);
  world = createMockWorld();
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mockSession() {
  return JSON.parse(localStorage.getItem('transec.mock.session') ?? 'null');
}

/* ------------------------------------------------------------------ public API */
export const api = {
  forgotPassword: (identifier) => request('/api/auth/forgot', { method: 'POST', body: { identifier } }),
  resetPassword: ({ identifier, code, password }) => request('/api/auth/reset', { method: 'POST', body: { identifier, code, password } }),

  async login({ username, password }) {
    if (getMode() === 'mock') {
      await wait(400);
      const account = world.accounts.find((item) => item.accountNumber === username.replace(/\s/g, ''));
      if (!account || password !== 'Fynza#2026') {
        const error = new Error('Wrong account number or password');
        error.code = 'INVALID_CREDENTIALS';
        throw error;
      }
      if (account.accountNumber !== world.me.accountNumber) {
        // in mock mode any demo account can sign in and becomes "me"
        world.me = account;
      }
      localStorage.setItem('transec.mock.session', JSON.stringify({ username: account.accountNumber, name: account.name }));
      saveWorld();
      return { user: { name: account.name, username: account.accountNumber } };
    }

    const result = await request('/api/auth/login', { method: 'POST', body: { phone: username, password } });
    localStorage.setItem(TOKEN_KEY, result.token);
    return { user: { name: result.user.fullName, username: result.user.phone, role: result.user.role } };
  },

  async logout() {
    if (getMode() === 'mock') {
      localStorage.removeItem('transec.mock.session');
      return { ok: true };
    }
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      localStorage.removeItem(TOKEN_KEY);
    }
    return { ok: true };
  },

  async meAccount() {
    if (getMode() === 'mock') {
      await wait(250);
      return {
        accountNumber: world.me.accountNumber,
        name: world.me.name,
        bank: world.me.bank,
        balance: world.me.balance,
        status: world.flagged ? 'flagged' : 'active',
        reason: world.flagged ? REASONS.FRAUD_SUSPECTED : null,
      };
    }
    const me = await request('/api/me');
    return {
      accountNumber: me.user.phone,
      name: me.user.fullName,
      bank: me.user.bankName,
      role: me.user.role,
      status: me.user.status,
      balance: me.balance.balanceMinor / 100,
      status: me.flagged ? 'flagged' : 'active',
      reason: me.flagged ? REASON_TEXT[REASONS.FRAUD_SUSPECTED] : null,
      reviewState: me.review?.state ?? 'clear',
    };
  },

  async lookup(query) {
    const q = String(query ?? '').trim();
    if (!q) return [];
    if (getMode() === 'mock') {
      await wait(300);
      return world.accounts
        .filter((account) => account.accountNumber.includes(q) || account.name.includes(q))
        .map(({ accountNumber, name, bank }) => ({ accountNumber, name, bank }));
    }
    // a 12-digit account number also looks like a phone number, so the phone
    // lookup runs first and falls through to the directory search when it finds
    // nothing; either way the recipient keeps its real account number
    const isPhone = /^0?\d{9,13}$/.test(q.replace(/\s/g, ''));
    let list = [];
    if (isPhone) {
      try {
        const byPhone = await request(`/api/resolve?phone=${encodeURIComponent(q)}`);
        list = byPhone.recipient ? [byPhone.recipient] : (byPhone.matches ?? []);
      } catch {
        list = [];
      }
    }
    if (!list.length) {
      const byName = await request(`/api/resolve?name=${encodeURIComponent(q)}`);
      list = byName.recipient ? [byName.recipient] : (byName.matches ?? []);
    }
    return list.map((item) => ({ accountNumber: item.accountNumber ?? item.phone, phone: item.phone ?? item.accountNumber, name: item.fullName, bank: item.bankName }));
  },

  async beneficiaries() {
    if (getMode() === 'mock') {
      await wait(250);
      return world.beneficiaries;
    }
    const result = await request('/api/beneficiaries');
    return result.beneficiaries.map((item) => ({ id: item.id, accountNumber: item.phone ?? item.accountNumber, name: item.name, bank: item.bankName }));
  },

  async updateBeneficiary(id, { accountNumber }) {
    const result = await request(`/api/beneficiaries/${id}`, { method: 'PATCH', body: { phone: accountNumber } });
    const item = result.beneficiary;
    return { id: item.id, accountNumber: item.phone ?? item.accountNumber, name: item.name, bank: item.bankName };
  },

  async addBeneficiary({ accountNumber }) {
    if (getMode() === 'mock') {
      await wait(350);
      const account = world.accounts.find((item) => item.accountNumber === accountNumber);
      if (!account) {
        const error = new Error(REASON_TEXT.RECIPIENT_NOT_FOUND);
        error.code = REASONS.RECIPIENT_NOT_FOUND;
        throw error;
      }
      if (world.beneficiaries.some((item) => item.accountNumber === accountNumber)) {
        return world.beneficiaries.find((item) => item.accountNumber === accountNumber);
      }
      const created = { id: `ben_${Date.now()}`, accountNumber, name: account.name, bank: account.bank };
      world.beneficiaries = [...world.beneficiaries, created];
      saveWorld();
      return created;
    }
    const result = await request('/api/beneficiaries', { method: 'POST', body: { phone: accountNumber } });
    const item = result.beneficiary;
    return { id: item.id, accountNumber: item.phone ?? item.accountNumber, name: item.name, bank: item.bankName };
  },

  async removeBeneficiary(id) {
    if (getMode() === 'mock') {
      await wait(200);
      world.beneficiaries = world.beneficiaries.filter((item) => item.id !== id);
      saveWorld();
      return { ok: true };
    }
    return request(`/api/beneficiaries/${id}`, { method: 'DELETE' });
  },

  async deposit({ amount, note }) {
    return request('/api/me/deposit', { method: 'POST', body: { amount, note } });
  },

  async withdraw({ amount, note }) {
    return request('/api/me/withdraw', { method: 'POST', body: { amount, note } });
  },

  async transfers() {
    if (getMode() === 'mock') {
      await wait(300);
      return world.transfers;
    }
    const result = await request('/api/transactions?limit=80');
    return result.transactions.map((tx) => ({
      transferId: tx.id,
      direction: tx.direction,
      counterparty: counterpartyName(tx.counterparty.name),
      bank: tx.counterparty.bankName,
      amount: tx.amountMinor / 100,
      status: tx.status === 'settled' ? 'completed' : tx.status === 'refused' ? 'rejected' : tx.status === 'held' ? 'held' : 'failed',
      reason: tx.failureCode ?? null,
      message: tx.failureReason ?? null,
      createdAt: tx.createdAt,
      reference: tx.reference,
      note: tx.note,
      latencyMs: tx.latencyMs,
    }));
  },

  async myQr() {
    if (getMode() === 'mock') {
      return {
        payload: `${location.origin}/transfer?to=${world.me.accountNumber}&name=${encodeURIComponent(world.me.name)}`,
        svg: null,
        name: world.me.name,
        bankName: world.me.bank,
        accountNumber: world.me.accountNumber,
      };
    }
    return request('/api/me/qr');
  },

  async exportStatement(days = 30) {
    if (getMode() === 'mock') throw new Error('The statement is built by the server, so it needs a live session.');
    return request('/api/me/statement', { method: 'POST', body: { days } });
  },

  async createTransfer({ toAccount, amount, idempotencyKey, keyImage }) {
    const key = idempotencyKey ?? crypto.randomUUID();
    if (getMode() === 'mock') {
      await wait(MOCK_LATENCY);
      const recipient = world.accounts.find((item) => item.accountNumber === toAccount);
      const createdAt = new Date().toISOString();
      const fail = (reason) => ({
        transferId: `trf_${Date.now()}`,
        status: 'rejected',
        reason: reason ?? REASONS.BANK_UNAVAILABLE,
        message: REASON_TEXT[reason] ?? REASON_TEXT.BANK_UNAVAILABLE,
        balance: world.me.balance,
        createdAt,
        toName: recipient?.name,
        toBank: recipient?.bank,
        amount,
      });

      if (world.flagged) return fail(REASONS.ACCOUNT_FLAGGED);
      if (!recipient) return fail(REASONS.RECIPIENT_NOT_FOUND);
      if (amount > world.me.balance) return fail(REASONS.INSUFFICIENT_FUNDS);

      const since = Date.now() - 5 * 60 * 1000;
      const recent = [...world.seen.entries()].filter(([, at]) => at >= since).map(([account]) => account);
      const distinct = new Set([...recent, toAccount]);
      if (distinct.size > 1) {
        world.flagged = true;
        world.transfers = [
          { transferId: `trf_${Date.now()}`, direction: 'out', counterparty: recipient.name, bank: recipient.bank, amount, status: 'rejected', reason: REASONS.FRAUD_SUSPECTED, message: REASON_TEXT.FRAUD_SUSPECTED, createdAt, reference: `TS-${Date.now()}` },
          ...world.transfers,
        ];
        saveWorld();
        mockEmit({ type: 'transfer' });
        mockEmit({ type: 'flag', status: 'flagged', reason: REASON_TEXT.FRAUD_SUSPECTED });
        return fail(REASONS.FRAUD_SUSPECTED);
      }

      world.seen.set(toAccount, Date.now());
      world.me.balance = Math.round((world.me.balance - amount) * 100) / 100;
      recipient.balance = Math.round((recipient.balance + amount) * 100) / 100;
      const transfer = {
        transferId: `trf_${Date.now()}`,
        direction: 'out',
        counterparty: recipient.name,
        bank: recipient.bank,
        amount,
        status: 'completed',
        createdAt,
        reference: `TS-${Date.now().toString(36).toUpperCase()}`,
        latencyMs: 320,
      };
      world.transfers = [transfer, ...world.transfers];
      saveWorld();
      mockEmit({ type: 'balance', balance: world.me.balance });
      mockEmit({ type: 'transfer', transfer });
      return { ...transfer, balance: world.me.balance, toName: recipient.name, toBank: recipient.bank };
    }

    try {
      const result = await request('/api/transfers', {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: { amount, phone: toAccount, ...(keyImage ? { keyImage } : {}) },
      });
      const tx = result.transfer;
      if (tx.status === 'held' || result.code === 'TRANSFER_HELD') {
        return {
          transferId: tx.id,
          status: 'held',
          reason: 'RISK_HELD',
          message: result.message,
          risk: result.risk ?? null,
          reference: tx.reference,
          createdAt: tx.createdAt,
          toName: tx.counterparty.name,
          toBank: tx.counterparty.bankName,
          amount: tx.amountMinor / 100,
        };
      }
      return {
        transferId: tx.id,
        status: 'completed',
        reason: null,
        balance: result.balance.balanceMinor / 100,
        createdAt: tx.createdAt,
        reference: tx.reference,
        latencyMs: tx.latencyMs,
        toName: tx.counterparty.name,
        toBank: tx.counterparty.bankName,
        amount: tx.amountMinor / 100,
      };
    } catch (error) {
      if (error.code === 'DAILY_LIMIT_EXCEEDED') {
        return {
          status: 'rejected',
          reason: 'DAILY_LIMIT_EXCEEDED',
          message: REASON_TEXT.DAILY_LIMIT_EXCEEDED,
          limitMinor: error.body?.limitMinor,
          sentMinor: error.body?.sentMinor,
          remainingMinor: error.body?.remainingMinor,
          resetsAt: error.body?.resetsAt,
          amount,
          createdAt: new Date().toISOString(),
        };
      }
      const code = error.code;
      // A refusal the screen knows by name keeps its own words. Anything else is
      // only called a bank outage when the server did not say what went wrong -
      // an account in review is not a bank that is down.
      const named = {
        INSUFFICIENT_FUNDS: REASONS.INSUFFICIENT_FUNDS,
        RECIPIENT_NOT_FOUND: REASONS.RECIPIENT_NOT_FOUND,
        FRAUD_BLOCKED: REASONS.FRAUD_SUSPECTED,
        ACCOUNT_FLAGGED: REASONS.ACCOUNT_FLAGGED,
        ACCOUNT_UNDER_REVIEW: REASONS.ACCOUNT_UNDER_REVIEW,
        ACCOUNT_LOCKED: REASONS.ACCOUNT_LOCKED,
        IDENTITY_REQUIRED: REASONS.IDENTITY_REQUIRED,
        SELF_TRANSFER: REASONS.SELF_TRANSFER,
        OTP_INVALID: REASONS.OTP_INVALID,
        OTP_EXPIRED: REASONS.OTP_EXPIRED,
        KEY_MISMATCH: REASONS.TRANSFER_KEY_REFUSED,
        KEY_SUPERSEDED: REASONS.TRANSFER_KEY_REFUSED,
        KEY_WRONG_ACCOUNT: REASONS.TRANSFER_KEY_REFUSED,
        NOT_A_TRANSFER_KEY: REASONS.TRANSFER_KEY_REFUSED,
        KEY_UNREADABLE: REASONS.TRANSFER_KEY_REFUSED,
        KEY_REQUIRED: REASONS.TRANSFER_KEY_REFUSED,
      };
      const reason = named[code] ?? null;
      const isOutage = !error.status || error.status >= 500;
      const fallback = isOutage
        ? REASON_TEXT.BANK_UNAVAILABLE
        : serverSaidEnglish(error) ?? 'The payment was not sent. Check the details and try again.';
      const limitText =
        code === 'DAILY_LIMIT_EXCEEDED'
          ? `This transfer is more than the allowance left for today. ${((error.body?.remainingMinor ?? 0) / 100).toLocaleString('en-US')} EGP is left on today's limit.`
          : null;
      const me = await api.meAccount().catch(() => null);
      return {
        transferId: error.body?.transfer?.id ?? null,
        status: 'rejected',
        reason: reason ?? (isOutage ? REASONS.BANK_UNAVAILABLE : 'REFUSED'),
        message:
          limitText ??
          (reason === REASONS.TRANSFER_KEY_REFUSED
            ? REASON_TEXT.TRANSFER_KEY_REFUSED
            : reason
              ? REASON_TEXT[reason]
              : fallback),
        balance: me?.balance ?? null,
        createdAt: new Date().toISOString(),
        amount,
      };
    }
  },

  async limit() {
    return request('/api/me/limit');
  },

  async requestLimitChange(limitMinor) {
    return request('/api/me/limit/request', { method: 'POST', body: { limitMinor } });
  },

  async confirmLimitChange(limitMinor, code) {
    return request('/api/me/limit/confirm', { method: 'POST', body: { limitMinor, code } });
  },

  async sessions() {
    return request('/api/me/sessions');
  },

  async endSession(id) {
    return request(`/api/me/sessions/${encodeURIComponent(id)}/end`, { method: 'POST' });
  },

  async changePassword({ currentPassword, newPassword }) {
    return request('/api/me/password', { method: 'POST', body: { currentPassword, newPassword } });
  },

  async endOtherSessions() {
    return request('/api/me/sessions/end-others', { method: 'POST' });
  },

  async reconciliation(day) {
    return request(`/api/admin/reconciliation?day=${encodeURIComponent(day)}`);
  },

  async runReconciliation(day) {
    return request('/api/admin/reconciliation', { method: 'POST', body: { day } });
  },

  async reconciliationRuns() {
    return request('/api/admin/reconciliation/runs');
  },

  events(onEvent) {
    if (getMode() === 'mock') {
      mockListeners.add(onEvent);
      return () => mockListeners.delete(onEvent);
    }
    const source = new EventSource(`/api/events?token=${encodeURIComponent(token() ?? '')}`);
    source.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data);
        if (event.type === 'balance') onEvent({ type: 'balance', balance: event.payload.balanceMinor / 100 });
        if (event.type === 'transfer') onEvent({ type: 'transfer' });
        if (event.type === 'alert') onEvent({ type: 'flag', status: 'flagged', reason: REASON_TEXT.FRAUD_SUSPECTED });
        if (event.type === 'alert.released') onEvent({ type: 'flag', status: 'active' });
      } catch {
        /* ignore */
      }
    };
    return () => source.close();
  },

  resetMock: mockReset,
  isMock: () => getMode() === 'mock',
  demoAccounts: [
    { accountNumber: '01000000000', name: 'Abdallah Nasser', bank: 'Nile Bank', balance: 410 },
    { accountNumber: '01233445566', name: 'Ahmed Samir', bank: 'Nile Bank', balance: 515 },
    { accountNumber: '01144556677', name: 'Mariam Adel', bank: 'Nile Bank', balance: 615 },
    { accountNumber: '01122334455', name: 'Sara Mahmoud', bank: 'Horizon Bank', balance: 475 },
    { accountNumber: '01555667788', name: 'Nour Hassan', bank: 'Horizon Bank', balance: 675 },
    { accountNumber: '01099887766', name: 'Karim Fouad', bank: 'Horizon Bank', balance: 485 },
    { accountNumber: '01033445566', name: 'Tarek Mahmoud', bank: 'Delta Bank', balance: 440 },
    { accountNumber: '01155667788', name: 'Salma Ibrahim', bank: 'Delta Bank', balance: 440 },
    { accountNumber: '01566778899', name: 'Mostafa Adel', bank: 'Delta Bank', balance: 450 },
    { accountNumber: '01044556677', name: 'Hana Youssef', bank: 'Pyramid Bank', balance: 525 },
    { accountNumber: '01255667788', name: 'Omar Sherif', bank: 'Pyramid Bank', balance: 485 },
    { accountNumber: '01177889900', name: 'Laila Ahmed', bank: 'Pyramid Bank', balance: 490 },
    { accountNumber: '01055667788', name: 'Ziad Hassan', bank: 'Sahara Bank', balance: 525 },
    { accountNumber: '01577889900', name: 'Farida Ali', bank: 'Sahara Bank', balance: 535 },
    { accountNumber: '01266778899', name: 'Khaled Mahmoud', bank: 'Sahara Bank', balance: 435 },
  ],
};


/* ------------------------------------------------------------- accounts */
export async function registerAccount({ phone, email, fullName, password, bankId }) {
  // Registration deliberately opens no session: the account confirms its email
  // and then signs in with its password.
  const result = await request('/api/auth/register', { method: 'POST', body: { phone, email, fullName, password, bankId } });
  localStorage.removeItem(TOKEN_KEY);
  return result;
}

/* ------------------------------------------------------------- admin area */
function query(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}


export const adminApi = {
  live: (hours = 6) => {
    if (getMode() === 'mock') {
      const now = Date.now();
      const banks = ['bank-a', 'bank-b', 'bank-c', 'bank-d', 'bank-e'];
      const accounts = [];
      banks.forEach((bankId, b) => {
        for (let i = 0; i < 5; i += 1) {
          accounts.push({ accountNumber: `01${b}${i}0000000`, bankId, name: `Account ${b}${i}` });
        }
      });
      const seed = [
        ['bank-a', 'bank-b', 125000, 'settled', 40],
        ['bank-b', 'bank-c', 480000, 'held', 22],
        ['bank-c', 'bank-a', 76000, 'settled', 18],
        ['bank-d', 'bank-e', 910000, 'settled', 14],
        ['bank-e', 'bank-a', 24000, 'settled', 11],
        ['bank-b', 'bank-d', 320000, 'held', 8],
        ['bank-a', 'bank-c', 58000, 'settled', 6],
        ['bank-c', 'bank-e', 150000, 'settled', 4],
        ['bank-d', 'bank-b', 67000, 'settled', 3],
        ['bank-e', 'bank-c', 43000, 'settled', 2],
      ];
      const transfers = seed.map(([fromBank, toBank, amountMinor, status, secs], i) => ({
        id: `live_${i}`,
        fromBank,
        toBank,
        fromAccount: accounts.find((a) => a.bankId === fromBank).accountNumber,
        toAccount: accounts.find((a) => a.bankId === toBank).accountNumber,
        amountMinor,
        status,
        rule: status === 'held' ? 'NEW_BENEFICIARY_HIGH_VALUE' : null,
        at: new Date(now - secs * 1000).toISOString(),
      }));
      const holds = transfers
        .filter((t) => t.status === 'held')
        .map((t, i) => ({ id: `hold_${i}`, rule: t.rule, amountMinor: t.amountMinor, accountNumber: t.fromAccount, at: t.at }));
      return Promise.resolve({ hours, transfers, accounts, holds, alerts: holds });
    }
    return request(`/api/admin/live?hours=${hours}`);
  },
  overview: () => request('/api/admin/overview'),
  alerts: () => request('/api/admin/alerts'),
  acknowledgeAlert: (id) => request(`/api/admin/alerts/${id}/ack`, { method: 'POST' }),
  releaseReview: (id) => request(`/api/admin/users/${id}/review`, { method: 'POST', body: { action: 'release' } }),
  users: (q = '') => request(`/api/admin/users${query({ q })}`),
  createUser: (payload) => request('/api/admin/users', { method: 'POST', body: payload }),
  setStatus: (id, status) => request(`/api/admin/users/${id}`, { method: 'PATCH', body: { status } }),
  deleteUser: (id) => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
  unlockUser: (id) => request(`/api/admin/users/${id}/unlock`, { method: 'POST' }),
  transfers: ({ page = 1, pageSize = 20, status = '', q = '' } = {}) =>
    request(`/api/admin/transfers${query({ page, pageSize, status, q })}`),
  savingsPots: () => request('/api/admin/savings/pots'),
  maturePot: (id) => request(`/api/admin/savings/${id}/mature`, { method: 'POST' }),
  ageAccount: (id, days = 8) => request(`/api/admin/users/${id}/age`, { method: 'POST', body: { days } }),
  logs: ({ page = 1, pageSize = 20, action = '', q = '' } = {}) =>
    request(`/api/admin/logs${query({ page, pageSize, action, q })}`),
  queue: (hours = 24) => {
    if (getMode() === 'mock') {
      const now = Date.now();
      const at = (mins) => new Date(now - mins * 60e3).toISOString();
      return Promise.resolve({
        hours,
        total: 3,
        counts: { new: 2, reviewing: 1, released: 4, confirmed: 1 },
        alerts: [
          { id: 'alr_mock_1', lane: 'held', rule: 'NEW_BENEFICIARY_HIGH_VALUE', amountMinor: 480000, name: 'Nour Hassan', accountNumber: '01555667788', reviewState: 'new', createdAt: at(9), reasons: ['New beneficiary, no transfer history with this account', 'Amount is above the daily limit for a first payment'] },
          { id: 'alr_mock_2', lane: 'held', rule: 'VELOCITY_FIVE_IN_TEN', amountMinor: 125000, name: 'Omar Sherif', accountNumber: '01255667788', reviewState: 'new', createdAt: at(34), reasons: ['Five transfers out within ten minutes', 'Each one just under the reporting threshold'] },
          { id: 'alr_mock_3', lane: 'review', rule: 'DEVICE_NEW_AND_LARGE', amountMinor: 90000, name: 'Mariam Adel', accountNumber: '01144556677', reviewState: 'reviewing', createdAt: at(52), reasons: ['New device signing in from a new city', 'Amount above the usual pattern for this account'] },
        ],
      });
    }
    return request(`/api/admin/queue?hours=${hours}`);
  },
  rules: () => request('/api/admin/rules'),
  setRuleSeverity: (rule, severity) => request(`/api/admin/rules/${rule}`, { method: 'POST', body: { severity } }),
  alertDetail: (id) => {
    if (getMode() === 'mock') {
      const now = Date.now();
      const at = (mins) => new Date(now - mins * 60e3).toISOString();
      return Promise.resolve({
        id,
        transfers: [
          { id: 'row_1', fromName: 'Nour Hassan', toName: 'Abdallah Nasser', amountMinor: 480000, status: 'held', at: at(9) },
          { id: 'row_2', fromName: 'Nour Hassan', toName: 'Mariam Adel', amountMinor: 320000, status: 'settled', at: at(1400) },
          { id: 'row_3', fromName: 'Nour Hassan', toName: 'Omar Sherif', amountMinor: 75000, status: 'settled', at: at(4300) },
        ],
      });
    }
    return request(`/api/admin/alerts/${id}/detail`);
  },
  reviewAlert: (id) => request(`/api/admin/alerts/${id}/review`, { method: 'POST' }),
  releaseAlert: (id) => request(`/api/admin/alerts/${id}/release`, { method: 'POST' }),
  closeAlert: (id) => request(`/api/admin/alerts/${id}/close`, { method: 'POST' }),
  confirmAlert: (id) => request(`/api/admin/alerts/${id}/confirm`, { method: 'POST' }),
  simulateTypes: () => request('/api/admin/simulate'),
  simulate: (type) => request('/api/admin/simulate', { method: 'POST', body: { type } }),
  incidents: (hours = 24) => {
    if (getMode() === 'mock') {
      const now = Date.now();
      const at = (mins) => new Date(now - mins * 60e3).toISOString();
      return Promise.resolve({
        hours,
        incidents: [
          { id: 'inc_1', title: 'One account, three banks, eleven minutes', state: 'held', simulated: false,
            amountMinor: 1480000, firstAt: at(64), lastAt: at(53),
            rules: ['NEW_BENEFICIARY_HIGH_VALUE', 'VELOCITY_FIVE_IN_TEN'],
            accounts: ['01555667788', '01099887766'],
            alerts: [{ id: 'a1', rule: 'NEW_BENEFICIARY_HIGH_VALUE', amountMinor: 480000, at: at(60) },
                     { id: 'a2', rule: 'VELOCITY_FIVE_IN_TEN', amountMinor: 1000000, at: at(53) }],
            events: [] },
          { id: 'inc_2', title: 'New device, new city, same hour', state: 'review', simulated: false,
            amountMinor: 320000, firstAt: at(180), lastAt: at(176),
            rules: ['DEVICE_NEW_AND_LARGE'], accounts: ['01255667788'],
            alerts: [{ id: 'a3', rule: 'DEVICE_NEW_AND_LARGE', amountMinor: 320000, at: at(176) }], events: [] },
          { id: 'inc_3', title: 'Round amounts to one beneficiary', state: 'held', simulated: false,
            amountMinor: 750000, firstAt: at(320), lastAt: at(310),
            rules: ['STRUCTURING_PATTERN'], accounts: ['01144556677'],
            alerts: [{ id: 'a4', rule: 'STRUCTURING_PATTERN', amountMinor: 750000, at: at(310) }], events: [] },
        ],
      });
    }
    return request(`/api/admin/incidents?hours=${hours}`);
  },
  logAsk: (entry) => request('/api/admin/ask-log', { method: 'POST', body: entry }),
  askLog: (limit = 100) => {
    return request(`/api/admin/ask-log?limit=${limit}`);
  },
  clearSimulation: () => request('/api/admin/simulate/clear', { method: 'POST' }),
};

/* ------------------------------------------------------- one-time codes */
export const otpApi = {
  status: () => request('/api/otp/status'),
  request: (phone, email) => request('/api/otp/request', { method: 'POST', body: { phone, email } }),
  verify: (phone, code) => request('/api/otp/verify', { method: 'POST', body: { phone, code } }),
};


/* ------------------------------------------- account email verification */
export const emailApi = {
  request: (phone) => request('/api/auth/email/request', { method: 'POST', body: { phone } }),
  verify: (phone, code) => request('/api/auth/email/verify', { method: 'POST', body: { phone, code } }),
};


/* ------------------------------------------------------- identity document */
api.transferKey = () => request('/api/me/key');
api.requestKeyCode = () => request('/api/me/key/request', { method: 'POST' });
api.pinState = () => request('/api/me/pin');
api.setPin = (pin) => request('/api/me/pin', { method: 'POST', body: { pin } });
api.verifyPin = (pin) => request('/api/me/pin/verify', { method: 'POST', body: { pin } });
api.requestPinCode = () => request('/api/me/pin/otp/request', { method: 'POST' });
api.resetPin = (code, pin) => request('/api/me/pin/reset', { method: 'POST', body: { code, pin } });
api.savings = () => request('/api/me/savings');
api.revealSavings = (pin) => request('/api/me/savings/reveal', { method: 'POST', body: { pin } });
api.depositSavings = (amount, lockMonths) => request('/api/me/savings', { method: 'POST', body: { amount, lockMonths } });
api.releaseSavings = (id) => request(`/api/me/savings/${id}/release`, { method: 'POST' });
api.issueTransferKey = (code) => request('/api/me/key', { method: 'POST', body: { code } });

/* ------------------------------------------------------------- card screen */
api.cards = () => request('/api/cards');
api.addCard = ({ holderName, number, expMonth, expYear }) =>
  request('/api/cards', { method: 'POST', body: { holderName, number, expMonth, expYear } });
api.freezeCard = (id) => request(`/api/cards/${id}/freeze`, { method: 'POST' });
api.unfreezeCard = (id) => request(`/api/cards/${id}/unfreeze`, { method: 'POST' });
