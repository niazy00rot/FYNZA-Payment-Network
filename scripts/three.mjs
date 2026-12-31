import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:1000,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
await page.type('#username','01000000001'); await page.type('#password','Admin#2026');
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1600);
for (const [path,name] of [['/limits','limits'],['/sessions','devices'],['/beneficiaries','beneficiaries']]) {
  await page.goto(`${B}${path}`,{waitUntil:'networkidle2'}); await wait(1400);
  await page.screenshot({path:`/downloads/live-${name}.png`});
  console.log(name, '::', await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,200)));
}
await browser.close();
