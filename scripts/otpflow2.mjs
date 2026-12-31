import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/rep';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const MAILBOX='otpfix9';
const RIGHT=`${MAILBOX}@mailnesia.com`;
const WRONG=`${MAILBOX}@gmial.com`;
const PHONE='01099988773';

async function codeFrom(mailbox){
  for (let i=0;i<20;i++){
    try{
      const list=await fetch(`https://mailnesia.com/mailbox/${mailbox}`,{headers:{'user-agent':'Mozilla/5.0 Chrome/120'}}).then(r=>r.text());
      const ids=[...new Set([...list.matchAll(new RegExp(`/mailbox/${mailbox}/(\\d+)`,'g'))].map(m=>m[1]))];
      for (const id of ids){
        const page=await fetch(`https://mailnesia.com/mailbox/${mailbox}/${id}`,{headers:{'user-agent':'Mozilla/5.0 Chrome/120'}}).then(r=>r.text());
        if(!/FYNZA sign-up code/.test(page)) continue;
        const m=/Your code is (\d{6})/.exec(page) || /Your code is\s*(\d{6})/.exec(page.replace(/<[^>]+>/g,' '));
        if(m) return {code:m[1], id, html: page};
      }
    }catch(e){ console.log('poll error', e.message); }
    await wait(3000);
  }
  return null;
}

const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:932,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const net=[];
page.on('response', async (r)=>{ const u=r.url(); if(u.includes('/api/auth/')) net.push(`${r.status()} ${u.replace(B,'')}`); });

await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(600);
await page.type('#fullName','Otp Fix',{delay:6});
await page.type('#phone',PHONE,{delay:6});
await page.type('#email',WRONG,{delay:6});
await page.type('#password','Fynza#2026',{delay:6});
await page.type('#confirm','Fynza#2026',{delay:6});
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Create account/.test(x.textContent)); b.click(); });
await wait(3000);
await page.screenshot({path:`${OUT}/otp1-code-screen-full-address.png`});
console.log('url:', page.url(), '| net:', net.join(' | '));
console.log('screen:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,500))));

// correct the mistyped address from the code screen
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Wrong address/.test(x.textContent)); b.click(); });
await wait(400);
await page.type('#newEmail',RIGHT,{delay:10});
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Send the code to this address/.test(x.textContent)); b.click(); });
await wait(2500);
await page.screenshot({path:`${OUT}/otp2-address-corrected.png`});
console.log('after change screen:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,500))));

const found=await codeFrom(MAILBOX);
console.log('mail:', found ? found.code : null);
if(found){
  const input=await page.$('#code');
  await input.click(); await input.type(found.code,{delay:25});
  await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Confirm the email/.test(x.textContent)); b.click(); });
  await wait(2500);
  await page.screenshot({path:`${OUT}/otp3-verified.png`});
  console.log('after verify:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,400))));
}

// the resend limit, made visible
for (let i=0;i<4;i++){
  await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Send a new code/.test(x.textContent)); b?.click(); });
  await wait(1200);
}
await page.screenshot({path:`${OUT}/otp4-resend-limit.png`});
console.log('limit screen:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,600))));

// sign-in on an unverified account offers the way back to the code screen
const page2=await browser.newPage();
await page2.setViewport({width:430,height:932,deviceScaleFactor:2});
await page2.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page2.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
await page2.type('#username','01099988771',{delay:8});
await page2.type('#password','Fynza#2026',{delay:8});
await page2.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Sign in/.test(x.textContent)); b.click(); });
await wait(2000);
await page2.screenshot({path:`${OUT}/otp5-signin-verify-link.png`});
console.log('signin screen:', JSON.stringify(await page2.evaluate(()=>document.body.innerText.slice(0,400))));
await browser.close();
