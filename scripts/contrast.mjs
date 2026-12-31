import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});

const run = async (theme) => {
  const page=await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({width:430,height:900,deviceScaleFactor:2});
  await page.evaluateOnNewDocument((t)=>localStorage.setItem('transec.theme',t), theme);
  const clickText = async (text) => page.evaluate((t) => {
    const el = [...document.querySelectorAll('button, a')].find((n) => (n.textContent || '').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
    if (el) { el.click(); return true; } return false;
  }, text);
  const login = async (phone, password) => {
    await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
    await page.type('#username',phone); await page.type('#password',password);
    await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
    await wait(1500);
  };
  const openTransfer = async (toPhone) => {
    await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(900);
    const inputs = await page.$$('input.input');
    await inputs[0].type(toPhone);
    await clickText('Search'); await wait(1600);
    await clickText('Continue'); await wait(800);
  };
  const amountThenSend = async (amount) => {
    const box = await page.$('input[placeholder="0.00"]');
    await box.click({clickCount:3});
    await box.type(String(amount));
    await wait(400);
    await clickText('Review'); await wait(1200);
    await clickText('Confirm transfer'); await wait(2600);
  };
  const shot = async (name) => {
    await page.screenshot({path:`/downloads/contrast-${name}-${theme}.png`});
    const txt = await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,220));
    console.log(`${theme} ${name}: ${txt}`);
  };

  // 1. complete
  await login('01066778899','Fynza#2026');
  await openTransfer('01566778899'); await amountThenSend(30);
  await shot('complete');

  // 2. identity refusal
  await page.evaluate(()=>localStorage.removeItem('transec.token'));
  await login('01233445566','Fynza#2026');
  await openTransfer('01566778899'); await amountThenSend(25);
  await shot('identity');

  // 3. insufficient funds: load the page, drain the account behind it, then send
  await page.evaluate(()=>localStorage.removeItem('transec.token'));
  await login('01066778899','Fynza#2026');
  await openTransfer('01566778899');
  const acct = await page.evaluate(async () => {
    const r = await fetch('/api/me', { headers: { Authorization: `Bearer ${localStorage.getItem('transec.token')}` } });
    return r.json();
  });
  const bal = acct.account?.balance ?? acct.balance;
  console.log(theme,'balance',bal);
  const want = Math.max(2, Math.floor(bal) - 5);
  const drain = Math.max(1, Math.floor(bal) - 20);
  await page.evaluate(async (amount) => {
    const token = localStorage.getItem('transec.token');
    const r = await fetch('/api/transfers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ amount, phone: '01566778899' }),
    });
    console.log('drain', r.status, (await r.text()).slice(0, 120));
  }, drain);
  await amountThenSend(want);
  await shot('insufficient');
  await page.close();
};

await run('dark');
await run('light');
await browser.close();
