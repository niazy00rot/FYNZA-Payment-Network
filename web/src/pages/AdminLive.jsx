import { Icon } from '../components/Icon';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi, api } from '../api';
import { askQuestion, reconciliationAnswer, ASK_EXAMPLES } from '../lib/askArabic';
import { compareWindow } from '../lib/compare';
import { announceHold, isMuted, setMuted, speechSupported, hasArabicVoice, speakOnServer, speakClip, armAudioUnlock } from '../lib/speak';

/**
 * The projector screen. Every beam is a row in the transfers table and every
 * alert is a row in security_alerts: nothing here is invented, and a rerun of
 * the same minute draws the same picture. It reads one snapshot endpoint on a
 * timer, so it adds no work to the transfer path.
 */

const ADMIN_NAV = [
  ['/admin/dashboard', 'Dashboard'],
  ['/admin/live', 'Live'],
  ['/admin/incidents', 'Correlation'],
  ['/admin/questions', 'Questions'],
  ['/admin/users', 'Users'],
  ['/admin/logs', 'Logs'],
  ['/admin/transfers', 'Transfers'],
  ['/admin/reconciliation', 'Reconciliation'],
];

const BANKS = [
  { id: 'bank-a', name: 'Nile', colour: 'var(--accent-color)' },
  { id: 'bank-b', name: 'Horizon', colour: '#9A5B00' },
  { id: 'bank-c', name: 'Delta', colour: 'var(--accent-color)' },
  { id: 'bank-d', name: 'Pyramid', colour: '#BE3327' },
  { id: 'bank-e', name: 'Sahara', colour: '#0E7490' },
];

// node centres inside a 1400 x 700 stage, a wide ellipse around (700, 360)
const NODES = {
  'bank-a': { x: 700, y: 185 },
  'bank-b': { x: 1176, y: 306 },
  'bank-c': { x: 1006, y: 502 },
  'bank-d': { x: 394, y: 502 },
  'bank-e': { x: 224, y: 306 },
};

// the same board arranged for a phone: five banks in a column, no ellipse
const PHONE_NODES = {
  'bank-a': { x: 198, y: 52 },
  'bank-b': { x: 92, y: 158 },
  'bank-c': { x: 304, y: 158 },
  'bank-d': { x: 104, y: 268 },
  'bank-e': { x: 292, y: 268 },
};

const DESKTOP_L = {
  narrow: false,
  nodes: NODES,
  nodeR: 62,
  rings: [92, 122],
  board: { vb: '0 0 1400 700', w: 1400, h: 700 },
  boardBox: { position: 'absolute', left: 64, top: 150, width: 1400, height: 700 },
  legendPos: { position: 'absolute', right: 0, bottom: 8 },
  labelSize: 21,
  countSize: 13,
  h1: 46,
  sub: 19,
};

// a 420-wide column: nothing is scaled down, so the type stays at its own size
const PHONE_L = {
  narrow: true,
  nodes: PHONE_NODES,
  nodeR: 36,
  rings: [50, 62],
  board: { vb: '0 0 396 440', w: 396, h: 440 },
  boardBox: { position: 'relative', width: '100%', height: 440 },
  legendPos: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  labelSize: 12.5,
  countSize: 10,
  h1: 26,
  sub: 13,
};

const NODE_R = 62;
const RING_1 = 92;
const RING_2 = 122;
const PER_RING = 12;
const POLL_MS = 2000;
const LIVE_WINDOW_MS = 16000;
const BEAM_MS = 1600;
const BEAM_HOLD_MS = 12000;
const BEAM_FADE_MS = 2000;
const HOLD_STOP = 0.44;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const money = (minor) => (minor / 100).toLocaleString('en-EG', { maximumFractionDigits: 0 });
const compact = (minor) => {
  const value = minor / 100;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return String(Math.round(value));
};
const ruleWords = (rule) => {
  const words = String(rule ?? '').replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const clock = (date) => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/* ---- graph design tokens: every thread drawing is built from these and nothing else ---- */
const G = {
  nodeRadius: 56,
  centreRadius: 100,
  ringMin: 230,
  ringMax: 320,
  nodeGap: 24, // px of clear space between two neighbouring circles
  stroke: { thin: 3, mid: 6, heavy: 10 }, // by how often the route repeats
  arrow: { thin: 10, mid: 14, heavy: 20 }, // head length, matched to each weight
  type: { display: 20, body: 15, micro: 12 }, // the whole scale, three sizes
  space: 8, // one spacing unit; every gap below is a multiple of it
  colour: {
    in: 'var(--accent-color)',
    out: '#9A5B00',
    ink: 'var(--color-ink)',
    soft: '#E6E4FB',
    muted: 'var(--color-muted)',
    surface: 'var(--color-surface)',
    hair: 'var(--color-line)',
  },
};

const weightOf = (count) => (count >= 5 ? 'heavy' : count >= 2 ? 'mid' : 'thin');

/**
 * What to call an account. A real name first, then the phone if the account id
 * is one, then the account itself. Never a sentence about missing data: the
 * screen always shows something an operator can act on.
 */
const labelFor = (account, name) => {
  const clean = String(name ?? '').trim();
  if (clean) return clean;
  const digits = String(account ?? '').replace(/\D/g, '');
  if (/^01\d{9}$/.test(digits)) return digits;
  return digits ? `Account ${digits.slice(-6)}` : 'Account';
};

/**
 * A name never gets cut mid-word: it stays on one line at body size, then wraps
 * to two lines at body size, then wraps to two lines one step down the scale,
 * and only then is shortened. The full name is always in the tooltip.
 */
function fitName(name) {
  const clean = String(name || 'Account').trim();
  if (clean.length <= 13) return { lines: [clean], size: G.type.body };
  const words = clean.split(/\s+/);
  for (const limit of [13, 15]) {
    const size = limit === 13 ? G.type.body : G.type.micro;
    for (let i = 1; i < words.length; i += 1) {
      const first = words.slice(0, i).join(' ');
      const second = words.slice(i).join(' ');
      if (first.length <= limit && second.length <= limit) return { lines: [first, second], size };
    }
  }
  return { lines: [clean.length > 16 ? `${clean.slice(0, 15)}…` : clean], size: G.type.micro };
}

/**
 * The centre of a thread is twice the width of a counterparty, so its name has
 * room for the display size. Same rule as fitName, one step up the scale, and
 * the full name stays in the tooltip.
 */
function fitCentreName(name) {
  const clean = String(name || 'Account').trim();
  if (clean.length <= 16) return { lines: [clean], size: G.type.display };
  const words = clean.split(/\s+/);
  for (const [limit, size] of [[16, G.type.display], [22, G.type.body]]) {
    for (let i = 1; i < words.length; i += 1) {
      const first = words.slice(0, i).join(' ');
      const second = words.slice(i).join(' ');
      if (first.length <= limit && second.length <= limit) return { lines: [first, second], size };
    }
  }
  return { lines: [`${clean.slice(0, 19)}…`], size: G.type.body };
}

/**
 * What a dot is, without leaving the board. The card never takes the pointer
 * (so no beam is ever blocked) and it is placed clear of the node it describes:
 * above it by default, below it when there is no room above.
 */
function HoverCard({ hover, snapshot }) {
  if (!hover || !snapshot) return null;
  const WIDTH = 296;
  const gap = (hover.r ?? 8) + 16;
  const left = Math.max(10, Math.min(1400 - WIDTH - 10, hover.x - WIDTH / 2));
  const above = hover.y - gap - 118 > 6;
  const shell = {
    position: 'absolute',
    left,
    width: WIDTH,
    pointerEvents: 'none',
    zIndex: 6,
    borderRadius: 14,
    border: '1px solid #8A90A2',
    background: 'var(--color-surface)',
    boxShadow: '0 26px 64px rgba(16,22,58,.06)',
    padding: '13px 15px 12px',
    animation: 'fynzaFade .18s ease-out both',
    ...(above ? { top: hover.y - gap, transform: 'translateY(-100%)' } : { top: hover.y + gap }),
  };

  if (hover.kind === 'bank') {
    const moves = snapshot.transfers.filter((row) => row.fromBank === hover.bank.id || row.toBank === hover.bank.id);
    const inbound = moves.filter((row) => row.toBank === hover.bank.id).reduce((sum, row) => sum + row.amountMinor, 0);
    const outbound = moves.filter((row) => row.fromBank === hover.bank.id).reduce((sum, row) => sum + row.amountMinor, 0);
    return (
      <div style={shell}>
        <div style={{ fontSize: 15, fontWeight: 600, color: hover.bank.colour }}>{hover.bank.name} bank</div>
        <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 3 }}>{hover.count} accounts on this screen</div>
        <div style={{ fontSize: 13, color: 'var(--color-muted)', marginTop: 8 }}>
          in {money(inbound)} EGP · out {money(outbound)} EGP
        </div>
        <div style={{ fontSize: 11.5, color: '#6B7280', marginTop: 3 }}>{moves.length} payments in the window</div>
      </div>
    );
  }

  const account = hover.account;
  const bank = BANKS.find((row) => row.id === account.bankId);
  const moves = snapshot.transfers.filter((row) => row.fromAccount === account.accountNumber || row.toAccount === account.accountNumber);
  const last = moves[moves.length - 1];
  return (
    <div style={shell}>
      <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--color-ink)' }}>{labelFor(account.accountNumber, account.name)}</div>
      <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 3 }}>{bank?.name ?? 'Unknown'} bank · {account.accountNumber.slice(-6)}</div>
      <div style={{ fontSize: 13, color: 'var(--color-muted)', marginTop: 8, lineHeight: 1.45 }}>
        {last
          ? last.fromAccount === account.accountNumber
            ? `Last: paid ${money(last.amountMinor)} EGP to ${last.toName} · ${clockOf(last.at)}`
            : `Last: received ${money(last.amountMinor)} EGP from ${last.fromName} · ${clockOf(last.at)}`
          : 'No movement in this window'}
      </div>
      <div style={{ fontSize: 11.5, color: '#6B7280', marginTop: 5 }}>Click to open its thread</div>
    </div>
  );
}

const clockOf = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export default function AdminLive() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [scrub, setScrub] = useState(null);
  const [beams, setBeams] = useState([]);
  const [threadId, setThreadId] = useState(null);
  const seen = useRef(new Set());
  const frame = useRef(0);
  const navigate = useNavigate();
  const [fit, setFit] = useState({ scale: 1, x: 0, y: 0 });
  const peopleRef = useRef({ at: 0, rows: [] });
  const historyRef = useRef({ at: 0, rows: [] });
  const [hover, setHover] = useState(null);
  const [ask, setAsk] = useState('');
  const [simOpen, setSimOpen] = useState(false);
  const [simBusy, setSimBusy] = useState(null);
  const [simResult, setSimResult] = useState(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareMinutes, setCompareMinutes] = useState(360);
  const [muted, setMutedState] = useState(() => isMuted());
  const spoken = useRef(new Set());
  const [banners, setBanners] = useState([]);
  // how long a banner stays: the fade animation and the removal share this number
  const BANNER_MS = 7000;
  // the same sentence twice on screen reads as two problems: keep one per half minute
  const bannerSeen = useRef(new Map());
  const [answer, setAnswer] = useState(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const narrow = vw <= 760;
  const L = narrow ? PHONE_L : DESKTOP_L;

  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // this screen has no console chrome around it, so it carries its own way out:
  // the button, the Escape key, and the browser's back button all land on Users
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (threadId) { setThreadId(null); return; }
      if (answer) { setAnswer(null); return; }
      if (hover) { setHover(null); return; }
      navigate('/admin/dashboard');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, threadId, answer, hover]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const data = await adminApi.live(6);
        if (!alive) return;
        setSnapshot(data);
        setError(null);
      } catch {
        if (alive) setError('The live feed could not be read.');
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    const tick = () => { setNow(Date.now()); frame.current = requestAnimationFrame(tick); };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, []);

  // the board is drawn on a fixed 1920x1080 canvas and scaled to whatever the
  // projector or the laptop gives us: nothing is ever clipped, nothing scrolls
  useEffect(() => {
    const measure = () => {
      if (window.innerWidth <= 760) { setFit({ scale: 1, x: 0, y: 0 }); return; }
      const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      setFit({
        scale,
        x: Math.round((window.innerWidth - 1920 * scale) / 2),
        y: Math.round((window.innerHeight - 1080 * scale) / 2),
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // every account sits on a ring around its bank: ring one holds twelve, the
  // rest go to a second ring, so a bank with twenty-five accounts stays tidy
  const positions = useMemo(() => {
    const map = new Map();
    if (!snapshot) return map;
    BANKS.forEach((bank) => {
      const node = L.nodes[bank.id];
      if (!node) return;
      const members = snapshot.accounts.filter((account) => account.bankId === bank.id);
      members.forEach((account, index) => {
        const onFirst = index < PER_RING;
        const ring = onFirst ? L.rings[0] : L.rings[1];
        const inRing = onFirst ? Math.min(members.length, PER_RING) : members.length - PER_RING;
        const slot = onFirst ? index : index - PER_RING;
        const angle = -Math.PI / 2 + (slot / Math.max(inRing, 1)) * Math.PI * 2 + (onFirst ? 0 : Math.PI / Math.max(inRing, 1));
        map.set(account.accountNumber, {
          x: node.x + Math.cos(angle) * ring,
          y: node.y + Math.sin(angle) * ring,
          bankId: bank.id,
          ring: onFirst ? 1 : 2,
        });
      });
    });
    return map;
  }, [snapshot, L]);

  // new ledger rows become beams the moment they appear in the feed
  useEffect(() => {
    if (!snapshot) return;
    const cutoff = Date.now() - LIVE_WINDOW_MS;
    const fresh = snapshot.transfers.filter((transfer) => {
      const at = new Date(transfer.at).getTime();
      return at >= cutoff && !seen.current.has(transfer.id);
    });
    const freshHolds = snapshot.holds.filter((hold) => {
      const at = new Date(hold.at).getTime();
      return at >= cutoff && !seen.current.has(`hold:${hold.id}`);
    });
    if (fresh.length === 0 && freshHolds.length === 0) return;
    const next = [
      ...fresh.map((transfer) => ({
        ...transfer,
        key: transfer.id,
        startedAt: Date.now(),
        kind: transfer.status === 'held' ? 'hold' : 'move',
      })),
      ...freshHolds.map((hold) => ({
        id: hold.id,
        key: `hold:${hold.id}`,
        reference: hold.rule,
        fromAccount: hold.accountNumber,
        toAccount: hold.toAccount,
        amountMinor: hold.amountMinor,
        status: 'held',
        at: hold.at,
        startedAt: Date.now(),
        kind: 'hold',
        // a medium rule flags a payment that already moved; the stamp says so
        label: hold.kind === 'REVIEW_ONLY' ? 'FLAGGED' : 'HELD',
        reasons: hold.reasons,
      })),
    ];
    next.forEach((beam) => seen.current.add(beam.key));
    setBeams((current) => [...current, ...next]);
  }, [snapshot]);

  // the first click anywhere arms audio, so a hold is never blocked by autoplay
  useEffect(() => {
    armAudioUnlock();
  }, []);

  // a hold says itself out loud once, in Arabic: the account, the amount, why
  useEffect(() => {
    if (!snapshot) return;
    const nameOf = (account) => snapshot.accounts?.find((row) => row.accountNumber === account)?.name || String(account ?? '').slice(-6);
    (snapshot.holds ?? []).forEach((hold) => {
      if (spoken.current.has(hold.id)) return;
      spoken.current.add(hold.id);
      if (Date.now() - new Date(hold.at).getTime() > 45000) return;
      const result = announceHold(hold, nameOf);
      // no Arabic voice in this browser: the backend says it instead, and the
      // banner below still lands if that call fails too
      if (!result.spoken && result.reason === 'no-arabic-voice') speakClip(hold.rule, result.text, String(hold.id ?? ''));
      // no Arabic voice on this machine: the sentence still lands, as text
      const seenAt = bannerSeen.current.get(result.text);
      const fresh = !seenAt || Date.now() - seenAt > 30000;
      if (!result.spoken && result.text && result.reason !== 'repeat' && fresh) {
        bannerSeen.current.set(result.text, Date.now());
        const id = `${hold.id}-${Date.now()}`;
        setBanners((current) => [...current.slice(-1), { id, text: result.text }]);
        setTimeout(() => setBanners((current) => current.filter((row) => row.id !== id)), BANNER_MS);
      }
    });
  }, [snapshot]);

  const liveBeams = beams.filter((beam) => now - beam.startedAt < BEAM_HOLD_MS + BEAM_FADE_MS);

  const scrubAt = scrub === null ? null : Date.now() - scrub;
  const scrubBeams = useMemo(() => {
    if (scrubAt === null || !snapshot) return [];
    // rewound, the window is a full minute, so dragging back always shows traffic
    const from = scrubAt - 60000;
    const moves = snapshot.transfers
      .filter((transfer) => {
        const at = new Date(transfer.at).getTime();
        return at >= from && at <= scrubAt;
      })
      .map((transfer) => ({ ...transfer, key: `s-${transfer.id}`, progress: 1, kind: transfer.status === 'held' ? 'hold' : 'move' }));
    const holds = snapshot.holds
      .filter((hold) => {
        const at = new Date(hold.at).getTime();
        return at >= from && at <= scrubAt;
      })
      .map((hold) => ({
        id: hold.id,
        key: `sh-${hold.id}`,
        reference: hold.rule,
        fromAccount: hold.accountNumber,
        toAccount: hold.toAccount,
        amountMinor: hold.amountMinor,
        status: 'held',
        at: hold.at,
        progress: HOLD_STOP,
        kind: 'hold',
        reasons: hold.reasons,
      }));
    return [...moves, ...holds];
  }, [scrubAt, snapshot]);

  const shown = scrubAt === null ? liveBeams : scrubBeams;

  const alerts = (snapshot?.holds ?? [])
    .filter((hold) => {
      const at = new Date(hold.at).getTime();
      return scrubAt === null ? Date.now() - at < 90000 : at <= scrubAt && at >= scrubAt - 90000;
    })
    .slice(-3)
    .reverse();

  const totals = useMemo(() => {
    const transfers = snapshot?.transfers ?? [];
    const settled = transfers.filter((transfer) => transfer.status === 'settled');
    const value = settled.reduce((sum, transfer) => sum + transfer.amountMinor, 0);
    return {
      movements: transfers.length,
      value,
      holds: (snapshot?.holds ?? []).length,
      accounts: (snapshot?.accounts ?? []).length,
    };
  }, [snapshot]);

  // An alert has its own thread built on the server. Any other account gets the
  // same drawing built here from the ledger rows on this screen, so clicking a
  // dot opens who it paid and who paid it, with the same tokens.
  const thread = useMemo(() => {
    if (!snapshot || !threadId) return null;
    if (!String(threadId).startsWith('acct:')) return (snapshot.threads ?? []).find((row) => row.id === threadId) ?? null;
    const centre = String(threadId).slice(5);
    const moves = snapshot.transfers.filter((row) => row.fromAccount === centre || row.toAccount === centre);
    if (!moves.length) return null;
    const accountOf = (account) => snapshot.accounts.find((row) => row.accountNumber === account);
    const parties = [...new Set(moves.flatMap((row) => [row.fromAccount, row.toAccount]))].filter((account) => account && account !== centre);
    const inTotal = moves.filter((row) => row.toAccount === centre).reduce((sum, row) => sum + row.amountMinor, 0);
    const outTotal = moves.filter((row) => row.fromAccount === centre).reduce((sum, row) => sum + row.amountMinor, 0);
    const times = moves.map((row) => new Date(row.at).getTime());
    return {
      id: threadId,
      rule: 'ACCOUNT',
      centre,
      centreName: labelFor(centre, accountOf(centre)?.name),
      direction: inTotal >= outTotal ? 'in' : 'out',
      totalMinor: inTotal + outTotal,
      spanSeconds: Math.max(0, (Math.max(...times) - Math.min(...times)) / 1000),
      at: new Date(Math.max(...times)).toISOString(),
      nodes: [{ account: centre, name: labelFor(centre, accountOf(centre)?.name), isCentre: true },
        ...parties.map((account) => ({ account, name: labelFor(account, accountOf(account)?.name) }))],
      edges: moves.map((row) => ({ from: row.fromAccount, to: row.toAccount, amountMinor: row.amountMinor })),
    };
  }, [snapshot, threadId]);
  const routes = useMemo(() => {
    if (!thread) return { nodes: [], cx: 600, cy: 390 };
    const parties = [...new Set(thread.edges.flatMap((edge) => [edge.from, edge.to]))]
      .filter((account) => account && account !== thread.centre);
    const nodeOf = (account) => (thread.nodes ?? []).find((node) => node.account === account);
    const count = Math.max(parties.length, 1);
    const needed = count > 1 ? (2 * G.nodeRadius + G.nodeGap) / (2 * Math.sin(Math.PI / count)) : 0;
    const radius = Math.max(G.ringMin, Math.min(G.ringMax, needed));
    const raw = parties.map((account, index) => {
      const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
      const incoming = thread.edges.filter((edge) => edge.from === account && edge.to === thread.centre);
      const outgoing = thread.edges.filter((edge) => edge.to === account && edge.from === thread.centre);
      return {
        account,
        name: labelFor(account, nodeOf(account)?.name),
        rx: Math.cos(angle) * radius,
        ry: Math.sin(angle) * radius,
        inTotal: incoming.reduce((sum, edge) => sum + edge.amountMinor, 0),
        inCount: incoming.length,
        outTotal: outgoing.reduce((sum, edge) => sum + edge.amountMinor, 0),
        outCount: outgoing.length,
      };
    });
    // the cluster, not the ring, is what the eye reads: centre its bounding box
    // in the drawing area, including the centre circle and every node's edge
    const xs = raw.map((node) => node.rx);
    const ys = raw.map((node) => node.ry);
    const minX = Math.min(...xs, 0) - Math.max(G.nodeRadius, G.centreRadius);
    const maxX = Math.max(...xs, 0) + Math.max(G.nodeRadius, G.centreRadius);
    const minY = Math.min(...ys, 0) - Math.max(G.nodeRadius, G.centreRadius);
    const maxY = Math.max(...ys, 0) + Math.max(G.nodeRadius, G.centreRadius);
    const dx = -(minX + maxX) / 2;
    const dy = -(minY + maxY) / 2;
    return {
      nodes: raw.map((node) => ({ ...node, x: 600 + node.rx + dx, y: 390 + node.ry + dy })),
      cx: 600 + dx,
      cy: 390 + dy,
    };
  }, [thread]);

  const comparison = useMemo(() => compareWindow(snapshot?.transfers ?? [], snapshot?.holds ?? [], compareMinutes), [snapshot, compareMinutes]);

  const topRepeat = useMemo(() => Math.max(1, ...(routes.nodes ?? []).map((route) => Math.max(route.inCount, route.outCount))), [routes]);

  // the box answers from the board's own snapshot first, and only reaches for
  // the account list or the older ledger when the question actually needs them
  const getPeople = async () => {
    if (peopleRef.current.rows.length && Date.now() - peopleRef.current.at < 60000) return peopleRef.current.rows;
    const data = await adminApi.users();
    const rows = (data.users ?? []).filter((row) => !row.deleted).map((row) => ({
      fullName: row.fullName,
      phone: row.phone,
      accountNumber: row.accountNumber,
      bankId: row.bankId,
    }));
    peopleRef.current = { at: Date.now(), rows };
    return rows;
  };

  const getHistory = async (hours = 24) => {
    if (historyRef.current.rows.length && Date.now() - historyRef.current.at < 60000) return historyRef.current.rows;
    const rows = [];
    for (let page = 1; page <= 5; page += 1) {
      const data = await adminApi.transfers({ page, pageSize: 100 });
      const batch = data.transfers ?? [];
      rows.push(...batch);
      if (batch.length < 100) break;
      const oldest = new Date(batch[batch.length - 1].createdAt).getTime();
      if (oldest < Date.now() - hours * 3600e3) break;
    }
    const mapped = rows
      .map((row) => ({
        id: row.id,
        fromAccount: row.fromAccount,
        toAccount: row.toAccount,
        fromName: row.fromName,
        toName: row.toName,
        amountMinor: row.amountMinor,
        status: row.status,
        at: row.createdAt,
      }))
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    historyRef.current = { at: Date.now(), rows: mapped };
    return mapped;
  };

  const submitAsk = async (event) => {
    if (event) event.preventDefault();
    const question = ask.trim();
    if (!question) return;
    setAnswer({ status: 'answer', label: 'بقرأ السؤال', text: 'ثانية…' });
    const startedAt = Date.now();
    let result;
    try {
      result = await askQuestion(question, { snapshot, now: Date.now(), getPeople, getHistory });
    } catch {
      result = { status: 'limit', label: 'حصلت مشكلة', text: 'حصلت مشكلة وأنا بقرأ البيانات. جرب تاني.' };
    }
    if (result.kind === 'reconciliation') {
      try {
        const report = await api.reconciliation(new Date().toISOString().slice(0, 10));
        setAnswer(reconciliationAnswer(report));
      } catch {
        setAnswer({ status: 'limit', label: 'التسوية', text: 'طلبت التسوية من السيرفر والرد ما وصلش. جرب تاني بعد شوية.' });
      }
      return;
    }
    setAnswer(result);
    adminApi
      .logAsk({
        question,
        answer: String(result?.text ?? '').slice(0, 1200),
        understood: result?.status === 'answer',
        matched: String(result?.label ?? '').slice(0, 200),
        elapsedMs: Date.now() - startedAt,
      })
      .catch(() => undefined);
  };

  const ATTACKS = [
    { id: 'mule', label: 'Mule network', rule: 'MANY SENDERS ONE ACCOUNT' },
    { id: 'new_account_large', label: 'New account, large transfer', rule: 'YOUNG ACCOUNT LARGE TRANSFER' },
    { id: 'smurfing', label: 'Smurfing', rule: 'SMURFING' },
    { id: 'pass_through', label: 'Pass-through', rule: 'PASS THROUGH' },
    { id: 'circular', label: 'Circular flow', rule: 'CIRCULAR FLOW' },
    { id: 'dormant', label: 'Dormant account wakes', rule: 'DORMANT ACCOUNT WAKES' },
    { id: 'spray', label: 'One account, many recipients', rule: 'ONE ACCOUNT MANY RECIPIENTS' },
  ];

  const fireAttack = async (type) => {
    setSimBusy(type);
    setSimResult(null);
    try {
      const result = await adminApi.simulate(type);
      setSimResult({
        ok: true,
        text: result.held
          ? `${result.held} of ${result.legs} payments held by ${String(result.rule).replaceAll('_', ' ').toLowerCase()}, the money is stopped`
          : result.reviewing
            ? `${result.legs} payments moved, ${result.reviewing} in review: the money already left`
            : `${result.legs} payments moved, nothing raised`,
        reason: result.reason,
      });
    } catch (error) {
      setSimResult({ ok: false, text: error?.body?.message ?? error?.message ?? 'the simulation could not run' });
    } finally {
      setSimBusy(null);
    }
  };

  const clearSimulation = async () => {
    setSimBusy('clear');
    setSimResult(null);
    try {
      const result = await adminApi.clearSimulation();
      setSimResult({ ok: true, text: `cleared ${result.transfersDeleted} rows, reversed ${result.reversed} payments, removed ${result.alertsDeleted} alerts` });
    } catch (error) {
      setSimResult({ ok: false, text: error?.message ?? 'could not clear the simulation' });
    } finally {
      setSimBusy(null);
    }
  };

  const drawAnswer = () => {
    if (!answer) return;
    if (answer.threadId) setThreadId(answer.threadId);
    else if (answer.threadAccount) setThreadId(`acct:${answer.threadAccount}`);
  };

  const beamGeometry = (beam) => {
    const from = positions.get(beam.fromAccount);
    const to = positions.get(beam.toAccount);
    if (!from || !to) return null;
    let progress = beam.progress;
    if (progress === undefined) {
      const raw = Math.min(1, (now - beam.startedAt) / BEAM_MS);
      progress = beam.kind === 'hold' ? Math.min(HOLD_STOP, easeInOut(raw) * HOLD_STOP) : easeInOut(raw);
    }
    const settled = beam.progress === undefined && (now - beam.startedAt) / BEAM_MS >= 1;
    const age = beam.progress === undefined ? now - beam.startedAt : 0;
    // a beam lands and then stays lit for twelve seconds, so a room that looks
    // up mid-sentence still sees where the money went; then it fades out
    const fade = beam.progress !== undefined ? 1 : age <= BEAM_HOLD_MS ? 1 : Math.max(0, 1 - (age - BEAM_HOLD_MS) / BEAM_FADE_MS);
    return { from, to, progress, settled, fade };
  };

  return (
    <div style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: 'var(--color-surface-2)', overflow: narrow ? 'auto' : 'hidden' }}>
      <div style={narrow
        ? { position: 'relative', width: '100%', maxWidth: 430, margin: '0 auto', background: 'var(--color-surface-2)', color: 'var(--color-muted)', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', gap: 14, padding: '0 12px 24px' }
        : { position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, transformOrigin: 'top left', transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`, background: 'linear-gradient(180deg, #F5F6F8 0%, #F5F6F8 55%, #DDE0E8 100%)', color: 'var(--color-muted)', overflow: 'hidden', fontFamily: 'inherit' }}>
      {/* the console top bar, the same one every other console screen carries */}
      <div style={{ ...(narrow ? { position: 'static', height: 52, gap: 10, padding: '0 2px', overflowX: 'auto' } : { position: 'absolute', left: 0, top: 0, right: 0, height: 60, gap: 34, padding: '0 64px' }), display: 'flex', alignItems: 'center', borderBottom: '1px solid #DDE0E8', background: 'var(--nav-veil)' }}>
        <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.02em', color: 'var(--accent-color)' }}>FYNZA</span>
        <nav style={{ display: narrow ? 'none' : 'flex', alignItems: 'center', gap: 26 }}>
          {ADMIN_NAV.map(([to, label]) => (
            <button key={to} onClick={() => navigate(to)} style={{
              background: 'none', border: 0, padding: '4px 0', cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13.5, fontWeight: 600, letterSpacing: '0.02em',
              color: to === '/admin/live' ? 'var(--accent-color)' : 'var(--color-muted)',
              borderBottom: to === '/admin/live' ? '2px solid #3D2FC4' : '2px solid transparent',
            }}>{label}</button>
          ))}
        </nav>
      </div>

      <div style={{ ...(narrow ? { position: 'static', paddingTop: 6, flexDirection: 'column', alignItems: 'stretch', gap: 10 } : { position: 'absolute', left: 64, top: 72, right: 64, alignItems: 'flex-end', justifyContent: 'space-between' }), display: 'flex' }}>
        <div>
          <div style={{ fontSize: 13, letterSpacing: '0.02em', color: '#6B7280', fontWeight: 600 }}>FYNZA · INSTANT PAYMENT NETWORK</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 10 }}>
            <h1 style={{ fontSize: L.h1, fontWeight: 600, letterSpacing: '-0.02em', margin: 0 }}>Live network</h1>
            <span style={{ fontSize: L.sub, color: '#6B7280', fontWeight: 400 }}>
              {scrubAt === null ? 'every beam is a ledger row' : `rewound ${(scrub / 60000).toFixed(0)} min`}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: narrow ? 10 : 22, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 26, fontVariantNumeric: 'tabular-nums', color: 'var(--color-muted)' }}>{clock(new Date(now))}</span>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 9, padding: '9px 16px', borderRadius: 999,
            border: `1px solid ${scrubAt === null ? 'rgba(15,123,90,.45)' : 'rgba(148,163,184,.35)'}`,
            background: scrubAt === null ? 'rgba(61,47,196,.10)' : 'var(--color-surface-2)',
            fontSize: 13, letterSpacing: '0.02em', fontWeight: 600,
            color: scrubAt === null ? 'var(--accent-color)' : 'var(--color-muted)',
          }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: scrubAt === null ? 'var(--accent-color)' : 'var(--color-muted)', animation: scrubAt === null ? 'fynzaPulse 2.4s ease-in-out infinite' : 'none' }} />
            {scrubAt === null ? 'LIVE' : 'REWOUND'}
          </span>
          <button
            onClick={() => setCompareOpen(true)}
            title="The same window, with the rules and without them"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: '9px 16px', borderRadius: 999, border: '1px solid #DDE0E8', background: 'var(--color-surface-2)', color: 'var(--color-muted)', fontSize: 13, fontWeight: 600, letterSpacing: '0.02em', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            RULES ON / OFF
          </button>
          <button
            onClick={() => { const next = !muted; setMuted(next); setMutedState(next); }}
            title={muted ? 'Spoken alerts are muted' : 'Spoken alerts are on'}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 999, border: `1px solid ${muted ? 'var(--color-line)' : 'rgba(61,47,196,.40)'}`, background: muted ? 'var(--color-surface-2)' : 'rgba(61,47,196,.12)', color: muted ? 'var(--color-muted)' : 'var(--accent-color)', fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            <Icon name={muted ? 'mute' : 'volume'} size={16} />
          </button>
          <button
            onClick={() => setSimOpen((open) => !open)}
            title="Simulation only: moves real money between demo accounts so the rules react"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 9, padding: '9px 16px', borderRadius: 999,
              border: '1px solid var(--accent-border, rgba(61,47,196,.35))', background: 'var(--accent-tint, rgba(61,47,196,.06))',
              color: 'var(--accent-color, #3D2FC4)', fontSize: 13, fontWeight: 600, letterSpacing: '0.02em', cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: 2, background: '#9A5B00' }} />
            SIMULATE ATTACK
          </button>
        </div>
      </div>

      {simOpen ? (
        <div style={{ ...(narrow ? { position: 'fixed', left: 8, right: 8, top: 64, width: 'auto', maxHeight: '78vh', overflowY: 'auto', zIndex: 60 } : { position: 'absolute', right: 64, top: 158, width: 420 }), borderRadius: 18, border: '1px solid rgba(61,47,196,.22)', background: 'var(--color-surface)', boxShadow: '0 34px 90px rgba(16,22,58,.06)', padding: '18px 20px 16px', zIndex: 30 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, letterSpacing: '0.02em', color: '#9A5B00', fontWeight: 600 }}>SIMULATION · REAL LEDGER ROWS</span>
            <button onClick={() => setSimOpen(false)} style={{ appearance: 'none', border: 'none', background: 'transparent', color: 'var(--color-muted)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>close</button>
          </div>
          <p style={{ margin: '10px 0 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--color-muted)' }}>
            Each one moves real money between demo accounts, so the board, the rules and the alerts react as they would to a person. Everything it writes is marked SIM and can be taken back out.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ATTACKS.map((attack) => (
              <button
                key={attack.id}
                onClick={() => fireAttack(attack.id)}
                disabled={Boolean(simBusy)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderRadius: 12, border: '1px solid #DDE0E8', background: 'var(--color-surface-2)', color: '#8A90A2', padding: '11px 14px', cursor: simBusy ? 'wait' : 'pointer', textAlign: 'left', fontFamily: 'inherit' }}
              >
                <span style={{ fontSize: 14.5, fontWeight: 600 }}>{attack.label}</span>
                <span style={{ fontSize: 11, letterSpacing: '0.02em', color: '#6B7280' }}>{simBusy === attack.id ? 'RUNNING…' : attack.rule}</span>
              </button>
            ))}
            <button
              onClick={clearSimulation}
              disabled={Boolean(simBusy)}
              style={{ marginTop: 4, borderRadius: 12, border: '1px dashed #DDE0E8', background: 'transparent', color: 'var(--color-muted)', padding: '10px 14px', cursor: simBusy ? 'wait' : 'pointer', fontSize: 13.5, fontFamily: 'inherit' }}
            >
              {simBusy === 'clear' ? 'clearing…' : 'Clear simulated traffic'}
            </button>
          </div>
          {simResult ? (
            <div style={{ marginTop: 12, borderRadius: 12, border: `1px solid ${simResult.ok ? 'rgba(61,47,196,.35)' : 'rgba(248,113,113,.4)'}`, background: simResult.ok ? 'rgba(61,47,196,.08)' : 'rgba(248,113,113,.10)', padding: '11px 14px' }}>
              <div style={{ fontSize: 13.5, color: simResult.ok ? 'var(--accent-color)' : '#9A5B00', fontWeight: 600 }}>{simResult.text}</div>
              {simResult.reason ? <div style={{ marginTop: 5, fontSize: 12.5, lineHeight: 1.5, color: 'var(--color-muted)' }}>{simResult.reason}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {compareOpen ? (
        <div onClick={() => setCompareOpen(false)} style={{ position: narrow ? 'fixed' : 'absolute', inset: 0, background: 'var(--overlay-veil)', display: 'flex', alignItems: narrow ? 'flex-start' : 'center', justifyContent: 'center', padding: narrow ? 10 : 0, overflowY: narrow ? 'auto' : 'visible', zIndex: 40 }}>
          <div onClick={(event) => event.stopPropagation()} style={{ width: 'min(1240px, 96vw)', maxWidth: '100%', boxSizing: 'border-box', borderRadius: narrow ? 18 : 24, border: '1px solid #DDE0E8', background: 'var(--color-surface)', padding: narrow ? '20px 16px 18px' : '30px 34px 26px', boxShadow: '0 40px 120px rgba(16,22,58,.06)' }}>
            <div style={{ display: 'flex', flexDirection: narrow ? 'column' : 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: narrow ? 12 : 0 }}>
              <div style={{ minWidth: 0, width: narrow ? '100%' : 'auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: narrow ? 8 : 14, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: G.type.micro, letterSpacing: '0.02em', color: 'var(--color-muted)', fontWeight: 600 }}>THE SAME WINDOW, TWICE</div>
                  {[[30, '30 minutes'], [120, '2 hours'], [360, '6 hours']].map(([value, label]) => (
                    <button key={value} onClick={() => setCompareMinutes(value)} style={{ padding: '5px 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600, border: `1px solid ${compareMinutes === value ? 'rgba(61,47,196,.45)' : 'var(--color-line)'}`, background: compareMinutes === value ? 'rgba(61,47,196,.14)' : 'transparent', color: compareMinutes === value ? 'var(--accent-color)' : 'var(--color-muted)' }}>{label}</button>
                  ))}
                </div>
                <div style={{ fontSize: narrow ? 22 : 30, lineHeight: narrow ? 1.25 : 1.2, fontWeight: 600, marginTop: 8, color: G.colour.ink }}>What the rules caught that nothing else would have</div>
                <div style={{ fontSize: G.type.body, color: G.colour.muted, marginTop: 6 }}>
                  One window of real ledger rows. On the right, every payment that was held would have settled and the money would have left.
                </div>
              </div>
              <button onClick={() => setCompareOpen(false)} style={{ appearance: 'none', border: '1px solid #DDE0E8', background: 'var(--color-surface-2)', color: 'var(--color-muted)', borderRadius: 10, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', alignSelf: narrow ? 'flex-start' : 'auto' }}>Close</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '1fr 1fr', gap: narrow ? 14 : 22, marginTop: narrow ? 16 : 22 }}>
              <div style={{ borderRadius: 18, border: '1px solid rgba(15,123,90,.30)', background: 'linear-gradient(180deg, rgba(61,47,196,.10), rgba(15,123,90,.04))', padding: '20px 22px' }}>
                <div style={{ fontSize: G.type.micro, letterSpacing: '0.02em', color: 'var(--accent-color)', fontWeight: 700 }}>WITH THE RULES</div>
                <div style={{ display: 'flex', gap: 34, marginTop: 14 }}>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: G.colour.ink, fontVariantNumeric: 'tabular-nums' }}>{comparison.withRules.settled}</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>payments settled</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: 'var(--accent-color)', fontVariantNumeric: 'tabular-nums' }}>{comparison.withRules.held}</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>stopped for review</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: '#9A5B00', fontVariantNumeric: 'tabular-nums' }}>{Math.round(comparison.withRules.stoppedMinor / 100).toLocaleString('en-US')}</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>EGP kept in the accounts</div>
                  </div>
                </div>
                <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {comparison.withRules.rules.map((row) => (
                    <div key={row.rule} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: G.colour.soft }}>
                      <span>{String(row.rule).replaceAll('_', ' ').toLowerCase()}</span>
                      <span style={{ color: 'var(--accent-color)', fontWeight: 600 }}>{row.count} × · {Math.round(row.amountMinor / 100).toLocaleString('en-US')} EGP</span>
                    </div>
                  ))}
                  {!comparison.withRules.rules.length ? <span style={{ fontSize: 13, color: G.colour.muted }}>nothing was stopped in this window</span> : null}
                </div>
              </div>

              <div style={{ borderRadius: 18, border: '1px solid rgba(240,82,82,.35)', background: 'linear-gradient(180deg, rgba(190,51,39,.10), rgba(240,82,82,.03))', padding: '20px 22px' }}>
                <div style={{ fontSize: G.type.micro, letterSpacing: '0.02em', color: 'var(--accent-color)', fontWeight: 700 }}>WITHOUT THE RULES</div>
                <div style={{ display: 'flex', gap: 34, marginTop: 14 }}>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: G.colour.ink, fontVariantNumeric: 'tabular-nums' }}>{comparison.withoutRules.settled}</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>payments settled</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: 'var(--accent-color)', fontVariantNumeric: 'tabular-nums' }}>0</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>stopped</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 40, fontWeight: 600, color: 'var(--accent-color)', fontVariantNumeric: 'tabular-nums' }}>{Math.round(comparison.withRules.stoppedMinor / 100).toLocaleString('en-US')}</div>
                    <div style={{ fontSize: 12.5, color: G.colour.muted }}>EGP would have left</div>
                  </div>
                </div>
                <div style={{ marginTop: 10, fontSize: 12.5, color: G.colour.muted }}>
                  {Math.round(comparison.withoutRules.settledMinor / 100).toLocaleString('en-US')} EGP would have moved in total, every payment settled, nothing asked.
                </div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {comparison.withoutRules.wouldHaveGone.map((row, index) => (
                    <div key={`${row.from}-${row.to}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: G.colour.soft }}>
                      <span>{row.fromName ?? String(row.from).slice(-6)} → {row.toName ?? String(row.to).slice(-6)}</span>
                      <span style={{ color: 'var(--accent-color)', fontWeight: 600 }}>{Math.round(row.amountMinor / 100).toLocaleString('en-US')} EGP</span>
                    </div>
                  ))}
                  {!comparison.withoutRules.wouldHaveGone.length ? <span style={{ fontSize: 13, color: G.colour.muted }}>nothing would have slipped through in this window</span> : null}
                </div>
              </div>
            </div>
            <div style={{ marginTop: 18, fontSize: 13, color: G.colour.muted }}>
              {comparison.caught} payments, {comparison.moneyLabel} in total, are the difference between the two columns.
              {comparison.legacy ? ` ${comparison.legacy} alerts from the retired risk model are left out of this count.` : ''}
            </div>
          </div>
        </div>
      ) : null}

      {/* what the console would have said, when it has no Arabic voice to say it */}
      {banners.length ? (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 244, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, zIndex: 25, pointerEvents: 'none' }}>
          {banners.map((banner) => (
            <div key={banner.id} dir="rtl" style={{ maxWidth: 1100, borderRadius: 14, border: '1px solid rgba(240,82,82,.45)', borderRight: '4px solid rgba(240,82,82,.9)', background: 'linear-gradient(180deg, rgba(26,10,18,.97), rgba(12,10,20,.97))', boxShadow: '0 22px 60px rgba(0,0,0,.6)', padding: '14px 22px', color: 'var(--accent-color)', fontSize: 20, lineHeight: 1.5, fontWeight: 600, animation: `fynzaBanner ${BANNER_MS}ms ease-out both` }}>
              {banner.text}
            </div>
          ))}
        </div>
      ) : null}

      {/* stage */}
      <div style={{ ...L.boardBox }}>
        <svg viewBox={L.board.vb} preserveAspectRatio={narrow ? 'none' : 'xMidYMid meet'} width={narrow ? '100%' : L.board.w} height={L.board.h} style={{ position: 'absolute', inset: 0 }}>

          {/* the mesh between banks: the network itself, quiet under the money.
              On a phone the banks are a column, so ring-order lines draw one long diagonal
              across the board - it is left off there and kept on the ellipse. */}
          {narrow ? null : BANKS.map((bank, index) => {
            const from = L.nodes[bank.id];
            const to = L.nodes[BANKS[(index + 1) % BANKS.length].id];
            return <line key={`mesh-${bank.id}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#E1E4EC" strokeWidth="1" />;
          })}

          {/* account dots */}
          {(snapshot?.accounts ?? []).map((account) => {
            const pos = positions.get(account.accountNumber);
            if (!pos) return null;
            const bank = BANKS.find((row) => row.id === account.bankId);
            const holdBeam = shown.find((beam) => beam.kind === 'hold' && beam.fromAccount === account.accountNumber);
            const landing = shown.some((beam) => beam.kind === 'move' && beam.toAccount === account.accountNumber && beam.progress === undefined && (now - beam.startedAt) > BEAM_MS - 220 && (now - beam.startedAt) < BEAM_MS + 500);
            const radius = landing ? 7 : 4.6;
            const focused = hover?.kind === 'account' && hover.account.accountNumber === account.accountNumber;
            return (
              <g
                key={account.accountNumber}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHover({ kind: 'account', account, x: pos.x, y: pos.y, r: holdBeam ? 15 : radius })}
                onMouseLeave={() => setHover((current) => (current?.kind === 'account' && current.account.accountNumber === account.accountNumber ? null : current))}
                onClick={() => { setHover(null); setThreadId(`acct:${account.accountNumber}`); }}
              >
                <circle cx={pos.x} cy={pos.y} r={18} fill="transparent" />
                {holdBeam ? (
                  <circle cx={pos.x} cy={pos.y} r={15} fill="rgba(255,77,77,.18)" stroke="#3D2FC4" strokeWidth="2.5"
                    style={{ transformBox: 'fill-box', transformOrigin: 'center', animation: 'fynzaHoldPulse 1.5s ease-out 2' }} />
                ) : null}
                {focused ? <circle cx={pos.x} cy={pos.y} r={radius + 7} fill="none" stroke={bank?.colour ?? '#7C5CE0'} strokeWidth="2" opacity="0.85" /> : null}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={holdBeam ? 7.5 : radius}
                  fill={holdBeam ? '#BE3327' : bank?.colour ?? '#7C5CE0'}
                  opacity={pos.ring === 1 ? 0.95 : 0.6}
                />
              </g>
            );
          })}

          {/* beams */}
          {shown.map((beam) => {
            const geo = beamGeometry(beam);
            if (!geo) return null;
            const { from, to, progress, settled, fade } = geo;
            const x = from.x + (to.x - from.x) * progress;
            const y = from.y + (to.y - from.y) * progress;
            const hold = beam.kind === 'hold';
            const colour = hold ? 'var(--accent-color)' : '#9A5B00';
            const holdLabelX = x + 30 + 108 > 1384 ? x - 34 - 108 : x + 30;
            return (
              <g key={beam.key} opacity={fade}>
                {hold ? <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#3D2FC4" strokeWidth="4" strokeLinecap="round" opacity="0.30" strokeDasharray="10 9" /> : null}
                <line x1={from.x} y1={from.y} x2={x} y2={y} stroke={colour} strokeWidth={hold ? 8 : 2.4} strokeLinecap="round" opacity={hold ? 1 : 0.7} />
                {hold ? <line x1={from.x} y1={from.y} x2={x} y2={y} stroke="#E9C6C0" strokeWidth="2.5" strokeLinecap="round" opacity="0.9" /> : null}
                <circle cx={x} cy={y} r={hold ? 12 : settled ? 6 : 5} fill={hold ? '#BE3327' : 'var(--accent-color)'} stroke={hold ? 'var(--accent-color)' : 'none'} strokeWidth={hold ? 3 : 0} />
                {hold ? (
                  <>
                    <circle cx={x} cy={y} r={20} fill="none" stroke="#3D2FC4" strokeWidth="3" opacity="0.9" />
                    <g style={{ transformBox: 'fill-box', transformOrigin: 'center', animation: 'fynzaHoldPulse 1.5s ease-out 2' }}>
                      <circle cx={x} cy={y} r={18} fill="none" stroke="#3D2FC4" strokeWidth="3" />
                    </g>
                    <rect x={holdLabelX} y={y - 19} width={108} height={36} rx={9} fill="var(--overlay-solid)" stroke="rgba(255,107,107,.6)" strokeWidth="1.5" />
                    <text x={holdLabelX + 54} y={y + 7} textAnchor="middle" fill="#3D2FC4" fontSize="22" fontWeight="700" letterSpacing="0.16em">{beam.label ?? 'HELD'}</text>
                  </>
                ) : null}
              </g>
            );
          })}
        </svg>

        {/* bank nodes */}
        {BANKS.map((bank) => {
          const node = L.nodes[bank.id];
          const count = (snapshot?.accounts ?? []).filter((account) => account.bankId === bank.id).length;
          return (
            <div
              key={bank.id}
              onMouseEnter={() => setHover({ kind: 'bank', bank, count, x: node.x, y: node.y, r: L.nodeR })}
              onMouseLeave={() => setHover((current) => (current?.kind === 'bank' && current.bank.id === bank.id ? null : current))}
              style={{ position: 'absolute', left: narrow ? `calc(${(node.x / L.board.w) * 100}% - ${L.nodeR}px)` : node.x - L.nodeR, top: narrow ? `calc(${(node.y / L.board.h) * 100}% - ${L.nodeR}px)` : node.y - L.nodeR, width: L.nodeR * 2, height: L.nodeR * 2, borderRadius: 999, border: `1.5px solid ${bank.colour}`, background: 'var(--color-surface)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 0 1px rgba(16,22,58,.04), 0 8px 22px rgba(16,22,58,.10)` }}>
              <span style={{ fontSize: L.labelSize, fontWeight: 600, color: bank.colour, letterSpacing: '-0.01em' }}>{bank.name}</span>
              <span style={{ fontSize: L.countSize, color: '#6B7280', marginTop: 2 }}>{count} accounts</span>
            </div>
          );
        })}

        {/* the legend: what each colour and weight on this board means */}
        <div style={{ ...L.legendPos, display: 'flex', alignItems: 'center', gap: narrow ? 12 : G.space * 4, flexWrap: 'wrap', padding: '11px 18px', borderRadius: 12, border: '1px solid #DDE0E8', background: 'var(--color-surface)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
            <span style={{ width: 30, height: G.stroke.thin, borderRadius: 2, background: G.colour.out }} />
            <span style={{ fontSize: 13, color: G.colour.muted }}>transfer</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
            <span style={{ width: 30, height: 8, borderRadius: 2, background: G.colour.in }} />
            <span style={{ fontSize: 13, color: G.colour.muted }}>held transfer, stopped</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
            <span style={{ width: 11, height: 11, borderRadius: 999, background: '#BE3327', boxShadow: '0 0 0 2px rgba(255,107,107,.45)' }} />
            <span style={{ fontSize: 13, color: G.colour.muted }}>flagged account</span>
          </span>
        </div>

        {answer ? (
          <div dir="rtl" style={{ ...(narrow ? { position: 'fixed', left: 8, right: 8, bottom: 8, width: 'auto', maxHeight: '46vh', zIndex: 55 } : { position: 'absolute', left: 0, bottom: 2, width: 900, maxHeight: 220 }), overflowY: 'auto', borderRadius: 18, border: `1px solid ${answer.status === 'answer' ? 'rgba(61,47,196,.32)' : 'rgba(251,191,36,.38)'}`, background: 'var(--color-surface)', boxShadow: '0 34px 90px rgba(16,22,58,.06)', padding: '12px 18px 12px', animation: 'fynzaRise .3s cubic-bezier(.22,1,.36,1) both' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <span style={{ fontSize: 11.5, letterSpacing: '0.02em', color: answer.status === 'answer' ? '#9A5B00' : '#9A5B00', fontWeight: 600 }}>{answer.label}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {answer.threadId || answer.threadAccount ? (
                  <button onClick={drawAnswer} style={{ borderRadius: 10, border: '1px solid rgba(61,47,196,.45)', background: 'rgba(61,47,196,.14)', color: 'var(--accent-color)', fontSize: 13, fontWeight: 600, padding: '7px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>اعرضها على الشاشة</button>
                ) : null}
                <button onClick={() => setAnswer(null)} style={{ borderRadius: 10, border: '1px solid #DDE0E8', background: 'var(--color-surface-2)', color: 'var(--color-muted)', fontSize: 13, fontWeight: 600, padding: '7px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>إغلاق</button>
              </div>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 16, lineHeight: 1.75, color: 'var(--color-ink)', whiteSpace: 'pre-line' }}>{answer.text}</p>
            {answer.examples?.length ? (
              <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {answer.examples.map((example) => (
                  <button key={example} onClick={() => { setAsk(example); setAnswer(null); }} style={{ borderRadius: 999, border: '1px solid #8A90A2', background: 'var(--color-surface-2)', color: 'var(--color-muted)', fontSize: 13, padding: '6px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>{example}</button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}


        <HoverCard hover={hover} snapshot={snapshot} />

        {error ? (
          <div style={{ position: 'absolute', left: 0, bottom: 0, fontSize: 14, color: 'var(--accent-color)' }}>{error}</div>
        ) : null}
      </div>

      {/* alert rail */}
      <div style={{ ...(narrow ? { position: 'static', width: '100%' } : { position: 'absolute', right: 64, top: 196, width: 352 }) }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid #DDE0E8' }}>
          <span style={{ fontSize: 12.5, letterSpacing: '0.02em', color: 'var(--color-muted)', fontWeight: 600 }}>SECURITY CASES</span>
          <span style={{ fontSize: 13, color: 'var(--accent-color)', fontWeight: 600 }}>{alerts.length ? `${alerts.length} open` : 'none'}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          {alerts.map((hold, index) => (
            <div
              key={hold.id}
              onClick={() => setThreadId(hold.id)}
              title="Open the attack thread"
              style={{
                cursor: 'pointer',
                borderRadius: 16,
                border: '1px solid rgba(240,82,82,.28)',
                borderLeft: '3px solid rgba(240,82,82,.85)',
                background: 'linear-gradient(180deg, rgba(190,51,39,.10), rgba(240,82,82,.04))',
                padding: '16px 18px',
                animation: 'fynzaRise .45s cubic-bezier(.22,1,.36,1) both',
                animationDelay: `${index * 60}ms`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 12, letterSpacing: '0.02em', color: 'var(--accent-color)', fontWeight: 600 }}>{ruleWords(hold.rule).toUpperCase()}</span>
                <span style={{ fontSize: 21, fontWeight: 600, color: 'var(--color-ink)', fontVariantNumeric: 'tabular-nums' }}>{money(hold.amountMinor)} <span style={{ fontSize: 13, color: 'var(--color-muted)', fontWeight: 500 }}>EGP</span></span>
              </div>
              <p style={{ margin: '9px 0 0', fontSize: 14.5, lineHeight: 1.45, color: 'var(--color-muted)' }}>{hold.reasons?.[0] ?? 'held for review'}</p>
              <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#6B7280' }}>
                <span>{new Date(hold.at).toLocaleTimeString('en-GB')}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{hold.accountNumber}</span>
              </div>
            </div>
          ))}
          {(snapshot?.threads ?? [])
            .filter((row) => !(snapshot?.holds ?? []).some((hold) => hold.id === row.id))
            .slice(-2)
            .reverse()
            .map((row) => (
              <div
                key={row.id}
                onClick={() => setThreadId(row.id)}
                title="Open the attack thread"
                style={{ cursor: 'pointer', borderRadius: 16, border: '1px solid rgba(240,82,82,.22)', borderLeft: '3px solid rgba(240,82,82,.55)', background: 'linear-gradient(180deg, rgba(240,82,82,.06), rgba(240,82,82,.02))', padding: '14px 18px' }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ fontSize: 11.5, letterSpacing: '0.02em', color: 'var(--accent-color)', fontWeight: 600 }}>{ruleWords(row.rule).toUpperCase()}</span>
                  <span style={{ fontSize: 19, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(row.totalMinor)} <span style={{ fontSize: 12, color: 'var(--color-muted)', fontWeight: 500 }}>EGP</span></span>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.45, color: 'var(--color-muted)' }}>
                  {row.direction === 'out'
                    ? `one account paid ${(row.nodes?.length ?? 1) - 1} different accounts inside ${Math.round(row.windowSeconds / 60)} minutes`
                    : `${(row.nodes?.length ?? 1) - 1} different accounts paid one account inside ${Math.round(row.windowSeconds / 60)} minutes`}
                </p>
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6B7280' }}>
                  <span>{new Date(row.at).toLocaleTimeString('en-GB')}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{row.centre.slice(-6)}</span>
                </div>
              </div>
            ))}

          {alerts.length === 0 ? (
            <div style={{ borderRadius: 16, border: '1px dashed #DDE0E8', padding: '22px 18px', fontSize: 14, color: 'var(--color-muted)', lineHeight: 1.5 }}>
              No hold in the last ninety seconds. The rules are watching every transfer.
            </div>
          ) : null}
        </div>
      </div>

      {/* numbers + scrubber */}
      <div style={{ ...(narrow ? { position: 'static', padding: '14px 0 10px' } : { position: 'absolute', left: 0, right: 0, bottom: 0, padding: '22px 64px 26px' }), borderTop: '1px solid #DDE0E8', background: 'var(--color-surface-2)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: narrow ? 20 : 56, flexWrap: 'wrap' }}>
          {[
            { label: 'MOVEMENTS', value: String(totals.movements) },
            { label: 'VALUE MOVED', value: `${compact(totals.value)} EGP` },
            // every security alert in the window, holds and review cases alike
            { label: 'CASES', value: String(totals.holds) },
            { label: 'ACCOUNTS', value: String(totals.accounts) },
          ].map((item) => (
            <div key={item.label}>
              <div style={{ fontSize: 11.5, letterSpacing: '0.02em', color: 'var(--color-muted)', fontWeight: 600 }}>{item.label}</div>
              <div style={{ fontSize: 30, fontWeight: 600, marginTop: 6, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em' }}>{item.value}</div>
            </div>
          ))}
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 12.5, color: 'var(--color-muted)', textAlign: 'right', lineHeight: 1.5 }}>
            last {snapshot?.hours ?? 6} h · snapshot every 2 s<br />read-only query, no writes
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 14, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, letterSpacing: '0.02em', color: 'var(--color-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>اسأل عن الحركة</span>
          <form onSubmit={submitAsk} style={{ display: 'flex', alignItems: 'center', gap: 10, width: narrow ? '100%' : 720 }}>
            <input
              dir="rtl"
              value={ask}
              onChange={(event) => setAsk(event.target.value)}
              placeholder="اكتب سؤالك بالمصري… مثال: مين استلم من حسابات كتير؟"
              aria-label="اسأل عن الحركة بالعربي"
              style={{ flex: 1, height: 42, borderRadius: 11, border: '1px solid #8A90A2', background: 'var(--color-surface-2)', color: '#8A90A2', padding: '0 16px', fontSize: 15, outline: 'none', fontFamily: 'inherit' }}
            />
            <button type="submit" style={{ height: 42, padding: '0 20px', borderRadius: 11, border: '1px solid rgba(61,47,196,.40)', background: 'rgba(61,47,196,.12)', color: 'var(--accent-color)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>اسأل</button>
          </form>
          <span style={{ fontSize: 12, color: 'var(--color-muted)', lineHeight: 1.4, maxWidth: 420 }}>
            مفيش موديل لغوي جوه التطبيق: مجموعة أسئلة عربية محددة، بتتجاوب من بيانات الشاشة دي، ولو مش فاهمة السؤال بتقول كده.
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: narrow ? 12 : 26, marginTop: 18, flexWrap: narrow ? 'wrap' : 'nowrap' }}>
          <span style={{ fontSize: 12.5, letterSpacing: '0.02em', color: scrubAt === null ? 'var(--accent-color)' : 'var(--color-muted)', fontWeight: 600, width: narrow ? 'auto' : 128 }}>
            {scrubAt === null ? 'LIVE' : new Date(scrubAt).toLocaleTimeString('en-GB')}
          </span>
          <div style={{ position: 'relative', flex: 1, minWidth: narrow ? 160 : 0, height: 22, display: 'flex', alignItems: 'center' }}>
            <div style={{ position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 999, background: 'var(--color-line)' }} />
            <div style={{ position: 'absolute', left: 0, width: `${Math.min(100, ((scrub ?? 0) / ((snapshot?.hours ?? 6) * 3600 * 1000)) * 100)}%`, height: 3, borderRadius: 999, background: 'rgba(61,47,196,.55)' }} />
            <input
              type="range"
              min={0}
              max={(snapshot?.hours ?? 6) * 3600 * 1000}
              step={5000}
              value={scrub ?? 0}
              onChange={(event) => {
                const value = Number(event.target.value);
                setScrub(value === 0 ? null : value);
              }}
              aria-label="Rewind the last six hours"
              style={{ position: 'relative', width: '100%', appearance: 'none', WebkitAppearance: 'none', background: 'transparent', height: 22, cursor: 'pointer', outline: 'none' }}
            />
          </div>
          <button
            onClick={() => setScrub(null)}
            style={{ appearance: 'none', border: 'none', background: 'transparent', color: scrubAt === null ? '#6B7280' : 'var(--color-muted)', fontSize: 13, letterSpacing: '0.02em', fontWeight: 600, cursor: 'pointer', padding: 0 }}
          >
            {scrubAt === null ? 'DRAG TO REWIND' : 'BACK TO LIVE'}
          </button>
        </div>
      </div>


      {/* the attack thread: the shape of what was caught, drawn from its rows */}
      {thread ? (
        <div
          onClick={() => setThreadId(null)}
          style={{ position: narrow ? 'fixed' : 'absolute', inset: 0, background: 'rgba(4,7,15,.9)', display: 'flex', alignItems: narrow ? 'flex-start' : 'center', justifyContent: 'center', padding: narrow ? 8 : 0, overflowY: narrow ? 'auto' : 'visible', zIndex: 70 }}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            style={{ width: 'min(1280px, 97vw)', background: 'var(--color-surface)', border: '1px solid #DDE0E8', borderRadius: 24, padding: narrow ? '18px 16px 16px' : '32px 40px 28px', boxShadow: '0 40px 120px rgba(16,22,58,.06)', animation: 'fynzaRise .4s cubic-bezier(.22,1,.36,1) both' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', minHeight: 96 }}>
              <div>
                <div style={{ fontSize: G.type.micro, letterSpacing: '0.02em', color: G.colour.in, fontWeight: 600 }}>{ruleWords(thread.rule).toUpperCase()}</div>
                <div style={{ fontSize: 32, fontWeight: 600, marginTop: G.space, letterSpacing: '-0.01em', color: G.colour.ink }}>
                  {thread.rule === 'ACCOUNT'
                    ? `${routes.nodes.length} accounts dealt with ${thread.centreName}`
                    : thread.direction === 'in'
                      ? `${routes.nodes.length} accounts sent money to one account`
                      : `One account sent money to ${routes.nodes.length} accounts`}
                </div>
                <div style={{ fontSize: G.type.body, color: G.colour.muted, marginTop: G.space }}>
                  {thread.edges.length} payments · {money(thread.totalMinor)} EGP · in {Math.max(1, Math.round(thread.spanSeconds / 60))} minutes · stopped at {new Date(thread.at).toLocaleTimeString('en-GB')}
                </div>
              </div>
              <button
                onClick={() => setThreadId(null)}
                style={{ appearance: 'none', border: '1px solid #DDE0E8', background: 'var(--color-surface-2)', color: 'var(--color-muted)', borderRadius: 10, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                Close
              </button>
            </div>

            <svg viewBox="0 0 1200 780" width={1200} height={780} style={{ display: 'block', margin: '0 auto' }}>
              <defs>
                {['thin', 'mid', 'heavy'].map((weight) => (
                  <marker key={`in-${weight}`} id={`arrowIn-${weight}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={G.arrow[weight]} markerHeight={G.arrow[weight]} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={G.colour.in} />
                  </marker>
                ))}
                {['thin', 'mid', 'heavy'].map((weight) => (
                  <marker key={`out-${weight}`} id={`arrowOut-${weight}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={G.arrow[weight]} markerHeight={G.arrow[weight]} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={G.colour.out} />
                  </marker>
                ))}
              </defs>

              {routes.nodes.map((route) => {
                const dx = routes.cx - route.x;
                const dy = routes.cy - route.y;
                const len = Math.max(1, Math.hypot(dx, dy));
                const ux = dx / len;
                const uy = dy / len;
                const startX = route.x + ux * (G.nodeRadius + G.space);
                const startY = route.y + uy * (G.nodeRadius + G.space);
                const endX = routes.cx - ux * (G.centreRadius + G.space);
                const endY = routes.cy - uy * (G.centreRadius + G.space);
                const inWeight = weightOf(route.inCount);
                const outWeight = weightOf(route.outCount);
                return (
                  <g key={route.account}>
                    {route.inTotal > 0 ? (
                      <line x1={startX} y1={startY} x2={endX} y2={endY} stroke={G.colour.in} strokeOpacity="0.85" strokeWidth={G.stroke[inWeight]} strokeLinecap="round" markerEnd={`url(#arrowIn-${inWeight})`} />
                    ) : null}
                    {route.outTotal > 0 ? (
                      <line x1={endX} y1={endY} x2={startX} y2={startY} stroke={G.colour.out} strokeOpacity="0.85" strokeWidth={G.stroke[outWeight]} strokeLinecap="round" markerEnd={`url(#arrowOut-${outWeight})`} />
                    ) : null}
                  </g>
                );
              })}

              {routes.nodes.map((route) => {
                const amount = route.inTotal >= route.outTotal ? route.inTotal : route.outTotal;
                const count = route.inTotal >= route.outTotal ? route.inCount : route.outCount;
                return (
                  <g key={`node-${route.account}`}>
                    <circle cx={route.x} cy={route.y} r={G.nodeRadius} fill={G.colour.surface} stroke={G.colour.hair} strokeWidth="1.5">
                      <title>{route.name}</title>
                    </circle>
                    {(() => {
                      const label = fitName(route.name);
                      const twoLines = label.lines.length === 2;
                      return (
                        <>
                          {label.lines.map((line, index) => (
                            <text
                              key={line}
                              x={route.x}
                              y={route.y + (twoLines ? (index === 0 ? -G.space * 2.5 : -G.space * 0.5) : -G.space)}
                              textAnchor="middle"
                              fill={G.colour.ink}
                              fontSize={label.size}
                              fontWeight="700"
                            >
                              {line}
                            </text>
                          ))}
                          <text x={route.x} y={route.y + (twoLines ? G.space * 1.6 : G.space * 2)} textAnchor="middle" fill={G.colour.soft} fontSize={money(amount).length > 4 ? G.type.micro : G.type.body} fontWeight="600">{money(amount)} EGP</text>
                          {count > 1 ? (
                            <text x={route.x} y={route.y + (twoLines ? G.space * 3.6 : G.space * 4.5)} textAnchor="middle" fill={G.colour.muted} fontSize={G.type.micro}>×{count} payments</text>
                          ) : null}
                        </>
                      );
                    })()}
                  </g>
                );
              })}

              <circle cx={routes.cx} cy={routes.cy} r={G.centreRadius} fill={thread.direction === 'in' ? 'var(--color-surface)' : 'var(--color-surface)'} stroke={thread.direction === 'in' ? G.colour.in : G.colour.out} strokeWidth="2.5">
                <title>{thread.centreName || 'This account'}</title>
              </circle>
              {(() => {
                const label = fitCentreName(thread.centreName);
                const twoLines = label.lines.length === 2;
                // three stacked lines inside the centre circle: name, movement, state
                const nameY = twoLines ? [routes.cy - G.space * 4, routes.cy - G.space] : [routes.cy - G.space * 1.5];
                const amountY = routes.cy + (twoLines ? G.space * 3 : G.space * 1.5);
                return (
                  <>
                    {label.lines.map((line, index) => (
                      <text key={line} x={routes.cx} y={nameY[index]} textAnchor="middle" fill={G.colour.ink} fontSize={label.size} fontWeight="700">{line}</text>
                    ))}
                    <text x={routes.cx} y={amountY} textAnchor="middle" fill={thread.direction === 'in' ? '#9A5B00' : '#7C5CE0'} fontSize={G.type.body} fontWeight="600">
                      {thread.direction === 'in' ? 'received' : 'sent'} {money(thread.totalMinor)} EGP
                    </text>
                    <text x={routes.cx} y={amountY + G.space * 3} textAnchor="middle" fill={G.colour.muted} fontSize={G.type.micro}>
                      {thread.direction === 'in' ? 'collecting' : 'sending'}
                    </text>
                  </>
                );
              })()}
            </svg>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', minHeight: 96 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: G.space }}>
                <span style={{ fontSize: 13, color: G.colour.muted }}>One line is one route. A thicker line means the same two accounts again and again.</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: G.space * 3, fontSize: 13, color: G.colour.muted }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
                    <span style={{ width: 26, height: G.stroke.thin, background: G.colour.in, borderRadius: 2 }} /> once
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
                    <span style={{ width: 26, height: G.stroke.mid, background: G.colour.in, borderRadius: 2 }} /> 2 to 4 times
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: G.space }}>
                    <span style={{ width: 26, height: G.stroke.heavy, background: G.colour.in, borderRadius: 2 }} /> 5 or more
                  </span>
                </span>
              </div>
              <span style={{ fontSize: G.type.body, color: topRepeat > 4 ? '#9A5B00' : G.colour.muted, fontWeight: topRepeat > 4 ? 700 : 400 }}>
                {topRepeat > 4 ? `Same route repeated ${topRepeat} times` : `${thread.edges.length} payments, all shown`}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      </div>

      <style>{`
        .fynzaBack:hover { background: #F0F2F5; color: #10163A; }
        .fynzaBack:focus-visible { outline: 2px solid rgba(61,47,196,.6); outline-offset: 2px; }
        @keyframes fynzaPulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: .35; transform: scale(.82); } }
        @keyframes fynzaBanner { 0% { opacity: 0; transform: translateY(10px); } 3% { opacity: 1; transform: translateY(0); } 92% { opacity: 1; } 100% { opacity: 0; } }
        @keyframes fynzaFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes fynzaHoldPulse { 0% { transform: scale(.55); opacity: .95; } 100% { transform: scale(2.15); opacity: 0; } }
        @keyframes fynzaRise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        input[type=range]::-webkit-slider-runnable-track { height: 3px; background: transparent; }
        input[type=range]::-webkit-slider-thumb {
          -webkit-appearance: none; appearance: none; width: 15px; height: 15px; border-radius: 999px;
          background: #8A90A2; border: 3px solid #FFFFFF; box-shadow: 0 0 0 1px rgba(61,47,196,.55), 0 2px 8px rgba(0,0,0,.5);
          margin-top: -6px;
        }
        input[type=range]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(61,47,196,.45); }
      `}</style>
    </div>
  );
}
