import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminApi } from '../api';

/**
 * The review queue: one lane of cases, and the case you have open.
 *
 * Reading order, top to bottom: how many are waiting on a human, which lane you
 * are in, the list, the case. One thing per row, one obvious place to start.
 * Rule severities are settings, so they live on /admin/rules, not here.
 *
 * Same tokens as the live board, so the two screens read as one product: one
 * spacing unit, one type scale, one set of colours with meanings.
 */

const T = {
  ink: 'var(--color-ink)',
  soft: 'var(--color-muted)',
  muted: 'var(--color-muted)',
  faint: 'var(--color-muted)',
  surface: 'var(--color-surface)',
  raised: 'var(--color-surface-2)',
  hair: 'var(--color-line)',
  red: 'var(--color-danger)',
  amber: 'var(--color-warn)',
  green: 'var(--color-success)',
  blue: 'var(--color-brand)',
};

const SPACE = 8;
const TYPE = { display: 34, hero: 68, title: 20, body: 15, micro: 12 };

const STATE = {
  new: { label: 'Waiting on a human', short: 'NEW', colour: T.amber },
  reviewing: { label: 'Under review', short: 'REVIEWING', colour: T.blue },
  released: { label: 'Released', short: 'RELEASED', colour: T.green },
  confirmed: { label: 'Confirmed fraud', short: 'CONFIRMED', colour: T.red },
};

const RULE_TEXT = {
  MANY_SENDERS_ONE_ACCOUNT: 'Many senders, one account',
  SINGLE_ACCOUNT_MULTIPLE_RECIPIENTS: 'One account, many recipients',
  YOUNG_ACCOUNT_LARGE_TRANSFER: 'New account, large transfer',
  SMURFING: 'Smurfing under the line',
  PASS_THROUGH: 'Pass-through',
  CIRCULAR_FLOW: 'Circular flow',
  DORMANT_ACCOUNT_WAKES: 'Dormant account wakes',
  REPEATED_ROUTE: 'Repeated route',
  VELOCITY: 'Velocity',
  ACCOUNT_FLAGGED: 'Account flagged',
};

import { minorMoney } from '../lib/format';
const money = (minor) => minorMoney(minor, true);
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const when = (iso) => {
  const date = new Date(iso);
  return `${date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} · ${clock(iso)}`;
};
const ruleLabel = (rule) => RULE_TEXT[rule] ?? String(rule ?? '').replaceAll('_', ' ').toLowerCase();
const short = (account) => String(account ?? '').slice(-6);
const isWaiting = (alert) => ['new', 'reviewing'].includes(alert.reviewState);

const Pill = ({ state }) => {
  const meta = STATE[state] ?? STATE.new;
  return (
    <span
      className="feature-pill"
      style={{
        borderColor: `color-mix(in srgb, ${meta.colour} 45%, transparent)`,
        background: `color-mix(in srgb, ${meta.colour} 10%, transparent)`,
        color: meta.colour,
        fontSize: 12,
      }}
    >
      <span style={{ width: 5, height: 5, borderRadius: 999, background: meta.colour, display: 'inline-block', marginInlineEnd: 6 }} />
      {meta.short}
    </span>
  );
};

const LANES = {
  held: { key: 'held', label: 'Held', title: 'The money is stopped', blurb: 'A high-severity rule caught these. Nothing left the account until you decide.', colour: T.red },
  review: { key: 'review', label: 'Under review', title: 'The money already moved', blurb: 'A medium-severity rule flagged these. They are cases to read, not to stop.', colour: T.amber },
};

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState(null);
  const [lane, setLane] = useState('held');
  const [rule, setRule] = useState('all');
  const [hours, setHours] = useState(24);
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    try {
      const data = await adminApi.queue(hours);
      setQueue(data);
      setError(null);
    } catch (err) {
      setError(err?.body?.message ?? 'The queue could not be read.');
    }
  };

  useEffect(() => {
    const previous = document.body.style.overflowX;
    document.body.style.overflowX = 'hidden';
    return () => {
      document.body.style.overflowX = previous;
    };
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let alive = true;
    adminApi
      .alertDetail(selectedId)
      .then((data) => {
        if (alive) setDetail(data);
      })
      .catch(() => {
        if (alive) setDetail(null);
      });
    return () => {
      alive = false;
    };
  }, [selectedId, queue]);

  const alerts = queue?.alerts ?? [];
  const counts = queue?.counts ?? { new: 0, reviewing: 0, released: 0, confirmed: 0 };
  const waiting = (counts.new ?? 0) + (counts.reviewing ?? 0);

  const inLane = (alert, key) => (key === 'held' ? alert.lane !== 'review' : alert.lane === 'review');
  const waitingHeld = alerts.filter((alert) => isWaiting(alert) && inLane(alert, 'held')).length;
  // the headline is money stopped, not paperwork: count transfers still held
  const heldMoney = queue?.heldTransfers ?? waitingHeld;
  const waitingReview = alerts.filter((alert) => isWaiting(alert) && inLane(alert, 'review')).length;

  const ruleOptions = useMemo(() => [...new Set(alerts.map((alert) => alert.rule))], [alerts]);

  const rows = alerts
    .filter((alert) => inLane(alert, lane))
    .filter((alert) => (rule === 'all' ? true : alert.rule === rule))
    .filter((alert) => {
      if (!search) return true;
      const haystack = `${alert.name ?? ''} ${alert.phone ?? ''} ${alert.accountNumber ?? ''} ${alert.rule}`.toLowerCase();
      return haystack.includes(search.toLowerCase());
    })
    .sort((a, b) => {
      const wait = Number(isWaiting(b)) - Number(isWaiting(a));
      if (wait) return wait;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

  const activeFilters = (rule !== 'all' ? 1 : 0) + (hours !== 24 ? 1 : 0) + (search ? 1 : 0);

  // the open case follows the lane: it is either in the list, or nothing is open
  const selected = rows.find((alert) => alert.id === selectedId) ?? null;
  useEffect(() => {
    if (!rows.length) return;
    if (!rows.some((alert) => alert.id === selectedId)) setSelectedId(rows[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lane, queue, rule, search]);

  const act = async (kind) => {
    if (!selectedId) return;
    setBusy(true);
    setNotice(null);
    try {
      if (kind === 'review') await adminApi.reviewAlert(selectedId);
      if (kind === 'release') await adminApi.releaseAlert(selectedId);
      if (kind === 'confirm') await adminApi.confirmAlert(selectedId);
      setNotice(
        kind === 'release'
          ? 'Released: the held transfer settled and the money moved.'
          : kind === 'confirm'
            ? 'Confirmed: the hold stands and the account is flagged.'
            : 'Marked as under review.',
      );
      await load();
      const data = await adminApi.alertDetail(selectedId);
      setDetail(data);
    } catch (err) {
      setNotice(err?.body?.message ?? 'That action did not go through.');
    } finally {
      setBusy(false);
    }
  };

  const laneMeta = LANES[lane];
  const decided = `${counts.released ?? 0} released · ${counts.confirmed ?? 0} confirmed · ${queue?.total ?? 0} in the queue, with ${queue?.hours ?? hours} hours of decided history`;

  return (
    <div className="queue-page">
      <section className="section-header queue-head">
        <div>
          <h1 className="section-title">Review queue</h1>
          <p className="section-sub">
            Every payment a rule stopped, and every one it let through but flagged. The money waits until someone here decides.
          </p>
          <div className="queue-links">
            <Link className="feature-pill" to="/admin/live">
              <i className="fa-solid fa-satellite-dish" aria-hidden="true" /> Live board
            </Link>
            <Link className="feature-pill" to="/admin/incidents">
              <i className="fa-solid fa-diagram-project" aria-hidden="true" /> Correlation
            </Link>
            <Link className="feature-pill" to="/admin/rules">
              <i className="fa-solid fa-sliders" aria-hidden="true" /> Rule settings
            </Link>
          </div>
        </div>

        <div className="stat-group queue-stats">
          <div className="stat-box">
            <div className="stat-box-val">{waiting}</div>
            <div className="stat-box-lbl">Waiting on a human</div>
          </div>
          <div className="stat-box">
            <div className="stat-box-val" style={{ color: T.red }}>{heldMoney}</div>
            <div className="stat-box-lbl">Held, money stopped</div>
          </div>
          <div className="stat-box">
            <div className="stat-box-val" style={{ color: T.amber }}>{waitingReview}</div>
            <div className="stat-box-lbl">Flagged, money moved</div>
          </div>
        </div>
      </section>

      <p className="queue-decided">{decided}</p>

      <div className="queue-bar">
        <div className="tab-switcher queue-lanes">
          {Object.values(LANES).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setLane(item.key)}
              className={`tab-btn ${lane === item.key ? 'active' : ''}`}
            >
              <span className="queue-dot" style={{ background: lane === item.key ? 'currentColor' : item.colour }} />
              {item.label}
            </button>
          ))}
        </div>

        <select className="field-input queue-select" value={rule} onChange={(event) => setRule(event.target.value)}>
          <option value="all">Every rule</option>
          {ruleOptions.map((item) => (
            <option key={item} value={item}>{ruleLabel(item)}</option>
          ))}
        </select>

        <button type="button" className={`reload-btn ${activeFilters ? 'is-on' : ''}`} onClick={() => setShowFilters((open) => !open)}>
          <i className="fa-solid fa-filter" aria-hidden="true" /> Filters{activeFilters ? ` · ${activeFilters}` : ''}
        </button>
      </div>

      {showFilters ? (
        <div className="meta-rows queue-filters">
          <select className="field-input queue-select" value={hours} onChange={(event) => setHours(Number(event.target.value))}>
            <option value={1}>Last hour</option>
            <option value={6}>Last 6 hours</option>
            <option value={24}>Last 24 hours</option>
            <option value={24 * 7}>Last 7 days</option>
          </select>
          <input
            className="field-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search a name, a phone or an account"
          />
          {activeFilters ? (
            <button type="button" className="export-btn" onClick={() => { setRule('all'); setHours(24); setSearch(''); }}>
              Clear
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? <div className="alert error">{error}</div> : null}

      <div className="queue-body">
        <section className="panel queue-list">
          <div className="logs-block-header">
            <span>{laneMeta.title}</span>
            <span className="logs-live-dot" aria-hidden="true" />
          </div>
          <p className="queue-blurb">{laneMeta.blurb}</p>

          <div className="meta-rows queue-rows">
            {rows.map((alert) => {
              const active = alert.id === selectedId;
              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => { setSelectedId(alert.id); setNotice(null); }}
                  className={`queue-row ${active ? 'is-active' : ''}`}
                >
                  <div className="info-row">
                    <span className="info-key">{alert.amountMinor > 0 ? money(alert.amountMinor) : ruleLabel(alert.rule)}</span>
                    {isWaiting(alert) ? <span className="queue-when">{when(alert.createdAt)}</span> : <Pill state={alert.reviewState} />}
                  </div>
                  <div className="info-row">
                    <span className="queue-name">{alert.name ?? `Account ${short(alert.accountNumber)}`}</span>
                    <span className="queue-when">{ruleLabel(alert.rule)}</span>
                  </div>
                </button>
              );
            })}
            {!rows.length ? (
              <p className="queue-empty">
                {lane === 'held' ? 'Nothing is stopped right now. Every payment the rules looked at settled.' : 'No flagged case is waiting on a reading.'}
              </p>
            ) : null}
          </div>
        </section>

        <section className="panel queue-case">
          {!selected ? (
            <p className="queue-empty queue-empty--case">
              {rows.length
                ? 'Pick a case on the left. What happened, why a rule stopped it, and the three decisions open to you all appear here.'
                : 'Nothing in this lane right now. Switch lane above, or clear the filters.'}
            </p>
          ) : (
            <>
              <header className="queue-case-head">
                <div className="queue-case-top">
                  <span className="queue-case-kicker" style={{ color: laneMeta.colour }}>
                    {selected.lane === 'review' ? 'Flagged' : 'Held'} · {ruleLabel(selected.rule)}
                  </span>
                  <Pill state={selected.reviewState} />
                </div>
                <div className="queue-case-amount">
                  {selected.amountMinor > 0 ? (
                    <>
                      <span className="metric">{money(selected.amountMinor)}</span>
                      <span className="queue-case-state">
                        <i className={selected.lane === 'review' ? 'fa-solid fa-arrow-right' : 'fa-solid fa-hand'} aria-hidden="true" />
                        {selected.lane === 'review' ? 'Money moved' : 'Money stopped'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="metric metric--words">{ruleLabel(selected.rule)}</span>
                      <span className="queue-case-state">
                        <i className="fa-solid fa-circle-info" aria-hidden="true" /> No amount on this case
                      </span>
                    </>
                  )}
                </div>
                <p className="queue-case-who">
                  {selected.name ?? 'No name on file'} · {selected.phone ?? 'no phone'} · account {short(selected.accountNumber)} · {when(selected.createdAt)}
                </p>
              </header>

              <div className="explain-section queue-reason">
                <div className="explain-title">
                  <i className="fa-solid fa-circle-info" aria-hidden="true" />
                  {selected.lane === 'review' ? 'Why it was flagged' : 'Why it was held'}
                </div>
                <p className="queue-reason-line">{selected.reasons?.[0] ?? 'the rule fired on this transfer'}</p>
              </div>

              <div className="queue-transfers">
                <div className="explain-title">
                  <i className="fa-solid fa-arrow-right-arrow-left" aria-hidden="true" /> The transfers behind it
                </div>
                <div className="meta-rows">
                  {(detail?.transfers ?? []).slice(-5).map((row) => (
                    <div className="info-row" key={row.id}>
                      <span className="info-key">{row.fromName ?? short(row.fromAccount)} → {row.toName ?? short(row.toAccount)}</span>
                      <span className={`info-val ${row.status === 'held' ? 'bad' : ''}`}>{money(row.amountMinor)}</span>
                      <span className="queue-when">{clock(row.at)}</span>
                    </div>
                  ))}
                  {(detail?.transfers?.length ?? 0) > 5 ? (
                    <p className="queue-empty">and {(detail?.transfers?.length ?? 0) - 5} more on this case</p>
                  ) : null}
                  {!detail?.transfers?.length ? (
                    <p className="queue-empty">
                      No transfer is attached to this case. The rule sentence above is the whole of the evidence the
                      queue recorded.
                    </p>
                  ) : null}
                </div>
              </div>

              <footer className="queue-decide">
                <div className="queue-actions">
                  <button type="button" className="action-btn queue-action" onClick={() => act('release')} disabled={busy || selected.reviewState === 'released'}>
                    <i className="fa-solid fa-unlock" aria-hidden="true" /> Release and let it settle
                  </button>
                  <button type="button" className="log-clear-btn" onClick={() => act('confirm')} disabled={busy || selected.reviewState === 'confirmed'}>
                    <i className="fa-solid fa-lock" aria-hidden="true" /> Confirm the hold
                  </button>
                  <button type="button" className="export-btn" onClick={() => act('review')} disabled={busy || selected.reviewState === 'reviewing'}>
                    <i className="fa-solid fa-magnifying-glass" aria-hidden="true" /> Mark under review
                  </button>
                  <button type="button" className="queue-live-link" onClick={() => navigate('/admin/live')}>
                    See it on the live board <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
                  </button>
                </div>
                <div className="queue-decide-foot">
                  <span>
                    {selected.reviewedAt ? `Decided by ${selected.reviewedBy ?? 'operator'} at ${when(selected.reviewedAt)}` : 'Not decided yet'}
                  </span>
                  {notice ? <span className="queue-notice">{notice}</span> : null}
                </div>
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
