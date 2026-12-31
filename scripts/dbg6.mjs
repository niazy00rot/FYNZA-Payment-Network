import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const errs=[];
page.on('console', m => { if (m.type()==='error') errs.push(m.text().slice(0,200)); });
page.on('pageerror', e => errs.push('PAGEERROR '+String(e).slice(0,200)));
await page.setViewport({width:1440,height:900});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1500));
const html = await page.evaluate(()=>document.body.innerText.slice(0,120));
console.log('errors:', JSON.stringify(errs.slice(0,3)));
console.log('text:', JSON.stringify(html));
await browser.close();
