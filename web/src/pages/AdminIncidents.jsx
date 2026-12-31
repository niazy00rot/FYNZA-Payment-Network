import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminApi } from '../api';

/**
 * Correlation: alerts that belong to the same story, put together.
 *
 * The queue is the working view. This is the reading view: one incident per
 * connected group of alerts, drawn left to right from the moment the accounts
 * were opened, through the transfers, to the rule that fired and what an
 * operator decided.
 *
 * Same tokens and the same drawing language as the live board: accounts are
 * circles, a payment is a line between them, and a stopped payment is red.
 */

const T = {
  ink: '#1B2030',
  soft: '#3A4356',
  muted: '#5F6880',
  faint: '#6B7385',
  hair: '#E4DDF3',
  red: '#BE3327',
  amber: '#9A5B00',
  green: '#10805C',
  blue: '#4B2FD1',
  violet: '#7C5CE0',
};

const SPACE = 8;
const TYPE = { display: 34, body: 15, micro: 12 };

const RULE_TEXT = {
  MANY_SENDERS_ONE_ACCOUNT: 'Many senders, one account',
  SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: 'One account, many recipients',
  YOUNG_ACCOUNT_LARGE_TRANSFER: 'New account, large transfer',
  NEW_ACCOUNT_LARGE_TRANSFER: 'New account, large transfer',
  SMURFING: 'Smurfing under the line',
  PASS_THROUGH: 'Pass-through',
  CIRCULAR_FLOW: 'Circular flow',
  DORMANT_ACCOUNT_WAKES: 'Dormant account wakes',
  REPEATED_ROUTE: 'Repeated route',
  VELOCITY: 'Velocity',
  ACCOUNT_FLAGGED: 'Account flagged',
  RISK_MODEL_HOLD: 'Retired risk model',
  RAPID_DRAIN: 'Rapid drain',
  SAME_DAY_CLUSTER: 'Same-day cluster',
  THRESHOLD_AVOIDANCE: 'Threshold avoidance',
  NEW_BENEFICIARY_LARGE_FIRST: 'New beneficiary, large first payment',
  REPEATED_IDENTICAL_AMOUNT: 'Repeated identical amount',
  REPEATED_FAILURES: 'Repeated failures',
  UNUSUAL_HOUR: 'Unusual hour',
};

const ruleLabel = (rule) => RULE_TEXT[rule] ?? String(rule ?? '').replaceAll('_', ' ').toLowerCase();
import { minorMoney } from '../lib/format';
const money = (minor) => minorMoney(minor, true);
const short = (account) => String(account ?? '').slice(-8);
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayClock = (iso) => `${new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} · ${clock(iso)}`;

const STATE_COLOUR = { waiting: T.amber, decided: T.blue, released: T.green };
const EVENT_COLOUR = { opened: T.faint, transfer: T.blue, hold: T.red, review: T.amber, release: T.green, confirm: T.red };

/** The network the incident built: who paid whom, and where the money stopped. */
function ScenarioGraph({ incident, width = 880 }) {
  const accounts = incident.accounts.slice(0, 8);
  const index = new Map(accounts.map((account, position) => [account.accountNumber, position]));
  const columns = Math.min(accounts.length, 4);
  const rows = Math.ceil(accounts.length / columns);
  const height = rows > 1 ? 300 : 220;
  const stepX = width / Math.max(columns, 1);
  const posOf = (accountNumber) => {
    const position = index.get(accountNumber) ?? 0;
    const column = position % columns;
    const row = Math.floor(position / columns);
    return { x: stepX * (column + 0.5), y: rows > 1 ? 90 + row * 130 : 110 };
  };

  const edges = incident.events.filter((event) => event.kind === 'transfer' || event.kind === 'hold' || event.kind === 'review');
  const drawn = edges.slice(0, 24);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ display: 'block' }}>
      <defs>
        <marker id="arrowMove" markerWidth="9" markerHeight="9" refX="7" refY="3.2" orient="auto">
          <path d="M0,0 L7,3.2 L0,6.4 z" fill={T.blue} />
        </marker>
        <marker id="arrowStop" markerWidth="9" markerHeight="9" refX="7" refY="3.2" orient="auto">
          <path d="M0,0 L7,3.2 L0,6.4 z" fill={T.red} />
        </marker>
      </defs>

      {drawn.map((event, position) => {
        const from = posOf(event.account);
        const to = posOf(event.toAccount);
        if (!event.toAccount || !index.has(event.toAccount)) return null;
        const stopped = event.kind !== 'transfer';
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2 - (from.y === to.y ? 46 : 0);
        return (
          <path
            key={`${event.at}-${position}`}
            d={`M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`}
            fill="none"
            stroke={stopped ? T.red : 'rgba(75,47,209,.55)'}
            strokeWidth={stopped ? 2.4 : 1.4}
            strokeDasharray={stopped ? '7 5' : 'none'}
            markerEnd={stopped ? 'url(#arrowStop)' : 'url(#arrowMove)'}
            opacity={stopped ? 0.95 : 0.7}
          />
        );
      })}

      {accounts.map((account) => {
        const { x, y } = posOf(account.accountNumber);
        const touched = incident.alerts.some((alert) => alert.accountNumber === account.accountNumber);
        return (
          <g key={account.accountNumber}>
            <circle cx={x} cy={y} r={30} fill={touched ? 'rgba(154,91,0,.10)' : 'rgba(75,47,209,.10)'} stroke={touched ? 'rgba(154,91,0,.55)' : 'rgba(75,47,209,.45)'} strokeWidth={1.4} />
            <circle cx={x} cy={y} r={4} fill={touched ? T.red : T.blue} />
            <text x={x} y={y + 50} textAnchor="middle" fill={T.soft} fontSize={12.5} fontWeight={600}>
              {account.name ? account.name.split(' ')[0] : `Account ${short(account.accountNumber)}`}
            </text>
            <text x={x} y={y + 66} textAnchor="middle" fill={T.faint} fontSize={11}>
              {short(account.accountNumber)}{account.openedAt ? ` · opened ${new Date(account.openedAt).toDateString() === new Date().toDateString() ? clock(account.openedAt) : new Date(account.openedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The same story, in order, with times: what a person reads to understand it. */
function Story({ incident }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {incident.events.slice(0, 40).map((event, position) => (
        <div key={`${event.at}-${position}`} style={{ display: 'grid', gridTemplateColumns: '86px 14px 1fr', gap: 12, alignItems: 'start', padding: '7px 0' }}>
          <span style={{ fontSize: 12.5, color: T.faint, fontVariantNumeric: 'tabular-nums' }}>{clock(event.at)}</span>
          <span style={{ display: 'flex', justifyContent: 'center', paddingTop: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: EVENT_COLOUR[event.kind] ?? T.faint, boxShadow: event.kind === 'hold' ? '0 0 0 4px rgba(240,82,82,.14)' : 'none' }} />
          </span>
          <span style={{ fontSize: 13.5, color: event.kind === 'hold' ? '#9A5B00' : event.kind === 'opened' ? T.faint : T.soft, lineHeight: 1.5 }}>
            {event.kind === 'opened' ? `${event.text}` : event.text}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function AdminIncidents() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [hours, setHours] = useState(24);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const previous = document.body.style.overflowX;
    document.body.style.overflowX = 'hidden';
    return () => {
      document.body.style.overflowX = previous;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    adminApi
      .incidents(hours)
      .then((payload) => {
        if (!alive) return;
        setData(payload);
        setError(null);
      })
      .catch((err) => alive && setError(err?.body?.message ?? 'The incidents could not be read.'));
    return () => {
      alive = false;
    };
  }, [hours]);

  const [narrow, setNarrow] = useState(typeof window !== 'undefined' ? window.innerWidth <= 760 : false);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 760);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const incidents = data?.incidents ?? [];
  const selected = useMemo(() => incidents.find((row) => row.id === selectedId) ?? incidents[0] ?? null, [incidents, selectedId]);

  return (
    <div
      style={{
        position: 'relative',
        left: narrow ? 0 : '50%',
        transform: narrow ? 'none' : 'translateX(-50%)',
        width: narrow ? '100%' : '100vw',
        marginTop: -24,
        padding: narrow ? '14px 16px 32px' : '18px 44px 40px',
        minHeight: '100vh',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        background: 'transparent',
        color: T.ink,
      }}
    >
      <div style={{ maxWidth: 1600, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: SPACE * 2 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE * 3, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: TYPE.display, fontWeight: 600, letterSpacing: '-0.02em', margin: 0 }}>Correlation</h1>
            <p style={{ margin: '6px 0 0', fontSize: TYPE.body, color: T.muted, maxWidth: 900 }}>
              Alerts that share an account, or that pass money between them, are one story. Each one is drawn from the day the account opened to the moment a rule stopped it.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: SPACE * 2, paddingTop: 6, flexWrap: 'wrap' }}>
            <Link to="/admin/dashboard" style={{ fontSize: 12.5, fontWeight: 600, color: '#9A5B00', textDecoration: 'none' }}>Review queue ↗</Link>
            <span style={{ width: 1, height: 12, background: T.hair }} />
            <Link to="/admin/live" style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, textDecoration: 'none' }}>Live board ↗</Link>
            <select value={hours} onChange={(event) => setHours(Number(event.target.value))} style={{ padding: '7px 11px', borderRadius: 9, border: `1px solid ${T.hair}`, background: '#F1EDFA', color: T.soft, fontSize: 12.5, fontFamily: 'inherit' }}>
              <option value={1}>Last hour</option>
              <option value={6}>Last 6 hours</option>
              <option value={24}>Last 24 hours</option>
              <option value={24 * 7}>Last 7 days</option>
            </select>
          </div>
        </div>

        {error ? <div style={{ borderRadius: 12, border: '1px solid rgba(248,113,113,.4)', background: 'rgba(248,113,113,.1)', padding: '10px 14px', color: '#9A5B00', fontSize: 14 }}>{error}</div> : null}

        <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '360px minmax(0, 1fr)', gap: SPACE * 2.5, alignItems: 'start' }}>
          <div style={{ borderRadius: 16, border: `1px solid ${T.hair}`, background: '#FFFFFF', overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${T.hair}`, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, letterSpacing: '0.14em', color: T.violet, fontWeight: 700 }}>INCIDENTS</span>
              <span style={{ fontSize: 12.5, color: T.faint }}>{incidents.length}</span>
            </div>
            <div className="fynza-scroll" style={{ maxHeight: 640, overflowY: 'auto' }}>
              {incidents.map((incident) => {
                const active = selected?.id === incident.id;
                return (
                  <button
                    key={incident.id}
                    onClick={() => setSelectedId(incident.id)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
                      padding: '12px 16px', borderBottom: '1px solid #F7F4FD', borderLeft: `3px solid ${active ? T.violet : 'transparent'}`,
                      background: active ? 'rgba(167,139,250,.10)' : 'transparent', color: T.ink,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600 }}>{incident.title}</span>
                      <span style={{ fontSize: 12.5, color: STATE_COLOUR[incident.state] ?? T.faint, fontWeight: 600 }}>
                        {incident.state === 'waiting' ? 'WAITING' : incident.state === 'released' ? 'RELEASED' : 'DECIDED'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: T.faint, marginTop: 4 }}>
                      {incident.alerts.length} alerts · {incident.accounts.length} accounts · {money(incident.amountMinor)}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                      {incident.rules.slice(0, 2).map((rule) => (
                        <span key={rule} style={{ fontSize: 10.5, letterSpacing: '0.06em', color: T.muted, border: `1px solid ${T.hair}`, borderRadius: 999, padding: '2px 8px' }}>{ruleLabel(rule)}</span>
                      ))}
                      {incident.simulated ? <span style={{ fontSize: 10.5, letterSpacing: '0.06em', color: T.amber, border: '1px solid rgba(154,91,0,.40)', borderRadius: 999, padding: '2px 8px' }}>SIM</span> : null}
                    </div>
                    <div style={{ fontSize: 11.5, color: T.faint, marginTop: 6 }}>{dayClock(incident.firstAt)} → {clock(incident.lastAt)}</div>
                  </button>
                );
              })}
              {!incidents.length ? <div style={{ padding: '20px 16px', fontSize: 13, color: T.faint, lineHeight: 1.55 }}>No alerts in this window, so nothing to correlate.</div> : null}
            </div>
          </div>

          {selected ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: SPACE * 2 }}>
              <div style={{ borderRadius: 18, border: `1px solid ${T.hair}`, background: '#FFFFFF', padding: '18px 24px' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 12, letterSpacing: '0.16em', color: T.violet, fontWeight: 700 }}>
                      {selected.rules.map((rule) => ruleLabel(rule).toUpperCase()).join(' · ')}
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>{selected.title}</div>
                    <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4 }}>
                      {dayClock(selected.firstAt)} → {clock(selected.lastAt)} · {selected.alerts.length} alerts · {selected.accounts.length} accounts · {money(selected.amountMinor)} at stake
                    </div>
                  </div>
                  <button
                    onClick={() => navigate('/admin/dashboard')}
                    style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid #D9D2FA', background: '#4B2FD1', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    Open in the queue ↗
                  </button>
                </div>
              </div>

              <div style={{ borderRadius: 18, border: `1px solid ${T.hair}`, background: '#FFFFFF', padding: '14px 18px 6px' }}>
                <div style={{ fontSize: 12, letterSpacing: '0.16em', color: T.faint, fontWeight: 600, marginBottom: 4 }}>HOW IT MOVED</div>
                <ScenarioGraph incident={selected} />
                <div style={{ display: 'flex', gap: 18, justifyContent: 'center', paddingBottom: 10, fontSize: 11.5, color: T.faint }}>
                  <span><span style={{ display: 'inline-block', width: 18, height: 2, background: 'rgba(75,47,209,.85)', verticalAlign: 'middle', marginInlineEnd: 6 }} />payment that settled</span>
                  <span><span style={{ display: 'inline-block', width: 18, height: 2, background: T.red, verticalAlign: 'middle', marginInlineEnd: 6 }} />payment a rule stopped</span>
                  <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 999, background: T.red, verticalAlign: 'middle', marginInlineEnd: 6 }} />account a rule flagged</span>
                </div>
              </div>

              <div style={{ borderRadius: 18, border: `1px solid ${T.hair}`, background: '#FFFFFF', padding: '16px 24px' }}>
                <div style={{ fontSize: 12, letterSpacing: '0.16em', color: T.faint, fontWeight: 600, marginBottom: 8 }}>THE STORY, IN ORDER</div>
                <Story incident={selected} />
              </div>
            </div>
          ) : (
            <div style={{ borderRadius: 18, border: `1px solid ${T.hair}`, background: '#FFFFFF', padding: '44px 28px', color: T.faint, fontSize: 14 }}>
              Pick an incident on the left to see how it moved.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
