const DAY = 86400000;

export function startOfDay(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Last `days` days of settled movement, one bucket per day. */
export function dailyBuckets(transfers, days = 7, now = new Date()) {
  const today = startOfDay(now);
  const buckets = Array.from({ length: days }, (_, index) => {
    const day = new Date(today.getTime() - (days - 1 - index) * DAY);
    return {
      day,
      label: new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(day),
      short: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(day),
      in: 0,
      out: 0,
      count: 0,
    };
  });
  for (const tx of transfers ?? []) {
    if (tx.status !== 'completed') continue;
    const index = Math.round((startOfDay(tx.createdAt) - buckets[0].day) / DAY);
    if (index < 0 || index >= days) continue;
    if (tx.direction === 'in') buckets[index].in += Number(tx.amount ?? 0);
    else buckets[index].out += Number(tx.amount ?? 0);
    buckets[index].count += 1;
  }
  return buckets;
}

/**
 * Closing balance for each of the last `days` days, walked backwards from the
 * balance the bank reports now. Nothing is invented: the line is the current
 * balance minus the movements that happened after each day.
 */
export function balanceSeries(transfers, currentBalance, days = 7, now = new Date()) {
  const buckets = dailyBuckets(transfers, days, now);
  const net = buckets.map((bucket) => bucket.in - bucket.out);
  const closes = new Array(days).fill(0);
  let running = Number(currentBalance ?? 0);
  for (let index = days - 1; index >= 0; index -= 1) {
    closes[index] = running;
    running -= net[index];
  }
  return buckets.map((bucket, index) => ({ ...bucket, close: closes[index] }));
}

export function todayTotals(transfers, now = new Date()) {
  const today = startOfDay(now);
  const totals = { in: 0, out: 0, count: 0, refused: 0 };
  for (const tx of transfers ?? []) {
    if (startOfDay(tx.createdAt) - today !== 0) continue;
    if (tx.status === 'completed') {
      if (tx.direction === 'in') totals.in += Number(tx.amount ?? 0);
      else totals.out += Number(tx.amount ?? 0);
      totals.count += 1;
    } else if (tx.status === 'rejected') {
      totals.refused += 1;
    }
  }
  return totals;
}
