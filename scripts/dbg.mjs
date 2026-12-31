import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1500));
const info = await page.evaluate(() => {
  const wide = [...document.querySelectorAll('*')].map(el => ({tag: el.tagName+'.'+(el.className||'').toString().slice(0,40), w: Math.round(el.getBoundingClientRect().width), right: Math.round(el.getBoundingClientRect().right)}))
    .filter(x => x.right > window.innerWidth + 2).slice(0,8);
  return {innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, wide};
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
