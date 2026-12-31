import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
await page.setViewport({width:1440,height:900});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1200));
const info = await page.evaluate(() => {
  let el = document.querySelector('.t-5xl');
  const chain = [];
  for (let i=0;i<6 && el;i++){
    const r = el.getBoundingClientRect();
    chain.push({tag: el.tagName, cls: String(el.className).slice(0,70), w: Math.round(r.width), x: Math.round(r.x)});
    el = el.parentElement;
  }
  return chain;
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
