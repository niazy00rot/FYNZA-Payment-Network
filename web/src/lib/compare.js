/**
 * What the rules caught that nothing else would have.
 *
 * The comparison is not a simulation and it is not a second run: it reads one
 * window of real ledger rows and answers the only question that matters in a
 * demo, twice. With the rules, some of that traffic was stopped. Without them,
 * every one of those payments would have settled and the money would be gone.
 */

const money = (minor) => Math.round((minor || 0) / 100);

export function compareWindow(transfers = [], holds = [], minutes = 30, now = Date.now()) {
  const from = now - minutes * 60_000;
  const inWindow = transfers.filter((row) => new Date(row.at).getTime() >= from);

  const settled = inWindow.filter((row) => row.status === 'settled');
  const held = inWindow.filter((row) => row.status === 'held');
  const failed = inWindow.filter((row) => row.status === 'failed');

  const stoppedMinor = held.reduce((sum, row) => sum + row.amountMinor, 0);
  const settledMinor = settled.reduce((sum, row) => sum + row.amountMinor, 0);

  // the rule behind each hold, counted the way an operator reads it
  // alerts written by the retired risk model are history, not a rule that runs
  const live = holds.filter((hold) => !String(hold.rule || '').startsWith('RISK_MODEL'));
  const legacy = holds.length - live.length;

  const byRule = new Map();
  live
    .filter((hold) => new Date(hold.at).getTime() >= from)
    .forEach((hold) => {
      const entry = byRule.get(hold.rule) || { rule: hold.rule, count: 0, amountMinor: 0 };
      entry.count += 1;
      entry.amountMinor += hold.amountMinor || 0;
      byRule.set(hold.rule, entry);
    });

  return {
    minutes,
    withRules: {
      payments: inWindow.length,
      settled: settled.length,
      held: held.length,
      failed: failed.length,
      settledMinor,
      stoppedMinor,
      rules: [...byRule.values()].sort((a, b) => b.amountMinor - a.amountMinor),
    },
    withoutRules: {
      payments: inWindow.length,
      settled: settled.length + held.length,
      settledMinor: settledMinor + stoppedMinor,
      // what would have gone through untouched: the held rows, named
      wouldHaveGone: held
        .slice()
        .sort((a, b) => b.amountMinor - a.amountMinor)
        .slice(0, 6)
        .map((row) => ({
          from: row.fromAccount,
          to: row.toAccount,
          fromName: row.fromName,
          toName: row.toName,
          amountMinor: row.amountMinor,
          at: row.at,
        })),
    },
    legacy,
    caught: held.length,
    caughtMinor: stoppedMinor,
    moneyLabel: `${money(stoppedMinor).toLocaleString('en-US')} EGP`,
  };
}
