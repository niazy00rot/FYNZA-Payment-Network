import { useEffect } from 'react';
import { Wordmark } from './ui';

/**
 * One composition for sign-in and recovery: a saturated cover field on the
 * left carrying the name and the promise, the form on a quiet ground at the
 * right. On a phone the cover folds into a short header above the form.
 */
export default function LoginShell({ title, subtitle, children, footer }) {
  // Signed-out pages have no toggle, but they still honour the saved theme.
  // Read-only: this never writes the preference back.
  useEffect(() => {
    let stored = null;
    try { stored = localStorage.getItem('fynza.theme'); } catch (e) { stored = null; }
    const system = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = stored ? stored === 'dark' : system;
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.classList.toggle('dark', dark);
  }, []);

  return (
    <div className="chic-auth">

      <main className="chic-auth-side">
        <div className="chic-auth-mark">
          <Wordmark />
        </div>
        <div className="chic-auth-card">
          <h2 className="chic-auth-title">{title}</h2>
          {subtitle ? <p className="chic-auth-sub">{subtitle}</p> : null}
          <div className="chic-auth-body">{children}</div>
          {footer ? <div className="chic-auth-foot">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
