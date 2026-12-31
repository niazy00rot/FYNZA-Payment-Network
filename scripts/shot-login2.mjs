import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(2200);
await page.screenshot({path:'/downloads/login2-phone.png', fullPage:true});
await page.setViewport({width:1440,height:900});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(2200);
await page.screenshot({path:'/downloads/login2-desktop.png'});
await browser.close(); console.log('done');
