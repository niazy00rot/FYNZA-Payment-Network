import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/rep';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const MAILBOX='otpship1', EMAIL=`${MAILBOX}@mailnesia.com`, PHONE='01099988781';
async function codeFrom(mb){
  for (let i=0;i<15;i++){
    try{
      const list=await fetch(`https://mailnesia.com/mailbox/${mb}`,{headers:{'user-agent':'Mozilla/5.0 Chrome/120'}}).then(r=>r.text());
      const ids=[...new Set([...list.matchAll(new RegExp(`/mailbox/${mb}/(\\d+)`,'g'))].map(m=>m[1]))];
      for (const id of ids){
        const p=await fetch(`https://mailnesia.com/mailbox/${mb}/${id}`,{headers:{'user-agent':'Mozilla/5.0 Chrome/120'}}).then(r=>r.text());
        if(!/FYNZA sign-up code/.test(p)) continue;
        const t=p.replace(/<[^>]+>/g,' ');
        const m=/Your code is (\d{6})/.exec(t);
        if(m) return m[1];
      }
    }catch(e){}
    await wait(2500);
  }
  return null;
}
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:932,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(600);
await page.type('#fullName','Otp Ship',{delay:6});
await page.type('#phone',PHONE,{delay:6});
await page.type('#email',EMAIL,{delay:6});
await page.type('#password','Fynza#2026',{delay:6});
await page.type('#confirm','Fynza#2026',{delay:6});
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Create account/.test(x.textContent)); b.click(); });
await wait(3000);
await page.screenshot({path:`${OUT}/otp1-code-screen-full-address.png`});
console.log('code screen:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,420))));

// ask for the code again: same code, said plainly on screen
await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Send a new code/.test(x.textContent)); b?.click(); });
await wait(2200);
await page.screenshot({path:`${OUT}/otp2-same-code-resent.png`});
console.log('after resend:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,460))));

const code=await codeFrom(MAILBOX);
console.log('code from mail:', code);
if(code){
  const input=await page.$('#code'); await input.click(); await input.type(code,{delay:20});
  await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Confirm the email/.test(x.textContent)); b.click(); });
  await wait(2200);
  await page.screenshot({path:`${OUT}/otp3-verified.png`});
  console.log('after verify:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,320))));
}

// trip the resend limit and show the wait
for (let i=0;i<4;i++){
  await page.evaluate(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/Send a new code/.test(x.textContent)); b?.click(); });
  await wait(1500);
}
await page.screenshot({path:`${OUT}/otp4-resend-limit.png`});
console.log('limit screen:', JSON.stringify(await page.evaluate(()=>document.body.innerText.slice(0,520))));
await browser.close();
