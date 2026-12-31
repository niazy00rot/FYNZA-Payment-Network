import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const ADMPW = fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:932,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));

const click = async (text) => page.evaluate((t) => {
  const els=[...document.querySelectorAll('button, a, [role=button], summary')];
  const el = els.find((n) => (n.textContent||'').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return (el.textContent||'').trim().slice(0,40); } return null;
}, text);

let n = 0;
const shot = async (name, full=false) => {
  await wait(600);
  const p = `${OUT}/${name}.png`;
  await page.screenshot({path:p, fullPage:full});
  const txt = await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,160));
  n++; console.log(`${String(n).padStart(2,'0')} ${name} :: ${page.url().replace(B,'')} :: ${txt}`);
};

const login = async (phone, pw) => {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username', phone, {delay:15});
  await page.type('#password', pw, {delay:15});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1600);
};

try {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('01-login');
  await page.type('#username','01066778899',{delay:10});
  await page.type('#password','WrongPass#1',{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:15000}).catch(()=>{})]);
  await wait(1200); await shot('02-login-wrong-password');

  await login('01066778899','Fynza#2026');
  await shot('03-home', true);

  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('04-transfer-start');
  const ins = await page.$$('input.input');
  if (ins[0]) { await ins[0].type('01122334455',{delay:12}); }
  console.log('search ->', await click('Search'));
  await wait(1800); await shot('05-transfer-recipient-resolved');
  console.log('continue ->', await click('Continue'));
  await wait(900);
  const box = await page.$('input[placeholder="0.00"]');
  if (box) { await box.click({clickCount:3}); await box.type('75',{delay:20}); }
  await wait(500); await shot('06-transfer-amount');
  console.log('review ->', await click('Review'));
  await wait(1400); await shot('07-transfer-review');
  console.log('confirm ->', await click('Confirm transfer'));
  await wait(2600); await shot('08-transfer-result');

  await page.goto(`${B}/history`,{waitUntil:'networkidle2'}); await wait(1200);
  await shot('09-history', true);
  console.log('statement ->', await click('Statement'));
  await wait(2600); await shot('10-history-statement');

  await page.goto(`${B}/beneficiaries`,{waitUntil:'networkidle2'}); await wait(1000);
  await shot('11-beneficiaries', true);
  console.log('add ->', await click('Add'));
  await wait(800); await shot('12-beneficiary-add');

  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  await shot('13-identity', true);

  await page.goto(`${B}/receive`,{waitUntil:'networkidle2'}); await wait(1000);
  await shot('14-receive', true);

  await page.goto(`${B}/limits`,{waitUntil:'networkidle2'}); await wait(1000);
  await shot('15-limits', true);
  console.log('change ->', await click('Change'));
  await wait(1000); await shot('16-limits-change');

  await page.goto(`${B}/sessions`,{waitUntil:'networkidle2'}); await wait(1000);
  await shot('17-sessions', true);

  await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(800);
  console.log('signout ->', await click('Sign out'));
  await wait(1500); await shot('18-signed-out');

  await login('01010943355', ADMPW);
  await shot('19-admin-dashboard', true);
  await page.goto(`${B}/admin/users`,{waitUntil:'networkidle2'}); await wait(1400);
  await shot('20-admin-users', true);
  console.log('alerts ->', await click('Alert'));
  await wait(1200); await shot('21-admin-alerts');
  console.log('review ->', await click('Mark reviewed'));
  await wait(1200); await shot('22-admin-alert-reviewed');
  await page.goto(`${B}/admin/transfers`,{waitUntil:'networkidle2'}); await wait(1400);
  await shot('23-admin-transfers', true);
  await page.goto(`${B}/admin/logs`,{waitUntil:'networkidle2'}); await wait(1400);
  await shot('24-admin-logs', true);
  await page.goto(`${B}/admin/reconciliation`,{waitUntil:'networkidle2'}); await wait(1200);
  await shot('25-admin-reconciliation', true);
  console.log('run ->', await click('Run check'));
  await wait(2600); await shot('26-admin-reconciliation-result', true);
  await page.goto(`${B}/admin/users`,{waitUntil:'networkidle2'}); await wait(1200);
  console.log('create ->', await click('Create'));
  await wait(900); await shot('27-admin-create-user');
} catch (e) {
  console.log('ERROR', e.message);
}
await browser.close();
