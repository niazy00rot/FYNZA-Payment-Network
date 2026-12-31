import puppeteer from 'puppeteer-core';
import fs from 'fs';
import { execFileSync } from 'child_process';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/rep';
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
const shot = async (name) => { await wait(450);
  await page.screenshot({path:`${OUT}/${name}.png`});
  console.log(name, '::', (await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | '))).slice(0,120)); };
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
const typeInto = async (sel,val)=>{ const el=await page.$(sel); if(!el) return false; await el.click({clickCount:3}); await el.type(String(val),{delay:12}); return true; };
try {
  await login('01233445566','Fynza#2026');
  // transfer, new recipient, code, settled
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(800);
  const ins = await page.$$('input.input'); if (ins[0]) await ins[0].type('01144556677',{delay:10});
  await click('Search'); await wait(1600);
  await shot('t1-recipient-resolved');
  await click('Continue'); await wait(700);
  await typeInto('input[placeholder="0.00"]','5'); await wait(300);
  await shot('t2-amount');
  await click('Review'); await wait(1200);
  await shot('t3-review');
  await click('Confirm transfer'); await wait(1800);
  await shot('t4-code-required');
  const code = codeFor('01233445566','transfer_confirm');
  console.log('code ->', code);
  const box = await page.$('#confirm-code');
  if (box && code) { await box.click(); await box.type(code,{delay:20}); }
  await click('Confirm and send'); await wait(3600);
  await shot('t5-settled');
  // fraud refusal: second distinct recipient inside the window
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(700);
  const ins2 = await page.$$('input.input'); if (ins2[0]) await ins2[0].type('01555667788',{delay:10});
  await click('Search'); await wait(1500);
  await click('Continue'); await wait(600);
  await typeInto('input[placeholder="0.00"]','1');
  await click('Review'); await wait(1100);
  await click('Confirm transfer'); await wait(1800);
  const c2 = codeFor('01233445566','transfer_confirm');
  const box2 = await page.$('#confirm-code');
  if (box2 && c2) { await box2.click(); await box2.type(c2,{delay:18}); }
  await click('Confirm and send'); await wait(3600);
  await shot('t6-fraud-refusal');
  // identity gate: unverified account sending to a new recipient
  await login('01055667788','Fynza#2026');
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(700);
  const ins3 = await page.$$('input.input'); if (ins3[0]) await ins3[0].type('01122334455',{delay:10});
  await click('Search'); await wait(1500);
  await click('Continue'); await wait(600);
  await typeInto('input[placeholder="0.00"]','10');
  await click('Review'); await wait(1100);
  await click('Confirm transfer'); await wait(2200);
  await shot('t7-identity-gate');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
