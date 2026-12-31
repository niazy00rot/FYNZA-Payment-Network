import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/fix';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:932,deviceScaleFactor:1});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const click = async (text) => page.evaluate((t) => {
  const els=[...document.querySelectorAll('button, a, [role=button], summary')];
  const el = els.find((n) => (n.textContent||'').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return (el.textContent||'').trim().slice(0,40); } return null;
}, text);
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
const scrollToVerdict = async () => {
  await page.evaluate(() => {
    const h = [...document.querySelectorAll('h2')].find((n) => n.textContent.includes('What the engine returned'));
    if (h) { const y = h.getBoundingClientRect().top + window.scrollY - 100; window.scrollTo(0, Math.max(0, y)); }
  });
  await wait(450);
};
try {
  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  let input = await page.$('input[type=file]');
  await input.uploadFile('/downloads/features/fix/test-id-document-large.jpg'); await wait(700);
  await click('Verify document'); await wait(6500);
  await scrollToVerdict();
  await page.screenshot({path:`${OUT}/R7-accepted-final.png`});
  console.log('dpr2 shot; scrollY', await page.evaluate(()=>window.scrollY), 'inner', await page.evaluate(()=>window.innerWidth+'x'+window.innerHeight));

  await login('01099887766','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  input = await page.$('input[type=file]');
  await input.uploadFile('/downloads/features/28-register-form.png'); await wait(700);
  await click('Verify document'); await wait(6500);
  await scrollToVerdict();
  await page.screenshot({path:`${OUT}/R8-notreadable-final.png`});
  console.log('second shot done');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
