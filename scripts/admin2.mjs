import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const pw=fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const p=await browser.newPage();
await p.setViewport({width:430,height:900,deviceScaleFactor:2});
await p.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await p.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
await p.type('#username','01010943355'); await p.type('#password',pw);
await Promise.all([p.keyboard.press('Enter'), p.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1500);
for (const [name, path] of [['logs','/admin/logs'],['transfers','/admin/transfers'],['recon','/admin/reconciliation'],['users','/admin/users']]) {
  await p.goto(`${B}${path}`,{waitUntil:'networkidle2'}); await wait(1400);
  await p.evaluate(()=>window.scrollTo(0, document.body.scrollHeight));
  await wait(700);
  await p.screenshot({path:`/downloads/admin-${name}-bottom.png`});
  // does the last row sit clear of the bar?
  const clear = await p.evaluate(() => {
    const rows=[...document.querySelectorAll('tbody tr')];
    const last=rows[rows.length-1];
    const bar=document.querySelector('nav.tabbar');
    if(!last||!bar) return null;
    const r=last.getBoundingClientRect(), b=bar.getBoundingClientRect();
    return { lastRowBottom: Math.round(r.bottom), navTop: Math.round(b.top), clear: r.bottom <= b.top };
  });
  console.log(name, JSON.stringify(clear));
  await p.evaluate(()=>window.scrollTo(0,0)); await wait(400);
  await p.screenshot({path:`/downloads/admin-${name}-top.png`});
}
await browser.close();
