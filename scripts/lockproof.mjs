import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
for (const theme of ['dark','light']) {
  const page=await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({width:430,height:1100,deviceScaleFactor:2});
  await page.evaluateOnNewDocument((t)=>localStorage.setItem('transec.theme',t), theme);
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username','01111100001'); await page.type('#password','Fynza#2026');
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1200);
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(900);
  const input = await page.$('input[type=file]');
  await input.uploadFile('/tmp/doc-existing.png');
  await wait(900);
  await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(n=>/Verify document/i.test(n.textContent)); b && b.click(); });
  await wait(6000);
  await page.screenshot({path:`/downloads/identity-locked-${theme}.png`, fullPage:true});
  console.log(theme, await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,320)));
  await page.close();
}
await browser.close();
