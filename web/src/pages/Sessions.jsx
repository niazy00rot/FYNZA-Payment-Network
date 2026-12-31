import { useEffect, useState } from 'react';
import { api } from '../api';

const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// Sessions are grouped by device: a phone that signed in five times is one
// device to a person, not five rows to read.
function group(list) {
  const map = new Map();
  for (const session of list) {
    const key = session.device ?? 'Unknown device';
    const entry = map.get(key) ?? { device: key, items: [] };
    entry.items.push(session);
    map.set(key, entry);
  }
  return [...map.values()].map((entry) => {
    const items = entry.items.slice().sort((a, b) => new Date(b.lastSeenAt) - new Date(a.lastSeenAt));
    return { ...entry, items, current: items.find((item) => item.current) ?? null, latest: items[0] };
  }).sort((a, b) => (a.current ? -1 : b.current ? 1 : new Date(b.latest.lastSeenAt) - new Date(a.latest.lastSeenAt)));
}

export default function Sessions() {
  const [sessions, setSessions] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [confirm, setConfirm] = useState(null);

  // "No active sessions" is a fact about the account, so it may only be said
  // when the server actually answered.
  const load = () =>
    api
      .sessions()
      .then((data) => {
        setSessions(data.sessions);
        setLoadError(null);
      })
      .catch((err) => {
        setSessions(null);
        setLoadError(
          err?.status === 401 || err?.status === 403
            ? 'Your session ended before the device list could be read. Sign in again.'
            : 'The list of signed-in devices could not be read just now. Nothing has changed.',
        );
      });
  useEffect(() => { load(); }, []);

  const endOne = async (id) => {
    setBusy(id);
    setNote(null);
    try {
      await api.endSession(id);
      setNote('That session is closed. Its next request is refused.');
      await load();
    } catch (err) {
      setNote(err.code === 'CURRENT_SESSION' ? 'Use Sign out to end the session you are on.' : 'Could not end that session.');
    } finally {
      setBusy(null);
    }
  };

  const endGroup = async (items) => {
    setBusy(items[0].id);
    setNote(null);
    try {
      for (const item of items) await api.endSession(item.id);
      setNote(items.length === 1 ? 'That session is closed.' : `${items.length} sessions closed.`);
      await load();
    } catch (err) {
      setNote(err.code === 'CURRENT_SESSION' ? 'Use Sign out to end the session you are on.' : 'Could not end every session in that group.');
    } finally {
      setBusy(null);
    }
  };

  const endOthers = async () => {
    setBusy('all');
    setNote(null);
    try {
      const result = await api.endOtherSessions();
      setNote(`${result.ended} other session${result.ended === 1 ? '' : 's'} ended. This one is still signed in.`);
      await load();
    } catch {
      setNote('The other sessions could not be ended. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const groups = sessions ? group(sessions) : [];
  const others = sessions ? sessions.filter((session) => !session.current).length : 0;

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="page-head">
        <div className="page-head-main">
          <span className="eyebrow">Security</span>
          <h1 className="chic-page-title">Sessions and devices</h1>
          <p className="page-line">Every place this account is signed in. Ending a session signs that device out for real.</p>
        </div>
        <div className="page-head-side">
          <button className="btn btn-ghost" onClick={() => setConfirm({ kind: 'others', count: others })} disabled={busy === 'all' || others === 0}>
            {busy === 'all' ? 'Ending…' : others > 1 ? `End all ${others} other sessions` : 'End the other session'}
          </button>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">What ending a session does</div>
            <ul className="rail-list">
              <li>A session you end has its next request refused.</li>
              <li>The device you are on now is marked this device.</li>
              <li>Use Sign out to end the session you are on.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-4 lg:order-1">
          {note ? <p className="rounded-xl bg-canvas px-3 py-2 text-[13px] text-ink dark:bg-white/5">{note}</p> : null}

          {loadError ? (
            <div className="card p-5 text-[13px]">
              <p className="text-danger">{loadError}</p>
              <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => load()}>
                Try again
              </button>
            </div>
          ) : null}

          {groups.map((entry) => (
            <section key={entry.device} className={`chic-device ${entry.current ? 'is-current' : ''}`}>
              <div className="chic-device-body">
                <div className="chic-device-name">
                  <span>{entry.device}</span>
                  {entry.current ? <span className="chic-device-here">this device</span> : null}
                </div>
                <div className="chic-device-meta">{entry.latest.location} · last active {when(entry.latest.lastSeenAt)}</div>
                <div className="chic-device-sub">
                  {entry.items.length > 1 ? `${entry.items.length} sign-ins, newest ${when(entry.latest.signedInAt)}` : `signed in ${when(entry.latest.signedInAt)}`}
                </div>
              </div>
              {entry.current && entry.items.length === 1 ? (
                <span className="chic-device-now">current</span>
              ) : entry.current ? (
                <button className="btn btn-ghost" onClick={() => setConfirm({ kind: 'group', items: entry.items.filter((item) => !item.current), count: entry.items.length - 1, device: entry.device })} disabled={busy === entry.items[0].id}>
                  End the other {entry.items.length - 1 === 1 ? 'session' : `${entry.items.length - 1} sessions`}
                </button>
              ) : (
                <button className="btn btn-ghost" onClick={() => setConfirm({ kind: 'group', items: entry.items, count: entry.items.length, device: entry.device })} disabled={busy === entry.items[0].id}>
                  {busy === entry.items[0].id ? 'Ending…' : entry.items.length > 1 ? `End all ${entry.items.length} sessions` : 'End session'}
                </button>
              )}
            </section>
          ))}
        </div>
      </div>

      {confirm ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-sessions-title"
          style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(8, 12, 30, 0.55)', padding: '1rem' }}
        >
          <div className="card" style={{ width: '100%', maxWidth: '28rem', padding: '1.25rem' }}>
            <h2 id="end-sessions-title" className="text-[17px] font-semibold text-ink">
              {confirm.kind === 'others'
                ? `Sign out all ${confirm.count} other ${confirm.count === 1 ? 'session' : 'sessions'}?`
                : `End ${confirm.count} ${confirm.count === 1 ? 'session' : 'sessions'} on ${confirm.device}?`}
            </h2>
            <p className="mt-2 text-[13px] text-muted">
              {confirm.kind === 'others'
                ? `Every other device is signed out: ${confirm.count} ${confirm.count === 1 ? 'session' : 'sessions'} in all. Each one has to sign in again with the password and the code. This device stays signed in.`
                : `${confirm.count === 1 ? 'That session is' : `All ${confirm.count} of those sessions are`} signed out for real, not paused: ${confirm.device} has to sign in again. Nothing else about the account changes.`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const target = confirm;
                  setConfirm(null);
                  if (target.kind === 'others') endOthers();
                  else endGroup(target.items);
                }}
              >
                {confirm.kind === 'others' ? 'Sign out every other device' : 'End the sessions'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
