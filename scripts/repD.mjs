import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/rep';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const ADMPW=fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:1120,height:820,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const click = async (text) => page.evaluate((t) => {
  const els=[...document.querySelectorAll('button, a, [role=button], summary')];
  const el = els.find((n) => (n.textContent||'').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return (el.textContent||'').trim().slice(0,40); } return null;
}, text);
const shot = async (name) => { await wait(500);
  await page.screenshot({path:`${OUT}/${name}.png`});
  console.log(name, '::', (await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | '))).slice(0,100)); };
try {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username','01010943355',{delay:10}); await page.type('#password',ADMPW,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(2000);
  await shot('a1-admin-users');
  await click('Open alerts'); await wait(1200);
  await shot('a2-admin-alerts');
  await page.goto(`${B}/admin/transfers`,{waitUntil:'networkidle2'}); await wait(1600); await shot('a3-admin-transfers');
  await page.goto(`${B}/admin/logs`,{waitUntil:'networkidle2'}); await wait(1600); await shot('a4-admin-logs');
  await page.goto(`${B}/admin/reconciliation`,{waitUntil:'networkidle2'}); await wait(1400);
  await click('Run and store'); await wait(3200); await shot('a5-admin-reconciliation');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
