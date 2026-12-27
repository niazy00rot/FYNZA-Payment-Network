import puppeteer from 'puppeteer-core';
const BASE = 'http://transec.test';
const login = await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '01000000000', password: 'demo1234' }) });
const session = await login.json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
await page.evaluate((t) => localStorage.setItem('transec.token', t), session.token);
await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
await new Promise(r=>setTimeout(r,2200));
await page.screenshot({ path: '/downloads/live2/fynza-07-home.png' });
console.log('home');
await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
await new Promise(r=>setTimeout(r,1200));
const inputs = await page.$$('input');
if (inputs[0]) { await inputs[0].type('01122334455'); await page.keyboard.press('Enter'); }
await new Promise(r=>setTimeout(r,2500));
await page.screenshot({ path: '/downloads/live2/fynza-08-transfer.png' });
console.log('transfer');
const m = await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '01144556677', password: 'demo1234' }) });
const ms = await m.json();
if (ms.token) {
  await page.evaluate((t) => localStorage.setItem('transec.token', t), ms.token);
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
  await new Promise(r=>setTimeout(r,2200));
  await page.screenshot({ path: '/downloads/live2/fynza-09-flagged.png' });
  console.log('flagged');
}
await browser.close();
