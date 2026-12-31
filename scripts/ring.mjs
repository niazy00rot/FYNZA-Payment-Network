import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const page = await browser.newPage();
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page.setViewport({width:430,height:860,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1200);

const angle = () => page.evaluate(() => {
  const el=document.querySelector('.ring-turn');
  if (!el) return null;
  const m=getComputedStyle(el).transform;
  const dur=getComputedStyle(el).animationDuration;
  let deg=null;
  if (m && m.startsWith('matrix(')) {
    const [a,b]=m.slice(7).split(',').map(Number);
    deg=(Math.atan2(b,a)*180/Math.PI+360)%360;
  }
  return {transform:m, deg:deg===null?null:Math.round(deg*10)/10, dur};
});

const a1=await angle();
await page.screenshot({path:'/downloads/ring-frame-1.png'});
await wait(6000);
const a2=await angle();
await page.screenshot({path:'/downloads/ring-frame-2.png'});
console.log(JSON.stringify({a1,a2}));

// reduced motion: the same page must sit still
await page.emulateMediaFeatures([{name:'prefers-reduced-motion', value:'reduce'}]);
await page.reload({waitUntil:'networkidle2'}); await wait(900);
const r1=await angle(); await wait(3000); const r2=await angle();
console.log(JSON.stringify({reduced:{r1,r2}}));

// register page: the simulation line must be gone
await page.emulateMediaFeatures([{name:'prefers-reduced-motion', value:'no-preference'}]);
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(1000);
const body = await page.evaluate(()=>document.body.innerText);
console.log(JSON.stringify({hasSimulation:/simulation/i.test(body), hasDemo:/\bdemo\b/i.test(body)}));
await page.screenshot({path:'/downloads/register-noline.png', fullPage:false});
await browser.close();
