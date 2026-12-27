import MoneyFlow from './MoneyFlow';
import { ThemeToggle, Wordmark } from './ui';

/**
 * One composition for every auth screen: a cover panel and a form panel that
 * share a single grid, one gutter and one baseline. On a phone the cover
 * collapses to a short header and the form takes the screen.
 */
export default function AuthShell({ eyebrow, title, subtitle, children, footer, cover = {} }) {
  const {
    headline = ['Move money in', 'seconds', ', while the network guards the account.'],
    copy = 'An instant payment network between two independent banks, with a fraud check on every transfer before it moves.',
    stats = [
      ['107 ms', 'settlement'],
      ['2', 'independent banks'],
      ['1 rule', 'account takeover'],
    ],
  } = cover;

  return (
    <div className="min-h-screen bg-canvas dark:bg-[#070c1a]">
      <div className="mx-auto grid min-h-screen max-w-[1240px] grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <aside className="relative overflow-hidden bg-navy px-6 py-8 sm:px-10 lg:sticky lg:top-0 lg:h-screen lg:px-14 lg:py-12">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_85%_-10%,rgba(91,61,245,.45),transparent_60%),radial-gradient(60%_55%_at_-10%_105%,rgba(25,194,154,.28),transparent_60%)]" />
          <div className="relative flex h-full flex-col">
            <div className="flex items-center justify-between">
              <Wordmark light />
              <span className="lg:hidden"><ThemeToggle /></span>
            </div>

            <div className="mt-10 lg:mt-16">
              <h1 className="max-w-[16ch] text-[28px] font-bold leading-[1.25] text-white sm:text-[34px] lg:text-[40px]">
                {headline[0]} <span className="text-success">{headline[1]}</span>{headline[2]}
              </h1>
              <p className="mt-4 max-w-[46ch] text-[14px] leading-relaxed text-white/60 lg:text-[15px]">{copy}</p>
            </div>

            <div className="mt-8 hidden rounded-[24px] border border-white/10 bg-white/5 p-4 backdrop-blur lg:mt-auto lg:block">
              <MoneyFlow />
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {stats.map(([value, label]) => (
                  <div key={label} className="rounded-2xl bg-white/5 p-2.5">
                    <div className="text-[15px] font-bold text-white">{value}</div>
                    <div className="text-[11px] text-white/50">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <main className="flex items-start justify-center px-5 py-8 sm:px-8 lg:items-center lg:px-14 lg:py-12">
          <div className="w-full max-w-[440px]">
            <div className="mb-6 hidden justify-end lg:flex">
              <ThemeToggle />
            </div>
            {eyebrow ? <div className="mb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-brand">{eyebrow}</div> : null}
            <h2 className="text-[26px] font-bold tracking-tight lg:text-[28px]">{title}</h2>
            {subtitle ? <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{subtitle}</p> : null}
            <div className="mt-7">{children}</div>
            {footer ? <div className="mt-6 border-t border-line pt-5 text-center text-[12.5px] text-muted dark:border-white/10">{footer}</div> : null}
          </div>
        </main>
      </div>
    </div>
  );
}
