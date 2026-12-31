import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const ADMPW=fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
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
let n=0;
const shot = async (name, full=false) => { await wait(600);
  await page.screenshot({path:`${OUT}/${name}.png`, fullPage:full});
  const txt = await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,240));
  n++; console.log(`${String(n).padStart(2,'0')} ${name} :: ${page.url().replace(B,'')} :: ${txt}`); };
try {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username','01010943355',{delay:10}); await page.type('#password',ADMPW,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(2000); await shot('24-admin-dashboard', true);

  await page.goto(`${B}/admin/users`,{waitUntil:'networkidle2'}); await wait(1800);
  await shot('25-admin-users-list', true);
  console.log('alerts card ->', await click('Open alerts'));
  await wait(1200); await shot('26-admin-alerts-open');
  console.log('review ->', await click('Mark reviewed'));
  await wait(1600); await shot('27-admin-alert-reviewed');
  await page.evaluate(()=>window.scrollTo(0,0)); await wait(400);
  await shot('28-admin-create-user-form');

  await page.goto(`${B}/admin/transfers`,{waitUntil:'networkidle2'}); await wait(1800);
  await shot('29-admin-transfers-all', true);
  console.log('refused ->', await click('Refused'));
  await wait(1400); await shot('30-admin-transfers-refused', true);
  console.log('pending ->', await click('Pending'));
  await wait(1400); await shot('31-admin-transfers-pending');

  await page.goto(`${B}/admin/logs`,{waitUntil:'networkidle2'}); await wait(1800);
  await shot('32-admin-audit-log', true);

  await page.goto(`${B}/admin/reconciliation`,{waitUntil:'networkidle2'}); await wait(1600);
  await shot('33-admin-reconciliation-before', true);
  console.log('run ->', await click('Run and store'));
  await wait(3200); await shot('34-admin-reconciliation-result', true);
  console.log('runcheck ->', await click('Run check'));
  await wait(3200); await shot('35-admin-reconciliation-check', true);
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
