import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
// phone, proper mobile emulation with touch
await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1300);
await page.type('#username','01233445566'); await page.type('#password','Fynza#2026');
const m = await page.evaluate(()=>({iw:window.innerWidth, root: Math.round(document.querySelector('.on-dark').getBoundingClientRect().width)}));
console.log('phone', JSON.stringify(m));
await page.screenshot({path:'/downloads/login-phone-final.png'});
await page.setViewport({width:1920,height:1080});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1300);
await page.type('#username','01233445566'); await page.type('#password','Fynza#2026');
await page.screenshot({path:'/downloads/login-1920-final.png'});
await browser.close(); console.log('done');
