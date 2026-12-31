import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/rep';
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
const shot = async (name) => { await wait(450);
  await page.screenshot({path:`${OUT}/${name}.png`});
  console.log(name, '::', (await page.evaluate(()=>document.body.innerText.replace(/\n+/g,' | '))).slice(0,110)); };
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
try {
  await login('01099887766','Fynza#2026');
  await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(1200);
  await shot('h1-home');
  await page.goto(`${B}/receive`,{waitUntil:'networkidle2'}); await wait(1400);
  await shot('q1-receive-qr');
  const payload = await page.evaluate(async () => {
    const t = localStorage.getItem('transec.token');
    const r = await fetch('/api/me/qr', { headers: { authorization: 'Bearer ' + t } });
    const j = await r.json();
    return j.payload || null;
  });
  console.log('payload ->', payload);
  await page.goto(`${B}/limits`,{waitUntil:'networkidle2'}); await wait(1100); await shot('l1-limits');
  await page.goto(`${B}/sessions`,{waitUntil:'networkidle2'}); await wait(1100); await shot('s1-sessions');
  await page.goto(`${B}/beneficiaries`,{waitUntil:'networkidle2'}); await wait(1100); await shot('b1-beneficiaries');

  // payer's side: another customer opens the payment link
  if (payload) {
    await login('01066778899','Fynza#2026');
    const target = payload.startsWith('http') ? payload : `${B}/transfer?to=${encodeURIComponent(payload)}`;
    await page.goto(target,{waitUntil:'networkidle2'}); await wait(2000);
    await shot('q2-payer-prefilled');
  }

  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/history`,{waitUntil:'networkidle2'}); await wait(1400); await shot('y1-history');
  console.log('statement ->', await click('Export statement'));
  await wait(2800); await shot('y2-statement');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
