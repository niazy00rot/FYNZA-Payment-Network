import { useCallback, useEffect, useState } from 'react';
import { initials } from '../lib/format';

export function Logo({ size = 22, light = false }) {
  return <Wordmark light={light} />;
}

/* The mark: a spark that lights a node. Reads at 16px, no tile, no box. */
export function Mark({ className = 'wordmark-mark' }) {
  return (
    <svg className={className} viewBox="0 0 40 24" role="presentation" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="fynza-spark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-brand)" />
          <stop offset="1" stopColor="var(--color-brand)" />
        </linearGradient>
      </defs>
      <path
        d="M11 1.4 L13.7 8.3 L20.6 11 L13.7 13.7 L11 20.6 L8.3 13.7 L1.4 11 L8.3 8.3 Z"
        fill="currentColor"
      />
      <path
        d="M23 7.6 Q30.4 8.6 31.4 12 Q30.4 15.4 23 16.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.9"
      />
      <circle cx="35.2" cy="12" r="2.4" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ light = false, mark = true }) {
  return (
    <span className={`wordmark ${light ? 'is-light' : ''}`} aria-label="FYNZA">
      {mark ? <Mark /> : null}
      <span className="wordmark-text chic-wordmark-text">FYNZA</span>
    </span>
  );
}

export function Avatar({ name, size = 40, className = '' }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-bold text-brand ${className}`} style={{ width: size, height: size }}>
      {initials(name)}
    </span>
  );
}

export function StatusPill({ status }) {
  if (status === 'completed') return <span className="chip bg-success-soft text-success">Completed</span>;
  if (status === 'rejected') return <span className="chip bg-danger-soft text-danger">Rejected</span>;
  if (status === 'failed') return <span className="chip bg-danger-soft text-danger">Failed</span>;
  if (status === 'held') return <span className="chip bg-warn-soft text-warn">Held for review</span>;
  return <span className="chip bg-canvas text-muted">Pending</span>;
}

export function Spinner({ className = '' }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white ${className}`} />;
}

export function Toast({ items, onDismiss }) {
  if (!items.length) return null;
  return (
    <div className="toast-stack" role="region" aria-live="polite">
      {items.map((item) => {
        const tone = item.tone === 'error' ? 'error' : item.tone === 'info' ? 'info' : 'success';
        return (
          <div
            key={item.id}
            className={`toast toast--${tone}`}
            role="status"
            onClick={() => onDismiss(item.id)}
          >
            <span className="toast-icon">
              <i className={`fa-solid ${tone === 'error' ? 'fa-triangle-exclamation' : tone === 'info' ? 'fa-circle-info' : 'fa-check'}`} aria-hidden="true" />
            </span>
            <div className="toast-body">
              <strong className="toast-title">{item.title}</strong>
              {item.text ? <span className="toast-text">{item.text}</span> : null}
              {tone === 'error' && item.retry ? (
                <button
                  type="button"
                  className="toast-retry"
                  onClick={(event) => { event.stopPropagation(); onDismiss(item.id); item.retry(); }}
                >
                  Try again
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function useToasts() {
  const [items, setItems] = useState([]);
  const push = useCallback((tone, title, text, retry) => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, tone, title, text, retry }].slice(-1));
    setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 5000);
  }, []);
  return { items, push, dismiss: (id) => setItems((current) => current.filter((item) => item.id !== id)) };
}

/* Any screen can raise the same toast without threading a provider through. */
export function toast(tone, title, text, retry) {
  window.dispatchEvent(new CustomEvent('fynza:toast', { detail: { tone, title, text, retry } }));
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    const stored = localStorage.getItem('fynza.theme');
    if (stored) return stored === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.classList.toggle('dark', dark);
    localStorage.setItem('fynza.theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <button
      type="button"
      onClick={() => setDark((value) => !value)}
      className="theme-btn theme-toggle"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={dark}
      title={dark ? 'Light mode' : 'Dark mode'}
    >
      <i className={`fa-solid ${dark ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true" />
      <span className="theme-toggle-label">{dark ? 'Light' : 'Dark'}</span>
    </button>
  );
}
