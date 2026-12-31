import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors'] });
const page = await browser.newPage();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
await page.setViewport({width:430,height:860,deviceScaleFactor:2});
await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1200);
await page.screenshot({path:'/downloads/f-rest.png'});
await page.focus('#username'); await wait(250);
await page.screenshot({path:'/downloads/f-focus.png'});
await page.type('#username','01000000001'); await page.type('#password','Admin#2026');
await page.evaluate(()=>{document.activeElement.blur();});
await wait(300);
await page.screenshot({path:'/downloads/f-filled.png'});
// autofill proof: report the computed paint the browser applies to an autofilled field
const autofill = await page.evaluate(()=>{
  const el=document.querySelector('#username');
  const rules=[];
  for (const sheet of document.styleSheets) {
    let r; try { r = sheet.cssRules; } catch { continue; }
    for (const rule of r) if (rule.selectorText && /autofill/i.test(rule.selectorText)) rules.push(rule.cssText.slice(0,160));
  }
  return {rules: rules.slice(0,4), bg:getComputedStyle(el).backgroundColor};
});
console.log(JSON.stringify(autofill,null,1));
await page.goto(`${B}/register`,{waitUntil:'networkidle2'}); await wait(1000);
await page.screenshot({path:'/downloads/f-reg-rest.png'});
await page.click('#bankId'); await wait(400);
await page.screenshot({path:'/downloads/f-bank-open.png'});
// light mode
const p2 = await browser.newPage();
await p2.setViewport({width:430,height:860,deviceScaleFactor:2});
await p2.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','light'));
await p2.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(1200);
await p2.screenshot({path:'/downloads/f-light-login.png'});
const light = await p2.evaluate(()=>({cls:document.documentElement.className,htmlBg:getComputedStyle(document.documentElement).backgroundColor,bodyBg:getComputedStyle(document.body).backgroundColor,stored:localStorage.getItem('transec.theme'),shellH:document.body.scrollHeight}));
console.log(JSON.stringify(light));
await p2.goto(`${B}/`,{waitUntil:'networkidle2'}); await wait(1500);
await p2.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
await wait(600);
await p2.screenshot({path:'/downloads/f-light-home-bottom.png'});
const band = await p2.evaluate(()=>{const h=document.body.scrollHeight; const el=document.elementFromPoint(215,h-4); return {at:el?el.className.toString().slice(0,60):null, bg:el?getComputedStyle(el).backgroundColor:null};});
console.log(JSON.stringify(band));
await browser.close();
