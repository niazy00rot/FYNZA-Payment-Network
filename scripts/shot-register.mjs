import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto('http://transec.test/register', { waitUntil: 'networkidle2' });
await new Promise(r=>setTimeout(r,1500));
await page.screenshot({ path: '/downloads/live2/admin-05-register-bank.png' });
console.log('ok', page.url());
await browser.close();
