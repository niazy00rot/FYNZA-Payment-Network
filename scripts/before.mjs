import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const p=await browser.newPage();
await p.setViewport({width:430,height:900,deviceScaleFactor:2});
await p.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await p.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
await p.type('#username','01000000001'); await p.type('#password','Admin#2026');
await Promise.all([p.keyboard.press('Enter'), p.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1500);
for (const [name, path] of [['home','/'],['transfer','/transfer'],['history','/history'],['identity','/identity'],['limits','/limits'],['sessions','/sessions'],['beneficiaries','/beneficiaries']]) {
  await p.goto(`${B}${path}`,{waitUntil:'networkidle2'}); await wait(1200);
  await p.screenshot({path:`/downloads/after-${name}.png`});
  const t=await p.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,110));
  console.log(name, '::', t);
}
await browser.close();
