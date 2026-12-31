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
await page.type('#username','01099887766',{delay:10}); await page.type('#password','Fynza#2026',{delay:10});
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1500);
await page.goto(`${B}/receive`,{waitUntil:'networkidle2'}); await wait(1600);
await page.evaluate(()=>window.scrollTo(0, 330)); await wait(500);
await page.screenshot({path:`${OUT}/q1-receive-qr.png`});
console.log('qr re-shot');
await browser.close();
