import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
for (const w of [1280, 1440, 1920]) {
  await page.setViewport({width:w, height: Math.round(w*0.62), deviceScaleFactor:1});
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1400);
  await page.type('#username','01233445566'); await page.type('#password','Fynza#2026');
  await page.screenshot({path:`/downloads/login-${w}.png`});
}
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1400);
await page.type('#username','01233445566'); await page.type('#password','Fynza#2026');
await page.screenshot({path:'/downloads/login-390.png', fullPage:true});
await browser.close(); console.log('shots5 done');
