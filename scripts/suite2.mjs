import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:900,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));

const clickText = async (text) => page.evaluate((t) => {
  const el = [...document.querySelectorAll('button, a')].find((n) => (n.textContent || '').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return true; } return false;
}, text);

const login = async (phone, password) => {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username',phone); await page.type('#password',password);
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1500);
};

const transfer = async (toPhone, amount) => {
  await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(900);
  const inputs = await page.$$('input.input');
  await inputs[0].type(toPhone);
  await clickText('Search'); await wait(1600);
  await clickText('Continue'); await wait(800);
  const box = await page.$('input[placeholder="0.00"]');
  await box.click({clickCount:3});
  await box.type(String(amount));
  await wait(400);
  await clickText('Review'); await wait(1200);
  await clickText('Confirm transfer'); await wait(2400);
};

// A: identity refusal, Ahmed has no verified identity, Hassan is a new recipient for him
await login('01233445566','Fynza#2026');
await transfer('01566778899', 25);
await page.screenshot({path:'/downloads/feat-identity-refusal.png'});
console.log('A:', await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,260)));

// B: settled transfer, Youssef already paid Hassan
await login('01066778899','Fynza#2026');
await transfer('01566778899', 30);
await page.screenshot({path:'/downloads/feat-transfer-settled.png'});
console.log('B:', await page.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,260)));

await browser.close();
