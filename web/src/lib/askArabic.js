/**
 * The console's Arabic question box.
 *
 * There is no language model in this app, and this file is the honest shape of
 * that: a real parser over the question, not a list of fixed sentences. It
 * normalises the way people actually type (hamza, ya, ta marbuta, diacritics,
 * Arabic-Indic digits, Latin words mixed in), then pulls out four things: what
 * is being asked (a set of scored intents), who it is about (a name, a phone or
 * an account), over what time, and with which filter (held, failed, settled).
 * A question can have more than one part and each part is answered in turn.
 *
 * Every number comes from the console's own data. When a question falls outside
 * what the console can answer, it says what it did understand and what it can
 * answer, and it never guesses.
 */

export const ASK_EXAMPLES = [
  'كام تحويل في آخر ٦ ساعات؟',
  'كام فلوس اتحولت النهارده؟',
  'كام تحويل محجوز؟',
  'مين استلم من حسابات كتير؟',
  'مين أكتر حساب استلم؟',
  'إيه نتيجة التسوية؟',
  'ليه التحويل اتحجز؟',
  'ليه الحساب ده متوقف؟',
  'حساب 01010943354 عمل إيه؟',
  'كام تحويل عملته سارة؟',
];

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** The same words, however they were typed. */
export function normalizeArabic(text) {
  return String(text || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (digit) => String(AR_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const SYN = {
  hold: ['محجوز', 'محجوزه', 'اتحجز', 'حجز', 'محتجز', 'معلقه', 'واقف', 'موقوف', 'held', 'hold'],
  flag: ['متعلم', 'علامه', 'مشتبه', 'خطر', 'مريب', 'مشبوه', 'flag', 'flagged', 'بلاك ليست', 'موسوم'],
  transfer: ['تحويل', 'تحويلات', 'عمليه', 'عمليات', 'حركه', 'حركات', 'معامله', 'معاملات', 'ترانزاكشن', 'transfer'],
  amount: ['فلوس', 'مبلغ', 'مبالغ', 'جنيه', 'قيمه', 'اتحول', 'اتحولت', 'اتبعتها', 'اتصرفت', 'amount', 'money'],
  count: ['كام', 'كم', 'عدد', 'اد ايه', 'قد ايه', 'how many'],
  top: ['اكتر', 'اكثر', 'اكبر', 'اعلي', 'اعلى', 'top', 'الاول'],
  least: ['اقل', 'اصغر', 'ادني', 'least'],
  many: ['حسابات كتير', 'ناس كتير', 'مرسلين', 'مصادر', 'بيجمع', 'جمع', 'مورد', 'mule', 'many'],
  sent: ['بعت', 'باعت', 'ارسل', 'حولت', 'يحول', 'دفع', 'صرف', 'خارج', 'طلعت', 'sent', 'paid'],
  received: ['استلم', 'اخد', 'خد', 'وصل', 'دخل', 'جاله', 'جاتله', 'داخل', 'received', 'collected'],
  recon: ['تسويه', 'مطابقه', 'مطابق', 'تطابق', 'reconcil'],
  // "ليه" only counts as a whole word: عليه and فيه carry the same letters
  why: ['لماذا', 'سبب', 'اسباب', 'بسبب', 'علشان ايه', 'why', 'reason'],
  failed: ['فشل', 'فشلت', 'مرفوض', 'اترفض', 'مرتجع', 'failed'],
  account: ['حساب', 'حسابات', 'account', 'رقم'],
  name: ['اسم', 'صاحب', 'بتاع', 'owner'],
};

const HIT = (text, words) => words.some((word) => text.includes(word));

/** How a name sounds, whichever alphabet it was typed in. */
const AR_TO_LATIN = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z',
  س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k',
  ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y',
};
const latinOf = (word) =>
  String(word || '')
    .toLowerCase()
    .split('')
    .map((letter) => AR_TO_LATIN[letter] ?? letter)
    .join('')
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
const skeleton = (word) => latinOf(word).replace(/[aeiou]/g, '');
/** Two words are the same name when they sound the same, not when they are spelt the same. */
const nearName = (a, b) => {
  const la = latinOf(a);
  const lb = latinOf(b);
  if (la && lb && Math.min(la.length, lb.length) >= 4 && near(la, lb)) return true;
  const sa = skeleton(a);
  const sb = skeleton(b);
  return Math.min(sa.length, sb.length) >= 3 && near(sa, sb);
};

const near = (a, b) => {
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  let edits = 0;
  let i = 0;
  let j = 0;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (short.length === long.length) { i += 1; j += 1; } else { j += 1; }
  }
  return edits + (long.length - j) + (short.length - i) <= 1;
};

/** One, two, a few, a lot: Arabic counts what it counts. */
const arCount = (n, one, two, few, many) => {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
};

/** How many of a group of words the question carries. */
const score = (text, words) => words.reduce((total, word) => (text.includes(word) ? total + 1 : total), 0);

const AR = {
  rule: {
    MANY_SENDERS_ONE_ACCOUNT: 'حسابات كتير باعتت لنفس الحساب في دقايق',
    SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: 'حساب واحد بيبعت لحسابات كتير في دقايق',
    YOUNG_ACCOUNT_LARGE_TRANSFER: 'حساب جديد عمل تحويل كبير',
    REPEATED_ROUTE: 'نفس المسار ماشي باستمرار',
    VELOCITY: 'سرعة تحويلات أعلى من الطبيعي',
    PASS_THROUGH: 'فلوس داخلة وطلعت في نفس اللحظة',
    DORMANT_ACCOUNT_WAKES: 'حساب ساكت صحى فجأة وبعت مبلغ كبير',
    SMURFING: 'الدفعة اتقسمت لأجزاء صغيرة',
    CIRCULAR_FLOW: 'الفلوس لفت ورجعت لنفس الحساب',
    THRESHOLD_AVOIDANCE: 'تحويلات ماشية تحت الحد على طول',
    RAPID_DRAIN: 'فلوس دخلت الحساب وطلعت منه في دقايق',
    SAME_DAY_CLUSTER: 'حسابات اتفتحت في نفس اليوم وبتتعامل مع بعض',
    NEW_BENEFICIARY_LARGE_FIRST: 'أول تحويل لمستفيد جديد وكان مبلغ كبير',
    REPEATED_FAILURES: 'محاولات دفع فشلت ورا بعض',
    UNUSUAL_HOUR: 'تحويل كبير في ساعة ملهاش حركة',
    CARD_SECOND_ADDED: 'محاولة إضافة كارت تاني لحساب عنده كارت',
    CARD_REPLACED: 'محاولة تغيير الكارت على الحساب',
    ACCOUNT_FLAGGED: 'الحساب متوقف للمراجعة',
  },
  status: { settled: 'خلصوا', held: 'محجوزين', failed: 'فشلوا', pending: 'منتظرين' },
};

const egp = (minor) => `${Math.round((minor || 0) / 100).toLocaleString('en-US')} جنيه`;
const clockOf = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayOf = (iso) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
const short = (account) => String(account || '').slice(-6);
const uniq = (list) => [...new Set(list.filter(Boolean))];

const CAN_DO = 'أقدر أجاوب على: عدد التحويلات والمبالغ، المحجوز، الحسابات المتعلمة، مين استلم من حسابات كتير، مين أكتر واحد استلم أو بعت، حساب معين بالاسم أو بالموبايل، والتسوية. وبتواريخ زي النهارده وامبارح وآخر أسبوع.';

/* ------------------------------------------------------------------ time */

function parseTime(text, now) {
  const stamp = (value) => new Date(value).getTime();
  const startOfDay = (offsetDays = 0) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + offsetDays);
    return date.getTime();
  };
  const hoursMatch = text.match(/(?:اخر|اخيرة|خلال|في)\s*(\d{1,2})\s*(?:ساعه|ساعات|hour|hours)/) || text.match(/(\d{1,2})\s*(?:ساعه|ساعات)/);
  if (hoursMatch) {
    const hours = Math.max(1, Math.min(720, Number(hoursMatch[1])));
    return { from: now - hours * 3600e3, to: now, label: `آخر ${hours} ${hours >= 3 && hours <= 10 ? 'ساعات' : 'ساعة'}`, hours };
  }
  if (HIT(text, ['اخر ساعه', 'الساعه اللي فاتت', 'خلال ساعه', 'last hour'])) return { from: now - 3600e3, to: now, label: 'آخر ساعة', hours: 1 };
  if (HIT(text, ['امبارح', 'امس', 'yesterday'])) return { from: startOfDay(-1), to: startOfDay(0), label: 'امبارح', hours: 48 };
  if (HIT(text, ['النهارده', 'اليوم', 'دلوقتي', 'today'])) return { from: startOfDay(0), to: now, label: 'النهارده', hours: 24 };
  if (HIT(text, ['اخر اسبوع', 'الاسبوع ده', 'اخر 7', 'اسبوع', 'week'])) return { from: now - 7 * 86400e3, to: now, label: 'آخر أسبوع', hours: 24 * 7 };
  if (HIT(text, ['الشهر ده', 'اخر شهر', 'شهر', 'month', 'اخر 30'])) return { from: now - 30 * 86400e3, to: now, label: 'آخر شهر', hours: 24 * 30 };
  if (HIT(text, ['اخر يوم', '24 ساعه', 'يوم كامل', 'today 24'])) return { from: now - 86400e3, to: now, label: 'آخر 24 ساعة', hours: 24 };
  return { from: null, to: now, label: null, hours: null };
}

/* ---------------------------------------------------------------- people */

/** A name in the question, matched against the accounts on file. */
function findPerson(text, people) {
  const words = text.split(/\s+/).filter((word) => word.length >= 3);
  const sounds = words.filter((word) => /[a-z\u0600-\u06FF]/.test(word));
  let best = null;
  people.forEach((person) => {
    const parts = normalizeArabic(person.fullName || '').split(/\s+/).filter((word) => word.length >= 3);
    if (!parts.length) return;
    const matched = parts.map((part) => words.includes(part) || sounds.some((candidate) => nearName(candidate, part)));
    const hits = matched.filter(Boolean).length;
    if (!hits) return;
    if (hits / parts.length < 0.4 && !(matched[0] && parts[0].length >= 3)) return;
    const weight = hits * 10 + (person.fullName || '').length;
    if (!best || weight > best.weight) best = { person, weight };
  });
  return best?.person ?? null;
}

const nameFor = (account, people, fallback) => {
  const person = people.find((row) => row.accountNumber === account);
  const name = String(person?.fullName ?? fallback ?? '').trim();
  if (name) return name;
  const digits = String(account ?? '').replace(/\D/g, '');
  if (/^01\d{9}$/.test(digits)) return digits;
  return digits ? `حساب ${digits.slice(-6)}` : 'حساب';
};

/* ------------------------------------------------------------- answering */

const unknown = (text, understood) => ({
  status: 'unknown',
  label: 'مش قادر أجاوب ده',
  text: understood
    ? `فهمت إنك بتسأل عن ${understood}، بس مش عارف تجيب إيه منه بالظبط. ${CAN_DO}`
    : `مش فاهم السؤال ده. ${CAN_DO}`,
  examples: ASK_EXAMPLES.slice(0, 3),
});

/** What the parser did recognise, so the box can show it was trying. */
function describeDetected(parsed) {
  const bits = [];
  if (parsed?.person) bits.push(`الحساب ${parsed.person.fullName}`);
  else if (parsed?.subjectAccount) bits.push(`الحساب ${String(parsed.subjectAccount).slice(-6)}`);
  if (parsed?.time?.from !== null && parsed?.time?.from !== undefined && parsed.time.label) bits.push(parsed.time.label);
  if (parsed?.amountMin !== null && parsed?.amountMin !== undefined) bits.push(`مبالغ فوق ${Math.round(parsed.amountMin / 100)} جنيه`);
  if (parsed?.amountMax !== null && parsed?.amountMax !== undefined) bits.push(`مبالغ تحت ${Math.round(parsed.amountMax / 100)} جنيه`);
  return bits.join('، ');
}

const limit = (text) => ({ status: 'limit', label: 'حدود البيانات', text, examples: [] });

/** One part of a question: intent, subject, window, filter. */
function parsePart(part, { people, now, fallbackTime }) {
  const text = normalizeArabic(part);
  const time = (() => { const own = parseTime(text, now); return own.from === null && fallbackTime ? fallbackTime : own; })();
  const intents = {
    recon: score(text, SYN.recon),
    why: score(text, SYN.why) + (/ (ليه|لييه) /.test(` ${text} `) ? 1 : 0),
    hold: score(text, SYN.hold),
    flag: score(text, SYN.flag),
    many: score(text, SYN.many),
    top: score(text, SYN.top),
    least: score(text, SYN.least),
    failed: score(text, SYN.failed),
    transfer: score(text, SYN.transfer),
    amount: score(text, SYN.amount),
    count: score(text, SYN.count),
    sent: score(text, SYN.sent),
    received: score(text, SYN.received),
  };

  const phone = (text.match(/\b(01\d{9})\b/) || [])[1];
  const accountDigits = (text.match(/\b(\d{10,12})\b/) || [])[1];
  const fragment = !accountDigits && !phone ? (text.match(/\b(\d{4,9})\b/) || [])[1] : null;
  const fragmentOwner = fragment ? people.filter((row) => String(row.accountNumber || '').endsWith(fragment)) : [];
  const owner = fragmentOwner.length === 1 ? fragmentOwner[0] : null;
  const phoneOwner = phone ? people.find((row) => row.phone === phone) : null;
  const person = phone || accountDigits ? phoneOwner : findPerson(text, people);
  const subjectAccount = phoneOwner?.accountNumber || owner?.accountNumber || accountDigits || person?.accountNumber || phone || null;

  const amountMatch = text.match(/(?:اكتر|اكثر|اكبر|فوق|اعلي)\s*(?:من)?\s*(\d{2,7})/) || text.match(/(\d{2,7})\s*(?:جنيه)?\s*(?:او اكتر|وطالع)/);
  const lessMatch = text.match(/(?:اقل|اصغر|تحت|ادني)\s*(?:من)?\s*(\d{2,7})/);

  return { text, time, intents, subjectAccount, person, amountMin: amountMatch ? Number(amountMatch[1]) * 100 : null, amountMax: lessMatch ? Number(lessMatch[1]) * 100 : null };
}

function filterRows(rows, parsed) {
  return rows.filter((row) => {
    const at = new Date(row.at).getTime();
    if (parsed.time.from !== null && at < parsed.time.from) return false;
    if (parsed.time.to && at > parsed.time.to) return false;
    if (parsed.amountMin !== null && row.amountMinor < parsed.amountMin) return false;
    if (parsed.amountMax !== null && row.amountMinor > parsed.amountMax) return false;
    if (parsed.subjectAccount && row.fromAccount !== parsed.subjectAccount && row.toAccount !== parsed.subjectAccount) return false;
    return true;
  });
}

function summarise(rows, label, parsed, people) {
  const settled = rows.filter((row) => row.status === 'settled');
  const held = rows.filter((row) => row.status === 'held');
  const failed = rows.filter((row) => row.status === 'failed');
  const value = settled.reduce((sum, row) => sum + row.amountMinor, 0);
  const heldValue = held.reduce((sum, row) => sum + row.amountMinor, 0);
  const parts = [arCount(rows.length, 'تحويل واحد', 'تحويلين', 'تحويلات', 'تحويل')];
  if (settled.length) parts.push(`منهم ${arCount(settled.length, 'واحد خلص', 'اتنين خلصوا', 'خلصوا', 'خلصوا')} بإجمالي ${egp(value)}`);
  if (held.length) parts.push(`${arCount(held.length, 'واحد محجوز', 'اتنين محجوزين', 'محجوزين', 'محجوز')} بإجمالي ${egp(heldValue)}`);
  if (failed.length) parts.push(`${arCount(failed.length, 'واحد فشل', 'اتنين فشلوا', 'فشلوا', 'فشل')}`);
  return `${label}: ${parts.join('، ')}.`;
}

function accountAnswer(rows, account, label, people) {
  const name = nameFor(account, people);
  const incoming = rows.filter((row) => row.toAccount === account);
  const outgoing = rows.filter((row) => row.fromAccount === account);
  const inTotal = incoming.reduce((sum, row) => sum + row.amountMinor, 0);
  const outTotal = outgoing.reduce((sum, row) => sum + row.amountMinor, 0);
  const held = rows.filter((row) => row.status === 'held').length;
  const last = rows[rows.length - 1];
  return {
    status: 'answer',
    label: 'حساب واحد',
    text: `${name} (${short(account)}) ${label}: ${[
      incoming.length ? `استلم ${egp(inTotal)} من ${arCount(uniq(incoming.map((row) => row.fromAccount)).length, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')} في ${arCount(incoming.length, 'تحويل واحد', 'تحويلين', 'تحويلات', 'تحويل')}` : '',
      outgoing.length ? `بعت ${egp(outTotal)} لـ ${arCount(uniq(outgoing.map((row) => row.toAccount)).length, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')} في ${arCount(outgoing.length, 'تحويل واحد', 'تحويلين', 'تحويلات', 'تحويل')}` : '',
    ].filter(Boolean).join('، ')}${held ? `، ومنهم ${arCount(held, 'واحد محجوز', 'اتنين محجوزين', 'محجوزين', 'محجوز')}` : ''}${last ? `. آخر حركة الساعة ${clockOf(last.at)}` : ''}.`,
    accounts: [account, ...uniq(rows.flatMap((row) => [row.fromAccount, row.toAccount]))],
    threadAccount: account,
  };
}

function holdsAnswer(rows, holds, label, people) {
  const held = rows.filter((row) => row.status === 'held');
  const inWindow = holds.filter((hold) => {
    const at = new Date(hold.at).getTime();
    return at >= (rows.windowFrom ?? 0) && at <= Date.now();
  });
  const source = inWindow.length ? inWindow : held;
  if (!source.length) return { status: 'answer', label: 'التحويلات المحجوزة', text: `${label}: مفيش أي تحويل محجوز. القواعد شغالة على كل تحويل ومفيش حاجة وقفت.` };
  const total = source.reduce((sum, row) => sum + (row.amountMinor || 0), 0);
  const last = source[source.length - 1];
  const to = last.toAccount || last.accountNumber;
  return {
    status: 'answer',
    label: 'التحويلات المحجوزة',
    text: `${label}: ${source.length} تحويل محجوز بإجمالي ${egp(total)}. آخرهم الساعة ${clockOf(last.at)} على حساب ${nameFor(to, people)} (${short(to)})، والسبب: ${AR.rule[last.rule] || 'قاعدة أمان'}.`,
    accounts: uniq(source.map((row) => row.toAccount || row.accountNumber)),
    threadAccount: to,
  };
}

/** The plain-Arabic reason behind a rule, with the numbers the alert carries. */
function whyReason(rule, reasons = []) {
  const numbers = (String(reasons[0] ?? '').match(/\d+/g) || []).map(Number);
  switch (rule) {
    case 'MANY_SENDERS_ONE_ACCOUNT':
      return numbers[0]
        ? `${numbers[0]} حسابات مختلفة دفعت للحساب ده في ${numbers[1] ? `آخر ${numbers[1]} دقايق` : 'وقت قصير'}، وده شكل حساب بيجمّع فلوس`
        : 'حسابات كتير دفعت لنفس الحساب في وقت قصير، وده شكل حساب بيجمّع فلوس';
    case 'SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS':
      return numbers[0]
        ? `حساب واحد بعت لـ ${numbers[0]} حسابات مختلفة في ${numbers[1] ? `آخر ${numbers[1]} دقايق` : 'وقت قصير'}، وده رشّ تحويلات مش دفعة عادية`
        : 'حساب واحد بعت لحسابات كتير في وقت قصير، وده رشّ تحويلات مش دفعة عادية';
    case 'YOUNG_ACCOUNT_LARGE_TRANSFER':
      return 'الحساب جديد والمبلغ كبير، والاتنين مع بعض ملهومش تفسير بريء';
    case 'REPEATED_ROUTE':
      return numbers[0]
        ? `${numbers[0]} تحويلات لنفس المستلم في وقت قصير، كل واحد تحت الحد`
        : 'تحويلات مكررة لنفس المستلم في وقت قصير';
    case 'VELOCITY':
      return 'سرعة التحويلات على الحساب أعلى من الطبيعي بكتير';
    case 'CIRCULAR_FLOW':
      return 'الفلوس رجعت لنفس نقطة البداية عن طريق حسابات في النص';
    case 'PASS_THROUGH':
      return 'الفلوس دخلت وطلعت تاني في ثواني';
    case 'DORMANT_ACCOUNT_WAKES':
      return 'حساب كان ساكت فترة واشتغل فجأة بمبلغ كبير';
    case 'SMURFING':
      return 'الدفعة اتقسمت لأجزاء تحت الحد، لكن مجموعها عدّى الحد';
    case 'CARD_SECOND_ADDED':
      return 'الحساب عنده كارت بالفعل، وأي محاولة لإضافة كارت تاني بتتحجز وبتوقف الحساب للمراجعة';
    case 'CARD_REPLACED':
      return 'الحساب عنده كارت، وأي محاولة لتغييره بتتحجز وبتوقف الحساب للمراجعة';
    case 'RAPID_DRAIN':
      return numbers[0] && numbers[1]
        ? `${numbers[0]} جنيه دخلوا الحساب في آخر ١٠ دقايق و${numbers[1]} جنيه طالعين منه تاني، يعني الفلوس بتتسحب ورا بعضها`
        : 'فلوس دخلت الحساب وطلعت منه في دقايق، وده سحب سريع';
    case 'SAME_DAY_CLUSTER':
      return 'حسابات اتفتحت في نفس اليوم وبتدفع لبعض، وده شكل حلقة اتبنت مرة واحدة';
    case 'NEW_BENEFICIARY_LARGE_FIRST':
      return 'أول تحويل للحساب ده لمستفيد جديد، وكان مبلغ كبير على طول';
    case 'REPEATED_FAILURES':
      return 'محاولات دفع فشلت أو اترفضت ورا بعض في وقت قصير';
    case 'UNUSUAL_HOUR':
      return 'تحويل بمبلغ كبير في ساعة متأخرة، وقت مفيش حد بيدفع فيه';
    case 'ACCOUNT_FLAGGED':
      return 'الحساب متوقف للمراجعة الأمنية';
    default:
      return 'قاعدة أمان اشتغلت على الحركة دي';
  }
}

/**
 * Why a case was held, or why an account is stopped: the rule that fired, its
 * reason in plain Arabic, and the account or transfer it is about. Everything
 * comes from the same alert rows the operator queue shows.
 */
function whyAnswer(parsed, snapshot, people) {
  const holds = [...(snapshot.holds ?? [])].sort((a, b) => new Date(b.at) - new Date(a.at));
  const account = parsed.subjectAccount;
  const matching = account ? holds.filter((row) => row.toAccount === account || row.accountNumber === account) : [];
  // "why is this account stopped" is about the review, not about the newest hold
  const wantsStopped = /(متوقف|متعلم|موقوف|موسوم)/.test(parsed.text);
  // a card alert is not a held payment: a plain "why was the transfer held"
  // question should reach a held transfer first
  const ranked = [...holds].sort((a, b) => Number(/^CARD_/.test(a.rule)) - Number(/^CARD_/.test(b.rule)));
  const hold = (matching.length ? matching : account || wantsStopped ? [] : ranked)[0];
  if (hold) {
    // a mule alert is about the collector; every other rule is about the actor
    const fanIn = hold.rule === 'MANY_SENDERS_ONE_ACCOUNT';
    const isCard = /^CARD_/.test(hold.rule);
    const about = account || (fanIn ? hold.toAccount || hold.accountNumber : hold.accountNumber || hold.toAccount);
    const amount = !isCard && hold.amountMinor ? ` بمبلغ ${egp(hold.amountMinor)}` : '';
    const opening = isCard
      ? `محاولة تغيير الكارت على ${nameFor(about, people)} (${short(about)}) اتحجزت الساعة ${clockOf(hold.at)} يوم ${dayOf(hold.at)}`
      : fanIn
        ? `التحويلات${amount} اللي دخلت على ${nameFor(about, people)} (${short(about)}) اتحجزت الساعة ${clockOf(hold.at)} يوم ${dayOf(hold.at)}`
        : `التحويل${amount} اللي عمله ${nameFor(about, people)} (${short(about)}) اتحجز الساعة ${clockOf(hold.at)} يوم ${dayOf(hold.at)}`;
    const closing = isCard
      ? 'الحساب في مراجعة، والكارت اللي على الحساب ما اتغيرش.'
      : 'الحالة في قائمة المراجعة، والمبلغ لسه ما اتحركش.';
    return {
      status: 'answer',
      label: 'ليه اتحجز',
      text: `${opening} لأن قاعدة «${AR.rule[hold.rule] || hold.rule}» اشتغلت: ${whyReason(hold.rule, hold.reasons)}. ${closing}`,
      accounts: uniq([about, hold.accountNumber]),
      threadAccount: about,
      threadId: `acct:${about}`,
    };
  }
  const threads = snapshot.threads ?? [];
  const thread = account ? threads.find((row) => row.centre === account) : threads[threads.length - 1];
  if (thread) {
    const reason = thread.rule
      ? ` لأن قاعدة «${AR.rule[thread.rule] || thread.rule}» اشتغلت: ${whyReason(thread.rule, thread.reasons ?? [])}`
      : ' بعد ما تحويل عليه اتحجز واتأكد';
    return {
      status: 'answer',
      label: 'ليه الحساب متوقف',
      text: `${/^حساب/.test(nameFor(thread.centre, people)) ? nameFor(thread.centre, people) : `الحساب ${nameFor(thread.centre, people)}`} (${short(thread.centre)}) متوقف للمراجعة${reason}. لحد ما حد يراجعه، التحويلات عليه موقوفة.`,
      accounts: [thread.centre],
      threadAccount: thread.centre,
      threadId: thread.id,
    };
  }
  return {
    status: 'answer',
    label: 'ليه اتحجز',
    text: account
      ? `مفيش حجز ولا إيقاف على ${nameFor(account, people)} (${short(account)}) دلوقتي، فمفيش سبب أشرحه.`
      : 'مفيش أي حجز أو إيقاف دلوقتي، فمفيش سبب أشرحه.',
  };
}

/**
 * Answer a question in Egyptian Arabic from the console's own data.
 * ctx: { snapshot, now, getPeople, getHistory }
 */
export async function askQuestion(question, ctx) {
  const { snapshot, now = Date.now(), getPeople, getHistory } = ctx;
  const whole = normalizeArabic(question);
  if (!whole) return unknown();
  if (!snapshot) return limit('لسه مفيش بيانات وصلت من السيرفر. استنى ثانية وجرب تاني.');

  const people = getPeople ? await getPeople().catch(() => []) : [];
  const parts = String(question)
    .split(/[؟،;]|\s+(?:وكمان|وبعدين|بعدين|كمان)\s+|\s+و(?=(?:كام|كم|مين|ايه|ليه|هل|فيه|عدد|اكتر|اكثر|التحويلات|الحسابات|الفلوس))/u)
    .map((part) => part.trim())
    .filter((part) => normalizeArabic(part).length > 2)
    .slice(0, 3);
  const questions = parts.length ? parts : [question];

  const answers = [];
  let inheritedTime = null;
  for (const part of questions) {
    const parsed = parsePart(part, { people, now, fallbackTime: inheritedTime });
    if (parsed.time.from !== null) inheritedTime = parsed.time;
    const isRecon = parsed.intents.recon > 0;

    // how far back the question reaches decides where the rows come from
    const snapshotFrom = now - (snapshot.hours ?? 6) * 3600e3;
    let rows = snapshot.transfers ?? [];
    let windowNote = '';
    if (parsed.time.from !== null && parsed.time.from < snapshotFrom && getHistory) {
      const history = await getHistory(parsed.time.hours ?? 24).catch(() => []);
      if (history.length) {
        const seen = new Set(rows.map((row) => row.id));
        rows = [...history.filter((row) => !seen.has(row.id)), ...rows];
        if (history.length >= 500) windowNote = ' (أول ٥٠٠ حركة في المدى ده)';
      } else {
        windowNote = ' (مفيش تاريخ أقدم من اللي على الشاشة)';
      }
    }
    const label = `${parsed.time.label ?? `آخر ${snapshot.hours ?? 6} ساعات`}${windowNote}`;

    if (isRecon) {
      answers.push({ kind: 'reconciliation', status: 'answer', label: 'التسوية', text: '' });
      continue;
    }
    if (parsed.intents.why > 0) {
      answers.push(whyAnswer(parsed, snapshot, people));
      continue;
    }
    if (parsed.intents.hold > 0) {
      answers.push(holdsAnswer(rows, snapshot.holds ?? [], label, people));
      continue;
    }
    if (parsed.intents.flag > 0) {
      const threads = snapshot.threads ?? [];
      if (!threads.length) answers.push({ status: 'answer', label: 'الحسابات المتوقفة', text: `${label}: مفيش أي حساب اتوقف أو اتعلم عليه.` });
      else {
        const centres = [...new Map(threads.map((row) => [row.centre, row])).values()];
        answers.push({
          status: 'answer',
          label: 'الحسابات المتوقفة',
          text: `${label}: ${centres.length} حساب اتوقف للمراجعة، منهم ${centres.slice(-3).map((row) => `${nameFor(row.centre, people)} (${short(row.centre)})`).join('، ')}.`,
          accounts: centres.map((row) => row.centre),
          threadId: centres[centres.length - 1]?.id,
          threadAccount: centres[centres.length - 1]?.centre,
        });
      }
      continue;
    }

    const scoped = filterRows(rows, parsed);
    if (parsed.subjectAccount) {
      if (!scoped.length) {
        answers.push({ status: 'answer', label: 'حساب واحد', text: `${nameFor(parsed.subjectAccount, people)} (${short(parsed.subjectAccount)}) ${label}: مفيش أي حركة عليه في المدى ده.` });
      } else {
        answers.push(accountAnswer(scoped, parsed.subjectAccount, label, people));
      }
      continue;
    }
    if (parsed.intents.count > 0 && !parsed.subjectAccount && parsed.intents.transfer === 0 && HIT(parsed.text, ['حساب', 'حسابات'])) {
      answers.push({ status: 'answer', label: 'الحسابات', text: `${label}: على الشاشة ${arCount(snapshot.accounts.length, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')}.` });
      continue;
    }
    if (parsed.intents.top > 0 && parsed.intents.amount > 0 && parsed.intents.sent === 0 && parsed.intents.received === 0 && HIT(parsed.text, ['مبلغ', 'مبالغ'])) {
      const biggest = [...scoped].sort((a, b) => b.amountMinor - a.amountMinor)[0];
      answers.push(biggest ? {
        status: 'answer',
        label: 'أكبر مبلغ',
        text: `${label}: أكبر تحويل ${egp(biggest.amountMinor)}، من ${nameFor(biggest.fromAccount, people)} لـ ${nameFor(biggest.toAccount, people)} الساعة ${clockOf(biggest.at)}.`,
        accounts: [biggest.fromAccount, biggest.toAccount],
        threadAccount: biggest.fromAccount,
      } : { status: 'answer', label: 'أكبر مبلغ', text: `${label}: مفيش تحويلات في المدى ده.` });
      continue;
    }
    if (parsed.intents.top > 0 && parsed.intents.sent > 0 && parsed.intents.received === 0) {
      const bySender = new Map();
      scoped.filter((row) => row.status === 'settled').forEach((row) => {
        const entry = bySender.get(row.fromAccount) || { total: 0, receivers: new Set(), count: 0 };
        entry.total += row.amountMinor;
        entry.receivers.add(row.toAccount);
        entry.count += 1;
        bySender.set(row.fromAccount, entry);
      });
      const ranked = [...bySender.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 3);
      answers.push(ranked.length ? {
        status: 'answer',
        label: 'أكبر باعث',
        text: `${label}: أكبر باعثين ${ranked.map(([account, entry]) => `${nameFor(account, people)} (${short(account)}) بعت ${egp(entry.total)} لـ ${arCount(entry.receivers.size, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')}`).join('، و')}.`,
        accounts: ranked.map(([account]) => account),
        threadAccount: ranked[0][0],
      } : { status: 'answer', label: 'أكبر باعث', text: `${label}: مفيش تحويلات مكتملة.` });
      continue;
    }
    if (parsed.intents.many > 0 || ((parsed.intents.received > 0) && parsed.intents.top > 0)) {
      const byAccount = new Map();
      scoped.filter((row) => row.status === 'settled').forEach((row) => {
        const entry = byAccount.get(row.toAccount) || { total: 0, senders: new Set(), count: 0 };
        entry.total += row.amountMinor;
        entry.senders.add(row.fromAccount);
        entry.count += 1;
        byAccount.set(row.toAccount, entry);
      });
      const ranked = [...byAccount.entries()].sort((a, b) => b[1].total - a[1].total);
      if (!ranked.length) answers.push({ status: 'answer', label: 'استلام', text: `${label}: مفيش تحويلات مكتملة.` });
      else if (parsed.intents.top > 0) {
        const best = ranked.slice(0, 3);
        answers.push({
          status: 'answer',
          label: 'أكبر مستلم',
          text: `${label}: أكبر مستلمين ${best.map(([account, entry]) => `${nameFor(account, people)} (${short(account)}) استلم ${egp(entry.total)} من ${arCount(entry.senders.size, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')}`).join('، و')}.`,
          accounts: best.map(([account]) => account),
          threadAccount: best[0][0],
        });
      } else {
        const many = ranked.filter(([, entry]) => entry.senders.size >= 5).sort((a, b) => b[1].senders.size - a[1].senders.size);
        if (!many.length) {
          const top = [...ranked].sort((a, b) => b[1].senders.size - a[1].senders.size)[0];
          answers.push({ status: 'answer', label: 'استلام من حسابات كتير', text: `${label}: مفيش حساب استلم من ٥ حسابات مختلفة أو أكتر. الأعلى ${nameFor(top[0], people)} (${short(top[0])}) استلم من ${arCount(top[1].senders.size, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')}.` });
        } else {
          const [account, entry] = many[0];
          answers.push({
            status: 'answer',
            label: 'استلام من حسابات كتير',
            text: `${label}: ${nameFor(account, people)} (${short(account)}) استلم من ${arCount(entry.senders.size, 'حساب واحد', 'حسابين', 'حسابات', 'حساب')} مختلفة في ${arCount(entry.count, 'تحويل واحد', 'تحويلين', 'تحويلات', 'تحويل')} بإجمالي ${egp(entry.total)}. ده شكل الحساب اللي بيجمّع فلوس.`,
            accounts: [account],
            threadAccount: account,
          });
        }
      }
      continue;
    }
    if (parsed.intents.failed > 0) {
      const failed = scoped.filter((row) => row.status === 'failed');
      answers.push({ status: 'answer', label: 'تحويلات فشلت', text: failed.length ? `${label}: ${failed.length} تحويل فشل، بإجمالي ${egp(failed.reduce((sum, row) => sum + row.amountMinor, 0))}.` : `${label}: مفيش أي تحويل فشل.` });
      continue;
    }
    if (parsed.intents.transfer > 0 || parsed.intents.amount > 0 || parsed.intents.count > 0 || parsed.time.from !== null) {
      answers.push({ status: 'answer', label: 'إجمالي الحركة', text: summarise(scoped, label, parsed, people), accounts: [] });
      continue;
    }
    const detected = describeDetected(parsed);
    answers.push(unknown(null, detected || null));
  }

  const first = answers[0];
  if (answers.length === 1) return first;
  return {
    ...first,
    label: first.label,
    text: answers.map((item) => item.text).filter(Boolean).join('\n'),
    accounts: uniq(answers.flatMap((item) => item.accounts ?? [])),
    threadAccount: first.threadAccount,
    threadId: first.threadId,
    kind: answers.some((item) => item.kind === 'reconciliation') ? 'reconciliation' : undefined,
  };
}

/** The reconciliation answer, once the report has been fetched. */
export function reconciliationAnswer(report) {
  if (!report) return { status: 'limit', label: 'التسوية', text: 'مش قادر أجيب تقرير التسوية دلوقتي.' };
  const credits = report.system?.creditsMinor ?? 0;
  const debits = report.system?.debitsMinor ?? 0;
  const created = report.system?.moneyCreatedMinor ?? 0;
  if (report.balances) {
    return { status: 'answer', label: 'التسوية', text: `تسوية يوم ${report.day}: مطابقة. الحركة الداخلة ${egp(credits)}، والخارجة ${egp(debits)}، ومفيش فلوس اتخلقت أو ضاعت.`, accounts: [] };
  }
  return { status: 'answer', label: 'التسوية', text: `تسوية يوم ${report.day}: فيها فرق. الداخل ${egp(credits)}، والخارج ${egp(debits)}، وصافي الفرق ${egp(created)}. التفاصيل في صفحة التسوية.`, accounts: [] };
}
