import puppeteer from 'puppeteer-core';
import fs from 'fs';
import { execFileSync } from 'child_process';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const boot=JSON.parse(fs.readFileSync('/tmp/fynza-bootstrap.json','utf8'));
const codeFor=(phone,purpose)=>{
  const env={...process.env, AWS_ACCESS_KEY_ID:boot.AccessKeyId, AWS_SECRET_ACCESS_KEY:boot.SecretAccessKey,
    PATH:`${process.env.HOME}/.local/bin:${process.env.PATH}`,
    REMOTE_CMD:`docker exec transec-postgres-1 psql -U transec -d transec_central -tAc "select code from qa_code_capture where phone='${phone}' and purpose='${purpose}' order by created_at desc limit 1"`};
  try { const o=execFileSync('python3',['/tmp/q3.py'],{env,encoding:'utf8'}); const m=o.match(/\b(\d{6})\b/); return m?m[1]:null; } catch(e){ return null; }
};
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
  await wait(550);
  await page.screenshot({path:`${OUT}/${name}.png`, fullPage:full});
  const txt = await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,200));
  n++; console.log(`${String(n).padStart(2,'0')} ${name} :: ${page.url().replace(B,'')} :: ${txt}`);
};
const login = async (phone, pw) => {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username', phone, {delay:10});
  await page.type('#password', pw, {delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1500);
};
const typeInto = async (sel, val) => { const el=await page.$(sel); if(!el){console.log('no',sel);return false;} await el.click({clickCount:3}); await el.type(String(val),{delay:12}); return true; };
try {
  await login('01066778899','Fynza#2026');
  // ---- transfer to a NEW recipient with an affordable amount
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(800);
  await shot('04-transfer-start');
  const ins = await page.$$('input.input');
  if (ins[0]) await ins[0].type('01233445566',{delay:12});
  await click('Search'); await wait(1700);
  await shot('05-transfer-recipient-resolved');
  await click('Continue'); await wait(800);
  await typeInto('input[placeholder="0.00"]','5');
  await wait(400); await shot('06-transfer-amount');
  await click('Review'); await wait(1400);
  await shot('07-transfer-review');
  await click('Confirm transfer'); await wait(2000);
  await shot('08-transfer-code-sent');
  const code = codeFor('01066778899','transfer_confirm');
  console.log('code ->', code);
  const cbox = await page.$('input[inputmode="numeric"], input[placeholder*="code" i], input[maxlength="6"]');
  if (cbox && code) { await cbox.click(); await cbox.type(code,{delay:25}); await wait(300); await shot('09-transfer-code-entered'); }
  const r = await click('Confirm identity'); console.log('confirmid ->', r);
  await wait(3200);
  await shot('10-transfer-result');
  // ---- fraud refusal: second distinct recipient inside 300s
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(700);
  const ins2 = await page.$$('input.input');
  if (ins2[0]) await ins2[0].type('01555667788',{delay:12});
  await click('Search'); await wait(1600);
  await click('Continue'); await wait(700);
  await typeInto('input[placeholder="0.00"]','1');
  await click('Review'); await wait(1200);
  await shot('11-transfer-review-second-recipient');
  await click('Confirm transfer'); await wait(2200);
  await shot('12-transfer-fraud-refused');
  // ---- beneficiaries add by account number
  await page.goto(`${B}/beneficiaries`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('13-beneficiaries-list', true);
  const bphone = await page.$('input');
  if (bphone) { await bphone.click(); await bphone.type('01099887766',{delay:15}); }
  await click('Check'); await wait(1800);
  await shot('14-beneficiary-add-resolved');
  console.log('save ->', await click('Save'));
  await wait(1500); await shot('15-beneficiary-saved', true);
  // ---- limits change with email code
  await page.goto(`${B}/limits`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('16-limits', true);
  await typeInto('input','12000');
  await wait(300);
  console.log('sendcode ->', await click('Send code to my email'));
  await wait(2200); await shot('17-limits-code-sent');
  const lcode = codeFor('01066778899','limit_change') || codeFor('01066778899','transfer_confirm');
  console.log('limit code ->', lcode);
  const lc = await page.$('input[inputmode="numeric"], input[placeholder*="code" i]');
  if (lc && lcode) { await lc.click(); await lc.type(lcode,{delay:20}); }
  console.log('confirmlimit ->', await click('Confirm new limit'));
  await wait(2200); await shot('18-limits-updated');
  // ---- sessions / receive
  await page.goto(`${B}/sessions`,{waitUntil:'networkidle2'}); await wait(900); await shot('19-sessions', true);
  await page.goto(`${B}/receive`,{waitUntil:'networkidle2'}); await wait(900); await shot('20-receive', true);
  // ---- sign out
  await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(700);
  console.log('signout ->', await click('Sign out'));
  await wait(1600); await shot('21-signed-out');
} catch (e) { console.log('ERROR', e.message); }
await browser.close();
