import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
for (const theme of ['light']) {
  const page=await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({width:430,height:900,deviceScaleFactor:2});
  await page.evaluateOnNewDocument((t)=>localStorage.setItem('transec.theme',t), theme);
  const clickText = async (t) => page.evaluate((x)=>{ const el=[...document.querySelectorAll('button,a')].find(n=>(n.textContent||'').trim().toLowerCase().includes(x.toLowerCase())&&n.offsetParent!==null); if(el){el.click();return true;} return false; }, t);
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username','01066778899'); await page.type('#password','Fynza#2026');
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1200);
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(800);
  const inputs = await page.$$('input.input');
  await inputs[0].type('01566778899');
  await clickText('Search'); await wait(1500);
  await clickText('Continue'); await wait(700);
  const shown = await page.evaluate(()=>{ const m=/Available:\s*([0-9,]+\.?[0-9]*)/.exec(document.body.innerText); return m?m[1]:'0'; });
  const bal = Number(String(shown).replace(/,/g,''));
  const drain = Math.max(1, Math.floor(bal) - 20);
  const res = await page.evaluate(async (amount) => {
    const r = await fetch('/api/transfers',{method:'POST',headers:{Authorization:`Bearer ${localStorage.getItem('transec.token')}`,'Content-Type':'application/json','idempotency-key':crypto.randomUUID()},body:JSON.stringify({amount,phone:'01566778899'})});
    return {status:r.status, body:(await r.text()).slice(0,160)};
  }, drain);
  console.log(theme,'bal',bal,'drain',JSON.stringify(res));
  const box = await page.$('input[placeholder="0.00"]');
  await box.click({clickCount:3});
  await box.type(String(Math.floor(bal) - 10));
  await wait(300);
  await clickText('Review'); await wait(1000);
  await clickText('Confirm transfer'); await wait(2500);
  await page.screenshot({path:`/downloads/contrast-insufficient-${theme}.png`});
  console.log(theme, await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,180)));
  await page.close();
}
await browser.close();
