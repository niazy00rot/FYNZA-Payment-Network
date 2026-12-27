import { BANKS, type BankId } from '../shared/config';
import { callJson, internalHeaders, UpstreamError } from '../shared/http';
import type { Settlement } from '../ipn/app';

export interface AccountSnapshot {
  accountNumber: string;
  holderName: string;
  phone: string;
  balanceMinor: number;
  currency: string;
  status: string;
}

export interface ResolvedRecipient {
  phone: string;
  fullName: string;
  bankId: BankId;
  accountNumber: string;
  bankName: string;
}

export interface NetworkHealth {
  status: 'ok' | 'degraded';
  latencyMs: number;
  ipn: { status: string; latencyMs: number };
  banks: { id: string; name: string; status: string; latencyMs: number }[];
}

/** Talks to the five banks and to the IPN. The central server never touches a bank database directly. */
export class NetworkClient {
  constructor(
    private readonly bankUrls: Record<BankId, string>,
    private readonly ipnUrl: string,
    private readonly internalKey: string,
  ) {}

  private headers() {
    return internalHeaders(this.internalKey);
  }

  async account(bankId: BankId, accountNumber: string): Promise<AccountSnapshot> {
    return callJson<AccountSnapshot>(bankId, `${this.bankUrls[bankId]}/internal/accounts/${encodeURIComponent(accountNumber)}`, {
      headers: this.headers(),
    });
  }

  async createAccount(bankId: BankId, input: { accountNumber: string; holderName: string; phone: string }) {
    return callJson<AccountSnapshot & { created: boolean }>(bankId, `${this.bankUrls[bankId]}/internal/accounts`, {
      method: 'POST',
      body: input,
      headers: this.headers(),
    });
  }

  async bankReconciliation(bankId: BankId, day: string) {
    return callJson<{ day: string; openingMinor: number; debitsMinor: number; creditsMinor: number; closingMinor: number; movements: number; accounts: number }>(
      bankId,
      `${this.bankUrls[bankId]}/internal/reconciliation?day=${encodeURIComponent(day)}`,
      { headers: this.headers() },
    );
  }

  async resolvePhone(phone: string): Promise<ResolvedRecipient | null> {
    try {
      return await callJson<ResolvedRecipient>('ipn', `${this.ipnUrl}/v1/resolve?phone=${encodeURIComponent(phone)}`, { headers: this.headers() });
    } catch (err) {
      if (err instanceof UpstreamError && err.status === 404) return null;
      throw err;
    }
  }

  async searchByName(name: string): Promise<ResolvedRecipient[]> {
    const result = await callJson<{ matches: ResolvedRecipient[] }>('ipn', `${this.ipnUrl}/v1/resolve?name=${encodeURIComponent(name)}`, {
      headers: this.headers(),
    });
    return result.matches ?? [];
  }

  async registerDirectory(entry: { phone: string; fullName: string; bankId: BankId; accountNumber: string }): Promise<void> {
    await callJson('ipn', `${this.ipnUrl}/v1/directory`, { method: 'POST', body: entry, headers: this.headers() });
  }

  async credit(bankId: BankId, input: { accountNumber: string; reference: string; amountMinor: number; counterpartyName?: string; counterpartyBank?: string; note?: string }) {
    return callJson<{ balanceAfterMinor: number; currency: string }>(bankId, `${this.bankUrls[bankId]}/internal/credit`, {
      method: 'POST',
      body: { ...input, counterpartyBank: input.counterpartyBank ?? 'FYNZA cash desk' },
      headers: this.headers(),
    });
  }

  async debit(bankId: BankId, input: { accountNumber: string; reference: string; amountMinor: number; counterpartyName?: string; counterpartyBank?: string; note?: string }) {
    return callJson<{ balanceAfterMinor: number; currency: string }>(bankId, `${this.bankUrls[bankId]}/internal/debit`, {
      method: 'POST',
      body: { ...input, counterpartyBank: input.counterpartyBank ?? 'FYNZA cash desk' },
      headers: this.headers(),
    });
  }

  /** Reverses a debit made under the same reference. Used to compensate a grant whose credit failed. */
  async reverseDebit(bankId: BankId, input: { accountNumber: string; reference: string; amountMinor: number }) {
    return callJson<{ balanceAfterMinor: number; currency: string }>(bankId, `${this.bankUrls[bankId]}/internal/reverse`, {
      method: 'POST',
      body: input,
      headers: this.headers(),
    });
  }

  async sendTransfer(payload: {
    reference: string;
    from: { bankId: BankId; accountNumber: string; holderName?: string };
    to: { bankId: BankId; accountNumber: string };
    amountMinor: number;
    currency: string;
    note?: string;
  }): Promise<Settlement> {
    return callJson<Settlement>('ipn', `${this.ipnUrl}/v1/transfers`, { method: 'POST', body: payload, headers: this.headers() });
  }

  async health(): Promise<NetworkHealth> {
    const started = Date.now();
    const banks = await Promise.all(
      (Object.keys(this.bankUrls) as BankId[]).map(async (id) => {
        const at = Date.now();
        try {
          await callJson(id, `${this.bankUrls[id]}/health`, { timeoutMs: 1500 });
          return { id, name: BANKS[id].name, status: 'up', latencyMs: Date.now() - at };
        } catch {
          return { id, name: BANKS[id].name, status: 'down', latencyMs: Date.now() - at };
        }
      }),
    );
    const ipnAt = Date.now();
    let ipnStatus = 'down';
    try {
      const result = await callJson<{ status: string }>('ipn', `${this.ipnUrl}/health`, { headers: this.headers(), timeoutMs: 2000 });
      ipnStatus = result.status;
    } catch {
      ipnStatus = 'down';
    }
    return {
      status: banks.every((b) => b.status === 'up') && ipnStatus !== 'down' ? 'ok' : 'degraded',
      latencyMs: Date.now() - started,
      ipn: { status: ipnStatus, latencyMs: Date.now() - ipnAt },
      banks,
    };
  }
}
