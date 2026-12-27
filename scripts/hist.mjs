import puppeteer from 'puppeteer-core';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--hide-scrollbars','--force-color-profile=srgb','--host-resolver-rules=MAP transec.test 100.29.47.11']});
const p=await b.newPage(); await p.setViewport({width:1440,height:900,deviceScaleFactor:2});
await p.goto('http://transec.test/login',{waitUntil:'networkidle2'});
await p.waitForSelector('#username'); await p.click('#username'); await p.type('#username','01233445566',{delay:12});
await p.click('#password'); await p.type('#password','demo1234',{delay:12});
const btn=await p.$$('button'); for(const h of btn){const c=await p.evaluate(e=>e.textContent||'',h); if(c.includes('Sign in')){await h.click();break;}}
await p.waitForFunction(()=>location.pathname==='/',{timeout:25000});
await p.goto('http://transec.test/history',{waitUntil:'networkidle2'}); await sleep(1400);
await p.screenshot({path:'/downloads/live/live-17-history.png'}); console.log('history shot');
await p.goto('http://transec.test/beneficiaries',{waitUntil:'networkidle2'}); await sleep(900);
await p.screenshot({path:'/downloads/live/live-18-beneficiaries.png'}); console.log('ben shot');
await p.evaluate(()=>localStorage.setItem('transec.theme','dark'));
await p.goto('http://transec.test/',{waitUntil:'networkidle2'}); await sleep(1300);
await p.screenshot({path:'/downloads/live/live-19-home-dark.png'}); console.log('dark shot');
await b.close();
