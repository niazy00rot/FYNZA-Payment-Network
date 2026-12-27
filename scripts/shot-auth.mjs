import puppeteer from 'puppeteer-core';
const BASE = 'http://transec.test';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
for (const [name, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await new Promise(r=>setTimeout(r,1500));
  await page.screenshot({ path: `/downloads/live2/fynza-05-login-${name}.png`, fullPage: name === 'phone' });
  console.log('login', name);
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle2' });
  await new Promise(r=>setTimeout(r,1500));
  await page.screenshot({ path: `/downloads/live2/fynza-06-register-${name}.png`, fullPage: name === 'phone' });
  console.log('register', name);
}
await browser.close();
