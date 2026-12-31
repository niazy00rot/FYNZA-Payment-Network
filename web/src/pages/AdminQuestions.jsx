import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../api';

/**
 * What operators asked the console, and what it answered.
 *
 * The Arabic box parses in the page, so this log is the only record of the
 * questions it could not answer. It is small on purpose: the last sixty, with
 * the failures marked, and only an operator can read it.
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
};

const SPACE = 8;
const TYPE = { display: 34, body: 15, micro: 12 };

const when = (iso) => {
  const date = new Date(iso);
  return `${date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} · ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export default function AdminQuestions() {
  const [data, setData] = useState(null);
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 760);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 760);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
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
      .askLog(100)
      .then((payload) => alive && setData(payload))
      .catch((err) => alive && setError(err?.body?.message ?? 'The question log could not be read.'));
    return () => {
      alive = false;
    };
  }, []);

  const entries = (data?.entries ?? []).filter((row) => (onlyFailed ? !row.understood : true));

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        marginTop: -24,
        marginLeft: narrow ? -28 : 0,
        marginRight: narrow ? -28 : 0,
        padding: narrow ? '14px 14px 32px' : '18px 44px 40px',
        minHeight: '100vh',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        background: 'transparent',
        color: T.ink,
      }}
    >
      <div style={{ maxWidth: 1400, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: SPACE * 2 }}>
        <div style={{ display: 'flex', flexDirection: narrow ? 'column' : 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: narrow ? SPACE * 2 : SPACE * 3 }}>
          <div style={{ minWidth: 0, width: narrow ? '100%' : 'auto' }}>
            <Link to="/admin/dashboard" style={{ fontSize: 12.5, fontWeight: 600, color: '#4B2FD1', textDecoration: 'none' }}>← Review queue</Link>
            <h1 style={{ fontSize: TYPE.display, fontWeight: 600, letterSpacing: '-0.02em', margin: '8px 0 0' }}>Question log</h1>
            <p style={{ margin: '6px 0 0', fontSize: TYPE.body, color: T.muted }}>
              Every question typed into the console's Arabic box, with the answer it produced. The ones it could not answer are marked, so they can be fixed instead of guessed at.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: narrow ? SPACE : SPACE * 2, paddingTop: narrow ? 0 : 6, width: narrow ? '100%' : 'auto' }}>
            <div style={{ textAlign: 'left', minWidth: 96 }}>
              <div style={{ fontSize: 12, letterSpacing: '0.16em', color: T.faint, fontWeight: 600, whiteSpace: 'nowrap' }}>ASKED</div>
              <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{data?.total ?? 0}</div>
            </div>
            <div style={{ textAlign: 'left', minWidth: 96 }}>
              <div style={{ fontSize: 12, letterSpacing: '0.16em', color: T.faint, fontWeight: 600, whiteSpace: 'nowrap' }}>NOT UNDERSTOOD</div>
              <div style={{ fontSize: 22, fontWeight: 600, color: data?.failed ? T.red : T.green, fontVariantNumeric: 'tabular-nums' }}>{data?.failed ?? 0}</div>
            </div>
            <button
              onClick={() => setOnlyFailed((on) => !on)}
              style={{ padding: '8px 14px', borderRadius: 999, border: `1px solid ${onlyFailed ? '#C9BEF8' : '#D5DAE6'}`, background: onlyFailed ? '#EDE9FE' : '#FFFFFF', color: onlyFailed ? '#3A21B8' : '#3A4356', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
            >
              Only the failures
            </button>
          </div>
        </div>

        {error ? <div style={{ borderRadius: 12, border: '1px solid rgba(248,113,113,.4)', background: 'rgba(248,113,113,.1)', padding: '10px 14px', color: '#9A5B00', fontSize: 14 }}>{error}</div> : null}

        <div style={{ borderRadius: 16, border: `1px solid ${T.hair}`, background: '#FFFFFF', overflow: 'hidden' }}>
          <div style={{ display: narrow ? 'none' : 'grid', gridTemplateColumns: '150px minmax(0, 1fr) 130px minmax(0, 1.1fr)', gap: 14, padding: '11px 18px', borderBottom: `1px solid ${T.hair}`, fontSize: 11.5, letterSpacing: '0.14em', color: T.faint, fontWeight: 600 }}>
            <span>TIME</span>
            <span>WHAT HE ASKED</span>
            <span>UNDERSTOOD</span>
            <span>WHAT CAME BACK</span>
          </div>
          <div className="fynza-scroll" style={{ maxHeight: 620, overflowY: 'auto' }}>
            {entries.map((row) => (
              <div key={row.id} style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '150px minmax(0, 1fr) 130px minmax(0, 1.1fr)', gap: narrow ? 6 : 14, padding: narrow ? '12px 14px' : '11px 18px', borderBottom: '1px solid #EFEAF9', alignItems: 'start' }}>
                <span style={{ fontSize: 12.5, color: T.faint, fontVariantNumeric: 'tabular-nums' }}>{when(row.at)}</span>
                <span dir="rtl" style={{ fontSize: 14, color: T.ink, lineHeight: 1.5, textAlign: 'right' }}>{row.question}</span>
                <span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', border: `1px solid ${row.understood ? '#BFE8D8' : '#F2C9C3'}`, background: row.understood ? '#EAF7F1' : '#FCEDEB', color: row.understood ? '#10805C' : '#9A5B00' }}>
                    {row.understood ? 'ANSWERED' : 'NOT UNDERSTOOD'}
                  </span>
                  {row.matched ? <div style={{ fontSize: 11.5, color: T.faint, marginTop: 5 }}>{row.matched}</div> : null}
                </span>
                <span dir="rtl" style={{ fontSize: 13, color: T.soft, lineHeight: 1.55, textAlign: 'right' }}>{row.answer}</span>
              </div>
            ))}
            {!entries.length ? (
              <div style={{ padding: '22px 18px', fontSize: 13, color: T.faint, lineHeight: 1.6 }}>
                {onlyFailed ? 'No failed question has been logged yet.' : 'No question has been asked in the console yet. Every question typed into the Arabic box appears here with its answer.'}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
