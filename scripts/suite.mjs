import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setViewport({width:430,height:900,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const shot=async(name)=>{ await page.screenshot({path:`/downloads/feat-${name}.png`}); console.log('shot',name); };

// 1 duplicate phone at sign-up
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(800);
await page.type('#fullName','Test Duplicate');
await page.type('#phone','01000000001');
await page.type('#email','brand.new.dup@example.com');
await page.type('#password','Fynza#2026'); await page.type('#confirm','Fynza#2026');
await page.click('button.btn-primary'); await wait(1800);
await shot('dup-phone');
console.log('dup-phone text:', await page.evaluate(()=>document.body.innerText.split('\n').filter(l=>/already|taken|registered/i.test(l)).join(' | ')));

// 2 duplicate email
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(700);
await page.type('#fullName','Test Duplicate Email');
await page.type('#phone','01111100077');
await page.type('#email','demo+cust15@gmail.com');
await page.type('#password','Fynza#2026'); await page.type('#confirm','Fynza#2026');
await page.click('button.btn-primary'); await wait(1800);
await shot('dup-email');
console.log('dup-email text:', await page.evaluate(()=>document.body.innerText.split('\n').filter(l=>/already|taken|registered/i.test(l)).join(' | ')));

// 3 login lockout on the throwaway account
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
for (let i=0;i<5;i++){
  await page.evaluate(()=>{document.querySelector('#username').value='';document.querySelector('#password').value='';});
  await page.type('#username','01111100001'); await page.type('#password','wrongpass1');
  await page.keyboard.press('Enter'); await wait(900);
  if (i<4) { await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(400); }
}
await shot('login-lockout');
console.log('lockout text:', await page.evaluate(()=>document.body.innerText.split('\n').filter(l=>/locked|attempt/i.test(l)).join(' | ').slice(0,160)));

// 4 identity refusal on a transfer to a new recipient (Ahmed has no verified identity)
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(500);
await page.type('#username','01233445566'); await page.type('#password','Fynza#2026');
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1400);
await page.goto(`${B}/transfer`,{waitUntil:'networkidle2'}); await wait(900);
await page.type('input.input','01566778899');
await page.click('button.btn-ghost'); await wait(1500);
const cont=await page.$('button.btn-primary, button.btn-ghost.w-full');
if (cont) { await cont.click(); await wait(700); }
// amount step
const amount=await page.$('#amount, input[inputmode="decimal"], input.input');
if (amount) { await amount.click({clickCount:3}); await amount.type('25'); }
const next=await page.$('button.btn-primary');
if (next) { await next.click(); await wait(1800); }
await shot('identity-refusal');
console.log('refusal text:', await page.evaluate(()=>document.body.innerText.split('\n').filter(l=>/identit|verif/i.test(l)).join(' | ').slice(0,200)));

await browser.close();
