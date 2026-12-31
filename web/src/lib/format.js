export function money(value, withCurrency = true) {
  const formatted = Number(value ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return withCurrency ? `${formatted} EGP` : formatted;
}
/**
 * Money in minor units (piastres) as the app shows it everywhere: thousand
 * separators, two decimals, and the currency only where the figure needs it.
 * Pages import this instead of carrying their own toLocaleString.
 */
export function minorMoney(minor, withCurrency = true) {
  const formatted = Number(minor ?? 0) / 100;
  const text = formatted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return withCurrency ? `${text} EGP` : text;
}

export function time(iso) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
export function dateTime(iso) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
export function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}
export function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('');
}
export function accountLabel(accountNumber = '') {
  return `•••• ${accountNumber.slice(-4)}`;
}
export function phone(accountNumber = '') {
  return accountNumber.length === 11 ? `${accountNumber.slice(0, 4)} ${accountNumber.slice(4, 7)} ${accountNumber.slice(7)}` : accountNumber;
}
