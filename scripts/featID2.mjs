import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/fix';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:1680,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const click = async (text) => page.evaluate((t) => {
  const els=[...document.querySelectorAll('button, a, [role=button], summary')];
  const el = els.find((n) => (n.textContent||'').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return (el.textContent||'').trim().slice(0,40); } return null;
}, text);
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
const run = async (phone, file, name, anchor) => {
  await login(phone,'Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  const input = await page.$('input[type=file]'); await input.uploadFile(file); await wait(800);
  if (anchor==='upload') {
    
    await wait(400); await page.screenshot({path:`${OUT}/${name}.png`});
    console.log(name,'upload shot'); return;
  }
  await click('Verify document'); await wait(6500);
  
  await wait(500); await page.screenshot({path:`${OUT}/${name}.png`});
  const txt = await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | '));
  console.log(name, '::', txt.slice(0,600));
};
try {
  await run('01233445566','/downloads/features/test-id-document-large.jpg','B2-verdict-accepted');
  await run('01099887766','/downloads/features/28-register-form.png','C2-verdict-not-a-document');
  await run('01233445566','/downloads/features/test-photo-too-large.png','D2-photo-too-large-guard','upload');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
