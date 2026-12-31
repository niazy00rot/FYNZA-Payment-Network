import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1200));
const m = await page.evaluate(() => {
  const root = document.querySelector('.on-dark');
  const r = root.getBoundingClientRect();
  return {innerWidth: window.innerWidth, docWidth: document.documentElement.scrollWidth, rootWidth: Math.round(r.width), rootHeight: Math.round(r.height), bodyBg: getComputedStyle(document.body).backgroundColor, rootBg: getComputedStyle(root).backgroundColor};
});
console.log(JSON.stringify(m));
await page.screenshot({path:'/downloads/login-390b.png'});
await page.setViewport({width:1920,height:1080});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1200));
const t = await page.evaluate(() => { const el=document.querySelector('.t-5xl'); const r=el.getBoundingClientRect(); return {fs:getComputedStyle(el).fontSize, w:Math.round(r.width)}; });
console.log(JSON.stringify(t));
await page.screenshot({path:'/downloads/login-1920b.png'});
await browser.close();
