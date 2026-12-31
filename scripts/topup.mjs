import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const p=await browser.newPage();
await p.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
await p.type('#username','01288990011'); await p.type('#password','Fynza#2026');
await Promise.all([p.keyboard.press('Enter'), p.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
await wait(1200);
const r = await p.evaluate(async () => {
  const t = localStorage.getItem('transec.token');
  const res = await fetch('/api/transfers',{method:'POST',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json','idempotency-key':crypto.randomUUID()},body:JSON.stringify({amount:3000,phone:'01066778899'})});
  return {s:res.status, b:(await res.text()).slice(0,140)};
});
console.log('topup', JSON.stringify(r));
await browser.close();
