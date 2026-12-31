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
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
await page.type('#username','01055667788',{delay:10}); await page.type('#password','Fynza#2026',{delay:10});
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1500);

await page.goto(`${B}/sessions`,{waitUntil:'networkidle2'}); await wait(1400);
await page.screenshot({path:`${OUT}/pw0-devices-password-card.png`});
console.log('pw0 devices page');

await page.goto(`${B}/password`,{waitUntil:'networkidle2'}); await wait(1200);
await page.type('#current','Fynza#2026',{delay:12});
await page.type('#next','Fynza#2027',{delay:12});
await page.type('#repeat','Fynza#2027',{delay:12});
await wait(400);
await page.screenshot({path:`${OUT}/pw1-password-form.png`});
console.log('pw1 form');

// wrong current password
await page.click('#current',{clickCount:3});
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.type('#current','Nile#2026',{delay:12});
await wait(300);
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Change password/.test(x.textContent)); b.click(); });
await wait(1400);
await page.screenshot({path:`${OUT}/pw2-password-refused.png`});
console.log('pw2 refused');

// correct current password
await page.click('#current',{clickCount:3});
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.type('#current','Fynza#2026',{delay:12});
await wait(300);
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Change password/.test(x.textContent)); b.click(); });
await wait(1800);
await page.screenshot({path:`${OUT}/pw3-password-changed.png`});
console.log('pw3 changed');

// put the account's password back so every other capture and script keeps working
const back = await page.evaluate(async ()=>{
  const t = localStorage.getItem('transec.token');
  const r = await fetch('/api/me/password',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${t}`},body:JSON.stringify({currentPassword:'Fynza#2027',newPassword:'Fynza#2026'})});
  return {status:r.status, body: await r.text()};
});
console.log('restore', JSON.stringify(back));
await browser.close();
