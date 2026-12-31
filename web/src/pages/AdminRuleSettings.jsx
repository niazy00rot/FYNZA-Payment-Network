import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../api';

/**
 * Rule settings: how hard each rule bites. This is settings material, so it
 * lives on its own page rather than under the queue an operator works from.
 * A high rule stops the money, a medium rule flags it, a low rule only writes
 * a line in the log.
 */

const T = {
  ink: '#1B2030',
  soft: '#2E3547',
  muted: '#5F6880',
  faint: '#6B7289',
  raised: '#FFFFFF',
  hair: '#E4DDF3',
  red: '#BE3327',
  amber: '#9A5B00',
  blue: '#4B2FD1',
};

const SPACE = 8;
const TYPE = { display: 34, body: 15, micro: 12 };

const SEVERITY = {
  high: { label: 'HIGH', colour: '#BE3327', blurb: 'the money stops, then it is reviewed' },
  medium: { label: 'MEDIUM', colour: '#9A5B00', blurb: 'the money moves, an alert is reviewed' },
  low: { label: 'LOW', colour: '#5F6880', blurb: 'written to the log, no alert' },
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
  REPEATED_FAILURES: 'Repeated failures',
  UNUSUAL_HOUR: 'Unusual hour',
};

const ruleLabel = (rule) => RULE_TEXT[rule] ?? String(rule ?? '').replaceAll('_', ' ').toLowerCase();

export default function AdminRuleSettings() {
  const [rules, setRules] = useState([]);
  const [notice, setNotice] = useState(null);

  const load = () => adminApi.rules().then((payload) => setRules(payload.rules ?? [])).catch(() => setNotice('The rule list could not be read.'));

  useEffect(() => {
    const previous = document.body.style.overflowX;
    document.body.style.overflowX = 'hidden';
    load();
    return () => {
      document.body.style.overflowX = previous;
    };
  }, []);

  const changeSeverity = async (rule, severity) => {
    setRules((current) => current.map((row) => (row.rule === rule ? { ...row, severity } : row)));
    setNotice(null);
    try {
      await adminApi.setRuleSeverity(rule, severity);
    } catch {
      setNotice('That change did not save.');
      load();
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        left: '50%',
        transform: 'translateX(-50%)',
        width: '100vw',
        marginTop: -24,
        padding: '22px 44px 40px',
        minHeight: '100vh',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        background: '#EEEAF8',
        color: T.ink,
      }}
    >
      <div style={{ maxWidth: 1600, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: SPACE * 2.5 }}>
        <div>
          <Link to="/admin/dashboard" style={{ fontSize: 12.5, fontWeight: 600, color: '#4B2FD1', textDecoration: 'none' }}>← Review queue</Link>
          <h1 style={{ fontSize: TYPE.display, fontWeight: 600, letterSpacing: '-0.02em', margin: '8px 0 0', color: T.ink }}>Rule settings</h1>
          <p style={{ margin: '6px 0 0', fontSize: TYPE.body, color: T.muted }}>
            How hard each rule bites. A change here applies to the next payment the rules look at; nothing already decided changes.
          </p>
        </div>

        {notice ? <div style={{ borderRadius: 12, border: '1px solid rgba(190,51,39,.35)', background: '#FBEDEB', padding: '12px 16px', color: '#BE3327', fontSize: 14 }}>{notice}</div> : null}

        <div className="rule-grid" style={{ gap: SPACE * 2, alignItems: 'start' }}>
          {['high', 'medium', 'low'].map((level) => {
            const meta = SEVERITY[level];
            const rows = rules.filter((row) => row.severity === level);
            return (
              <div key={level} style={{ borderRadius: 18, border: `1px solid ${T.hair}`, borderTop: `3px solid ${meta.colour}`, background: '#FFFFFF', overflow: 'hidden', boxShadow: '0 1px 2px rgba(27,32,48,.04)' }}>
                <div style={{ padding: '15px 18px', borderBottom: `1px solid ${T.hair}` }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 12.5, letterSpacing: '0.16em', color: meta.colour, fontWeight: 700 }}>{meta.label}</span>
                    <span style={{ fontSize: 13, color: T.faint, fontVariantNumeric: 'tabular-nums' }}>{rows.length} rules</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: T.faint, marginTop: 5 }}>{meta.blurb}</div>
                </div>
                <div style={{ padding: '6px 0' }}>
                  {rows.map((row) => (
                    <div key={row.rule} className="rule-row" style={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '11px 18px', borderBottom: '1px solid #F0EBFA' }}>
                      <div>
                        <div style={{ fontSize: 14, color: T.soft, fontWeight: 600 }}>{ruleLabel(row.rule)}</div>
                        <div style={{ fontSize: 12, color: T.faint, lineHeight: 1.45, marginTop: 3 }}>{row.note}</div>
                      </div>
                      <div role="group" aria-label={`Severity for ${ruleLabel(row.rule)}`} style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        {['high', 'medium', 'low'].map((value) => {
                          const active = row.severity === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => changeSeverity(row.rule, value)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: 8,
                                border: `1px solid ${active ? SEVERITY[value].colour : T.hair}`,
                                background: active ? SEVERITY[value].colour : '#FFFFFF',
                                color: active ? '#FFFFFF' : T.ink,
                                fontSize: 12.5,
                                fontFamily: 'inherit',
                                fontWeight: active ? 600 : 500,
                                cursor: active ? 'default' : 'pointer',
                              }}
                            >
                              {value}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {!rows.length ? <div style={{ padding: '16px 18px', fontSize: 13, color: T.faint }}>No rule is set to {level}.</div> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
