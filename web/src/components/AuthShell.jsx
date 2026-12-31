import { Wordmark } from './ui';

/**
 * One composition for every auth screen: a single centred column, the wordmark
 * above a 440px form card, everything centred in the viewport.
 */
export default function AuthShell({ eyebrow, title, subtitle, children, footer }) {
  return (
    <div className="chic-auth">
      <main className="chic-auth-side">
        <div className="chic-auth-mark">
          <Wordmark />
        </div>
        <div className="chic-auth-card">
          {eyebrow ? <div className="chic-eyebrow mb-2">{eyebrow}</div> : null}
          <h2 className="chic-auth-title">{title}</h2>
          {subtitle ? <p className="chic-auth-sub mt-1.5">{subtitle}</p> : null}
          <div className="chic-auth-body mt-6">{children}</div>
          {footer ? <div className="chic-auth-foot mt-5">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
