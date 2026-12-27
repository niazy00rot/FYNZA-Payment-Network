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
  IDENTITY_REQUIRED: 'IDENTITY_REQUIRED',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  SELF_TRANSFER: 'SELF_TRANSFER',
};

export const REASON_TEXT = {
  INSUFFICIENT_FUNDS: 'Not enough balance. Lower the amount or use an account with more funds.',
  RECIPIENT_NOT_FOUND: 'That account is not on the payment network. Check the number and try again.',
  BANK_UNAVAILABLE: 'The recipient bank is unavailable right now. Wait a moment and try again.',
  FRAUD_SUSPECTED: 'Transfer rejected: this account sent money to more than one recipient in a short window. That is the pattern of an account takeover, and the account has been flagged for review.',
  ACCOUNT_FLAGGED: 'This account is under security review. Transfers are blocked until the review is complete.',
  DAILY_LIMIT_EXCEEDED: 'This transfer is more than the allowance left for today.',
  ACCOUNT_LOCKED: 'This account is locked: the identity document on it matches another account. Contact support to resolve it.',
  IDENTITY_REQUIRED: 'Confirm your identity before sending to a new recipient. One document and a photo of yourself, then this transfer goes through.',
  OTP_INVALID: 'That code is not correct. Check the email and enter it again.',
  OTP_EXPIRED: 'That code has expired. Ask for a new one.',
  SELF_TRANSFER: 'That is your own account. Choose a different recipient.',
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
    const isPhone = /^0?\d{9,13}$/.test(q.replace(/\s/g, ''));
    const result = isPhone ? await request(`/api/resolve?phone=${encodeURIComponent(q)}`) : await request(`/api/resolve?name=${encodeURIComponent(q)}`);
    const list = result.recipient ? [result.recipient] : (result.matches ?? []);
    return list.map((item) => ({ accountNumber: item.phone, name: item.fullName, bank: item.bankName }));
  },

  async beneficiaries() {
    if (getMode() === 'mock') {
      await wait(250);
      return world.beneficiaries;
    }
    const result = await request('/api/beneficiaries');
    return result.beneficiaries.map((item) => ({ id: item.id, accountNumber: item.phone ?? item.accountNumber, name: item.name, bank: item.bankName }));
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
      counterparty: tx.counterparty.name,
      bank: tx.counterparty.bankName,
      amount: tx.amountMinor / 100,
      status: tx.status === 'settled' ? 'completed' : tx.status === 'refused' ? 'rejected' : 'failed',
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

  async createTransfer({ toAccount, amount, idempotencyKey, code }) {
    const key = idempotencyKey ?? crypto.randomUUID();
    if (getMode() === 'mock') {
      await wait(MOCK_LATENCY);
      const recipient = world.accounts.find((item) => item.accountNumber === toAccount);
      const createdAt = new Date().toISOString();
      const fail = (reason) => ({
        transferId: `trf_${Date.now()}`,
        status: 'rejected',
        reason,
        message: REASON_TEXT[reason],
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
        body: { amount, phone: toAccount, ...(code ? { code } : {}) },
      });
      const tx = result.transfer;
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
      if (error.code === 'CONFIRMATION_REQUIRED') {
        return {
          status: 'confirm',
          sentTo: error.body?.sentTo,
          expiresInSeconds: error.body?.expiresInSeconds,
          reason: error.body?.reason,
          amount,
        };
      }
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
      const reason =
        code === 'INSUFFICIENT_FUNDS' || code === 'RECIPIENT_NOT_FOUND' || code === 'FRAUD_BLOCKED' || code === 'ACCOUNT_FLAGGED'
          ? code === 'FRAUD_BLOCKED'
            ? REASONS.FRAUD_SUSPECTED
            : code === 'ACCOUNT_FLAGGED'
              ? REASONS.ACCOUNT_FLAGGED
              : code
          : REASONS.BANK_UNAVAILABLE;
      const me = await api.meAccount().catch(() => null);
      return {
        transferId: error.body?.transfer?.id ?? null,
        status: 'rejected',
        reason,
        message: REASON_TEXT[reason] ?? REASON_TEXT.BANK_UNAVAILABLE,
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
  overview: () => request('/api/admin/overview'),
  alerts: () => request('/api/admin/alerts'),
  acknowledgeAlert: (id) => request(`/api/admin/alerts/${id}/ack`, { method: 'POST' }),
  releaseReview: (id) => request(`/api/admin/users/${id}/review`, { method: 'POST', body: { action: 'release' } }),
  users: (q = '') => request(`/api/admin/users${query({ q })}`),
  createUser: (payload) => request('/api/admin/users', { method: 'POST', body: payload }),
  setStatus: (id, status) => request(`/api/admin/users/${id}`, { method: 'PATCH', body: { status } }),
  deleteUser: (id) => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
  transfers: ({ page = 1, pageSize = 20, status = '', q = '' } = {}) =>
    request(`/api/admin/transfers${query({ page, pageSize, status, q })}`),
  logs: ({ page = 1, pageSize = 20, action = '', q = '' } = {}) =>
    request(`/api/admin/logs${query({ page, pageSize, action, q })}`),
};

/* ------------------------------------------------------- one-time codes */
export const otpApi = {
  status: () => request('/api/otp/status'),
  request: (phone, email) => request('/api/otp/request', { method: 'POST', body: { phone, email } }),
  verify: (phone, code) => request('/api/otp/verify', { method: 'POST', body: { phone, code } }),
};


/* ---------------------------------------------------------------- cards */
export const cardApi = {
  get: () => request('/api/cards'),
  add: (card) => request('/api/cards', { method: 'POST', body: card }),
  replace: (card) => request('/api/cards/replace', { method: 'POST', body: card }),
};

/* ------------------------------------------- account email verification */
export const emailApi = {
  request: (phone) => request('/api/auth/email/request', { method: 'POST', body: { phone } }),
  verify: (phone, code) => request('/api/auth/email/verify', { method: 'POST', body: { phone, code } }),
};


/* ------------------------------------------------------- identity document */
api.verifyIdentity = (dataUrl) => {
  const [meta, b64] = String(dataUrl).split(',');
  const contentType = /png/i.test(meta) ? 'image/png' : 'image/jpeg';
  return request('/api/identity/verify', { method: 'POST', body: { imageBase64: b64, contentType } });
};
