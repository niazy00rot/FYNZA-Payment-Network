import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/fix';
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
const shot = async (name, full=true) => { await wait(500);
  await page.screenshot({path:`${OUT}/${name}.png`, fullPage:full});
  const txt = await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,320));
  console.log(`${name} :: ${txt}`); };
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
const upload = async (path) => {
  const file = await page.$('input[type=file]');
  await file.uploadFile(path); await wait(900);
};
try {
  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1200);
  await upload('/downloads/features/test-id-document-large.jpg');
  await shot('A-upload-real-document');
  console.log('verify ->', await click('Verify document'));
  await wait(7000);
  await shot('B-verdict-accepted');

  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  await upload('/downloads/features/28-register-form.png');
  console.log('verify2 ->', await click('Verify document'));
  await wait(7000);
  await shot('C-verdict-not-a-document');

  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  await upload('/downloads/features/test-photo-too-large.png');
  await shot('D-photo-too-large-guard');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
