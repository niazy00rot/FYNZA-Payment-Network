import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const page = await browser.newPage();
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page.setViewport({width:430,height:860,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1200);
const read = () => page.evaluate(() => {
  const out={};
  document.querySelectorAll('.ring-turn').forEach((el,i)=>{
    const m=getComputedStyle(el).transform; let deg=null;
    if(m.startsWith('matrix(')){const [a,b]=m.slice(7).split(',').map(Number);deg=Math.round(((Math.atan2(b,a)*180/Math.PI)+360)%360*10)/10;}
    out['ring'+i]={deg, dur:getComputedStyle(el).animationDuration, r:el.getAttribute('r'), stroke:el.getAttribute('stroke')};
  });
  const za=document.querySelector('.wordmark-za');
  const s=getComputedStyle(za);
  out.za={bgPos:s.backgroundPosition, filter:s.filter};
  return out;
});
const t0=await read(); await page.screenshot({path:'/downloads/motion-a.png'});
await wait(1300);
const t1=await read(); await page.screenshot({path:'/downloads/motion-b.png'});
await wait(1300);
const t2=await read(); await page.screenshot({path:'/downloads/motion-c.png'});
console.log(JSON.stringify({t0,t1,t2},null,1));
await browser.close();
