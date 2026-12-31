/** Renders every customer email to an HTML file so the design can be looked at. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildCodeEmail, buildSignInEmail, buildTransferEmail, buildWelcomeEmail, FYNZA_LOGO_CID } from '../src/central/mailer';

const OUT = process.argv[2] ?? '/tmp/emails';
mkdirSync(OUT, { recursive: true });

let logo = '';
try {
  logo = `data:image/png;base64,${readFileSync('src/central/assets/fynza-wordmark-on-dark.png').toString('base64')}`;
} catch {
  logo = '';
}

const emails: Record<string, { subject: string; text: string; html: string }> = {
  'code-signup': buildCodeEmail({ code: '482913', minutes: 10, purpose: 'signup' }),
  'code-reset': buildCodeEmail({ code: '771204', minutes: 10, purpose: 'reset_password' }),
  'code-key': buildCodeEmail({ code: '930551', minutes: 10, purpose: 'key' }),
  'transfer-debit': buildTransferEmail({
    kind: 'debit', partyName: 'Abdallah Nasser', counterpartyName: 'Sara Mahmoud',
    amount: '1,500.00', currency: 'EGP', reference: 'TS-20261227-MN9VFW', status: 'settled',
    fromBank: 'Nile Bank', toBank: 'Horizon Bank', fromAccount: '100000000001',
    toAccount: '200000000001', when: '28/12/2026, 02:10', note: 'December rent',
    balanceAfter: '883.00 EGP',
  }),
  'transfer-credit': buildTransferEmail({
    kind: 'credit', partyName: 'Sara Mahmoud', counterpartyName: 'Abdallah Nasser',
    amount: '1,500.00', currency: 'EGP', reference: 'TS-20261227-MN9VFW', status: 'settled',
    fromBank: 'Nile Bank', toBank: 'Horizon Bank', fromAccount: '100000000001',
    toAccount: '200000000001', when: '28/12/2026, 02:10', note: 'December rent',
    balanceAfter: '3,210.00 EGP',
  }),
  welcome: buildWelcomeEmail({
    name: 'Abdallah Nasser', accountNumber: '100000000001', bankName: 'Nile Bank',
    signInUrl: 'https://fynza.example/login',
  }),
  signin: buildSignInEmail({
    name: 'Abdallah Nasser', accountNumber: '100000000001', bankName: 'Nile Bank',
    when: '28/12/2026, 02:10', device: 'Chrome on Mac',
  }),
};

for (const [name, mail] of Object.entries(emails)) {
  const html = logo ? mail.html.split(`cid:${FYNZA_LOGO_CID}`).join(logo) : mail.html;
  writeFileSync(`${OUT}/${name}.html`, html);
  console.log(name, mail.subject, html.length);
}
