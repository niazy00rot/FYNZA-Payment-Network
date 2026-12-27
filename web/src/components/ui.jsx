import { useEffect, useState } from 'react';
import { initials } from '../lib/format';

export function Logo({ size = 36, light = false }) {
  return (
    <span className="grid place-items-center rounded-[12px]" style={{ width: size, height: size, background: light ? 'rgba(255,255,255,.1)' : '#0E1B3D', border: light ? '1px solid rgba(255,255,255,.18)' : 'none' }}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M14 12h17v6.5H20.5v5.2h9.2v6.4h-9.2V36H14V12z" fill="#fff" />
        <path d="M26 24.6h9.5" stroke="#19C29A" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="37" cy="24.6" r="3.4" fill="#5B3DF5" />
      </svg>
    </span>
  );
}

export function Wordmark({ light = false }) {
  return (
    <span className="flex items-center gap-2.5">
      <Logo light={light} />
      <span className="text-[17px] font-bold tracking-tight" style={{ color: light ? '#fff' : undefined }}>
        FYN<span className="text-success">ZA</span>
      </span>
    </span>
  );
}

export function Avatar({ name, size = 40 }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-bold text-brand" style={{ width: size, height: size }}>
      {initials(name)}
    </span>
  );
}

export function StatusPill({ status }) {
  if (status === 'completed') return <span className="chip bg-success-soft text-success">Completed</span>;
  if (status === 'rejected') return <span className="chip bg-danger-soft text-danger">Rejected</span>;
  if (status === 'failed') return <span className="chip bg-danger-soft text-danger">Failed</span>;
  return <span className="chip bg-canvas text-muted">Pending</span>;
}

export function Spinner({ className = '' }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white ${className}`} />;
}

export function Toast({ items, onDismiss }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-3 md:bottom-6">
      {items.map((item) => (
        <div
          key={item.id}
          onClick={() => onDismiss(item.id)}
          className={`pointer-events-auto w-full max-w-md animate-rise rounded-2xl border p-3 text-sm shadow-xl ${
            item.tone === 'error' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-success/30 bg-success-soft text-success'
          }`}
        >
          <strong className="block text-[13px]">{item.title}</strong>
          {item.text && <span className="mt-0.5 block text-[12px] opacity-80">{item.text}</span>}
        </div>
      ))}
    </div>
  );
}

export function useToasts() {
  const [items, setItems] = useState([]);
  const push = (tone, title, text) => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, tone, title, text }].slice(-2));
    setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 4000);
  };
  return { items, push, dismiss: (id) => setItems((current) => current.filter((item) => item.id !== id)) };
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('transec.theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <button
      onClick={() => setDark((value) => !value)}
      className="grid h-9 w-9 place-items-center rounded-xl border border-line text-muted transition hover:text-ink dark:border-white/10 dark:text-white/60 dark:hover:text-white"
      aria-label="Toggle dark mode"
      title="Dark mode"
    >
      {dark ? '☀' : '☾'}
    </button>
  );
}
