import puppeteer from 'puppeteer-core';
const B = 'http://transec.test';
const login = async (phone, password) => (await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
const D = { width: 1440, height: 900 };
const shot = async (name, vp, full = false) => { await page.setViewport(vp); await new Promise(r=>setTimeout(r,1400)); await page.screenshot({ path: `/downloads/live2/${name}.png`, fullPage: full }); console.log(name); };
const u = await login('01032137407','demo1234');
await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
await page.evaluate((t) => localStorage.setItem('transec.token', t), u.token);
await page.goto(`${B}/`, { waitUntil: 'networkidle2' });
await new Promise(r=>setTimeout(r,2000));
await shot('r3-home-desktop', D, true);
await page.goto(`${B}/receive`, { waitUntil: 'networkidle2' });
await shot('r3-receive-desktop', D, false);
await browser.close();
