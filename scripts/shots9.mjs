import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
await page.setViewport({width:1440,height:900});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1300);
await page.screenshot({path:'/downloads/field-rest.png'});
await page.focus('#username'); await page.type('#username','01233445566');
await page.focus('#password'); await page.type('#password','Fynza#2026');
await page.screenshot({path:'/downloads/field-filled.png'});
// focus state: focus the password field and keep it focused for the shot
await page.focus('#username'); await wait(300);
await page.screenshot({path:'/downloads/field-focus.png'});
// bank select open (register)
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(1300);
await page.screenshot({path:'/downloads/field-register-rest.png'});
const sel = await page.$('#bankId');
await sel.click(); await wait(600);
await page.screenshot({path:'/downloads/field-select-open.png'});
await browser.close(); console.log('shots9 done');
