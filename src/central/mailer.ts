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

function logo(): string {
  // The header band is navy, so the wordmark travels as the light-on-dark PNG:
  // drawn text in navy would vanish against the band, and inline SVG is stripped by clients.
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td>
        <img src="cid:${FYNZA_LOGO_CID}" height="26" alt="FYNZA" style="display:block;height:26px;width:auto;border:0;outline:none;text-decoration:none;" />
        <div style="margin-top:7px;font:400 11px/14px Helvetica,Arial,sans-serif;color:#A9B4D0;letter-spacing:.3px;">Instant payments</div>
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


/** The PNG bytes to attach, read once from the bundled asset. */
export function logoAttachment(): { filename: string; content: Buffer; cid: string } {
  // light-on-dark wordmark: white FYN + green ZA, transparent background
  return { filename: 'fynza-wordmark-on-dark.png', content: readFileSync(new URL('./assets/fynza-wordmark-on-dark.png', import.meta.url)), cid: FYNZA_LOGO_CID };
}
