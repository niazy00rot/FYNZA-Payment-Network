import puppeteer from 'puppeteer-core';
import fs from 'fs';
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page = await browser.newPage();
await page.setViewport({width:640,height:900,deviceScaleFactor:2});
for (const p of ['signup','new_recipient','large_transfer','reset_password']) {
  let html = fs.readFileSync(`/tmp/mail-${p}.html`,'utf8');
  const b64 = fs.readFileSync('/tmp/wordmark.png').toString('base64');
  html = html.replace(/cid:fynza-logo@fynza/g, 'data:image/png;base64,' + b64);
  await page.setContent(html, {waitUntil:'load', timeout:15000});
  await new Promise(r=>setTimeout(r,250));
  await page.screenshot({path:`/downloads/mail-code-${p}.png`, fullPage:true});
  const subj = await page.evaluate(()=>document.querySelector('h1')?.textContent ?? '');
  console.log(p,'->',subj);
}
await browser.close();
