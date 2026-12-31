import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
await page.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const u = await (await fetch(`${B}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({phone:'01233445566',password:'Fynza#2026'})})).json();
await page.goto(`${B}/login`,{waitUntil:'networkidle2'});
await page.evaluate((t)=>localStorage.setItem('transec.token',t), u.token);
await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(2500);
await page.screenshot({path:'/tmp/repro-1-home.png'});
console.log('home balance text:', await page.evaluate(()=>{const el=document.querySelector('.metric');return el?el.innerText:null;}));
await page.goto(`${B}/deposit`,{waitUntil:'networkidle2'}); await wait(1500);
await page.type('input.input','10');
await page.screenshot({path:'/tmp/repro-2-deposit-form.png'});
const btns = await page.$$('button');
for (const b of btns){ const t=await page.evaluate(e=>e.textContent||'',b); if(t.trim()==='Deposit'){ await b.click(); break; } }
await wait(3000);
await page.screenshot({path:'/tmp/repro-3-deposit-receipt.png'});
await page.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(2500);
await page.screenshot({path:'/tmp/repro-4-home-after.png'});
console.log('home after:', await page.evaluate(()=>{const el=document.querySelector('.metric');return el?el.innerText:null;}));
await browser.close();
