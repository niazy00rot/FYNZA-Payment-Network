import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const tag=process.argv[2] ?? 'adm';
const pw=fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const p=await browser.newPage();
await p.setViewport({width:430,height:900,deviceScaleFactor:2});
await p.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await p.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
await p.type('#username','01010943355'); await p.type('#password',pw);
await Promise.all([p.keyboard.press('Enter'), p.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1600);
for (const [name, path] of [['users','/admin/users'],['logs','/admin/logs'],['transfers','/admin/transfers'],['recon','/admin/reconciliation']]) {
  await p.goto(`${B}${path}`,{waitUntil:'networkidle2'}); await wait(1300);
  await p.screenshot({path:`/downloads/${tag}-${name}.png`});
  const t=await p.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,120));
  console.log(name,'::',t);
}
await browser.close();
