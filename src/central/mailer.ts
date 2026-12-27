import { readFileSync } from 'node:fs';
/**
 * FYNZA transactional email.
 *
 * Plain-text fallback plus a designed HTML body: the FYNZA wordmark, the brand
 * palette (#0E1B3D navy, #5B3DF5 purple, #19C29A green, #E5484D red) and a
 * clear breakdown of the transfer. Table-based layout with inline styles,
 * because that is what mail clients render.
 */

export const BRAND = {
  name: 'FYNZA',
  navy: '#0E1B3D',
  purple: '#5B3DF5',
  green: '#19C29A',
  red: '#E5484D',
  canvas: '#F5F7FC',
  muted: '#6B7280',
};

export interface TransferEmailInput {
  kind: 'debit' | 'credit';
  partyName: string;
  counterpartyName: string;
  amount: string;
  currency: string;
  reference: string;
  status: string;
  fromBank: string;
  toBank: string;
  fromAccount: string;
  toAccount: string;
  when: string;
  note?: string | null;
  balanceAfter?: string | null;
}

function mask(account: string): string {
  return account ? `•••• ${account.slice(-4)}` : '—';
}

/**
 * The mark travels as a CID attachment: mail clients block remote images and strip
 * inline SVG, so the PNG is embedded in the message itself.
 */
export const FYNZA_LOGO_CID = 'fynza-logo@fynza';

/**
 * The wordmark in the mail header.
 *
 * The default is drawn text, not an image: an embedded base64 picture is one of
 * the things a mail filter scores against, and the wordmark can carry the same
 * font, weight and two-tone colour without it. When the app sends through a
 * verified domain, set MAIL_LOGO=image and the same header goes back to the PNG
 * with no other change.
 */
function logo(): string {
  if ((process.env.MAIL_LOGO ?? 'image') !== 'text') {
    return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td>
        <img src="cid:${FYNZA_LOGO_CID}" height="44" alt="FYNZA" style="display:block;height:44px;width:auto;border:0;outline:none;text-decoration:none;" />
        <div style="margin-top:9px;font:400 12px/16px Helvetica,Arial,sans-serif;color:#A9B4D0;letter-spacing:.6px;text-transform:uppercase;">Instant payments</div>
      </td>
    </tr>
  </table>`;
  }
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td>
        <div style="font:700 30px/34px Helvetica,Arial,sans-serif;letter-spacing:2px;color:#FFFFFF;">FYN<span style="color:${BRAND.green};">ZA</span></div>
        <div style="margin-top:6px;font:400 12px/16px Helvetica,Arial,sans-serif;color:#A9B4D0;letter-spacing:.6px;text-transform:uppercase;">Instant payments</div>
      </td>
    </tr>
  </table>`;
}

function row(label: string, value: string): string {
  return `
  <tr>
    <td style="padding:10px 0;border-bottom:1px solid #E5E9F2;font:400 13px/18px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${label}</td>
    <td style="padding:10px 0;border-bottom:1px solid #E5E9F2;font:600 13px/18px Helvetica,Arial,sans-serif;color:${BRAND.navy};text-align:right;">${value}</td>
  </tr>`;
}

export function buildTransferEmail(input: TransferEmailInput): { subject: string; text: string; html: string } {
  const debit = input.kind === 'debit';
  const accent = debit ? BRAND.red : BRAND.green;
  const heading = debit ? 'Transfer sent' : 'Money received';
  const lead = debit
    ? `Your transfer to ${input.counterpartyName} has settled.`
    : `${input.counterpartyName} sent you money and it has settled in your account.`;
  const sign = debit ? '−' : '+';
  const subject = debit
    ? `FYNZA: ${sign}${input.amount} ${input.currency} sent to ${input.counterpartyName} (${input.reference})`
    : `FYNZA: ${sign}${input.amount} ${input.currency} received from ${input.counterpartyName} (${input.reference})`;

  const rows = [
    row('Amount', `<span style="color:${accent};">${sign}${input.amount} ${input.currency}</span>`),
    row('From', `${input.partyName === input.counterpartyName ? input.partyName : debit ? input.partyName : input.counterpartyName}<div style="font:400 11px/15px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${debit ? input.fromBank : input.toBank} · ${mask(debit ? input.fromAccount : input.toAccount)}</div>`),
    row('To', `${debit ? input.counterpartyName : input.partyName}<div style="font:400 11px/15px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${debit ? input.toBank : input.fromBank} · ${mask(debit ? input.toAccount : input.fromAccount)}</div>`),
    row('Reference', input.reference),
    row('Status', input.status),
    row('Time', input.when),
  ];
  if (input.note) rows.push(row('Note', input.note));
  if (input.balanceAfter) rows.push(row('Balance after', input.balanceAfter));

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:${BRAND.canvas};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.canvas};padding:28px 12px;">
  <tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #E5E9F2;">
      <tr><td style="background:${BRAND.navy};padding:20px 24px;">${logo()}</td></tr>
      <tr><td style="background:${BRAND.green};height:3px;line-height:3px;font-size:0;">&nbsp;</td></tr>
      <tr><td style="padding:24px 24px 8px;">
        <div style="font:600 12px/16px Helvetica,Arial,sans-serif;color:${accent};text-transform:uppercase;letter-spacing:1.2px;">${heading}</div>
        <div style="margin-top:10px;font:700 30px/34px Helvetica,Arial,sans-serif;color:${BRAND.navy};">${sign}${input.amount} <span style="font-size:16px;color:${BRAND.muted};">${input.currency}</span></div>
        <p style="margin:10px 0 0;font:400 14px/21px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${lead}</p>
      </td></tr>
      <tr><td style="padding:8px 24px 4px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join('')}</table>
      </td></tr>
      <tr><td style="padding:18px 24px 24px;">
        <p style="margin:0;font:400 12px/18px Helvetica,Arial,sans-serif;color:${BRAND.muted};">If you did not expect this transfer, contact your bank through the FYNZA app. Never share your password or a verification code.</p>
      </td></tr>
      <tr><td style="background:${BRAND.canvas};padding:14px 24px;font:400 11px/16px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
        FYNZA · instant payment network · this message was generated automatically, do not reply
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    `FYNZA — ${heading}`,
    '',
    lead,
    '',
    `Amount: ${sign}${input.amount} ${input.currency}`,
    `From: ${input.counterpartyName ? (debit ? input.partyName : input.counterpartyName) : input.partyName} (${debit ? input.fromBank : input.toBank})`,
    `To: ${debit ? input.counterpartyName : input.partyName} (${debit ? input.toBank : input.fromBank})`,
    `Reference: ${input.reference}`,
    `Status: ${input.status}`,
    `Time: ${input.when}`,
    input.note ? `Note: ${input.note}` : '',
    '',
    'If you did not expect this transfer, contact your bank through the FYNZA app.',
    'FYNZA — simulated instant payment network',
  ].filter(Boolean).join('\n');

  return { subject, text, html };
}


/** One shell for every customer email, so the whole set reads as one product. */
function shell(options: { heading: string; accent?: string; preheader: string; body: string; footerNote?: string }): string {
  const accent = options.accent ?? BRAND.green;
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:${BRAND.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${options.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.canvas};padding:28px 12px;">
  <tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #E5E9F2;">
      <tr><td style="background:${BRAND.navy};padding:22px 24px;">${logo()}</td></tr>
      <tr><td style="background:${accent};height:3px;line-height:3px;font-size:0;">&nbsp;</td></tr>
      <tr><td style="padding:26px 24px 6px;">
        <div style="font:600 12px/16px Helvetica,Arial,sans-serif;color:${accent};text-transform:uppercase;letter-spacing:1.2px;">${options.heading}</div>
      </td></tr>
      <tr><td style="padding:0 24px 24px;">${options.body}</td></tr>
      <tr><td style="background:${BRAND.canvas};padding:14px 24px;font:400 11px/16px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
        ${options.footerNote ?? 'FYNZA · instant payment network · this message was generated automatically, do not reply'}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

export interface WelcomeEmailInput {
  name: string;
  accountNumber: string;
  bankName: string;
  signInUrl: string;
}

export function buildWelcomeEmail(input: WelcomeEmailInput): { subject: string; text: string; html: string } {
  const subject = `Welcome to FYNZA, ${input.name.split(' ')[0]}`;
  const body = `
    <h1 style="margin:0;font:700 26px/32px Helvetica,Arial,sans-serif;color:${BRAND.navy};">Your account is open</h1>
    <p style="margin:10px 0 0;font:400 14px/21px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
      Hello ${input.name}, your FYNZA account was created and is ready to use.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
      ${row('Account holder', input.name)}
      ${row('Account number', `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;letter-spacing:.5px;">${input.accountNumber}</span>`)}
      ${row('Bank', input.bankName)}
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;background:${BRAND.canvas};border-radius:12px;">
      <tr><td style="padding:14px 16px;font:400 13px/20px Helvetica,Arial,sans-serif;color:${BRAND.navy};">
        <strong style="display:block;margin-bottom:6px;font:700 13px/18px Helvetica,Arial,sans-serif;">What you can do now</strong>
        Send money to any FYNZA account in seconds · get paid by showing your QR · watch every move in your history.
      </td></tr>
    </table>
    <p style="margin:20px 0 0;font:400 13px/20px Helvetica,Arial,sans-serif;color:${BRAND.navy};">
      Sign in with your mobile number in the FYNZA app.
    </p>
    <p style="margin:18px 0 0;font:400 12px/18px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
      FYNZA will never ask for your password or a verification code by email. If you did not open this account, contact support.
    </p>`;
  const text = [
    'FYNZA — your account is open',
    '',
    `Hello ${input.name}, your FYNZA account was created and is ready to use.`,
    '',
    `Account holder: ${input.name}`,
    `Account number: ${input.accountNumber}`,
    `Bank: ${input.bankName}`,
    '',
    'What you can do now: send money to any FYNZA account in seconds, get paid by showing your QR, and watch every move in your history.',
    '',
    'Sign in with your mobile number in the FYNZA app.',
    '',
    'FYNZA will never ask for your password or a verification code by email.',
  ].join('\n');
  return { subject, text, html: shell({ heading: 'Account created', preheader: `Welcome to FYNZA, ${input.name}`, body }) };
}

export interface CodeEmailInput {
  code: string;
  minutes: number;
  purpose?: string;
  /** The same code was already emailed and is being sent again unchanged. */
  resent?: boolean;
  /** This code replaced one that expired or ran out of attempts. */
  replaced?: boolean;
}

/** Every code has one job, so every code says which job it is doing. */
export type CodePurpose = 'signup' | 'verify_email' | 'new_recipient' | 'large_transfer' | 'reset_password' | 'limit_change' | 'signin';

const CODE_COPY: Record<CodePurpose, { subject: string; eyebrow: string; heading: string; lead: string; advice: string }> = {
  signup: {
    subject: 'Your FYNZA sign-up code',
    eyebrow: 'Sign-up',
    heading: 'Finish opening your account',
    lead: 'Enter this code on the sign-up screen to confirm your email and open your FYNZA account.',
    advice: 'If you did not start a sign-up, ignore this message. No account can be opened without this code.',
  },
  verify_email: {
    subject: 'Confirm your FYNZA email',
    eyebrow: 'Email check',
    heading: 'Confirm your email',
    lead: 'Enter this code to confirm the email on your FYNZA account.',
    advice: 'If this was not you, ignore this message and change your password in the app.',
  },
  new_recipient: {
    subject: 'Your FYNZA code for a new recipient',
    eyebrow: 'New recipient',
    heading: 'Confirm a transfer to a new recipient',
    lead: 'You are sending money to someone this account has not paid before. Enter this code on the transfer screen to release it.',
    advice: 'If this was not you, do not enter the code. Open FYNZA, check the transfer, and contact your bank.',
  },
  large_transfer: {
    subject: 'Your FYNZA code for a large transfer',
    eyebrow: 'Large transfer',
    heading: 'Confirm a large transfer',
    lead: 'This transfer is at or above the large-transfer threshold on your account. Enter this code to release it.',
    advice: 'If this was not you, do not enter the code. Open FYNZA, check the transfer, and contact your bank.',
  },
  reset_password: {
    subject: 'Your FYNZA password reset code',
    eyebrow: 'Password reset',
    heading: 'Reset your FYNZA password',
    lead: 'Enter this code to choose a new password. Every other device will be signed out once the password changes.',
    advice: 'If you did not ask to reset your password, do not enter the code. Your password stays as it is until this code is used.',
  },
  limit_change: {
    subject: 'Your FYNZA code for a limit change',
    eyebrow: 'Limit change',
    heading: 'Confirm a limit change',
    lead: 'Enter this code to change the daily transfer limit on your account.',
    advice: 'If this was not you, do not enter the code and contact your bank.',
  },
  signin: {
    subject: 'Your FYNZA sign-in code',
    eyebrow: 'Sign-in',
    heading: 'Sign in to FYNZA',
    lead: 'Enter this code to sign in.',
    advice: 'If this was not you, do not enter the code and change your password in the app.',
  },
};

export function buildCodeEmail(input: CodeEmailInput & { purpose?: CodePurpose }): { subject: string; text: string; html: string } {
  const purpose: CodePurpose = (input.purpose as CodePurpose) ?? 'verify_email';
  const copy = CODE_COPY[purpose] ?? CODE_COPY.verify_email;
  const digits = input.code.split('').join(' ');
  const body = `
    <h1 style="margin:0;font:700 26px/32px Helvetica,Arial,sans-serif;color:${BRAND.navy};">${copy.heading}</h1>
    <p style="margin:10px 0 0;font:400 14px/21px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${copy.lead}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;">
      <tr><td align="center" style="background:${BRAND.canvas};border:1px solid #E5E9F2;border-radius:16px;padding:26px 12px;">
        <div style="font:700 44px/48px 'SF Mono',Menlo,Consolas,monospace;color:${BRAND.navy};letter-spacing:6px;">${input.code}</div>
        <div style="margin-top:10px;font:400 12px/16px Helvetica,Arial,sans-serif;color:${BRAND.muted};">Expires in ${input.minutes} minutes · can be used once</div>
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font:400 12px/18px Helvetica,Arial,sans-serif;color:${BRAND.muted};">${copy.advice}</p>
    <p style="margin:10px 0 0;font:400 12px/18px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
      FYNZA will never ask you for this code by phone, message or email. Do not share it with anyone.
    </p>`;
  // One code per account at a time. A resend sends the same digits again, so
  // whichever email the customer opens, the number in it is the one that works;
  // a replacement says plainly that the earlier code is dead.
  const notice = input.resent
    ? 'This is the same code as the earlier email for this account, and the only code that works.'
    : input.replaced
      ? 'This code replaces the earlier one. Earlier codes no longer work.'
      : '';
  return {
    subject: copy.subject,
    text: [
      `${copy.heading}. ${copy.lead}`,
      '',
      `Your code is ${input.code}.`,
      '',
      notice,
      `It expires in ${input.minutes} minutes and can be used once. ${copy.advice} FYNZA never asks you for this code.`,
    ].filter((line) => line !== '').join('\n'),
    html: shell({ heading: copy.eyebrow, accent: BRAND.purple, preheader: `Code ${digits} · expires in ${input.minutes} minutes`, body }),
  };
}


export interface SignInEmailInput {
  name: string;
  accountNumber: string;
  bankName: string;
  when: string;
  device: string;
}

export function describeDevice(userAgent: string | undefined | null): string {
  const ua = String(userAgent ?? '');
  if (!ua) return 'an unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  const platform = /iPhone|iPad|iOS/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return platform ? `${browser} on ${platform}` : browser;
}

export function buildSignInEmail(input: SignInEmailInput): { subject: string; text: string; html: string } {
  const body = `
    <h1 style="margin:0;font:700 26px/32px Helvetica,Arial,sans-serif;color:${BRAND.navy};">You signed in</h1>
    <p style="margin:10px 0 0;font:400 15px/22px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
      Hello ${input.name}, your FYNZA account was opened just now.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
      ${row('Account', `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;">${input.accountNumber}</span>`)}
      ${row('Bank', input.bankName)}
      ${row('When', input.when)}
      ${row('Device', input.device)}
    </table>
    <p style="margin:18px 0 0;font:400 13px/20px Helvetica,Arial,sans-serif;color:${BRAND.muted};">
      If this was you, nothing to do. If it was not, contact your bank and change your password in the app.
    </p>`;
  const text = [
    'FYNZA — you signed in',
    '',
    `Hello ${input.name}, your FYNZA account was opened just now.`,
    '',
    `Account: ${input.accountNumber}`,
    `Bank: ${input.bankName}`,
    `When: ${input.when}`,
    `Device: ${input.device}`,
    '',
    'If this was you, nothing to do. If it was not, contact your bank and change your password in the app.',
  ].join('\n');
  return { subject: 'FYNZA: sign-in to your account', text, html: shell({ heading: 'Sign-in notice', accent: BRAND.purple, preheader: `Sign-in at ${input.when} from ${input.device}`, body }) };
}

/** The PNG bytes to attach, read once from the bundled asset. */
export function logoAttachment(): { filename: string; content: Buffer; cid: string } {
  // light-on-dark wordmark: white FYN + green ZA, transparent background
  return { filename: 'fynza-wordmark-on-dark.png', content: readFileSync(new URL('./assets/fynza-wordmark-on-dark.png', import.meta.url)), cid: FYNZA_LOGO_CID };
}
