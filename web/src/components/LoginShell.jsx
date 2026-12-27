import { useEffect } from 'react';
import { ThemeToggle } from './ui';

/**
 * One centred column, brand above the form, the whole composition held in the
 * middle of the viewport with the space split evenly. The arcs are clipped to
 * the column so no line ever crosses the text.
 */
export default function LoginShell({ title, subtitle, children, footer }) {
  useEffect(() => {
    document.documentElement.classList.add('auth-surface');
    document.body.classList.add('auth-surface');
    return () => {
      document.documentElement.classList.remove('auth-surface');
      document.body.classList.remove('auth-surface');
    };
  }, []);

  return (
    <div className="on-dark relative flex min-h-screen flex-col">
      <div className="pointer-events-none absolute inset-0 login-vignette" />
      <div className="pointer-events-none absolute inset-0 login-grain" />

      <div className="relative mx-auto flex w-full max-w-[560px] items-center justify-between px-6 pt-7 sm:px-8">
        <span className="t-2xs font-medium uppercase tracking-[.26em] text-white/35">Instant payments</span>
        <ThemeToggle />
      </div>

      <div className="relative flex w-full flex-1 items-center justify-center px-6 py-12 sm:px-8">
        <div className="relative w-full max-w-[460px] xl:max-w-[520px]">
          <svg
            className="pointer-events-none absolute left-1/2 top-[-16%] h-[150%] w-[190%] -translate-x-1/2 opacity-70"
            viewBox="0 0 1000 1000"
            aria-hidden="true"
          >
            <circle cx="500" cy="500" r="330" stroke="#5B3DF5" strokeOpacity="0.20" fill="none" strokeWidth="1" />
            <circle cx="500" cy="500" r="430" stroke="#19C29A" strokeOpacity="0.13" fill="none" strokeWidth="1" />
            <circle cx="500" cy="500" r="530" stroke="#ffffff" strokeOpacity="0.05" fill="none" strokeWidth="1" />
            <circle
              className="ring-turn ring-turn--outer"
              cx="500" cy="500" r="530"
              stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="700 2630"
              fill="none"
            />
            <circle
              className="ring-turn"
              cx="500" cy="500" r="430"
              stroke="#19C29A" strokeOpacity="0.5" strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="430 2271"
              fill="none"
            />
            <circle
              className="ring-turn ring-turn--slow"
              cx="500" cy="500" r="330"
              stroke="#5B3DF5" strokeOpacity="0.65" strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="300 1773"
              fill="none"
            />
          </svg>

          <div className="relative">
            <div className="t-5xl fw-700 text-center tracking-[-0.04em] sm:text-[64px] lg:text-[76px] xl:text-[clamp(76px,5.2vw,112px)]">
              FYN<span className="wordmark-za">ZA</span>
            </div>
            <div className="mx-auto mt-6 h-px w-16 bg-white/20" />

            <div className="mt-10 sm:mt-12">
              <h1 className="t-2xl fw-700 sm:text-[28px] xl:text-[34px]">{title}</h1>
              {subtitle ? <p className="mt-2.5 t-md text-white/55 xl:text-[17px]">{subtitle}</p> : null}
              <div className="mt-9">{children}</div>
              {footer ? <div className="mt-9 t-sm text-white/45">{footer}</div> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
