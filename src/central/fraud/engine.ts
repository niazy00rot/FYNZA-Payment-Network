import { FRAUD_MAX_DISTINCT_RECIPIENTS, FRAUD_WINDOW_SECONDS } from '../../shared/config';

export const FRAUD_RULE_ID = 'SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS';

export interface RecentRecipient {
  accountNumber: string;
  name: string;
  transferId: string;
  createdAt: string;
}

/** Read-only data the fraud engine needs. The engine itself never writes. */
export interface FraudDataStore {
  recentRecipients(accountNumber: string, since: Date): Promise<RecentRecipient[]>;
}

export interface FraudContext {
  accountNumber: string;
  userId: string;
  toAccount: string;
  toName: string;
  amountMinor: number;
  now: Date;
}

export interface FraudSignal {
  rule: string;
  distinctRecipients: number;
  windowSeconds: number;
  relatedTransferIds: string[];
  recipients: { accountNumber: string; name: string }[];
}

export type FraudDecision = { allow: true; signal?: FraudSignal } | ({ allow: false; code: string; reason: string } & FraudSignal);

export interface FraudEngine {
  readonly name: string;
  check(context: FraudContext): Promise<FraudDecision>;
}

/**
 * The one rule of FYNZA:
 * if a single account sends money to more than one distinct recipient inside the
 * window, treat it as account takeover and stop the transfer.
 *
 * Everything here is plain backend code. No external AI service is involved.
 */
export class RuleBasedFraudEngine implements FraudEngine {
  readonly name = 'rule-based-v1';

  constructor(
    private readonly store: FraudDataStore,
    private readonly windowSeconds: number = FRAUD_WINDOW_SECONDS,
    private readonly maxDistinctRecipients: number = FRAUD_MAX_DISTINCT_RECIPIENTS,
  ) {}

  async check(context: FraudContext): Promise<FraudDecision> {
    const since = new Date(context.now.getTime() - this.windowSeconds * 1000);
    const recent = await this.store.recentRecipients(context.accountNumber, since);

    const recipients = new Map<string, { accountNumber: string; name: string }>();
    const transferIds: string[] = [];
    for (const item of recent) {
      if (item.accountNumber === context.toAccount) continue;
      if (!recipients.has(item.accountNumber)) {
        recipients.set(item.accountNumber, { accountNumber: item.accountNumber, name: item.name });
      }
      transferIds.push(item.transferId);
    }

    const distinct = new Set<string>([...recipients.keys(), context.toAccount]);
    const signal: FraudSignal = {
      rule: FRAUD_RULE_ID,
      distinctRecipients: distinct.size,
      windowSeconds: this.windowSeconds,
      relatedTransferIds: transferIds.slice(0, 10),
      recipients: [...recipients.values(), { accountNumber: context.toAccount, name: context.toName }],
    };

    if (distinct.size > this.maxDistinctRecipients) {
      return {
        allow: false,
        code: 'FRAUD_BLOCKED',
        reason:
          'تم رفض التحويل: الحساب أرسل أموالاً إلى أكثر من مستفيد مختلف خلال آخر ' +
          `${Math.round(this.windowSeconds / 60)} دقائق. هذا نمط سطو على الحساب (تفتيت المبلغ بين عدة تحويلات)، وتم إيقاف التحويلات ورفع تنبيه للمراجعة.`,
        ...signal,
      };
    }

    return { allow: true, signal };
  }
}
