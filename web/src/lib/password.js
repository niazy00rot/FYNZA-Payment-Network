/**
 * Password policy and strength, shared by the form and mirrored on the server.
 * Score 0-4; the form refuses below 2 and the server refuses anything the
 * policy rejects, so hiding the meter changes nothing.
 */
export const PASSWORD_MIN = 8;

export function passwordChecks(value = '') {
  return {
    length: value.length >= PASSWORD_MIN,
    lower: /[a-z]/.test(value),
    upper: /[A-Z]/.test(value),
    digit: /\d/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };
}

export function passwordScore(value = '') {
  const checks = passwordChecks(value);
  let score = 0;
  if (checks.length) score += 1;
  if (checks.lower && checks.upper) score += 1;
  if (checks.digit) score += 1;
  if (checks.symbol || value.length >= 14) score += 1;
  if (!checks.length) score = Math.min(score, 1);
  return Math.min(4, score);
}

export const STRENGTH_LABEL = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
export const STRENGTH_COLOR = ['#E5484D', '#E5484D', '#F0A020', '#5B3DF5', '#19C29A'];

export function passwordProblem(value = '') {
  const checks = passwordChecks(value);
  if (!checks.length) return `Use at least ${PASSWORD_MIN} characters.`;
  if (passwordScore(value) < 2) return 'Add an uppercase letter or a number.';
  return null;
}
