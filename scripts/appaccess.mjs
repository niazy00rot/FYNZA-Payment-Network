import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:1000,height:560,deviceScaleFactor:2});

const login = async (phone, password) => {
  await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(700);
  await page.type('#username',phone); await page.type('#password',password);
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]);
  await wait(1500);
};

const probe = async (path, shot) => {
  const r = await page.goto(`${B}${path}`,{waitUntil:'networkidle2'});
  await wait(400);
  await page.screenshot({path:shot});
  const body = await page.evaluate(()=>document.body.innerText.replace(/\s+/g,' ').slice(0,300));
  console.log(`${path} -> HTTP ${r.status()} :: ${body}`);
};

await login('01000000001','Admin#2026');
console.log('signed in as customer, url:', page.url());
await probe('/api/me','/downloads/access-me-200.png');
await probe('/api/admin/overview','/downloads/access-admin-403.png');
await probe('/api/admin/users','/downloads/access-admin-users-403.png');
await browser.close();
