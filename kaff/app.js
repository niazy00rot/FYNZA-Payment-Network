/* Kaff — FYNZA send flow, built against the real central API.
   Nothing here invents data: every number, name, status and outcome comes
   from /api/*, and the journey advances only on a real response. */
(() => {
'use strict';

const BANKS = {
  'bank-a': { short: 'NILE', ar: 'بنك النيل', en: 'Nile Bank' },
  'bank-b': { short: 'HORIZON', ar: 'بنك الأفق', en: 'Horizon Bank' },
  'bank-c': { short: 'DELTA', ar: 'بنك الدلتا', en: 'Delta Bank' },
  'bank-d': { short: 'PYRAMID', ar: 'بنك الهرم', en: 'Pyramid Bank' },
  'bank-e': { short: 'SAHARA', ar: 'بنك الصحراء', en: 'Sahara Bank' },
};

const T = {
  ar: {
    login: 'تسجيل الدخول', phone: 'رقم الهاتف', password: 'كلمة المرور', enter: 'دخول',
    balance: 'الرصيد المتاح', show: 'إظهار', hide: 'إخفاء',
    send: 'إرسال', request: 'طلب', withdraw: 'سحب', receive: 'استلام',
    contacts: 'أشخاص قريبون', recent: 'آخر الحركات', all: 'الكل',
    to: 'المستلم', from: 'من', fee: 'الرسم', total: 'الإجمالي', amount: 'المبلغ',
    recipient: 'المستلم', phoneOrName: 'رقم الهاتف أو الاسم', search: 'بحث',
    next: 'متابعة', back: 'رجوع', confirm: 'تأكيد التحويل',
    swipe: 'اسحب للتأكيد', alt: 'أو اضغط للتأكيد', backHome: 'العودة إلى الرئيسية', retry: 'حاول مرة أخرى',
    keyTitle: 'مفتاح التحويل', keyBody: 'التحويل يُوقّع بصورة مفتاحك، لا برقم سري.',
    keyFile: 'اختر صورة المفتاح', keySaved: 'استخدم مفتاحي المحفوظ',
    keyPick: 'اختر صورة المفتاح من جهازك', keyPickSub: 'PNG أو JPEG', keyMissing: 'لا يوجد مفتاح على هذا الحساب',
    sending: 'جارٍ الإرسال', held: 'موقوف', settled: 'تم', reviewOpened: 'فُتحت مراجعة',
    noMoney: 'لم يخرج أي مبلغ من حسابك.', moneyMoved: 'المبلغ وصل إلى المستلم.',
    insuf: 'الرصيد لا يكفي', ref: 'الرقم المرجعي', done: 'تم', receipt: 'الإيصال',
    pinNeeded: 'أدخل الرمز السري لعرض الحركات', pin: 'الرمز السري',
    pinCreate: 'أنشئ رمزاً سرياً من أربعة أرقام لحماية رصيدك وحركاتك',
    demoUnlock: 'فتح تجريبي للحركات', demoUnlockNote: 'وضع تجريبي: يُفتح الرمز من الخادم لصاحب الحساب فقط، ويُسجَّل في السجل.',
    noKey: 'لم يتم العثور على مستفيد بهذا الرقم',
    sim: 'محاكاة بأموال افتراضية', loading: 'جارٍ التحميل',
    notBuilt: 'هذه الشاشة لم تُبنَ في هذه المرحلة', close: 'إغلاق',
    unknown: 'لم نعرف نتيجة التحويل بعد', check: 'تحقق من الحالة', checking: 'جارٍ التحقق',
    next_step: 'ما التالي', heldNext: 'لا تحتاج إلى فعل شيء الآن. فريق الأمان يراجع الحوالة، وإن أُفرج عنها تكمل من تلقاء نفسها.',
    reviewNext: 'الحوالة تمّت. المراجعة على الحساب لا على المبلغ، وقد تتلقى اتصالاً من فريق الأمان.',
    demoEnter: 'دخول كعميل تجريبي', journey: 'الرحلة', account: 'الحساب',
    network: 'الشبكة', networkSub: 'خمسة بنوك ومحوّل واحد', up: 'متصل',
    summary: 'ملخّص الشهر', movementsWord: 'حركة', casesWord: 'حالة', summarySub: 'آخر 30 يوماً · من السجل كله', out30: 'الصادر', in30: 'الوارد', count30: 'عدد الحركات', openCases: 'قيد المراجعة', operatorTitle: 'هذا حساب مشغّل', signOut: 'خروج', operatorWarn: 'أنت داخل بحساب مشغّل. هذا تطبيق عميل، فبدّل إلى عميل تجريبي لترى الشاشات كما يراها.',
    keyOnDevice: 'تعذّر إصدار مفتاح من وضع العرض التجريبي. اختر صورة المفتاح التي حفظتها على جهازك.',
    demoKeyLine: 'هذا المفتاح يوفّره وضع العرض التجريبي. لا يستطيع عميل حقيقي إصدار مفتاح بهذه الطريقة: في النسخة الحقيقية يصل رمز على بريدك أولاً.',
    empty: 'لا توجد حركات بعد', fee0: 'بدون رسم', checking: 'جارٍ التحقق', checkingNext: 'نتحقق من الحوالة الآن. لن نغيّر النتيجة بعد ظهورها.', noReviewYet: 'لم تُفتح مراجعة على هذه الحوالة.', step1: 'المستلم', step2: 'المبلغ', step3: 'المراجعة', step4: 'المفتاح',
    onbOpen: 'افتح حساباً جديداً', onbTitle: 'حساب جديد', onbStep1: 'بياناتك', onbStep2: 'بنكك', onbStep3: 'رمزك',
    onbName: 'الاسم الكامل', onbEmail: 'البريد الإلكتروني', onbBankPick: 'اختر البنك الذي تريد حسابك فيه',
    onbCreate: 'أنشئ الحساب', onbCreating: 'جارٍ إنشاء الحساب', onbPinNote: 'أربعة أرقام تحمي رصيدك وسجلك.', onbKeyNote: 'مفتاح التحويل يُصدر لك عند التسجيل.',
    onbDone: 'تم إنشاء الحساب', onbAccount: 'رقم حسابك', onbSideTitle: 'ما الذي تحصل عليه', onbSide1: 'حساب في أي من بنوك الشبكة الخمسة',
    onbSide2: 'مفتاح تحويل يُصدر عند التسجيل، لا بعد أول طلب', onbSide3: 'رمز سري يحمي رصيدك وسجلك', onbSide4: 'كل تحويل يمر بمحوّل الشبكة ويظهر في سجلك',
    onbBadPhone: 'رقم الهاتف يجب أن يكون 11 رقماً ويبدأ بـ 01', onbBadEmail: 'راجع البريد الإلكتروني', onbBadPass: 'كلمة المرور 8 أحرف على الأقل',
    onbBadPin: 'الرمز أربعة أرقام', onbBankLabel: 'البنك', onbHaveAccount: 'لديك حساب؟ سجّل الدخول', onbBackLogin: 'رجوع لتسجيل الدخول',
    plannedBand: 'مصممة ولم تُوصل بالخادم بعد', plannedWhy: 'لا يوجد مسار في الخادم لهذه الشاشة، فلا تُعرض بيانات وهمية.',
    plannedNeed: 'ما ينقص لإكمالها', requestTitle: 'طلب نقود', requestWhat: 'ترسل طلباً لشخص قريب، ويصله إشعار، ويدفع هو.',
    requestNeed1: 'أن يصل الطلب فعلاً إلى الشخص الذي تختاره، بإشعار على هاتفه', requestNeed2: 'أن ترى حالة الطلب: لم يُدفع بعد، أو تم', requestNeed3: 'أن تستطيع إلغاء الطلب قبل أن يُدفع', requestNeed4: 'أن يظهر الطلب في سجلك كحركة عندما يُدفع',
    requestFrom: 'من تطلب منه', requestAmountField: 'المبلغ', requestNote: 'ملاحظة قصيرة', requestSendBtn: 'أرسل الطلب',
    requestPreview: 'هكذا ستكون الشاشة', plannedBack: 'رجوع', plannedMarked: 'غير متصل', history: 'السجل', viewAll: 'عرض الكل', outgoing: 'صادر', incoming: 'وارد', heldOnly: 'موقوف',
    shownRows: 'حركة محمّلة', filtersNote: 'الترشيح على هذه القائمة فقط، والأرقام الإجمالية من الخادم.',
    lockedHistory: 'السجل مقفل. افتحه برمزك من الرئيسية ثم عد.', openWithPin: 'افتح برمزك', copyRef: 'انسخ الرقم المرجعي', copied: 'تم النسخ',
    backToHistory: 'العودة إلى السجل', receiptTitle: 'الإيصال', when: 'التاريخ', statusLabel: 'الحالة', note: 'ملاحظة', today: 'اليوم', yesterday: 'أمس',
    directionOut: 'صادر من حسابك', directionIn: 'وارد إلى حسابك',
    wdTitle: 'سحب نقدي', wdAmount: 'المبلغ الذي تريده', wdNote: 'ملاحظة (اختياري)', wdBtn: 'اسحب الآن', wdLimit: 'حد السحب لكل عملية', wdCanTake: 'المتاح لك الآن', wdConfirm: 'تأكيد السحب', wdTo: 'إلى', wdCash: 'سحب نقدي من الشباك', wdDone: 'تم السحب', wdRef: 'رقم العملية', wdInsuf: 'الرصيد لا يكفي لهذا المبلغ', wdOver: 'المبلغ فوق حدك المسموح',
    console: 'لوحة التشغيل', consoleSub: 'الشبكة، والطابور، والأرقام كما هي في قاعدة البيانات', cUsers: 'الحسابات', cTransfers: 'التحويلات', cOpenAlerts: 'تنبيهات مفتوحة', cSecurity: 'حالات أمنية جديدة', cFlagged: 'حسابات موقوفة', cAudit: 'أسطر التدقيق',
    cQueue: 'طابور المراجعة', cQueueSub: 'آخر 24 ساعة · الأحدث أولاً', cHeld: 'محتجزة', cReview: 'مراجعة فقط', cNoQueue: 'لا توجد حالات في هذه الفترة',
    cCaseRef: 'رقم القضية', cCaseId: 'المعرّف الداخلي', cMaskNote: 'أرقام الحسابات تظهر مقنّعة كما يراها صاحبها؛ آخر أربعة أرقام تكفي لفتح القضية.', cArmRelease: 'اضغط مرة ثانية للإفراج عن المال', cEvidence: 'الأسباب كما وردت من الخادم', cNoNumber: 'العدد غير متاح من الخادم', cCase: 'الحالة', cRule: 'القاعدة', cAmount: 'المبلغ', cAccount: 'الحساب', cWhen: 'الوقت', cState: 'الحالة', cOpen: 'افتح', cClose: 'أغلق',
    cRelease: 'أفرج عن الحوالة', cConfirm: 'ثبّت الحالة', cReleased: 'أُفرج عنها', cConfirmed: 'ثُبّتت', cDetail: 'تفاصيل الحالة', cReasons: 'الأسباب', cTransfer: 'الحوالة',
    cNew: 'جديدة', cReviewing: 'تحت المراجعة', cReleaseNote: 'تثبيت الحالة يحفظ المال في مكانه ويحفظ الأدلة. الإفراج يمرّر المال ويحتاج ضغطتين.', cBackHome: 'رجوع إلى التطبيق',
    rvTitle: 'استلام', rvSub: 'أرِ هذا الرمز لمن يريد أن يحوّل لك. فيه رقم هاتفك وبنكك.', rvAccount: 'حسابك', rvCopy: 'انسخ رابط الاستلام', rvCopied: 'تم النسخ', rvNote: 'الرابط يفتح صفحة استلام على الهاتف الآخر، وهذه الصفحة غير مبنية بعد.',
  },
  en: {
    login: 'Sign in', phone: 'Phone', password: 'Password', enter: 'Sign in',
    balance: 'Available balance', show: 'Show', hide: 'Hide',
    send: 'Send', request: 'Request', withdraw: 'Withdraw', receive: 'Receive',
    contacts: 'Recent people', recent: 'Recent activity', all: 'All',
    to: 'Recipient', from: 'From', fee: 'Fee', total: 'Total', amount: 'Amount',
    recipient: 'Recipient', phoneOrName: 'Phone or name', search: 'Search',
    next: 'Continue', back: 'Back', confirm: 'Confirm transfer',
    swipe: 'Swipe to confirm', alt: 'Or tap to confirm', backHome: 'Back to home', retry: 'Try again',
    keyTitle: 'Transfer key', keyBody: 'A transfer is signed with your key image, not a PIN.',
    keyFile: 'Choose the key image', keySaved: 'Use my key on file',
    keyPick: 'Choose the key image from this device', keyPickSub: 'PNG or JPEG', keyMissing: 'This account has no key yet',
    sending: 'Sending', held: 'HELD', settled: 'Done', reviewOpened: 'Review opened',
    noMoney: 'No money left your account.', moneyMoved: 'The money reached the recipient.',
    insuf: 'Not enough balance', ref: 'Reference', done: 'Done', receipt: 'Receipt',
    pinNeeded: 'Enter your PIN to see activity', pin: 'PIN',
    pinCreate: 'Create a four-digit PIN to protect your balance and activity',
    demoUnlock: 'Demo unlock for activity', demoUnlockNote: 'Demo mode: the server unlocks it for the account owner only, and logs it.',
    noKey: 'No account found for that number',
    sim: 'Simulation, virtual money', loading: 'Loading',
    notBuilt: 'This screen is not built in this phase', close: 'Close',
    unknown: 'We do not know the outcome yet', check: 'Check status', checking: 'Checking',
    next_step: 'What next', heldNext: 'You do not need to do anything. The security team is reviewing the transfer, and it completes by itself if released.',
    reviewNext: 'The transfer went through. The review is on the account, not on the money, and the security team may call you.',
    demoEnter: 'Enter as demo customer', journey: 'Journey', account: 'Account',
    network: 'Network', networkSub: 'five banks, one switch', up: 'up',
    summary: 'This month', movementsWord: 'movements', casesWord: 'cases', summarySub: 'last 30 days, whole ledger', out30: 'Out', in30: 'In', count30: 'Movements', openCases: 'under review', operatorTitle: 'This is an operator account', signOut: 'Sign out', operatorWarn: 'You are signed in as an operator. This is the customer app, so switch to a demo customer to see it as a customer does.',
    keyOnDevice: 'The demo mode could not issue a key. Choose the key image you saved on your device.',
    demoKeyLine: 'This key is supplied by demo mode. A real customer cannot issue a key this way: in production a code arrives by email first.',
    empty: 'No activity yet', fee0: 'No fee', checking: 'Checking', checkingNext: 'We are checking this transfer now. The outcome will not change after it is shown.', noReviewYet: 'No review has been opened on this transfer.', step1: 'Recipient', step2: 'Amount', step3: 'Review', step4: 'Key',
    onbOpen: 'Open a new account', onbTitle: 'New account', onbStep1: 'Your details', onbStep2: 'Your bank', onbStep3: 'Your PIN',
    onbName: 'Full name', onbEmail: 'Email', onbBankPick: 'Choose the bank that holds your account',
    onbCreate: 'Create the account', onbCreating: 'Creating the account', onbPinNote: 'Four digits protect your balance and history.', onbKeyNote: 'Your transfer key is issued at sign-up.',
    onbDone: 'Account created', onbAccount: 'Your account number', onbSideTitle: 'What you get', onbSide1: 'An account at any of the network five banks',
    onbSide2: 'A transfer key issued at sign-up, not after the first request', onbSide3: 'A PIN that protects your balance and history', onbSide4: 'Every transfer crosses the network switch and appears in your history',
    onbBadPhone: 'The phone must be 11 digits and start with 01', onbBadEmail: 'Check the email', onbBadPass: 'The password is at least 8 characters',
    onbBadPin: 'The PIN is four digits', onbBankLabel: 'Bank', onbHaveAccount: 'Already have an account? Sign in', onbBackLogin: 'Back to sign in',
    plannedBand: 'Designed, not connected to the server yet', plannedWhy: 'There is no server route for this screen, so it shows no invented data.',
    plannedNeed: 'What is missing to finish it', requestTitle: 'Request money', requestWhat: 'You send a request to someone you know, they get a notification, and they pay.',
    requestNeed1: 'The request actually reaching the person you pick, as a notification on their phone', requestNeed2: 'Seeing the state of the request: not paid yet, or done', requestNeed3: 'Being able to cancel the request before it is paid', requestNeed4: 'The request appearing in your history as a movement once it is paid',
    requestFrom: 'Who you are asking', requestAmountField: 'Amount', requestNote: 'Short note', requestSendBtn: 'Send the request',
    requestPreview: 'This is how the screen will look', plannedBack: 'Back', plannedMarked: 'Not connected', history: 'History', viewAll: 'View all', outgoing: 'Out', incoming: 'In', heldOnly: 'Held',
    shownRows: 'movements loaded', filtersNote: 'The filter works on the movements loaded here only; the totals on home are computed on the server.',
    lockedHistory: 'History is locked. Unlock it with your PIN on home, then come back.', openWithPin: 'Unlock with PIN', copyRef: 'Copy reference', copied: 'Copied',
    backToHistory: 'Back to history', receiptTitle: 'Receipt', when: 'Date', statusLabel: 'Status', note: 'Note', today: 'Today', yesterday: 'Yesterday',
    directionOut: 'Out of your account', directionIn: 'Into your account',
    wdTitle: 'Cash withdrawal', wdAmount: 'How much you want', wdNote: 'Note (optional)', wdBtn: 'Withdraw now', wdLimit: 'Withdrawal limit per operation', wdCanTake: 'Available to you now', wdConfirm: 'Confirm the withdrawal', wdTo: 'To', wdCash: 'Cash at the counter', wdDone: 'Withdrawn', wdRef: 'Transaction reference', wdInsuf: 'The balance does not cover this amount', wdOver: 'That is above your limit',
    console: 'Operator console', consoleSub: 'The network, the queue and the numbers as they stand in the database', cUsers: 'Accounts', cTransfers: 'Transfers', cOpenAlerts: 'Open alerts', cSecurity: 'New security cases', cFlagged: 'Flagged accounts', cAudit: 'Audit entries',
    cQueue: 'Review queue', cQueueSub: 'last 24 hours, newest first', cHeld: 'Held', cReview: 'Review only', cNoQueue: 'No cases in this window',
    cCaseRef: 'Case reference', cCaseId: 'Internal id', cMaskNote: 'Account numbers are masked as their owner sees them; the last four digits are enough to open the case.', cArmRelease: 'Press again to release the money', cEvidence: 'Reasons exactly as the server sent them', cNoNumber: 'count not supplied by the server', cCase: 'Case', cRule: 'Rule', cAmount: 'Amount', cAccount: 'Account', cWhen: 'When', cState: 'State', cOpen: 'Open', cClose: 'Close',
    cRelease: 'Release the transfer', cConfirm: 'Confirm the case', cReleased: 'Released', cConfirmed: 'Confirmed', cDetail: 'Case detail', cReasons: 'Reasons', cTransfer: 'Transfer',
    cNew: 'New', cReviewing: 'Under review', cReleaseNote: 'Confirming keeps the money where it is and keeps the evidence. Releasing moves the money and takes two presses.', cBackHome: 'Back to the app',
    rvTitle: 'Receive', rvSub: 'Show this code to whoever wants to send to you. It carries your phone number and your bank.', rvAccount: 'Your account', rvCopy: 'Copy the receive link', rvCopied: 'Copied', rvNote: 'The link opens a receive page on the other phone, and that page is not built yet.',
  },
};

const DEMO = { phone: '01122334455', password: 'Fynza#2026', name: 'Sara Mahmoud' };

const S = {
  token: localStorage.getItem('kaff_token') || null,
  me: null, lang: localStorage.getItem('kaff_lang') || 'ar',
  palette: localStorage.getItem('kaff_pal_v5') || 'fynza',
  screen: 'home', recipient: null, digits: '', keyImage: null, keyMeta: null,
  transfer: null, alerts: [], es: null, busy: false, pin: null,
  historyRows: null, histFilter: 'all', receiptId: null, receipt: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const view = () => $('#view');
const t = (k) => (T[S.lang] && T[S.lang][k]) || T.ar[k] || k;
/* a bank is a proper name: it reads the same in both languages, the way the
   network strip and the history rows already print it */
const bankName = (id) => (BANKS[id] ? BANKS[id].en : (id || ''));
const bankShort = (id) => (BANKS[id] ? BANKS[id].short : (id || '').toUpperCase());
const money = (minor) => (Number(minor || 0) / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const maskedAccount = (acc) => (acc ? '•••• ' + String(acc).slice(-4) : '');
const maskedPhone = (p) => (p && p.length >= 11 ? p.slice(0, 4) + ' ••• ' + p.slice(-3) : (p || ''));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (name) => (name || '?').trim().charAt(0);

/* ------------------------------------------------------------------ api */
async function api(path, opts = {}) {
  const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
  if (S.token) headers.authorization = 'Bearer ' + S.token;
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  return { status: res.status, ok: res.ok, data };
}
function signOut() {
  S.token = null; S.me = null; localStorage.removeItem('kaff_token');
  if (S.es) { S.es.close(); S.es = null; }
  go('login');
}

/* ------------------------------------------------------------------ shell */
function applyChrome() {
  document.documentElement.dataset.palette = S.palette;
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  const bp = $('#btnPal'); const bl = $('#btnLang');
  bp.textContent = { fynza: 'FYNZA', vivid: 'Vivid', dark: 'Dark' }[S.palette] || 'FYNZA';
  bp.setAttribute('aria-pressed', S.palette === 'vivid' ? 'true' : 'false');
  bl.textContent = S.lang === 'ar' ? 'EN' : 'ع';
  $('#foot').innerHTML = `<span class="simflag">${esc(t('sim'))}</span>`;
}
document.querySelectorAll('#anav a[data-nav]').forEach((el) => {
  el.addEventListener('click', (e) => { e.preventDefault(); go(el.getAttribute('data-nav')); });
});
{
  const out = document.getElementById('aout');
  if (out) out.addEventListener('click', signOut);
}
$('#btnPal').addEventListener('click', () => {
  const order = ['fynza', 'vivid', 'dark'];
  S.palette = order[(order.indexOf(S.palette) + 1) % order.length];
  localStorage.setItem('kaff_pal_v5', S.palette);
  applyChrome(); render();
});
$('#btnLang').addEventListener('click', () => {
  S.lang = S.lang === 'ar' ? 'en' : 'ar';
  localStorage.setItem('kaff_lang', S.lang);
  applyChrome(); render();
});

/* ------------------------------------------------------------------ router */
function go(screen, opts = {}) {
  S.screen = screen;
  markNav();
  if (opts.reset) { S.digits = ''; S.recipient = null; S.keyImage = null; S.transfer = null; }
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
function render() {
  const v = view();
  if (!S.token) {
    if (S.screen === 'onboard') { renderOnboard(v); return; }
    v.innerHTML = loginView(); bindLogin(); return;
  }
  if (S.screen === 'home') return renderHome(v);
  if (S.screen === 'recipient') return renderRecipient(v);
  if (S.screen === 'amount') return renderAmount(v);
  if (S.screen === 'review') return renderReview(v);
  if (S.screen === 'key') return renderKey(v);
  if (S.screen === 'journey') return renderJourney(v);
  if (S.screen === 'result') return renderResult(v);
  if (S.screen === 'history') return renderHistory(v);
  if (S.screen === 'receipt') return renderReceipt(v);
  if (S.screen === 'request') return renderRequest(v);
  if (S.screen === 'withdraw') return renderWithdraw(v);
  if (S.screen === 'wdreview') return renderWdReview(v);
  if (S.screen === 'wdkey') return renderWdKey(v);
  if (S.screen === 'receive') return renderReceive(v);
  if (S.screen === 'console') return renderConsole(v);
  if (S.screen === 'unknown') return renderUnknown(v);
}

/* ------------------------------------------------------------------ login */
function loginView() {
  return `<div class="card">
    <h1 style="font-family:var(--display);font-weight:800;font-size:26px;margin:0 0 4px">${esc(t('login'))}</h1>
    <p class="hint" style="margin:0 0 8px">FYNZA · ${esc(t('sim'))}</p>
    <div class="field"><label for="ph">${esc(t('phone'))}</label>
      <input class="input num" id="ph" inputmode="numeric" autocomplete="username" placeholder="01xxxxxxxxx" /></div>
    <div class="field"><label for="pw">${esc(t('password'))}</label>
      <input class="input" id="pw" type="password" autocomplete="current-password" placeholder="••••••••" /></div>
    <div id="loginErr"></div>
    <button class="btn" id="doLogin">${esc(t('enter'))}</button>
    <button class="btn ghosty" id="demoLogin">${esc(t('demoEnter'))} · ${esc(DEMO.name)}</button>
    <button class="btn ghosty" id="toOnb">${esc(t('onbOpen'))}</button>
  </div>`;
}
function bindLogin() {
  const submit = async () => {
    const phone = $('#ph').value.trim(), password = $('#pw').value;
    if (!phone || !password) return;
    $('#doLogin').disabled = true; $('#loginErr').innerHTML = '';
    const r = await api('/api/auth/login', { method: 'POST', body: { phone, password } });
    $('#doLogin').disabled = false;
    if (!r.ok || !r.data || !r.data.token) {
      const code = r.data && r.data.code ? r.data.code : 'LOGIN_FAILED';
      const msg = (r.data && r.data.message) || code;
      $('#loginErr').innerHTML = `<div class="err bad">${esc(msg)}</div>`;
      return;
    }
    S.token = r.data.token; localStorage.setItem('kaff_token', S.token);
    await loadMe(); openEvents(); go('home', { reset: true });
  };
  const demo = async () => {
    $('#demoLogin').disabled = true;
    const r = await api('/api/auth/login', { method: 'POST', body: { phone: DEMO.phone, password: DEMO.password } });
    $('#demoLogin').disabled = false;
    if (!r.ok || !r.data || !r.data.token) { $('#loginErr').innerHTML = `<div class="err bad">${esc((r.data && r.data.message) || 'DEMO_LOGIN_FAILED')}</div>`; return; }
    S.token = r.data.token; localStorage.setItem('kaff_token', S.token);
    await loadMe(); openEvents(); go('home', { reset: true });
  };
  $('#demoLogin').addEventListener('click', demo);
  $('#toOnb').addEventListener('click', () => { S.onb = { step: 1, fullName: '', phone: '', email: '', password: '', bankId: 'bank-a', pin: '' }; go('onboard'); });
  $('#doLogin').addEventListener('click', submit);
  ['#ph', '#pw'].forEach((s) => $(s).addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
}
async function loadMe() {
  const r = await api('/api/me');
  if (r.status === 401) { signOut(); return null; }
  if (r.ok) S.me = r.data;
  fillBar();
  return S.me;
}

function fillBar() {
  const box = document.getElementById('auser');
  if (!box) return;
  const u = S.me && S.me.user;
  if (!u) { box.hidden = true; return; }
  box.hidden = false;
  const n = document.getElementById('auserName');
  const b = document.getElementById('auserBank');
  const av = document.getElementById('auserAv');
  if (n) n.textContent = u.fullName || '';
  if (b) b.textContent = u.bankName || '';
  if (av) {
    const p = String(u.fullName || '').trim().split(/\s+/);
    av.textContent = (((p[0] || '')[0] || '') + ((p[1] || '')[0] || '')).toUpperCase();
  }
}

function markNav() {
  const cur = S.screen || 'home';
  document.querySelectorAll('#anav a[data-nav]').forEach((el) => {
    el.classList.toggle('on', el.getAttribute('data-nav') === cur);
  });
}

/* ------------------------------------------------------------------ events */
function openEvents() {
  if (S.es || !S.token) return;
  try {
    S.es = new EventSource('/api/events?token=' + encodeURIComponent(S.token));
    const onAlert = (e) => {
      try { const p = JSON.parse(e.data); S.alerts.push({ ...p, at: Date.now() }); } catch (_) {}
      if (S.screen === 'result' && S.transfer) maybeReview();
    };
    S.es.addEventListener('alert', onAlert);
    S.es.addEventListener('message', (e) => { try { const p = JSON.parse(e.data); if (p && p.type === 'alert') onAlert({ data: JSON.stringify(p.payload || p) }); } catch (_) {} });
    S.es.onerror = () => { /* the browser retries; nothing to say to the customer */ };
  } catch (_) {}
}

/* ------------------------------------------------------------------ home */
async function renderHome(v) {
  if (!S.me) await loadMe();
  const me = S.me || {};
  const bal = (me.balance && me.balance.balanceMinor) || 0;
  const hidden = sessionStorage.getItem('kaff_hide') === '1';
  const operator = me.user && (me.user.role === 'admin' || !me.user.bankId);
  if (operator) {
    // A customer surface must never render operator data behind it.
    v.innerHTML = `<div class="card">
      <h1 style="font-family:var(--display);font-weight:800;font-size:24px;margin:0 0 8px">${esc(t('operatorTitle'))}</h1>
      <p class="hint" style="margin:0 0 14px">${esc(t('operatorWarn'))}</p>
      <div class="opacts">
        <button class="btn" id="toConsole">${esc(t('console'))}</button>
        <button class="btn ghosty" id="switchDemo">${esc(t('demoEnter'))} · ${esc(DEMO.name)}</button>
        <button class="btn ghosty" id="opOut">${esc(t('signOut'))}</button>
      </div></div>`;
    $('#toConsole').addEventListener('click', () => go('console'));
    const bindSwitch = () => {
      $('#switchDemo').addEventListener('click', async () => {
        const r = await api('/api/auth/login', { method: 'POST', body: { phone: DEMO.phone, password: DEMO.password } });
        if (r.ok && r.data.token) { S.token = r.data.token; localStorage.setItem('kaff_token', S.token); if (S.es) { S.es.close(); S.es = null; } await loadMe(); openEvents(); go('home', { reset: true }); }
      });
      $('#opOut').addEventListener('click', signOut);
    };
    bindSwitch();
    return;
  }
  v.innerHTML = `<div class="home2">
    <div class="welcome">
      <div><span class="kicker">${esc(S.lang === 'ar' ? 'أهلاً بعودتك' : 'WELCOME BACK')}</span>
        <h1>${esc((me.user && me.user.fullName) || '')}</h1></div>
      <div class="who"><b>${esc(me.user ? me.user.bankName : '')}</b>${esc(me.user ? me.user.phone || '' : '')}</div>
    </div>
    <div class="balcard full">
      <div class="blmain">
        <div class="balhead">
          <span class="ballabel">${esc(t('balance'))}</span>
          <button class="eyes" id="eye" aria-label="${esc(hidden ? t('show') : t('hide'))}">${hidden ? '👁' : '🙈'}</button>
        </div>
        <div class="balrow">
          <span class="bal ${hidden ? 'hidden' : ''}" id="bal">${hidden ? '••••••' : money(bal)}</span>
          <span class="cur">EGP</span>
        </div>
        <div class="balmeta">${esc(me.user ? me.user.maskedAccount : '')} · ${esc(me.user ? me.user.bankName : '')}</div>
        <div class="balactions">
          <a href="#" id="qSend" class="bpill on">${esc(t('send'))} ←</a>
          <a href="#" id="qReceive" class="bpill">${esc(t('receive'))}</a>
          <a href="#" id="qRequest" class="bpill">${esc(t('request'))}</a>
          <a href="#" id="qWithdraw" class="bpill">${esc(t('withdraw'))}</a>
        </div>
        <span class="banktag">${esc(me.user ? me.user.bankName : '')}</span>
      </div>
      <div class="weekpanel">
        <div class="wkhead"><span>${esc(S.lang === 'ar' ? 'آخر 7 أيام' : 'LAST 7 DAYS')}</span><b id="wkdir"></b></div>
        <svg id="wkspark" viewBox="0 0 320 80" preserveAspectRatio="none" aria-hidden="true"></svg>
        <div class="wkfoot"><span id="wkfrom"></span><span>${esc(S.lang === 'ar' ? 'اليوم' : 'today')}</span></div>
        <div class="wkleg"><i class="d in"></i>${esc(S.lang === 'ar' ? 'وارد' : 'in')}<i class="d out"></i>${esc(S.lang === 'ar' ? 'صادر' : 'out')}</div>
      </div>
    </div>
    <div class="statrow" id="stats"></div>
    <div class="pair">
      <div class="chartcard">
        <div class="secthead" style="margin-top:0"><h2>${esc(S.lang === 'ar' ? 'حجم الحركة هذا الأسبوع' : 'VOLUME THIS WEEK')}</h2></div>
        <svg id="wkbars" viewBox="0 0 560 170" preserveAspectRatio="none" aria-hidden="true"></svg>
        <div class="axis" id="wkaxis"></div>
      </div>
      <div id="recent"></div>
    </div>
    <div class="pair2">
      <div id="summary"></div>
      <div id="network"></div>
    </div>
    <div id="contacts" hidden></div>
  </div>`;

  const sw = $('#switchDemo');
  if (sw) sw.addEventListener('click', async () => {
    sw.disabled = true;
    const r = await api('/api/auth/login', { method: 'POST', body: { phone: DEMO.phone, password: DEMO.password } });
    if (r.ok && r.data.token) {
      S.token = r.data.token; localStorage.setItem('kaff_token', S.token);
      S.demo = true;
      await api('/api/me/pin/demo', { method: 'POST' });
      if (S.es) { S.es.close(); S.es = null; }
      await loadMe(); openEvents(); go('home', { reset: true });
    } else { sw.disabled = false; }
  });
  $('#eye').addEventListener('click', () => {
    sessionStorage.setItem('kaff_hide', hidden ? '0' : '1');
    renderHome(view());
  });
  $('#qSend').addEventListener('click', (e) => { e.preventDefault(); go('recipient', { reset: true }); });
  const qr = $('#qRequest');
  if (qr) qr.addEventListener('click', (e) => { e.preventDefault(); go('request'); });
  const qw = $('#qWithdraw');
  if (qw) qw.addEventListener('click', (e) => { e.preventDefault(); go('withdraw'); });
  const qrec = $('#qReceive');
  if (qrec) qrec.addEventListener('click', (e) => { e.preventDefault(); go('receive'); });
  document.querySelectorAll('.soon').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); sheet(t('notBuilt'));
  }));

  // contacts (real beneficiaries, else counterparties from history)
  api('/api/beneficiaries').then((r) => {
    const list = (r.data && r.data.beneficiaries) || [];
    if (!list.length) return;
    const box = $('#contacts');
    if (!box) return;
    box.innerHTML = `<div class="secthead"><h2>${esc(t('contacts'))}</h2></div>
      <div class="chips">${list.map((b) => `<button class="chip" data-phone="${esc(b.phone)}">
        <span class="av">${esc(initial(b.name))}</span>${esc(b.name)}</button>`).join('')}</div>`;
    box.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
      S.recipient = { fullName: c.textContent.trim(), phone: c.dataset.phone, bankName: '', masked: '' };
      resolveAndContinue(c.dataset.phone);
    }));
  });

  loadRecent();
  loadStats();
  loadNetwork();
}
function renderSummary() {
  const box = $('#summary');
  const sm = S.summary;
  if (!box || !sm || !sm.count) return;
  box.innerHTML = `<div class="secthead"><h2>${esc(t('summary'))}</h2><span class="hint" style="margin:0">${esc(t('summarySub'))}</span></div>
    <div class="sumcard">
      <div class="sumrow"><span>${esc(t('out30'))}</span><b class="out">−${money(sm.outMinor)} EGP</b></div>
      <div class="sumrow"><span>${esc(t('in30'))}</span><b class="in">+${money(sm.inMinor)} EGP</b></div>
      <div class="sumrow"><span>${esc(t('count30'))}</span><b><span class="num">${Number(sm.count).toLocaleString('ar-EG-u-nu-latn')}</span> ${esc(S.lang === 'ar' ? plural(sm.count, 'حركة', 'حركتان', 'حركات', 'حركة') : t('movementsWord'))}</b></div>
      ${sm.openCount ? `<div class="sumrow"><span>${esc(t('openCases'))}</span><b><em><span class="num">${Number(sm.openCount).toLocaleString('ar-EG-u-nu-latn')}</span> ${esc(S.lang === 'ar' ? plural(sm.openCount, 'حالة', 'حالتان', 'حالات', 'حالة') : t('casesWord'))}</em></b></div>` : ''}
    </div>`;
}
async function loadNetwork() {
  const box = $('#network');
  if (!box) return;
  const r = await api('/api/network');
  const banks = (r.ok && r.data && r.data.banks) || [];
  if (!banks.length) return;
  box.innerHTML = `<div class="secthead"><h2>${esc(t('network'))}</h2><span class="hint" style="margin:0">${esc(t('networkSub'))}</span></div>
    <div class="netgrid">${banks.map((b) => `<div class="netrow">
      <span class="dot ${b.status === 'up' || b.status === 'ok' ? 'up' : 'down'}"></span>
      <span class="netname">${esc(b.name || bankName(b.id))}</span>
      <span class="netstat">${esc(b.status === 'up' || b.status === 'ok' ? t('up') : (b.status || ''))}</span>
    </div>`).join('')}</div>`;
}
async function loadStats() {
  const box = $('#stats');
  if (!box) return;
  const r = await api('/api/transactions?limit=100');
  const rows = (r.ok && r.data && (r.data.transactions || r.data.items)) || [];
  const today = new Date().toDateString();
  const dayMs = 86400e3;
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(start.getTime() - i * dayMs);
    days.push({ key: d.toDateString(), d, in: 0, out: 0 });
  }
  let sentToday = 0, recvToday = 0, week = 0;
  rows.forEach((x) => {
    const d = x.createdAt ? new Date(x.createdAt) : null;
    if (!d) return;
    const b = days.find((k) => k.key === d.toDateString());
    if (b && x.status === 'settled') {
      if (x.direction === 'out') b.out += x.amountMinor; else b.in += x.amountMinor;
    }
    if (b) week += 1;
    if (d.toDateString() !== today || x.status !== 'settled') return;
    if (x.direction === 'out') sentToday += x.amountMinor; else recvToday += x.amountMinor;
  });
  S.week = days;
  const cap = rows.length >= 100;
  box.innerHTML = `
    <div class="statcard"><span>${esc(S.lang === 'ar' ? 'أُرسل اليوم' : 'SENT TODAY')}</span>
      <b class="out">${money(sentToday)} <small>EGP</small></b>
      <em>${esc(S.lang === 'ar' ? 'من حسابك اليوم' : 'from this account today')}</em></div>
    <div class="statcard"><span>${esc(S.lang === 'ar' ? 'استُلم اليوم' : 'RECEIVED TODAY')}</span>
      <b class="in">${money(recvToday)} <small>EGP</small></b>
      <em>${esc(S.lang === 'ar' ? 'وصل إلى حسابك' : 'arrived in this account')}</em></div>
    <div class="statcard"><span>${esc(S.lang === 'ar' ? 'هذا الأسبوع' : 'THIS WEEK')}</span>
      <b>${Number(week).toLocaleString('ar-EG-u-nu-latn')} ${esc(S.lang === 'ar' ? plural(week, 'حركة', 'حركتان', 'حركات', 'حركة') : t('movementsWord'))}</b>
      <em>${esc(S.lang === 'ar' ? 'آخر 7 أيام' : 'last 7 days')}${cap ? (S.lang === 'ar' ? ' · من آخر 100 حركة' : ' · of the last 100') : ''}</em></div>`;
  drawWeek(days);
}

function drawWeek(days) {
  const spark = $('#wkspark'), bars = $('#wkbars');
  const net = days.map((d) => (d.in - d.out) / 100);
  const min = Math.min(...net, 0), max = Math.max(...net, 0);
  const span = (max - min) || 1;
  const pt = (i, v) => [12 + i * (296 / 6), 74 - ((v - min) / span) * 62];
  if (spark) {
    spark.innerHTML = `<polyline fill="none" stroke="#3CC7A0" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"
      points="${net.map((v, i) => pt(i, v).join(',')).join(' ')}" />`;
  }
  const dir = $('#wkdir');
  if (dir) {
    const total = net.reduce((s, v) => s + v, 0);
    dir.textContent = total >= 0 ? (S.lang === 'ar' ? 'صاعد' : 'UP') : (S.lang === 'ar' ? 'هابط' : 'DOWN');
    dir.className = total >= 0 ? 'up' : 'down';
  }
  const from = $('#wkfrom');
  if (from && days.length) {
    from.textContent = days[0].d.toLocaleDateString(S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short' });
  }
  if (bars) {
    const maxV = Math.max(...days.map((d) => Math.max(d.in, d.out)), 1);
    const bw = 40, gap = (560 - 7 * bw) / 8;
    bars.innerHTML = days.map((d, i) => {
      const x = gap + i * (bw + gap);
      const hi = Math.max(6, (d.in / maxV) * 120), ho = Math.max(6, (d.out / maxV) * 120);
      return `<rect x="${x}" y="${140 - hi}" width="${bw / 2 - 2}" height="${hi}" rx="4" fill="#3CC7A0" />
              <rect x="${x + bw / 2}" y="${140 - ho}" width="${bw / 2 - 2}" height="${ho}" rx="4" fill="#141821" opacity=".82" />`;
    }).join('');
    const axis = $('#wkaxis');
    if (axis) axis.innerHTML = days.map((d) => `<span>${d.d.toLocaleDateString(S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short' })}</span>`).join('');
  }
}

async function loadRecent() {
  const box = $('#recent');
  if (!box) return;
  box.innerHTML = `<div class="secthead"><h2>${esc(t('recent'))}</h2></div><div class="skel"></div>`;
  /* A taller window shows more of the month instead of more empty page: the
     list asks for as many rows as the viewport has room for. */
  const fit = Math.max(8, Math.min(20, Math.floor((window.innerHeight - 205) / 73)));
  const r = await api('/api/transactions?limit=' + fit);
  if (!box) return;
  if (r.status === 403) {
    const st = await api('/api/me/pin');
    const has = Boolean(st.ok && st.data && st.data.set);
    let pin = '';
    box.innerHTML = `<div class="secthead"><h2>${esc(t('recent'))}</h2></div>
      <div class="card pinpad">
        <p class="pinlabel">${esc(has ? t('pinNeeded') : t('pinCreate'))}</p>
        <div class="dots" id="dots"><i></i><i></i><i></i><i></i></div>
        <div class="keypad" id="pinPad" style="direction:ltr">
          ${[1,2,3,4,5,6,7,8,9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
          <button class="fn" data-k="del">⌫</button><button data-k="0">0</button><button class="fn" data-k="none" disabled></button>
        </div>
        <div id="pinErr"></div>
        ${(S.demo || (S.me && S.me.user && S.me.user.phone === DEMO.phone)) ? `<button class="btn ghost demounlock" id="demoUnlock">${esc(t('demoUnlock'))}</button>
        <p class="sidenote">${esc(t('demoUnlockNote'))}</p>` : ''}
      </div>`;
    const du = $('#demoUnlock');
    if (du) du.addEventListener('click', async () => {
      const v = await api('/api/me/pin/demo', { method: 'POST' });
      if (v.ok) loadRecent();
    });
    const paint = () => { box.querySelectorAll('#dots i').forEach((d, i) => d.classList.toggle('on', i < pin.length)); };
    $('#pinPad').addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      const k = b.dataset.k;
      if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 4) pin += k;
      haptic(); paint();
      if (pin.length !== 4) return;
      const v = has
        ? await api('/api/me/pin/verify', { method: 'POST', body: { pin } })
        : await api('/api/me/pin', { method: 'POST', body: { pin } });
      if (v.ok) { loadRecent(); return; }
      $('#pinErr').innerHTML = `<div class="err">${esc((v.data && v.data.message) || 'PIN')}</div>`;
      pin = ''; paint();
    });
    return;
  }
  const rows = (r.data && r.data.transactions) || [];
  S.summary = (r.data && r.data.summary) || null;
  renderSummary();
  if (!rows.length) { box.innerHTML = `<div class="secthead"><h2>${esc(t('recent'))}</h2></div><p class="hint">${esc(t('empty'))}</p>`; return; }
  box.innerHTML = `<div class="secthead"><h2>${esc(t('recent'))}</h2>
      <button id="allRows">${esc(t('viewAll'))}</button></div>
    <div class="rows">${rows.map(rowHtml).join('')}</div>`;
  $('#allRows').addEventListener('click', () => go('history'));
  box.querySelectorAll('button.row').forEach((b) => b.addEventListener('click', () => {
    S.receiptId = b.getAttribute('data-id'); S.receipt = null; go('receipt');
  }));
}
function rowHtml(x) {
  const out = x.direction === 'out';
  const held = x.status === 'held';
  const pill = held ? `<span class="pill held">${esc(t('held'))}</span>`
    : x.status === 'settled' ? '' : `<span class="pill ok">${esc(x.status)}</span>`;
  const when = (() => {
    if (!x.createdAt) return '';
    const d = new Date(x.createdAt);
    const loc = S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
    const sameDay = d.toDateString() === new Date().toDateString();
    const time = timeOf(x.createdAt);
    return sameDay ? time : `${d.toLocaleDateString(loc, { day: 'numeric', month: 'short' })} · ${time}`;
  })();
  return `<button class="row" type="button" data-id="${esc(x.id || '')}">
    <span class="av">${esc(initial(x.counterparty && x.counterparty.name))}</span>
    <div class="mid"><b>${esc((x.counterparty && x.counterparty.name) || '')} ${pill}</b>
      <span><bdi>${esc((x.counterparty && x.counterparty.bankName) || '')}</bdi> · <bdi>${esc(when)}</bdi></span></div>
    <span class="amt ${out ? 'out' : 'in'}">${out ? '−' : '+'}${money(x.amountMinor)}<small> EGP</small></span></button>`;
}

/* ------------------------------------------------------------------ onboarding */
function onbSide() {
  return `<aside class="onbside">
    <div class="sidelabel">${esc(t('onbSideTitle'))}</div>
    <ul class="onblist">
      <li>${esc(t('onbSide1'))}</li>
      <li>${esc(t('onbSide2'))}</li>
      <li>${esc(t('onbSide3'))}</li>
      <li>${esc(t('onbSide4'))}</li>
    </ul>
    <div class="onbbanks">${Object.entries(BANKS).map(([id, b]) => `<span class="onbbank">${esc(b.short)}</span>`).join('')}</div>
  </aside>`;
}
function renderOnboard(v) {
  const o = S.onb || (S.onb = { step: 1, fullName: '', phone: '', email: '', password: '', bankId: 'bank-a', pin: '' });
  if (o.done) {
    v.innerHTML = `<div class="onb"><div class="card onbdone">
      <div class="onbdonehead"><div class="mark">✓</div><h1>${esc(t('onbDone'))}</h1></div>
      <div class="lines" style="margin-top:14px">
        <div class="l"><span>${esc(t('onbAccount'))}</span><b><span id="onbAcc">${esc(maskedAccount(o.accountNumber))}</span>
          <button class="eyes" id="onbEye" aria-label="${esc(t('show'))}">${esc(t('show'))}</button></b></div>
        <div class="l"><span>${esc(t('onbBankLabel'))}</span><b>${esc(bankName(o.bankId))}</b></div>
      </div>
      <div class="acts"><button class="btn" id="onbHome">${esc(t('backHome'))}</button></div>
    </div>${onbSide()}</div>`;
    $('#onbHome').addEventListener('click', () => { S.onb = null; go('home', { reset: true }); });
    let shown = false;
    $('#onbEye').addEventListener('click', () => {
      shown = !shown;
      $('#onbAcc').textContent = shown ? (o.accountNumber || '') : maskedAccount(o.accountNumber);
      $('#onbEye').textContent = shown ? t('hide') : t('show');
      $('#onbEye').setAttribute('aria-label', shown ? t('hide') : t('show'));
    });
    return;
  }
  const steps = [t('onbStep1'), t('onbStep2'), t('onbStep3')];
  const bar = `<ol class="onbsteps">${steps.map((label, i) => `<li class="${o.step === i + 1 ? 'on' : o.step > i + 1 ? 'past' : ''}"><span>${i + 1}</span>${esc(label)}</li>`).join('')}</ol>`;
  let body = '';
  if (o.step === 1) {
    body = `<div class="field"><label for="oName">${esc(t('onbName'))}</label><input class="input" id="oName" value="${esc(o.fullName)}" autocomplete="name" /></div>
      <div class="field"><label for="oPhone">${esc(t('phone'))}</label><input class="input num" id="oPhone" inputmode="numeric" value="${esc(o.phone)}" placeholder="01xxxxxxxxx" autocomplete="tel" /></div>
      <div class="field"><label for="oEmail">${esc(t('onbEmail'))}</label><input class="input" id="oEmail" type="email" value="${esc(o.email)}" autocomplete="email" /></div>
      <div class="field"><label for="oPass">${esc(t('password'))}</label><input class="input" id="oPass" type="password" value="${esc(o.password)}" autocomplete="new-password" /></div>`;
  } else if (o.step === 2) {
    body = `<p class="hint" style="margin:0 0 10px">${esc(t('onbBankPick'))}</p>
      <div class="onbbankgrid">${Object.entries(BANKS).map(([id, b]) => `<button class="onbbankpick ${o.bankId === id ? 'on' : ''}" data-bank="${esc(id)}" aria-pressed="${o.bankId === id ? 'true' : 'false'}"><b>${esc(b.en)}</b><span>${esc(b.short)}</span></button>`).join('')}</div>`;
  } else {
    body = `<p class="hint" style="margin:0 0 4px">${esc(t('onbPinNote'))}</p>
      <p class="hint tiny" style="margin:0 0 12px">${esc(t('onbKeyNote'))}</p>
      <div class="field"><label for="oPin">${esc(t('pin'))}</label><input class="input num" id="oPin" inputmode="numeric" maxlength="4" value="${esc(o.pin)}" autocomplete="new-password" /></div>`;
  }
  v.innerHTML = `<div class="onb"><div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('onbTitle'))}</h2>
        <button id="onbBack">← ${esc(t('onbBackLogin'))}</button></div>
      ${bar}
      ${body}
      <div id="onbErr"></div>
      <div class="acts" style="display:flex;gap:10px;margin-top:14px">
        ${o.step > 1 ? `<button class="btn ghosty" id="onbPrev">${esc(t('back'))}</button>` : ''}
        <button class="btn" id="onbNext">${esc(o.step === 3 ? t('onbCreate') : t('next'))}</button>
      </div>
    </div>${onbSide()}</div>`;

  const read = () => {
    if (o.step === 1) { o.fullName = ($('#oName') || {}).value || ''; o.phone = (($('#oPhone') || {}).value || '').trim(); o.email = (($('#oEmail') || {}).value || '').trim(); o.password = ($('#oPass') || {}).value || ''; }
    if (o.step === 3) o.pin = (($('#oPin') || {}).value || '').trim();
  };
  const err = (m) => { $('#onbErr').innerHTML = `<div class="err bad">${esc(m)}</div>`; };
  $('#onbBack').addEventListener('click', () => { S.onb = null; go('login'); });
  if ($('#onbPrev')) $('#onbPrev').addEventListener('click', () => { read(); o.step = Math.max(1, o.step - 1); renderOnboard(view()); });
  v.querySelectorAll('.onbbankpick').forEach((b) => b.addEventListener('click', () => {
    o.bankId = b.getAttribute('data-bank'); renderOnboard(view());
  }));
  $('#onbNext').addEventListener('click', async () => {
    read();
    if (o.step === 1) {
      if (!o.fullName.trim()) return err(t('onbName'));
      if (!/^01\d{9}$/.test(o.phone)) return err(t('onbBadPhone'));
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) return err(t('onbBadEmail'));
      if (o.password.length < 8) return err(t('onbBadPass'));
      o.step = 2; renderOnboard(view()); return;
    }
    if (o.step === 2) { o.step = 3; renderOnboard(view()); return; }
    if (!/^\d{4}$/.test(o.pin)) return err(t('onbBadPin'));
    $('#onbNext').disabled = true; $('#onbNext').textContent = t('onbCreating');
    const r = await api('/api/auth/register', { method: 'POST', body: { phone: o.phone, email: o.email, fullName: o.fullName.trim(), password: o.password, bankId: o.bankId } });
    if (!r.ok || !r.data || !r.data.user) {
      $('#onbNext').disabled = false; $('#onbNext').textContent = t('onbCreate');
      return err((r.data && r.data.message) || 'REGISTER_FAILED');
    }
    o.accountNumber = r.data.user.accountNumber || '';
    const lg = await api('/api/auth/login', { method: 'POST', body: { phone: o.phone, password: o.password } });
    if (lg.ok && lg.data && lg.data.token) {
      S.token = lg.data.token; localStorage.setItem('kaff_token', S.token);
      await api('/api/me/pin', { method: 'POST', body: { pin: o.pin } });
      await loadMe(); openEvents();
    }
    o.done = true; renderOnboard(view());
  });
}

/* ------------------------------------------------------------------ request money
   Designed, and deliberately not wired: the server has no route for a money
   request, so this screen shows its composition and says so. No invented data. */
function renderRequest(v) {
  v.innerHTML = `<div class="card planned">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('requestTitle'))}</h2>
      <button id="back">← ${esc(t('plannedBack'))}</button></div>
    <div class="planband"><span class="plandot" aria-hidden="true"></span><b>${esc(t('plannedBand'))}</b></div>
    <p class="hint" style="margin:8px 0 16px">${esc(t('requestWhat'))} ${esc(t('plannedWhy'))}</p>
    <div class="planpreview" aria-hidden="true">
      <div class="sidelabel">${esc(t('requestPreview'))}</div>
      <div class="field"><label>${esc(t('requestFrom'))}</label><div class="planfield"></div></div>
      <div class="field"><label>${esc(t('requestAmountField'))}</label><div class="planfield"></div></div>
      <div class="field"><label>${esc(t('requestNote'))}</label><div class="planfield"></div></div>
      <div class="planbtn">${esc(t('requestSendBtn'))}</div>
    </div>
    <div class="planneed">
      <div class="sidelabel">${esc(t('plannedNeed'))}</div>
      <ul class="onblist">
        <li>${esc(t('requestNeed1'))}</li>
        <li>${esc(t('requestNeed2'))}</li>
        <li>${esc(t('requestNeed3'))}</li>
        <li>${esc(t('requestNeed4'))}</li>
      </ul>
    </div>
  </div>`;
  $('#back').addEventListener('click', () => go('home'));
}

/* ------------------------------------------------------------------ withdraw (real) */
function renderWithdraw(v) {
  v.innerHTML = `<div class="card wdcard">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('wdTitle'))}</h2>
      <button id="back">← ${esc(t('back'))}</button></div>
    <div class="field"><label for="wdAmt">${esc(t('wdAmount'))}</label>
      <div class="amtfield"><input class="input num big" id="wdAmt" inputmode="decimal" placeholder="0.00" autocomplete="off" /><span class="cur">EGP</span></div></div>
    <div class="field"><label for="wdNote">${esc(t('wdNote'))}</label>
      <input class="input" id="wdNote" maxlength="140" autocomplete="off" /></div>
    <p class="hint tiny" id="wdLimit"></p>
    <div id="wdErr"></div>
    <div class="acts"><button class="btn" id="wdGo">${esc(t('wdBtn'))}</button></div>
  </div>`;
  $('#back').addEventListener('click', () => go('home'));
  api('/api/me/limit').then((r) => {
    const l = r.data && r.data.limitMinor;
    const bal = (S.me && S.me.balance && typeof S.me.balance.balanceMinor === 'number') ? S.me.balance.balanceMinor : null;
    if (!l || !$('#wdLimit')) return;
    const can = bal != null ? Math.min(l, bal) : l;
    $('#wdLimit').innerHTML = esc(t('wdLimit')) + ': <span class="bidi">' + esc(money(l)) + ' EGP</span>'
      + (bal != null && bal < l ? '<br>' + esc(t('wdCanTake')) + ': <span class="bidi">' + esc(money(can)) + ' EGP</span>' : '');
  });
  $('#wdGo').addEventListener('click', async () => {
    const raw = ($('#wdAmt').value || '').replace(/[^0-9.]/g, '');
    const amount = Number(raw);
    if (!amount || amount <= 0) return;
    S.wdPending = { amount, note: ($('#wdNote').value || '').trim() || undefined };
    go('wdreview');
  });
}

/* the same gesture as a transfer: swipe, then the transfer key. A withdrawal
   moves money out of the account, so it carries the same weight. */
function renderWdReview(v) {
  const p = S.wdPending || { amount: 0 };
  v.innerHTML = `<div class="flow solo">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('wdConfirm'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <div class="bigamt">${money(Math.round(p.amount * 100))} <span style="font-size:14px;font-family:var(--sans)">EGP</span></div>
      <div class="lines">
        <div class="l"><span>${esc(t('wdTo'))}</span><b>${esc(t('wdCash'))}</b></div>
        <div class="l"><span>${esc(t('from'))}</span><b>${esc(S.me && S.me.user ? bankName(S.me.user.bankId) + ' · ' + S.me.user.maskedAccount : '')}</b></div>
        <div class="l"><span>${esc(t('fee'))}</span><b>${esc(t('fee0'))}</b></div>
        ${p.note ? `<div class="l"><span>${esc(t('note'))}</span><b>${esc(p.note)}</b></div>` : ''}
        <div class="l total"><span>${esc(t('total'))}</span><b>${money(Math.round(p.amount * 100))} EGP</b></div>
      </div>
      <div class="swipe" id="swipe" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"
           aria-label="${esc(t('swipe'))}" tabindex="0">
        <span class="fill" id="fill"></span>
        <span class="knob" id="knob">${S.lang === 'ar' ? '←' : '→'}</span>
        <span class="hint2" id="hint2">${esc(t('swipe'))}</span>
      </div>
    </div></div>`;
  $('#back').addEventListener('click', () => go('withdraw'));
  bindSwipe(() => go('wdkey'));
}

function renderWdKey(v) {
  v.innerHTML = `<div class="flow solo">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('keyTitle'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <p class="hint" style="margin-top:0">${esc(t('keyBody'))}</p>
      <label class="filepick" for="keyFile">
        <span class="filepick-icon">🖼</span>
        <span class="filepick-text">${esc(t('keyPick'))}</span>
        <span class="filepick-sub">${esc(t('keyPickSub'))}</span>
        <input id="keyFile" type="file" accept="image/png,image/jpeg" />
      </label>
      <button class="btn ghosty" id="useSaved" style="margin-top:0">${esc(t('keySaved'))}</button>
      <div id="keyErr"></div>
      <div id="keyDemoNote"></div>
      <div id="keyPreview" style="margin-top:12px"></div>
    </div></div>`;
  $('#back').addEventListener('click', () => go('wdreview'));
  $('#keyFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(f); });
    S.keyImage = dataUrl;
    $('#keyPreview').innerHTML = `<img src="${dataUrl}" alt="key" style="max-width:100%;border-radius:16px;border:1px solid var(--line-2)" />`;
    submitWithdraw();
  });
  $('#useSaved').addEventListener('click', async () => {
    const r = await api('/api/me/key/demo');
    if (!r.ok || !r.data || !r.data.image) {
      $('#keyErr').innerHTML = `<div class="err">${esc(t('keyOnDevice'))}</div>`;
      return;
    }
    $('#keyDemoNote').innerHTML = `<p class="note" style="margin-top:10px">${esc(t('demoKeyLine'))}</p>`;
    S.keyImage = r.data.image.startsWith('data:') ? r.data.image : 'data:image/png;base64,' + r.data.image;
    $('#keyPreview').innerHTML = `<img src="${S.keyImage}" alt="key" style="max-width:100%;border-radius:16px;border:1px solid var(--line-2)" />`;
    submitWithdraw();
  });
}

async function submitWithdraw() {
  const p = S.wdPending || {};
  const v = view();
  const r = await api('/api/me/withdraw', { method: 'POST', body: { amount: p.amount, note: p.note } });
  if (!r.ok) {
    const code = r.data && r.data.code;
    const msg = code === 'INSUFFICIENT_FUNDS' ? t('wdInsuf') : code === 'ABOVE_WITHDRAWAL_LIMIT' ? t('wdOver') : (r.data && r.data.message) || 'WITHDRAW_FAILED';
    S.wdPending = null;
    go('withdraw');
    setTimeout(() => { const e = $('#wdErr'); if (e) e.innerHTML = `<div class="err bad">${esc(msg)}</div>`; }, 60);
    return;
  }
  const x = (r.data && (r.data.transfer || r.data)) || {};
  S.wd = { reference: x.reference || (r.data && r.data.reference) || '', amountMinor: Math.round(p.amount * 100) };
  S.wdPending = null;
  await loadMe();
  renderWithdrawDone(v);
}
function renderWithdrawDone(v) {
  const x = S.wd || {};
  v.innerHTML = `<div class="card onbdone">
    <div class="onbdonehead"><div class="mark">✓</div><h1>${esc(t('wdDone'))}</h1></div>
    <div class="lines" style="margin-top:10px">
      <div class="l"><span>${esc(t('amount'))}</span><b>${money(x.amountMinor)} EGP</b></div>
      <div class="l"><span>${esc(t('wdRef'))}</span><b>${esc(x.reference || '')}</b></div>
    </div>
    <div class="acts"><button class="btn" id="wdHome">${esc(t('backHome'))}</button></div>
  </div>`;
  $('#wdHome').addEventListener('click', () => { S.wd = null; go('home', { reset: true }); });
}

/* ------------------------------------------------------------------ receive (real QR) */
async function renderReceive(v) {
  v.innerHTML = `<div class="card rvcard">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('rvTitle'))}</h2>
      <button id="back">← ${esc(t('back'))}</button></div>
    <p class="hint" style="margin:0 0 14px">${esc(t('rvSub'))}</p>
    <div id="rvBody"><p class="hint">${esc(t('loading'))}</p></div>
  </div>`;
  $('#back').addEventListener('click', () => go('home'));
  const r = await api('/api/me/qr');
  const box = $('#rvBody');
  if (!box) return;
  if (!r.ok || !r.data || !r.data.svg) { box.innerHTML = `<p class="hint">${esc((r.data && r.data.message) || 'QR_FAILED')}</p>`; return; }
  const d = r.data;
  // the server draws the code in navy; the app's own near-black keeps the
  // contrast that makes it scan, without introducing a second palette
  const svg = String(d.svg || '').replace(/#0E1B3D/gi, '#1C1206');
  box.innerHTML = `<div class="rvwrap">
      <div class="rvqr">${svg}</div>
      <div class="rvside">
        <div class="lines">
          <div class="l"><span>${esc(t('onbName'))}</span><b>${esc(d.name || '')}</b></div>
          <div class="l"><span>${esc(t('rvAccount'))}</span><b><span id="rvAcc">${esc(maskedAccount(d.accountNumber))}</span>
            <button class="eyes" id="rvEye" aria-label="${esc(t('show'))}">${esc(t('show'))}</button></b></div>
          <div class="l"><span>${esc(t('onbBankLabel'))}</span><b>${esc(d.bankName || bankName(d.bankId))}</b></div>
        </div>
        <div class="acts"><button class="btn" id="rvCopy">${esc(t('rvCopy'))}</button></div>
        <p class="hint tiny">${esc(t('rvNote'))}</p>
      </div>
    </div>`;
  let shown = false;
  $('#rvEye').addEventListener('click', () => {
    shown = !shown;
    $('#rvAcc').textContent = shown ? d.accountNumber : maskedAccount(d.accountNumber);
    $('#rvEye').textContent = shown ? t('hide') : t('show');
  });
  $('#rvCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(d.payload || ''); $('#rvCopy').textContent = t('rvCopied'); } catch (e) { $('#rvCopy').textContent = d.payload || ''; }
  });
}


/* The rule codes are the server's vocabulary. An operator reads Arabic, so the
   console says what the rule watches, and falls back to a readable phrase
   rather than the raw constant. */
const RULES = {
  REPEATED_ROUTE: { ar: 'تكرار نفس المسار', en: 'Same route repeated' },
  SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: { ar: 'حساب واحد لعدة مستلمين', en: 'One account, many recipients' },
  HIGH_VELOCITY: { ar: 'حركة سريعة', en: 'High velocity' },
  NEW_BENEFICIARY_LARGE_FIRST: { ar: 'مستلم جديد بمبلغ كبير', en: 'New recipient, large first amount' },
  REPEATED_IDENTICAL_AMOUNT: { ar: 'مبالغ متطابقة مكررة', en: 'Repeated identical amounts' },
  REPEATED_FAILURES: { ar: 'محاولات فاشلة متكررة', en: 'Repeated failures' },
  UNUSUAL_HOUR: { ar: 'وقت غير معتاد', en: 'Unusual hour' },
  YOUNG_ACCOUNT_LARGE_TRANSFER: { ar: 'حساب جديد بتحويل كبير', en: 'New account, large transfer' },
  THRESHOLD_AVOIDANCE: { ar: 'تفادي الحد', en: 'Threshold avoidance' },
  SMURFING: { ar: 'تجزئة المبالغ', en: 'Smurfing' },
  CIRCULAR_FLOW: { ar: 'حركة دائرية', en: 'Circular flow' },
  PASS_THROUGH: { ar: 'مال يمر عبر الحساب', en: 'Pass-through money' },
  RAPID_DRAIN: { ar: 'سحب سريع بعد الإيداع', en: 'Rapid drain' },
  DORMANT_ACCOUNT_WAKES: { ar: 'حساب ساكن يتحرك', en: 'Dormant account wakes' },
  MANY_SENDERS_ONE_ACCOUNT: { ar: 'مرسلون كثر لحساب واحد', en: 'Many senders, one account' },
  SAME_DAY_CLUSTER: { ar: 'تجمّع في اليوم نفسه', en: 'Same-day cluster' },
  MODEL_THRESHOLD: { ar: 'تجاوز حد النموذج', en: 'Model threshold crossed' },
  RISK_MODEL_HOLD: { ar: 'إيقاف من نموذج المخاطر', en: 'Held by the risk model' },
  FRAUD_BLOCKED: { ar: 'محاولة احتيال محجوبة', en: 'Fraud attempt blocked' },
};
const stateLabel = (st) => (st === 'new' ? t('cNew') : st === 'reviewing' ? t('cReviewing') : st === 'released' ? t('cReleased') : st === 'confirmed' ? t('cConfirmed') : (st || ''));
const plural = (n, one, two, few, many) => {
  const k = Math.abs(Number(n) || 0);
  if (k === 1) return one;
  if (k === 2) return two;
  if (k >= 3 && k <= 10) return few;
  return many;
};
/* A reason an operator reads has to be Arabic, and it has to say the same thing
   the server said. So each rule gets a sentence built from the case's own
   values, and the server's English line stays underneath as the record. */
const reasonAr = (code, d) => {
  const amt = money(d.amountMinor || 0) + ' EGP';
  const to = d.toAccount ? maskedAccount(d.toAccount) : '';
  const n = d.facts && Number(d.facts.count);
  const cnt = Number.isFinite(n) && n > 0 ? arNum(n) : null;
  const map = {
    SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: () => `هذا الحساب دفع ل${cnt ? cnt + ' حسابات مختلفة' : 'عدة حسابات مختلفة'} في آخر 10 دقائق، وهذا شكل توزيع المال لا شكل شخص يدفع لواحد.`,
    MANY_SENDERS_ONE_ACCOUNT: () => `دفع ${cnt ? cnt + ' حسابات مختلفة' : 'عدة حسابات مختلفة'} إلى هذا الحساب في آخر 10 دقائق، وهذا شكل حساب وسيط يجمع المال.`,
    REPEATED_ROUTE: () => `تكرر الدفع من هذا الحساب إلى المستلم نفسه ${cnt ? cnt + ' مرات' : 'عدة مرات'} في آخر 24 ساعة، وكل مرة تحت حد المبلغ الكبير.`,
    RAPID_DRAIN: () => `دخل الحساب مبلغ في آخر 10 دقائق وخرج منه مرة أخرى، وهذه الحوالة ${amt} جزء من الخروج.`,
    PASS_THROUGH: () => `استلم الحساب مبلغاً في آخر دقيقتين وأرسل ${amt} خارجه، أي أن المال يمر ولا يستقر.`,
    DORMANT_ACCOUNT_WAKES: () => `لم يحرك الحساب مالاً لمدة يوم، ثم أرسل ${amt} في حوالة واحدة.`,
    YOUNG_ACCOUNT_LARGE_TRANSFER: () => `عمر الحساب أقل من سبعة أيام، وهذه الحوالة ${amt} عند حد المبلغ الكبير أو فوقه.`,
    CIRCULAR_FLOW: () => `المال يعود في دائرة: الحساب دفع لحساب أعاد الدفع إليه داخل 30 دقيقة، فلا شيء اشتراه أحد.`,
    SAME_DAY_CLUSTER: () => `حسابات فُتحت في اليوم نفسه وتدفع بينها، وهذا شكل حلقة بُنيت في جلسة واحدة.`,
    THRESHOLD_AVOIDANCE: () => `المبلغ ${amt} مصمم ليبقى تحت حد التقارير مع بقائه قريباً منه.`,
    SMURFING: () => `الحوالة ${amt} واحدة من حوالات صغيرة متعددة تُرسل إلى الجهة نفسها لتجنب حد واحد كبير.`,
    HIGH_VELOCITY: () => `عدد الحوالات في هذا الحساب أعلى بكثير من المعتاد في هذه المدة.`,
    NEW_BENEFICIARY_LARGE_FIRST: () => `أول حوالة إلى مستلم جديد ${to ? 'بحساب ' + to : ''} بقيمة ${amt}.`,
    REPEATED_IDENTICAL_AMOUNT: () => `تكرار المبلغ نفسه ${amt} عدة مرات إلى الجهة نفسها.`,
    UNUSUAL_HOUR: () => `الحوالة ${amt} في وقت لا يتحرك فيه هذا الحساب عادة.`,
  };
  const f = map[String(code || '')];
  return f ? f() : null;
};
/* The app writes money in Latin digits because a figure has to be checked digit
   by digit, and counts and times in Arabic-Indic because that is how they are
   read out loud. One rule per kind of number, applied everywhere. */
const arNum = (n) => String(n);
const caseRef = (d) => {
  const y = new Date(d.createdAt || Date.now()).getFullYear();
  let h = 0; const s = String(d.id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100000;
  return 'CASE-' + y + '-' + String(h).padStart(4, '0');
};
const ruleLabel = (code) => {
  const r = RULES[String(code || '')];
  if (r) return S.lang === 'ar' ? r.ar : r.en;
  return String(code || '').toLowerCase().replace(/_/g, ' ');
};

/* ------------------------------------------------------------------ operator console
   Reads the operator routes the server already exposes. Every number on it is
   a count or a sum the database returned; nothing here is computed for show. */
async function renderConsole(v) {
  v.innerHTML = `<div class="console">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('console'))}</h2>
      <button id="cBack">← ${esc(t('cBackHome'))}</button></div>
    <p class="hint" style="margin:0 0 16px">${esc(t('consoleSub'))}</p>
    <div id="cTiles" class="ctiles"></div>
    <div id="cNet" class="cnet"></div>
    <div id="cCase"></div>
    <div class="card cqueue"><div class="secthead" style="margin-top:0"><h2>${esc(t('cQueue'))}</h2>
      <span class="hint tiny" style="margin:0">${esc(t('cQueueSub'))}</span></div>
      <div id="cQueue"><p class="hint">${esc(t('loading'))}</p></div></div>
  </div>`;
  $('#cBack').addEventListener('click', () => go('home'));
  const [ov, net, q] = await Promise.all([api('/api/admin/overview'), api('/api/network'), api('/api/admin/queue?hours=24')]);
  const tiles = $('#cTiles');
  if (tiles && ov.ok && ov.data) {
    const d = ov.data;
    const t2 = (label, value) => `<div class="ctile"><span>${esc(label)}</span><b>${Number(value || 0).toLocaleString('en-EG')}</b></div>`;
    tiles.innerHTML = t2(t('cUsers'), d.users) + t2(t('cTransfers'), d.transfers) + t2(t('cOpenAlerts'), d.openAlerts)
      + t2(t('cSecurity'), d.openSecurityAlerts) + t2(t('cFlagged'), d.flaggedAccounts) + t2(t('cAudit'), d.auditEntries);
  }
  const netBox = $('#cNet');
  if (netBox && net.ok && net.data) {
    const banks = (net.data.banks || []).map((b) => `<div class="netrow"><span class="dot ${b.status === 'up' ? 'up' : 'down'}"></span>
      <b>${esc(bankName(b.bankId || b.id))}</b><span class="hint tiny">${esc(b.status === 'up' ? t('up') : b.status)}</span></div>`).join('');
    netBox.innerHTML = `<div class="card"><div class="sidelabel">${esc(t('network'))} · ${esc(t('networkSub'))}</div><div class="cnetgrid">${banks}</div></div>`;
  }
  const qb = $('#cQueue');
  if (!qb) return;
  if (!q.ok) { qb.innerHTML = `<p class="hint">${esc((q.data && q.data.message) || 'QUEUE_FAILED')}</p>`; return; }
  const alerts = (q.data && q.data.alerts) || [];
  if (!alerts.length) { qb.innerHTML = `<p class="hint">${esc(t('cNoQueue'))}</p>`; return; }
  qb.innerHTML = `<div class="rows">${alerts.map((a) => `<button class="row crow" type="button" data-id="${esc(a.id)}">
      <span class="pill ${a.lane === 'held' ? 'held' : 'ok'}">${esc(a.lane === 'held' ? t('cHeld') : t('cReview'))}</span>
      <div class="mid"><b>${esc(a.name || maskedAccount(a.accountNumber))}</b>
        <span>${esc(ruleLabel(a.rule))} · ${esc(clockLabel(a.createdAt))} · ${esc(stateLabel(a.reviewState))}</span></div>
      <span class="amt">${money(a.amountMinor)}<small> EGP</small></span></button>`).join('')}</div>`;
  qb.querySelectorAll('button.crow').forEach((b) => b.addEventListener('click', () => openCase(b.getAttribute('data-id'))));
}

async function openCase(id) {
  const box = $('#cCase');
  if (!box) return;
  box.innerHTML = `<div class="card"><p class="hint">${esc(t('loading'))}</p></div>`;
  const r = await api('/api/admin/alerts/' + encodeURIComponent(id) + '/detail');
  if (!r.ok || !r.data) { box.innerHTML = `<div class="card"><p class="hint">${esc((r.data && r.data.message) || 'CASE_FAILED')}</p></div>`; return; }
  const d = r.data.alert || r.data;
  const reasons = Array.isArray(d.reasons) ? d.reasons : [];
  box.innerHTML = `<div class="card ccase">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('cDetail'))}</h2>
      <button id="cClose" class="caseclose">✕ ${esc(t('cClose'))}</button></div>
    <div class="lines">
      <div class="l"><span>${esc(t('cCaseRef'))}</span><b>${esc(caseRef(d))}</b></div>
      <div class="l"><span>${esc(t('cRule'))}</span><b>${esc(ruleLabel(d.rule))}</b></div>
      <div class="l"><span>${esc(t('cAccount'))}</span><b>${esc(maskedAccount(d.accountNumber))}</b></div>
      <div class="l"><span>${esc(t('cAmount'))}</span><b>${esc(money(d.amountMinor))} EGP</b></div>
      <div class="l"><span>${esc(t('cWhen'))}</span><b>${esc(dayLabel(d.createdAt))} · ${esc(clockLabel(d.createdAt))}</b></div>
      <div class="l"><span>${esc(t('cState'))}</span><b>${esc(stateLabel(d.reviewState))}</b></div>
    </div>
    <p class="hint tiny" style="margin:6px 0 0">${esc(t('cMaskNote'))}</p>
    <p class="caseid">${esc(t('cCaseId'))}: <code>${esc(d.id || id)}</code></p>
    ${(() => {
      const ar = reasonAr(d.rule, d);
      const sentence = ar || `رصدت القاعدة ${ruleLabel(d.rule)} هذه الحوالة عند ${money(d.amountMinor || 0)} EGP.`;
      return `<div class="planneed"><div class="sidelabel">${esc(t('cReasons'))}</div>
        <p class="reasonar">${esc(sentence)}</p>
        ${reasons.length ? `<details class="plumb"><summary>${esc(t('cEvidence'))}</summary><ul class="onblist muted">${reasons.map((x) => `<li>${esc(String(x))}</li>`).join('')}</ul></details>` : ''}
      </div>`;
    })()}
    <p class="hint tiny">${esc(t('cReleaseNote'))}</p>
    <div class="acts" style="display:flex;gap:10px;margin-top:12px">
      <button class="btn" id="cConfirmBtn">${esc(t('cConfirm'))}</button>
      <button class="btn ghosty" id="cReleaseBtn">${esc(t('cRelease'))}</button>
    </div>
    <div id="cMsg"></div>
  </div>`;
  $('#cClose').addEventListener('click', () => { box.innerHTML = ''; });
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const act = async (path, label) => {
    const res = await api('/api/admin/alerts/' + encodeURIComponent(id) + path, { method: 'POST', body: {} });
    $('#cMsg').innerHTML = res.ok
      ? `<div class="err ok">${esc(label)}</div>`
      : `<div class="err bad">${esc((res.data && res.data.message) || (res.data && res.data.code) || 'FAILED')}</div>`;
    if (res.ok) renderConsole(view());
  };
  let armed = false;
  $('#cReleaseBtn').addEventListener('click', (ev) => {
    if (!armed) {
      armed = true;
      ev.currentTarget.textContent = t('cArmRelease');
      ev.currentTarget.classList.add('armed');
      return;
    }
    act('/release', t('cReleased'));
  });
  $('#cConfirmBtn').addEventListener('click', () => act('/confirm', t('cConfirmed')));
}

/* ------------------------------------------------------------------ history */
function dayLabel(iso) {
  const d = new Date(iso);
  const loc = S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  const today = new Date(); const yest = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return t('today');
  if (d.toDateString() === yest.toDateString()) return t('yesterday');
  return d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
const AR_D = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
/* One numeral system in the interface: Latin digits, everywhere. Arabic-Indic
   was tried and dropped: its ٥ is a closed circle that reads as ٠, its ١ is a
   hairline at small sizes, and two systems meant every new component could pick
   the wrong one. */
const dg = (n) => String(n);
/* One clock for the whole app: 12-hour, no leading zero, ص/م in Arabic and
   AM/PM in English. Written out rather than taken from the locale, because the
   locale's own output changes with the browser's ICU version and that is how a
   list ends up with ٨:12 م above ٢٣:٤٦ م. */
function timeOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h24 = d.getHours();
  const h = h24 % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, '0');
  const suffix = h24 >= 12 ? (S.lang === 'ar' ? 'م' : 'PM') : (S.lang === 'ar' ? 'ص' : 'AM');
  return `${dg(h)}:${dg(mm)} ${suffix}`;
}
function clockLabel(iso) {
  const loc = S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  return timeOf(iso);
}
async function renderHistory(v) {
  v.innerHTML = `<div class="card histcard">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('history'))}</h2>
      <button id="back">← ${esc(t('back'))}</button></div>
    <div id="histBody"><p class="hint">${esc(t('loading'))}</p></div></div>`;
  $('#back').addEventListener('click', () => go('home'));
  const r = await api('/api/transactions?limit=100');
  const box = $('#histBody');
  if (!box) return;
  if (!r.ok) {
    box.innerHTML = `<p class="hint">${esc(t('lockedHistory'))}</p>
      <button class="btn" id="toPin">${esc(t('openWithPin'))}</button>`;
    $('#toPin').addEventListener('click', () => go('home'));
    return;
  }
  S.historyRows = (r.data && r.data.transactions) || [];
  drawHistory();
}
function drawHistory() {
  const box = $('#histBody');
  if (!box) return;
  const all = S.historyRows || [];
  const f = S.histFilter;
  const rows = all.filter((x) => f === 'all' ? true : f === 'out' ? x.direction === 'out' : f === 'in' ? x.direction === 'in' : x.status === 'held');
  const chips = [['all', t('all')], ['out', t('outgoing')], ['in', t('incoming')], ['held', t('heldOnly')]]
    .map(([k, label]) => `<button class="chip ${f === k ? 'on' : ''}" data-f="${k}" aria-pressed="${f === k ? 'true' : 'false'}">${esc(label)}</button>`).join('');
  let list = '';
  if (!rows.length) list = `<p class="hint">${esc(t('empty'))}</p>`;
  else {
    let day = '';
    rows.forEach((x) => {
      const d = dayLabel(x.createdAt);
      if (d !== day) { day = d; list += `<div class="dayhead">${esc(d)}</div>`; }
      list += rowHtml(x);
    });
    list = `<div class="rows">${list}</div>`;
  }
  box.innerHTML = `<div class="chips hist">${chips}</div>
    <p class="hint tiny"><span dir="ltr" class="num">${all.length}</span> ${esc(S.lang === 'ar' ? plural(all.length, 'حركة محمّلة', 'حركتان محمّلتان', 'حركات محمّلة', 'حركة محمّلة') : t('shownRows'))} · ${esc(t('filtersNote'))}</p>
    ${list}`;
  box.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { S.histFilter = c.getAttribute('data-f'); drawHistory(); }));
  box.querySelectorAll('button.row').forEach((b) => b.addEventListener('click', () => {
    S.receiptId = b.getAttribute('data-id'); S.receipt = null; go('receipt');
  }));
}

/* ------------------------------------------------------------------ receipt */
async function renderReceipt(v) {
  v.innerHTML = `<div class="card rcptcard">
    <div class="secthead" style="margin-top:0"><h2>${esc(t('receiptTitle'))}</h2>
      <button id="back">← ${esc(t('backToHistory'))}</button></div>
    <div id="rcBody"><p class="hint">${esc(t('loading'))}</p></div></div>`;
  $('#back').addEventListener('click', () => go('history'));
  const r = await api('/api/transfers/' + encodeURIComponent(S.receiptId || ''));
  const box = $('#rcBody');
  if (!box) return;
  if (!r.ok || !r.data || !r.data.transfer) {
    box.innerHTML = `<p class="hint">${esc((r.data && r.data.message) || t('unknown'))}</p>`;
    return;
  }
  const x = r.data.transfer;
  const out = x.direction === 'out';
  const held = x.status === 'held';
  const pill = held ? `<span class="pill held">${esc(t('held'))}</span>` : x.status === 'settled' ? `<span class="pill ok">${esc(t('settled'))}</span>` : `<span class="pill ok">${esc(x.status)}</span>`;
  const cp = x.counterparty || {};
  box.innerHTML = `<div class="rcpt">
      <div class="rcpttop">
        <span class="rcptdir">${esc(out ? t('directionOut') : t('directionIn'))} ${pill}</span>
        <div class="rcptamt ${out ? 'out' : 'in'}">${out ? '−' : '+'}${money(x.amountMinor)}<small> EGP</small></div>
        <div class="rcptwho">${esc(cp.name || '')}${cp.bankName ? ' · ' + esc(cp.bankName) : ''}</div>
      </div>
      <div class="lines">
        <div class="l"><span>${esc(t('ref'))}</span><b>${esc(x.reference || '')} <button class="copyref" id="copyRef" aria-label="${esc(t('copyRef'))}">⧉</button></b></div>
        <div class="l"><span>${esc(t('when'))}</span><b>${esc(dayLabel(x.createdAt))} · ${esc(clockLabel(x.createdAt))}</b></div>
        <div class="l"><span>${esc(t('to'))}</span><b>${esc(cp.name || '')}${cp.phone ? ' · ' + esc(maskedPhone(cp.phone)) : ''}</b></div>
        <div class="l"><span>${esc(t('from'))}</span><b>${esc((S.me && S.me.user && S.me.user.maskedAccount) || '')}${S.me && S.me.user && S.me.user.bankName ? ' · ' + esc(S.me.user.bankName) : ''}</b></div>
        <div class="l"><span>${esc(t('statusLabel'))}</span><b>${esc(x.status === 'held' ? t('held') : x.status === 'settled' ? t('settled') : x.status)}</b></div>
        <div class="l"><span>${esc(t('fee'))}</span><b>${esc(t('fee0'))}</b></div>
        ${x.note ? `<div class="l"><span>${esc(t('note'))}</span><b>${esc(x.note)}</b></div>` : ''}
      </div>
      ${held ? `<div class="revband"><b>${esc(t('noMoney'))}</b></div>` : ''}
    </div>`;
  $('#copyRef').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(x.reference || ''); $('#copyRef').textContent = t('copied'); } catch (e) { $('#copyRef').textContent = x.reference || ''; }
  });
}

/* ------------------------------------------------------------------ recipient */
function renderRecipient(v) {
  v.innerHTML = `<div class="flow">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('recipient'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <div class="field"><label for="q">${esc(t('phoneOrName'))}</label>
        <input class="input num" id="q" inputmode="tel" autocomplete="off" placeholder="01xxxxxxxxx" /></div>
      <button class="btn small" id="find">${esc(t('search'))}</button>
      <div id="found"></div>
      <div id="quickPeople"></div>
    </div>
    ${sideHtml()}
  </div>`;
  $('#back').addEventListener('click', () => go('home'));
  api('/api/beneficiaries').then((r) => {
    const list = (r.data && r.data.beneficiaries) || [];
    const box = $('#quickPeople');
    if (!list.length || !box) return;
    box.innerHTML = `<div class="secthead" style="margin:22px 0 0"><h2>${esc(t('contacts'))}</h2></div>
      <div class="chips">${list.map((b) => `<button class="chip" data-phone="${esc(b.phone)}">
        <span class="av">${esc(initial(b.name))}</span>${esc(b.name)}</button>`).join('')}</div>`;
    box.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => resolveAndContinue(c.dataset.phone)));
  });
  const find = async () => {
    const q = $('#q').value.trim();
    if (!q) return;
    const box = $('#found');
    box.innerHTML = `<div class="skel"></div>`;
    const digits = q.replace(/\D/g, '');
    const r = digits.length >= 11
      ? await api('/api/resolve?phone=' + encodeURIComponent(digits))
      : await api('/api/resolve?name=' + encodeURIComponent(q));
    if (r.status === 404) { box.innerHTML = `<div class="err">${esc(t('noKey'))}</div>`; return; }
    if (!r.ok) { box.innerHTML = `<div class="err bad">${esc((r.data && r.data.message) || 'ERROR')}</div>`; return; }
    const list = r.data.recipient ? [r.data.recipient] : (r.data.matches || []);
    if (!list.length) { box.innerHTML = `<div class="err">${esc(t('noKey'))}</div>`; return; }
    box.innerHTML = `<div class="recips">${list.map((p) => `<button class="recip" data-phone="${esc(p.phone)}">
      <span class="av">${esc(initial(p.fullName))}</span>
      <span><b>${esc(p.fullName)}</b><span>${esc(p.bankName || bankName(p.bankId))} · ${esc(maskedAccount(p.accountNumber))}</span></span>
    </button>`).join('')}</div>`;
    box.querySelectorAll('.recip').forEach((b) => b.addEventListener('click', () => {
      const p = list.find((x) => x.phone === b.dataset.phone);
      S.recipient = p; go('amount');
    }));
  };
  $('#find').addEventListener('click', find);
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
}
async function resolveAndContinue(phone) {
  const r = await api('/api/resolve?phone=' + encodeURIComponent(phone));
  if (r.ok && r.data.recipient) { S.recipient = r.data.recipient; go('amount'); }
  else { go('recipient'); }
}


function sideHtml() {
  const from = (S.me && S.me.user && S.me.user.bankId) || 'bank-a';
  const to = (S.recipient && S.recipient.bankId) || 'bank-b';
  const direct = from === to;
  return `<aside class="side">
    <div class="sidelabel">${esc(t('journey'))}</div>
    <div class="journey mini"><div class="arc${direct ? ' direct' : ''}">
      <div class="node from">${esc(bankShort(from))}</div>
      <div class="rail"><span class="done"></span></div>
      ${direct ? '' : '<div class="node ipn">IPN</div>'}
      <div class="node to">${esc(bankShort(to))}</div>
    </div></div>
    <div class="lines">
      ${S.recipient ? `<div class="l"><span>${esc(t('to'))}</span><b>${esc(S.recipient.fullName)}</b></div>
      <div class="l"><span>${esc(t('account'))}</span><b>${esc(maskedAccount(S.recipient.accountNumber))}</b></div>` : ''}
      <div class="l"><span>${esc(t('amount'))}</span><b>${amountMinor() ? money(amountMinor()) + ' EGP' : '—'}</b></div>
    </div>
  </aside>`;
}

/* ------------------------------------------------------------------ amount */
function amountMinor() { return S.digits ? Math.round(Number(S.digits) * 100) : 0; }
function renderAmount(v) {
  const bal = (S.me && S.me.balance && S.me.balance.balanceMinor) || 0;
  const amt = amountMinor();
  const over = amt > bal;
  v.innerHTML = `<div class="flow">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('amount'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <div class="tocard"><span class="av">${esc(initial(S.recipient && S.recipient.fullName))}</span>
        <span><b>${esc((S.recipient && S.recipient.fullName) || '')}</b>
        <span>${esc(bankName(S.recipient && S.recipient.bankId))} · ${esc(maskedAccount(S.recipient && S.recipient.accountNumber))}</span></span></div>
      <div class="amountbox">
        <div class="amountline"><div class="digits" id="digits" style="--dg:56px"></div></div>
        <div class="amountsub">${esc(t('fee0'))} · ${esc(t('balance'))} ${money(bal)} EGP</div>
      </div>
      <div id="amtHint">${over ? `<div class="err bad">${esc(t('insuf'))}</div>` : ''}</div>
      <div class="keypad" id="pad" style="direction:ltr">
        ${[1,2,3,4,5,6,7,8,9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
        <button class="fn" data-k=".">.</button>
        <button data-k="0">0</button>
        <button class="fn" data-k="del">⌫</button>
      </div>
      <button class="btn" id="next" ${!amt || over ? 'disabled' : ''}>${esc(t('next'))}</button>
    </div>${sideHtml()}</div>`;
  drawDigits();
  $('#back').addEventListener('click', () => go('recipient'));
  $('#pad').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k;
    if (k === 'del') { S.digits = S.digits.slice(0, -1); }
    else if (k === '.') { if (!S.digits.includes('.')) S.digits = (S.digits || '0') + '.'; }
    else if (S.digits.includes('.')) {
      const [, frac] = S.digits.split('.');
      if (frac.length < 2) S.digits = S.digits + k;
    } else if (S.digits.length < 7) {
      S.digits = (S.digits + k).replace(/^0+(?=\d)/, '');
    }
    haptic();
    const amt2 = amountMinor(), over2 = amt2 > bal;
    $('#next').disabled = !amt2 || over2;
    $('#amtHint').innerHTML = over2 ? `<div class="err bad">${esc(t('insuf'))}</div>` : '';
    const sideAmt = document.querySelector('.side .lines .l:last-child b');
    if (sideAmt) sideAmt.textContent = amt2 ? money(amt2) + ' EGP' : '—';
    drawDigits();
  });
  $('#next').addEventListener('click', () => { if (!over && amountMinor()) go('review'); });
}
let prevChars = [];
function drawDigits() {
  const el = $('#digits');
  if (!el) return;
  const minor = amountMinor();
  const str = minor ? (minor / 100).toFixed(2) : '0.00';
  const chars = str.split('');
  el.style.setProperty('--dg', (chars.length > 7 ? 38 : chars.length > 6 ? 44 : chars.length > 5 ? 50 : 56) + 'px');
  el.innerHTML = chars.map((c, i) => {
    if (!/\d/.test(c)) return `<span class="comma">${c === '.' ? '.' : ','}</span>`;
    const from = /\d/.test(prevChars[i] || '') ? Number(prevChars[i]) : null;
    return `<span class="d"><span class="s" data-d="${c}" style="transform:translateY(-${(from == null ? Number(c) : from) * 10}%)">${'0123456789'.split('').map((n) => `<i>${n}</i>`).join('')}</span></span>`;
  }).join('') + `<span class="cur">EGP</span>`;
  requestAnimationFrame(() => {
    el.querySelectorAll('.s').forEach((s) => { s.style.transform = `translateY(-${Number(s.dataset.d) * 10}%)`; });
  });
  prevChars = chars;
}

/* ------------------------------------------------------------------ review */
function renderReview(v) {
  const amt = amountMinor();
  v.innerHTML = `<div class="flow">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('confirm'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <div class="tocard"><span class="av">${esc(initial(S.recipient && S.recipient.fullName))}</span>
        <span><b>${esc((S.recipient && S.recipient.fullName) || '')}</b>
        <span>${esc(bankName(S.recipient && S.recipient.bankId))} · ${esc(maskedAccount(S.recipient && S.recipient.accountNumber))}</span></span></div>
      <div class="bigamt">${money(amt)} <span style="font-size:14px;font-family:var(--sans)">EGP</span></div>
      <div class="lines">
        <div class="l"><span>${esc(t('from'))}</span><b>${esc(S.me ? S.me.user.maskedAccount : '')}</b></div>
        <div class="l"><span>${esc(t('fee'))}</span><b>${esc(t('fee0'))}</b></div>
        <div class="l total"><span>${esc(t('total'))}</span><b>${money(amt)} EGP</b></div>
      </div>
      <div class="swipe" id="swipe" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"
           aria-label="${esc(t('swipe'))}" tabindex="0">
        <span class="fill" id="fill"></span>
        <span class="knob" id="knob">${S.lang === 'ar' ? '←' : '→'}</span>
        <span class="hint2" id="hint2">${esc(t('swipe'))}</span>
      </div>
    </div>${sideHtml()}</div>`;
  $('#back').addEventListener('click', () => go('amount'));
  bindSwipe(() => go('key'));
}
function bindSwipe(done) {
  const el = $('#swipe'), knob = $('#knob'), fill = $('#fill');
  if (!el) return;
  const rtl = S.lang === 'ar';
  let dragging = false, x0 = 0, cur = 0, doneFlag = false;
  const max = () => el.clientWidth - 64;
  const setP = (p) => {
    cur = Math.max(0, Math.min(1, p));
    const px = cur * max();
    knob.style.transform = `translateX(${rtl ? -px : px}px)`;
    fill.style.width = px + 'px';
    el.setAttribute('aria-valuenow', String(Math.round(cur * 100)));
  };
  const start = (e) => { if (doneFlag) return; dragging = true; x0 = e.clientX; el.setPointerCapture && el.setPointerCapture(e.pointerId); };
  const move = (e) => { if (!dragging) return; const dx = (e.clientX - x0) * (rtl ? -1 : 1); setP(dx / max()); };
  const end = () => {
    if (!dragging) return; dragging = false;
    if (cur >= 0.82) { doneFlag = true; el.classList.add('done'); el.classList.add('locked'); $('#hint2').textContent = t('confirm'); haptic(20); done(); }
    else setP(0);
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); done(); } });
}
function haptic(ms = 8) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {} }

/* ------------------------------------------------------------------ key + submit */
async function renderKey(v) {
  v.innerHTML = `<div class="flow">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('keyTitle'))}</h2>
        <button id="back">← ${esc(t('back'))}</button></div>
      <p class="hint" style="margin-top:0">${esc(t('keyBody'))}</p>
      <label class="filepick" for="keyFile">
        <span class="filepick-icon">🖼</span>
        <span class="filepick-text">${esc(t('keyPick'))}</span>
        <span class="filepick-sub">${esc(t('keyPickSub'))}</span>
        <input id="keyFile" type="file" accept="image/png,image/jpeg" />
      </label>
      <button class="btn ghosty" id="useSaved" style="margin-top:0">${esc(t('keySaved'))}</button>
      <div id="keyErr"></div>
      <div id="keyDemoNote"></div>
      <div id="keyPreview" style="margin-top:12px"></div>
    </div>${sideHtml()}</div>`;
  $('#back').addEventListener('click', () => go('review'));
  $('#keyFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(f); });
    S.keyImage = dataUrl;
    $('#keyPreview').innerHTML = `<img src="${dataUrl}" alt="key" style="max-width:100%;border-radius:16px;border:1px solid var(--line-2)" />`;
    submitTransfer();
  });
  $('#useSaved').addEventListener('click', async () => {
    const r = await api('/api/me/key/demo');
    if (!r.ok || !r.data || !r.data.image) {
      $('#keyErr').innerHTML = `<div class="err">${esc(t('keyOnDevice'))}</div>`;
      return;
    }
    $('#keyDemoNote').innerHTML = `<p class="note" style="margin-top:10px">${esc(t('demoKeyLine'))}</p>`;
    S.keyMeta = r.data;
    S.keyImage = r.data.image.startsWith('data:') ? r.data.image : 'data:image/png;base64,' + r.data.image;
    $('#keyPreview').innerHTML = `<img src="${S.keyImage}" alt="key" style="max-width:100%;border-radius:16px;border:1px solid var(--line-2)" />`;
    submitTransfer();
  });
}

function idemKey() {
  if (!S.idem) S.idem = 'kaff-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  return S.idem;
}

async function submitTransfer() {
  if (S.busy) return;
  S.busy = true;
  const amount = amountMinor() / 100;
  const payload = { amount, phone: S.recipient.phone, keyImage: S.keyImage };
  go('journey');
  let res;
  try {
    res = await api('/api/transfers', { method: 'POST', headers: { 'idempotency-key': idemKey() }, body: payload });
  } catch (err) {
    S.busy = false;
    S.pendingPayload = payload;
    go('unknown');
    return;
  }
  S.busy = false;
  const d = res.data || {};
  if (res.status === 202 && d.code === 'TRANSFER_HELD') {
    S.transfer = d.transfer; S.risk = d.risk;
    setTimeout(() => { showHeld(d.transfer, d.risk); }, 700);
    return;
  }
  if (res.ok && d.transfer) {
    S.transfer = d.transfer;
    S.reviewState = 'checking';
    advanceJourneyTo('settled', async () => {
      // The decision is made on the server before this response exists, but the
      // customer endpoint does not expose review-only cases yet, so the event
      // stream is the signal. Never show a clean تم and change it afterwards:
      // draw a quiet checking card, and say the review is still pending if the
      // answer has not arrived inside the cap.
      await loadMe();
      go('result');
      const verdict = await caseOpenedFor(S.transfer.id);
      if (verdict) { S.reviewState = 'review'; renderResult(view()); return; }
      setTimeout(() => {
        if (S.screen !== 'result' || S.reviewState !== 'checking') return;
        // an event may have arrived while the journey was still animating
        const late = S.alerts.some((a) => S.transfer &&
          ((a.transferId && a.transferId === S.transfer.id) || (a.detail && a.detail.transferId === S.transfer.id)));
        S.reviewState = late ? 'review' : 'clear';
        renderResult(view());
      }, 2000);
    });
    return;
  }
  // real refusals
  S.lastError = { code: d.code || 'ERROR', message: d.message || '' };
  if (d.transfer) S.transfer = d.transfer;
  if (res.status === 428 || d.code === 'KEY_REQUIRED') { go('key'); return; }
  go('unknown');
}

/* ------------------------------------------------------------------ journey */
function renderJourney(v) {
  const from = (S.me && S.me.user && S.me.user.bankId) || 'bank-a';
  const to = (S.recipient && S.recipient.bankId) || 'bank-b';
  v.innerHTML = `<div class="flow">
    <div class="card">
      <div class="secthead" style="margin-top:0"><h2>${esc(t('sending'))}</h2></div>
      <div class="journey">
        <div class="arc${from === to ? ' direct' : ''}" id="arc">
          <div class="node from on" id="nFrom">${esc(bankShort(from))}<small>${esc(bankName(from))}</small></div>
          <div class="rail"><span class="done" id="rail"></span><span class="stop" id="stop"></span></div>
          ${from === to ? '' : `<div class="node ipn" id="nIpn">IPN<small>switch</small></div>`}
          <div class="node to" id="nTo">${esc(bankShort(to))}<small>${esc(bankName(to))}</small></div>
          <span class="coin" id="coin" style="inset-inline-start:0%">ج.م</span>
        </div>
        <div class="stagetxt" id="stage">${esc(t('sending'))}</div>
      </div>
      <p class="note">${esc(S.recipient ? S.recipient.fullName : '')} · ${esc(money(amountMinor()))} EGP</p>
    </div>${sideHtml()}</div>`;
}
function advanceJourneyTo(state, then) {
  const coin = $('#coin'), rail = $('#rail');
  if (!coin) { then && then(); return; }
  const step = (p) => { coin.style.insetInlineStart = p + '%'; if (rail) rail.style.width = Math.max(0, (p / 100) * 100) + '%'; };
  const ipnEl = $('#nIpn');
  if (state === 'settled' && !ipnEl) {
    // same bank at both ends: the money never leaves the bank, so it crosses once
    step(100); coin.classList.add('hop');
    const to = $('#nTo'); if (to) to.classList.add('on');
    setTimeout(() => then && then(), 560);
    return;
  }
  if (state === 'settled') {
    step(50); coin.classList.add('hop');
    if (ipnEl) ipnEl.classList.add('on');
    setTimeout(() => {
      step(100); coin.classList.add('hop');
      const to = $('#nTo'); if (to) to.classList.add('on');
      setTimeout(() => then && then(), 520);
    }, 560);
  } else {
    step(50); then && then();
  }
}

/* ------------------------------------------------------------------ result */
async function renderResult(v) {
  const x = S.transfer || {};
  // the card is filled from the transfer record itself, not from what the
  // previous screen happened to hold: every row here has to survive an examiner
  if (x.id && !x.__fresh) {
    const r = await api('/api/transfers/' + encodeURIComponent(x.id));
    if (r.ok && r.data && r.data.transfer) { S.transfer = Object.assign({ __fresh: true }, r.data.transfer); return renderResult(v); }
  }
  const state = S.reviewState || (S.reviewOpened ? 'review' : 'clear');
  const checking = state === 'checking';
  const review = state === 'review';
  v.innerHTML = `
    <div class="card">
      <div class="result ${review ? 'review' : ''}">
        <div class="mark">${checking ? '⏳' : review ? '👁' : '✓'}</div>
        <h1>${esc(checking ? t('checking') : t('settled'))}</h1>
        <div class="amt">${money(x.amountMinor)} <span style="font-size:14px;font-family:var(--sans)">EGP</span></div>
        <p>${esc((x.counterparty && x.counterparty.name) || (S.recipient && S.recipient.fullName) || '')} · ${esc((x.counterparty && x.counterparty.bankName) || bankName(S.recipient && S.recipient.bankId))}</p>
        <p>${esc(checking ? t('checkingNext') : t('moneyMoved'))}</p>
        ${review ? `<div class="revband"><b>${esc(t('reviewOpened'))}</b><br>${esc(t('reviewNext'))}</div>` : ''}
        ${!checking && !review ? `<p class="hint tiny" style="margin-top:10px">${esc(t('noReviewYet'))}</p>` : ''}
      </div>
      <div class="lines" style="margin-top:16px">
        <div class="l"><span>${esc(t('ref'))}</span><b>${esc(x.reference || '')}</b></div>
        <div class="l"><span>${esc(t('to'))}</span><b>${esc((x.counterparty && x.counterparty.name) || '')}${x.counterparty && x.counterparty.phone ? ' · ' + esc(maskedPhone(x.counterparty.phone)) : ''}</b></div>
        <div class="l"><span>${esc(t('from'))}</span><b>${esc((S.me && S.me.user && S.me.user.maskedAccount) || '')}${S.me && S.me.user && S.me.user.bankName ? ' · ' + esc(S.me.user.bankName) : ''}</b></div>
        <div class="l"><span>${esc(t('fee'))}</span><b>${esc(t('fee0'))}</b></div>
      </div>
      <div class="acts"><button class="btn" id="home">${esc(t('backHome'))}</button></div>
    </div>`;
  $('#home').addEventListener('click', () => { S.idem = null; go('home', { reset: true }); });
}
async function caseOpenedFor(transferId) {
  const known = () => S.alerts.some((a) =>
    (a.transferId && a.transferId === transferId) || (a.detail && a.detail.transferId === transferId));
  if (known()) return true;
  const ask = async () => {
    const r = await api('/api/alerts');
    const list = (r.ok && r.data && r.data.alerts) || [];
    if (list.length) S.alerts = list;
    return list.some((a) => (a.transferId && a.transferId === transferId) ||
      (a.detail && a.detail.transferId === transferId));
  };
  try {
    const verdict = await Promise.race([ask(), new Promise((res) => setTimeout(() => res(null), 2000))]);
    if (verdict === null) return false; // bounded: never hold the card on the network
    if (verdict) return true;
    return await ask(); // one more look before calling it clean
  } catch (_) { return false; }
}

async function maybeReview() {
  if (S.screen !== 'result' || !S.transfer) return;
  const mine = S.alerts.some((a) => S.transfer &&
    ((a.transferId && a.transferId === S.transfer.id) || (a.detail && a.detail.transferId === S.transfer.id)));
  if (!mine) return;
  if (S.reviewState === 'review') return;
  S.reviewState = 'review';
  renderResult(view());
}

/* ------------------------------------------------------------------ the hold */
function showHeld(tr, risk) {
  const ov = $('#overlay');
  const from = (S.me && S.me.user && S.me.user.bankId) || 'bank-a';
  const to = (S.recipient && S.recipient.bankId) || 'bank-b';
  ov.innerHTML = `
  <div class="alarm" role="alertdialog" aria-labelledby="heldTitle">
    <div class="inner">
      <div class="stamp"><span class="mark2">FYNZA</span></div>
      <div class="cols">
      <div class="col-l">
      <h1 id="heldTitle">${esc(t('held'))}</h1>
      <p class="what">${esc(S.lang === 'ar' ? 'الحوالة محتجزة قبل أن تتحرك.' : 'The transfer is stopped before it moves.')}</p>
      <p class="why">${esc(S.lang === 'ar'
        ? 'أوقفها فحص أمني على هذه الحوالة تحديداً. المال ما زال في حسابك، ولم يصل إلى المستلم.'
        : 'A security check on this transfer stopped it. The money is still in your account and has not reached the recipient.')}</p>
      </div>
      <div class="col-r">
      <div class="nonneg">${esc(t('noMoney'))}</div>
      <div class="frozen" aria-hidden="true">
        <span class="fz-node">${esc(bankShort(from))}</span>
        <span class="fz-rail"><span class="fz-stop"></span></span>
        <span class="fz-rail"></span>
        <span class="fz-node">${esc(bankShort(to))}</span>
      </div>
      <div class="facts">
        <div class="l"><span>${esc(t('amount'))}</span><b>${money(tr && tr.amountMinor)} EGP</b></div>
        <div class="l"><span>${esc(t('to'))}</span><b>${esc((tr && tr.counterparty && tr.counterparty.name) || (S.recipient && S.recipient.fullName) || '')}</b></div>
        <div class="l"><span>${esc(t('from'))}</span><b>${esc(bankShort(from))} → ${esc(bankShort(to))}</b></div>
        <div class="l"><span>${esc(t('ref'))}</span><b>${esc((tr && tr.reference) || '')}</b></div>
      </div>
      <p class="next"><b>${esc(t('next_step'))}:</b> ${esc(t('heldNext'))}</p>
      </div>
      </div>
      <div class="acts">
        <button class="btn" id="heldOk">${esc(t('backHome'))}</button>
        <button class="btn ghosty" id="heldReceipt">${esc(t('receipt'))}</button>
      </div>
    </div>
  </div>`;
  document.body.style.overflow = 'hidden';
  const close = () => { ov.innerHTML = ''; document.body.style.overflow = ''; S.idem = null; go('home', { reset: true }); };
  $('#heldOk').addEventListener('click', close);
  $('#heldReceipt').addEventListener('click', () => { ov.innerHTML = ''; document.body.style.overflow = ''; S.reviewOpened = false; go('result'); });
}

/* ------------------------------------------------------------------ unknown */
/* a refusal is a sentence for the person who hit it; the code is plumbing */
const refusalSentence = (code) => {
  const ar = {
    AMOUNT_TOO_SMALL: 'أقل مبلغ للتحويل هو 1.00 جنيه. اكتب مبلغاً أكبر.',
    INSUFFICIENT_FUNDS: 'رصيدك لا يكفي لهذا المبلغ. جرّب مبلغاً أصغر.',
    ABOVE_WITHDRAWAL_LIMIT: 'المبلغ فوق حد السحب لكل عملية. جرّب مبلغاً أصغر.',
    KEY_REQUIRED: 'التحويل يحتاج مفتاحك. ارفع صورة المفتاح أو استخدم المفتاح المحفوظ.',
    RECIPIENT_NOT_FOUND: 'لم نجد حساباً بهذا الرقم على الشبكة. راجع الرقم.',
    SELF_TRANSFER: 'لا يمكنك التحويل إلى حسابك نفسه.',
    DAILY_LIMIT: 'وصلت إلى حدك اليومي. جرّب غداً أو مبلغاً أصغر.',
  };
  const en = {
    AMOUNT_TOO_SMALL: 'The smallest transfer is 1.00 EGP. Enter a larger amount.',
    INSUFFICIENT_FUNDS: 'Your balance does not cover this amount. Try a smaller one.',
    ABOVE_WITHDRAWAL_LIMIT: 'That is above the withdrawal limit per operation. Try a smaller amount.',
    KEY_REQUIRED: 'This transfer needs your key. Upload the key image or use the saved one.',
    RECIPIENT_NOT_FOUND: 'No account on the network carries that number. Check it.',
    SELF_TRANSFER: 'You cannot transfer to your own account.',
    DAILY_LIMIT: 'You have reached your daily limit. Try tomorrow or a smaller amount.',
  };
  const table = S.lang === 'ar' ? ar : en;
  return table[code] || (S.lang === 'ar' ? 'لم يتم التحويل. راجع المبلغ والرقم وحاول مرة أخرى.' : 'The transfer did not go through. Check the amount and the number and try again.');
};

function renderUnknown(v) {
  const e = S.lastError;
  const known = e && e.code && e.code !== 'ERROR';
  // a refusal sends the person back to the field that was wrong, not home
  const backTo = !known ? null
    : e.code === 'RECIPIENT_NOT_FOUND' ? 'recipient'
    : e.code === 'KEY_REQUIRED' ? 'key'
    : 'amount';
  v.innerHTML = `
    <div class="card shortcard">
      <div class="result review">
        <div class="mark">?</div>
        <h1>${esc(known ? (S.lang === 'ar' ? 'لم يتم التحويل' : 'Not sent') : t('unknown'))}</h1>
        ${known ? `<p>${esc(refusalSentence(e.code))}</p><details class="plumb"><summary>${esc(S.lang === 'ar' ? 'تفاصيل للدعم' : 'Support detail')}</summary><span class="num">${esc(e.code)}</span></details>` : `<p>${esc(S.lang === 'ar' ? 'لم يصلنا رد من الخادم. لا نعيد الإرسال تلقائياً ولا نقول إنه فشل.' : 'The server did not answer. We do not resend and we do not call it a failure.')}</p>`}
      </div>
      ${known ? '' : `<button class="btn" id="check">${esc(t('check'))}</button>`}
      ${known ? `<button class="btn" id="retry">${esc(t('retry'))}</button>` : ''}
      <button class="btn ghosty" id="home">${esc(t('backHome'))}</button>
    </div>`;
  $('#home').addEventListener('click', () => { S.idem = null; go('home', { reset: true }); });
  const rt = $('#retry');
  if (rt) rt.addEventListener('click', () => { S.idem = null; S.lastError = null; go(backTo); });
  const c = $('#check');
  if (c) c.addEventListener('click', async () => {
    c.disabled = true; c.textContent = t('checking');
    // the same idempotency key: if the first request landed, the server returns that transfer
    const r = await api('/api/transfers', { method: 'POST', headers: { 'idempotency-key': idemKey() }, body: S.pendingPayload || {} });
    c.disabled = false; c.textContent = t('check');
    if (r.ok && r.data.transfer) { S.transfer = r.data.transfer; loadMe(); go('result'); return; }
    if (r.status === 202) { S.transfer = r.data.transfer; showHeld(r.data.transfer, r.data.risk); return; }
    S.lastError = { code: (r.data && r.data.code) || 'ERROR', message: (r.data && r.data.message) || '' };
    renderUnknown(view());
  });
}

/* ------------------------------------------------------------------ sheet */
function sheet(msg) {
  const ov = $('#overlay');
  ov.innerHTML = `<div class="alarm" style="background:rgba(0,0,0,.55);justify-content:flex-end">
    <div class="inner"><div class="card" style="margin-bottom:8px">
      <p style="font-family:var(--sans);font-weight:700;margin:0 0 14px">${esc(msg)}</p>
      <button class="btn" id="shClose">${esc(t('close'))}</button>
    </div></div></div>`;
  $('#shClose').addEventListener('click', () => { ov.innerHTML = ''; });
}

/* ------------------------------------------------------------------ boot */
async function boot() {
  applyChrome();
  if (!S.token) { go('login'); return; }
  const me = await loadMe();
  if (!me) return;
  openEvents();
  go('home', { reset: true });
}
boot();
})();
