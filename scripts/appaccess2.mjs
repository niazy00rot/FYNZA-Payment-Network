import puppeteer from 'puppeteer-core';
import fs from 'fs';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});

const login = async (phone, password) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({width:430,height:860,deviceScaleFactor:2});
  await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username',phone); await page.type('#password',password);
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1600);
  return page;
};

const p1 = await login('01000000001','Admin#2026');
await p1.goto(`${B}/admin/users`,{waitUntil:'networkidle2'}); await wait(1800);
await p1.screenshot({path:'/downloads/access-admin-refused.png'});
console.log('REFUSED ::', (await p1.evaluate(()=>document.body.innerText)).replace(/\s+/g,' ').slice(0,240));

const adminPw = fs.readFileSync('/tmp/build/ops/adm.txt','utf8').trim();
const p2 = await login('01010943355',adminPw);
await p2.goto(`${B}/admin/users`,{waitUntil:'networkidle2'}); await wait(2200);
await p2.screenshot({path:'/downloads/access-admin-allowed.png'});
console.log('ALLOWED ::', (await p2.evaluate(()=>document.body.innerText)).replace(/\s+/g,' ').slice(0,240));
await browser.close();
