import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1200);
await page.type('#username','01010943355');
await page.type('#password','Fynza#2026');
await page.screenshot({path:'/downloads/login-phone-filled.png'});
const box = await page.evaluate(()=>{const i=document.querySelector('#username');const cs=getComputedStyle(i);return {bg:cs.backgroundColor,color:cs.color,size:cs.fontSize,weight:cs.fontWeight,radius:cs.borderRadius};});
console.log(JSON.stringify(box));
await browser.close();
