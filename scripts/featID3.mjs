import puppeteer from 'puppeteer-core';
const HOST='fynza.100.29.47.11.nip.io', B=`https://${HOST}`;
const OUT='/downloads/features/fix';
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage',`--host-resolver-rules=MAP ${HOST} 100.29.47.11`,'--ignore-certificate-errors']});
const page=await browser.newPage();
await page.setCacheEnabled(false);
await page.setViewport({width:430,height:932,deviceScaleFactor:2});
await page.evaluateOnNewDocument(()=>localStorage.setItem('transec.theme','dark'));
const click = async (text) => page.evaluate((t) => {
  const els=[...document.querySelectorAll('button, a, [role=button], summary')];
  const el = els.find((n) => (n.textContent||'').trim().toLowerCase().includes(t.toLowerCase()) && n.offsetParent !== null);
  if (el) { el.click(); return (el.textContent||'').trim().slice(0,40); } return null;
}, text);
const login = async (phone,pw)=>{ await page.goto(`${B}/login`,{waitUntil:'networkidle2'}); await wait(600);
  await page.type('#username',phone,{delay:10}); await page.type('#password',pw,{delay:10});
  await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({waitUntil:'networkidle2',timeout:20000}).catch(()=>{})]); await wait(1500); };
// full-page shot with the fixed bottom nav pinned to the end of the document
const shotFull = async (name) => {
  await wait(400);
  await page.evaluate(() => {
    window.__fixed = [];
    document.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' && el.offsetParent !== null) {
        window.__fixed.push([el, el.getAttribute('style') || '']);
        el.style.position = 'absolute';
        el.style.top = 'auto';
        el.style.bottom = '0';
        el.style.left = '0';
        el.style.right = '0';
      }
    });
    window.scrollTo(0,0);
  });
  await wait(300);
  await page.screenshot({path:`${OUT}/${name}.png`, fullPage:true});
  await page.evaluate(() => { (window.__fixed||[]).forEach(([el, st]) => el.setAttribute('style', st)); window.__fixed = []; });
  console.log('shot', name);
};
try {
  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  let input = await page.$('input[type=file]');
  await input.uploadFile('/downloads/features/test-id-document-large.jpg'); await wait(700);
  await shotFull('E-upload-real-document');
  await click('Verify document'); await wait(6500);
  await shotFull('F-verdict-accepted');

  await login('01099887766','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  input = await page.$('input[type=file]');
  await input.uploadFile('/downloads/features/28-register-form.png'); await wait(700);
  await click('Verify document'); await wait(6500);
  await shotFull('G-verdict-not-a-document');

  await login('01233445566','Fynza#2026');
  await page.goto(`${B}/identity`,{waitUntil:'networkidle2'}); await wait(1000);
  input = await page.$('input[type=file]');
  await input.uploadFile('/downloads/features/test-photo-too-large.png'); await wait(700);
  await shotFull('H-photo-too-large-guard');
} catch(e){ console.log('ERROR', e.message); }
await browser.close();
