import puppeteer from 'puppeteer-core';
const B = 'http://transec.test';
const login = async (phone, password) => (await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
const shot = async (path, name, vp) => {
  await page.setViewport(vp);
  await page.goto(B + path, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1700));
  await page.screenshot({ path: `/downloads/live2/${name}.png` });
  console.log(name);
};
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 };
await shot('/login', 'r1-login-desktop', D);
await shot('/login', 'r1-login-phone', M);
const user = await login('01000000000', 'demo1234');
await page.setViewport(D);
await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
await page.evaluate((t) => localStorage.setItem('transec.token', t), user.token);
await shot('/', 'r1-home-desktop', D);
await shot('/', 'r1-home-phone', M);
await shot('/limits', 'r1-limits-desktop', D);
await shot('/sessions', 'r1-sessions-desktop', D);
await browser.close();
