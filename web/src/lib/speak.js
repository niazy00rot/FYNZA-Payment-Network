/**
 * The console says a hold out loud, in Arabic, once per hold.
 *
 * A room full of holds must not turn into a room full of voices, so this speaks
 * one sentence at a time: while the voice is busy the newest sentence waits in a
 * single slot, and a sentence for the same account within a few seconds replaces
 * the one waiting rather than joining it. It can be muted, and the choice sticks.
 */

const MUTE_KEY = 'fynza.speak.muted';

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export const isMuted = () => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};

export const setMuted = (muted) => {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* a browser that will not remember is not a reason to fail */
  }
  if (muted && speechSupported()) window.speechSynthesis.cancel();
};

const RULE_AR = {
  MANY_SENDERS_ONE_ACCOUNT: 'حسابات كتير باعتت لنفس الحساب',
  SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: 'حساب واحد بيبعت لحسابات كتير',
  YOUNG_ACCOUNT_LARGE_TRANSFER: 'حساب جديد عمل تحويل كبير',
  CIRCULAR_FLOW: 'فلوس راجعة لنفس الحساب في دايرة',
  SMURFING: 'مبالغ صغيرة متقسمة تحت الحد',
  PASS_THROUGH: 'فلوس داخلة وخارجة في ثواني',
  DORMANT_ACCOUNT_WAKES: 'حساب نايم صحى بمبلغ كبير',
  NEW_ACCOUNT_LARGE_TRANSFER: 'حساب جديد عمل تحويل كبير',
  RAPID_DRAIN: 'فلوس كبيرة دخلت الحساب وطلعت تاني في دقايق',
  SAME_DAY_CLUSTER: 'حسابات اتفتحت نفس اليوم وبتتبعت لبعض',
  THRESHOLD_AVOIDANCE: 'مبالغ تحت الحد بشوية وبتتكرر',
  NEW_BENEFICIARY_LARGE_FIRST: 'أول تحويل لمستفيد جديد وبمبلغ كبير',
  REPEATED_IDENTICAL_AMOUNT: 'نفس المبلغ بالظبط بيتكرر لناس مختلفة',
  REPEATED_ROUTE: 'تحويلات كتير لنفس المستفيد',
  REPEATED_FAILURES: 'محاولات فاشلة ورا بعض',
  UNUSUAL_HOUR: 'حركة في وقت متأخر من الليل',
  RISK_MODEL_HOLD: 'الموديل القديم',
};

/**
 * One short Arabic sentence: who, how much, and why it stopped. A name written
 * in Latin letters is read out as its account number instead, because an Arabic
 * voice mangles it and the number is what an operator types anyway.
 */
export function holdSentence(hold, nameOf) {
  // the account whose money is stopped is the one that sent it, not the one receiving
  const account = String(hold.accountNumber || hold.toAccount || '');
  const rawName = nameOf ? String(nameOf(account) || '') : '';
  const who = /[\u0600-\u06FF]/.test(rawName) ? rawName : `رقم ${account.slice(-6)}`;
  const amount = Math.round((hold.amountMinor || 0) / 100).toLocaleString('en-US');
  return `تنبيه. تحويل محجوز على حساب ${who} بمبلغ ${amount} جنيه. ${whySentence(hold)}`;
}

/** The number the rule saw, read back out of its own sentence. */
const countIn = (reason, pattern) => {
  const match = String(reason || '').match(pattern);
  return match ? Number(match[1]) : null;
};

const arabicCount = (n, one, few, many) => (n === 1 ? one : n === 2 ? few : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`);

/**
 * The reason, said in Arabic the way a person would say it, never as a rule
 * name. Where the rule counted something, the count goes in the sentence.
 */
export function whySentence(hold) {
  const reason = String((hold.reasons && hold.reasons[0]) || '');
  const amount = Math.round((hold.amountMinor || 0) / 100).toLocaleString('en-US');
  switch (hold.rule) {
    case 'MANY_SENDERS_ONE_ACCOUNT': {
      const n = countIn(reason, /^(\d+) different accounts/);
      return `السبب: ${n ? arabicCount(n, 'حساب واحد', 'حسابين', 'حسابات') : 'حسابات كتير'} مختلفة بعتوا لنفس الحساب في عشر دقايق، وده شكل حساب بيلمّ فلوس.`;
    }
    case 'CIRCULAR_FLOW':
      return 'السبب: الفلوس رجعت لنفس الحساب اللي طلعت منه، وده معناه إن حد بيحاول يخفي مصدرها.';
    case 'YOUNG_ACCOUNT_LARGE_TRANSFER':
    case 'NEW_ACCOUNT_LARGE_TRANSFER': {
      const days = countIn(reason, /account is ([\d.]+) days old/);
      const age = days === null ? 'لسه جديد' : days < 1 ? 'عمره أقل من يوم' : days < 2 ? 'عمره يوم' : `عمره ${Math.round(days)} يوم`;
      return `السبب: الحساب ${age} وعمل تحويل ${amount} جنيه، وده مش طبيعي لحساب جديد.`;
    }
    case 'SMURFING': {
      const n = countIn(reason, /^(\d+) payments of under/);
      return `السبب: ${n ? arabicCount(n, 'تحويل صغير', 'تحويلين صغيرين', 'تحويلات صغيرة') : 'تحويلات صغيرة'} مجموعهم فوق الحد، وده تقسيم مقصود عشان يتجنب التنبيه.`;
    }
    case 'PASS_THROUGH':
      return 'السبب: الحساب استلم الفلوس وبعتهم في دقايق، فهو ماسورة مش صاحب فلوس.';
    case 'DORMANT_ACCOUNT_WAKES':
      return `السبب: الحساب كان ساكت يوم كامل وفجأة بعت ${amount} جنيه.`;
    case 'SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS': {
      const n = countIn(reason, /paid (\d+) different accounts/);
      return `السبب: ${n ? arabicCount(n, 'حساب واحد', 'حسابين', 'حسابات') : 'حسابات كتير'} مختلفة استلموا من نفس الحساب في عشر دقايق، وده شكل حساب متسرب.`;
    }
    case 'RAPID_DRAIN':
      return 'السبب: مبلغ كبير دخل الحساب وطلع منه تاني في دقايق، وده فلوس بتتسحب بسرعة مش بتقعد.';
    case 'SAME_DAY_CLUSTER': {
      const n = countIn(reason, /^(\d+) accounts opened/);
      return `السبب: ${n ? arabicCount(n, 'حساب', 'حسابين', 'حسابات') : 'حسابات'} اتفتحوا نفس اليوم وبيتبعتوا لبعض، وده مجموعة اتبنت مع بعض.`;
    }
    case 'THRESHOLD_AVOIDANCE':
      return 'السبب: مبالغ واقفة تحت الحد بشوية وبتتكرر، وده تجنّب مقصود للحد.';
    case 'NEW_BENEFICIARY_LARGE_FIRST':
      return `السبب: أول تحويل لمستفيد جديد كان ${amount} جنيه، وده مش أول تحويل طبيعي.`;
    case 'REPEATED_IDENTICAL_AMOUNT': {
      const n = countIn(reason, /gone to (\d+) different accounts/);
      return `السبب: نفس المبلغ بالظبط اتبعت لـ${n ? arabicCount(n, 'حساب', 'حسابين', 'حسابات') : 'ناس'} مختلفة، وده توزيع فلوس.`;
    }
    case 'REPEATED_ROUTE': {
      const n = countIn(reason, /^(\d+) payments went/);
      return `السبب: ${n ? arabicCount(n, 'تحويل', 'تحويلين', 'تحويلات') : 'تحويلات كتير'} لنفس المستفيد في يوم واحد.`;
    }
    case 'REPEATED_FAILURES': {
      const n = countIn(reason, /^(\d+) payments from this account were/);
      return `السبب: ${n ? arabicCount(n, 'محاولة فاشلة', 'محاولتين فاشلتين', 'محاولات فاشلة') : 'محاولات فاشلة'} ورا بعض من نفس الحساب.`;
    }
    case 'UNUSUAL_HOUR':
      return 'السبب: التحويل حصل في وقت متأخر من الليل، وده وقت مفيش فيه حركة طبيعية.';
    case 'RISK_MODEL_HOLD':
      return 'السبب: الموديل القديم كان بيوقف الحالة دي، والقواعد الجديدة بتراجعها.';
    default:
      return 'السبب: القواعد الأمنية وقفت التحويل ده للمراجعة.';
  }
}


/**
 * The server's voice, for a machine with no Arabic voice of its own.
 *
 * Same queue rules as the browser path: one sentence at a time, the newest
 * replaces the one waiting, and nothing repeats inside eight seconds. The
 * audio is fetched once per sentence and the server caches it by its text.
 */
let serverSlot = null;
let serverBusy = false;

const drainServer = () => {
  if (serverBusy || !serverSlot) return;
  const next = serverSlot;
  serverSlot = null;
  serverBusy = true;
  let url = null;
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    serverBusy = false;
    if (url) URL.revokeObjectURL(url);
    drainServer();
  };
  fetch(`/api/admin/tts?text=${encodeURIComponent(next.text)}`, { credentials: 'include' })
    .then((res) => {
      if (!res.ok) throw new Error(`tts ${res.status}`);
      return res.blob();
    })
    .then((blob) => {
      url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = finish;
      audio.onerror = finish;
      lastSpoken = { key: next.key, at: Date.now() };
      return audio.play();
    })
    .catch(() => finish());
};

/* The recorded voice: one clip per rule, shipped with the app, for machines
 * that have no Arabic voice of their own. Same queue and mute switch as the
 * spoken path: one sentence at a time, the newest replaces the one waiting. */
let clipSlot = null;
let clipBusy = false;

let voiceEl = null;
// a tenth of a second of silence: playing it on the first click unlocks audio
// for this page, so a hold that arrives while nobody is touching the console
// still gets heard instead of being swallowed by the autoplay rule
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=';

const el = () => {
  if (!voiceEl) voiceEl = new Audio();
  return voiceEl;
};

/** Call once when the console mounts: the first click or key anywhere arms it. */
export function armAudioUnlock() {
  if (typeof document === 'undefined') return;
  const once = () => {
    document.removeEventListener('pointerdown', once);
    document.removeEventListener('keydown', once);
    try {
      const audio = el();
      audio.muted = true;
      audio.src = SILENT_WAV;
      audio.play().then(() => { audio.muted = false; }).catch(() => { audio.muted = false; });
    } catch {
      /* a browser that refuses even this still has the banner */
    }
  };
  document.addEventListener('pointerdown', once, { once: true });
  document.addEventListener('keydown', once, { once: true });
}

const playOne = (src) =>
  new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const audio = el();
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.muted = false;
      audio.src = src;
      audio.play().catch(() => finish(false));
    } catch {
      finish(false);
    }
  });

const drainClip = async () => {
  if (clipBusy || !clipSlot) return;
  const next = clipSlot;
  clipSlot = null;
  clipBusy = true;
  const spokeRule = await playOne(`/voice/${next.rule || 'GENERIC_ALERT'}.mp3`);
  if (!spokeRule) {
    const spokeGeneric = await playOne('/voice/GENERIC_ALERT.mp3');
    if (!spokeGeneric) speakOnServer(next.text, next.key);
  }
  clipBusy = false;
  drainClip();
};

/** Say it with the bundled clip for this rule, then the generic clip, then the
 *  server voice, and let the caller keep the banner as the last resort. */
export function speakClip(rule, text, key = '') {
  if (isMuted()) return false;
  clipSlot = { rule, text, key };
  drainClip();
  return true;
}

/** Ask our backend to say it. False when it cannot even be attempted. */
export function speakOnServer(text, key = '') {
  if (!text || isMuted()) return false;
  serverSlot = { text, key };
  drainServer();
  return true;
}

let pending = null;
let speaking = false;
let lastSpoken = { key: '', at: 0 };

/** True only when the machine can actually read Arabic out loud. */
export const hasArabicVoice = () => {
  if (!speechSupported()) return false;
  const voices = window.speechSynthesis.getVoices() || [];
  return voices.some((voice) => /^ar/i.test(voice.lang));
};

const pickVoice = () => {
  if (!speechSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  return (
    voices.find((voice) => /^ar[-_]?EG/i.test(voice.lang)) ||
    voices.find((voice) => /^ar/i.test(voice.lang)) ||
    null
  );
};

const drain = () => {
  if (!speechSupported() || speaking || !pending) return;
  const next = pending;
  pending = null;
  const utterance = new SpeechSynthesisUtterance(next.text);
  utterance.lang = 'ar-EG';
  const voice = pickVoice();
  if (voice) utterance.voice = voice;
  utterance.rate = 1;
  utterance.pitch = 1;
  speaking = true;
  // a browser that never fires onend (no audio device, a swallowed utterance)
  // must not silence the rest of the night, so the slot frees itself
  const watchdog = setTimeout(() => {
    speaking = false;
    drain();
  }, 12000);
  const done = () => {
    clearTimeout(watchdog);
    speaking = false;
    drain();
  };
  utterance.onend = done;
  utterance.onerror = done;
  lastSpoken = { key: next.key, at: Date.now() };
  window.speechSynthesis.speak(utterance);
};

/** Say it, unless it was already said a moment ago or the console is muted. */
export function announceHold(hold, nameOf) {
  const text = holdSentence(hold, nameOf);
  const key = String(hold.id ?? hold.toAccount ?? '');
  if (key && lastSpoken.key === key && Date.now() - lastSpoken.at < 8000) return { spoken: false, reason: 'repeat', text };
  // Arabic read by an English voice is gibberish, so a machine without an
  // Arabic voice says nothing at all and the caller shows the sentence instead
  if (!speechSupported() || !hasArabicVoice()) return { spoken: false, reason: 'no-arabic-voice', text };
  if (isMuted()) return { spoken: false, reason: 'muted', text };
  pending = { key, text };
  drain();
  return { spoken: true, text };
}

/** For a test or a demo: exactly what it would say, without saying it. */
export function previewHoldSentence(hold, nameOf) {
  return holdSentence(hold, nameOf);
}
