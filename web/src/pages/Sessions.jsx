import { useEffect, useState } from 'react';
import { api } from '../api';

const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Sessions() {
  const [sessions, setSessions] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);

  const load = () => api.sessions().then((data) => setSessions(data.sessions)).catch(() => setSessions([]));
  useEffect(() => { load(); }, []);

  const end = async (id) => {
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

  const endOthers = async () => {
    setBusy('all');
    setNote(null);
    try {
      const result = await api.endOtherSessions();
      setNote(`${result.ended} other session${result.ended === 1 ? '' : 's'} ended. This one is still signed in.`);
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[21px] font-bold">Sessions and devices</h1>
          <p className="mt-1 text-[12.5px] text-muted">Every place this account is signed in. Ending a session signs that device out for real.</p>
        </div>
        <button className="btn btn-ghost" onClick={endOthers} disabled={busy === 'all'}>End all other sessions</button>
      </header>

      {note ? <p className="rounded-xl bg-canvas px-3 py-2 text-[12.5px] text-ink dark:bg-white/5">{note}</p> : null}

      <div className="card divide-y divide-line dark:divide-white/10">
        {(sessions ?? []).map((session) => (
          <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold">{session.device}</span>
                {session.current ? <span className="chip bg-success-soft text-success">This device</span> : null}
              </div>
              <div className="mt-1 text-[12px] text-muted">
                {session.location} · signed in {when(session.signedInAt)} · last active {when(session.lastSeenAt)}
              </div>
            </div>
            {session.current ? (
              <span className="text-[12px] text-muted">Current session</span>
            ) : (
              <button className="btn btn-ghost" onClick={() => end(session.id)} disabled={busy === session.id}>End session</button>
            )}
          </div>
        ))}
        {sessions && sessions.length === 0 ? <div className="p-6 text-center text-[12.5px] text-muted">No active sessions.</div> : null}
      </div>
    </div>
  );
}
