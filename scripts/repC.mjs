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
  // payer's side of the payment code, from an account that can send
  await login('01122334455','Fynza#2026');
  await page.goto(`${B}/transfer?to=01099887766&bank=bank-b&name=Karim%20Fouad`,{waitUntil:'networkidle2'}); await wait(2200);
  await shot('q2-payer-prefilled');

  // statement export
  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/history`,{waitUntil:'networkidle2'}); await wait(1400);
  await click('Export statement (PDF)'); await wait(5000);
  await shot('y2-statement');

  // public screens
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(900); await shot('p1-signin');
  await page.type('#username','01099887766',{delay:10});
  await page.type('#password','WrongPass#9',{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:15000}).catch(()=>{})]);
  await wait(1400); await shot('p2-signin-refused');
  await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(900); await shot('p3-register');
  await page.goto(`${B}/forgot`,{waitUntil:'networkidle2'}); await wait(900); await shot('p4-forgot');
  // locked account at sign-in
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username','01111100001',{delay:10});
  await page.type('#password','Fynza#2026',{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:15000}).catch(()=>{})]);
  await wait(1600); await shot('p5-locked-signin');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
