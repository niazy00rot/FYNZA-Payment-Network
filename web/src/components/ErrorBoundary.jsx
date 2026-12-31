import React from 'react';

/**
 * The last line of defence: one screen failing must not blank the whole app.
 *
 * A missing import once took the whole customer app down to a white page, with
 * nothing on screen to say what happened. Anything that throws while rendering
 * now lands here instead, with the words a person can act on, the technical
 * line kept small underneath, and two ways out.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, where: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Kept for the console and for anyone reading the demo: no user data, just
    // the message and the component stack React already built.
    this.setState({ where: info?.componentStack ?? null });
    if (typeof console !== 'undefined' && console.error) {
      console.error('FYNZA screen failed:', error, info?.componentStack);
    }
  }

  reset() {
    this.setState({ error: null, where: null });
  }

  render() {
    const { error, where } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: '32px 20px',
          background: 'var(--bg-main, #2a1238)',
          color: 'var(--text-main, #ffffff)',
          fontFamily: 'var(--font-main, Inter, sans-serif)',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 560,
            borderRadius: 'var(--radius-lg, 22px)',
            border: '1px solid var(--border-color, rgba(255,255,255,.14))',
            background: 'var(--bg-card, rgba(52,23,74,.72))',
            boxShadow: 'var(--shadow-pop, 0 18px 44px rgba(20,6,34,.55))',
            padding: '26px 24px',
          }}
        >
          <div style={{ fontSize: 12, letterSpacing: '.16em', textTransform: 'uppercase', color: 'var(--color-danger, #ef4444)', fontWeight: 700 }}>
            This screen stopped
          </div>
          <h1 style={{ margin: '10px 0 0', fontSize: 20, fontWeight: 700 }}>
            Something on this page failed to load
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary, rgba(255,255,255,.72))' }}>
            The rest of the app is unaffected and your account has not changed. Try the screen again; if it fails the
            same way, reload the page and sign in as usual.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
            <button
              type="button"
              onClick={this.reset}
              style={{
                border: 0,
                borderRadius: 12,
                padding: '11px 18px',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
                color: 'var(--on-yellow, #2a1000)',
                background: 'var(--grad-orange, linear-gradient(100deg,var(--color-brand),var(--color-brand)))',
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                borderRadius: 12,
                padding: '11px 18px',
                fontWeight: 600,
                fontSize: 14,
                cursor: 'pointer',
                color: 'inherit',
                background: 'rgba(255,255,255,.08)',
                border: '1px solid rgba(255,255,255,.14)',
              }}
            >
              Reload the page
            </button>
          </div>

          <details style={{ marginTop: 18 }}>
            <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted, rgba(255,255,255,.6))' }}>
              Technical detail
            </summary>
            <pre
              style={{
                marginTop: 8,
                maxHeight: 180,
                overflow: 'auto',
                fontSize: 11,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: 'var(--text-muted, rgba(255,255,255,.6))',
                background: 'rgba(0,0,0,.22)',
                borderRadius: 10,
                padding: '10px 12px',
                fontFamily: 'var(--font-mono, monospace)',
              }}
            >
              {String(error?.message ?? error)}
              {where ? `\n${where.trim().split('\n').slice(0, 6).join('\n')}` : ''}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}
