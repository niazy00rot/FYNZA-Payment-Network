import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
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
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
try {
  await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('36-register-form', true);
  await page.goto(`${B}/forgot`,{waitUntil:'networkidle2'}); await wait(900);
  await shot('37-forgot-password-step1');
  const f = await page.$('input'); if (f) { await f.click(); await f.type('01111100003',{delay:12}); }
  await click('Send'); await wait(2200);
  await shot('38-forgot-password-code-step');

  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1200);
  await shot('39-identity-upload-prompt', true);
  const file = await page.$('input[type=file]');
  if (file) {
    await file.uploadFile('/downloads/features/01-login.png');
    await wait(900); await shot('40-identity-document-attached');
    console.log('submit ->', await click('Check') || await click('Verify') || await click('Upload'));
    await wait(4500); await shot('41-identity-engine-result', true);
  } else { console.log('no file input'); }
  await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(1200);
  await shot('42-home-unverified-account', true);
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
