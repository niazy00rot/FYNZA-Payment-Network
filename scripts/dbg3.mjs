import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
await page.setViewport({width:1440,height:900});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1200));
const info = await page.evaluate(() => {
  const el = document.querySelector('.t-5xl');
  if (!el) return 'no .t-5xl';
  const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
  return {cls: el.className, fs: cs.fontSize, lh: cs.lineHeight, color: cs.color, weight: cs.fontWeight, text: el.textContent, rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}};
});
console.log(JSON.stringify(info));
await browser.close();
