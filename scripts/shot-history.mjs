import puppeteer from 'puppeteer-core';
const B = 'http://transec.test';
const login = async (phone, password) => (await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 };
const shot = async (name, vp, full = false) => {
  await page.setViewport(vp);
  await new Promise((r) => setTimeout(r, 1400));
  await page.screenshot({ path: `/downloads/live2/${name}.png`, fullPage: full });
  console.log(name);
};
const as = async (phone) => {
  const u = await login(phone, 'demo1234');
  await page.setViewport(D);
  await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate((t) => localStorage.setItem('transec.token', t), u.token);
  await page.goto(`${B}/history`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1600));
};
await as('01122334455');
await shot('h-sara-all-desktop', D, true);
const tabs = await page.$$('button');
for (const t of tabs) { const label = await page.evaluate((e) => e.textContent, t); if (label.trim() === 'Received') { await t.click(); break; } }
await shot('h-sara-received-desktop', D, true);
await shot('h-sara-received-phone', M, true);
await as('01000000000');
await shot('h-abdallah-all-desktop', D, true);
await browser.close();
