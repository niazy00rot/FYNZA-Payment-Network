import puppeteer from 'puppeteer-core';
const B = 'http://transec.test';
const login = async (phone, password) => {
  const r = await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password }) });
  return r.json();
};
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
const user = await login('01000000000', 'demo1234');
await page.evaluate((t) => localStorage.setItem('transec.token', t), user.token);
for (const [path, name] of [['/sessions','fynza-11-sessions'], ['/limits','fynza-12-limits']]) {
  await page.goto(B + path, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1600));
  await page.screenshot({ path: `/downloads/live2/${name}.png` });
  console.log(name);
}
await page.goto(`${B}/transfer`, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
const inputs = await page.$$('input');
if (inputs[0]) { await inputs[0].type('01277889900'); await page.keyboard.press('Enter'); }
await new Promise((r) => setTimeout(r, 2200));
for (const b of await page.$$('button')) { const t = await page.evaluate((el) => el.textContent, b); if (t && t.includes('Continue')) { await b.click(); break; } }
await new Promise((r) => setTimeout(r, 1200));
const all = await page.$$('input');
const amount = all[all.length - 1];
if (amount) await amount.type('5');
for (const b of await page.$$('button')) { const t = await page.evaluate((el) => el.textContent, b); if (t && (t.includes('Review') || t.includes('Continue'))) { await b.click(); break; } }
await new Promise((r) => setTimeout(r, 1500));
for (const b of await page.$$('button')) { const t = await page.evaluate((el) => el.textContent, b); if (t && t.includes('Confirm')) { await b.click(); break; } }
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: '/downloads/live2/fynza-13-confirm.png' });
console.log('confirm');
const admin = await login('01000000001', process.env.ADMIN_PW ?? '');
if (admin.token) {
  await page.evaluate((t) => localStorage.setItem('transec.token', t), admin.token);
  await page.goto(`${B}/admin/reconciliation`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1500));
  for (const b of await page.$$('button')) { const t = await page.evaluate((el) => el.textContent, b); if (t && t.includes('Run and store')) { await b.click(); break; } }
  await new Promise((r) => setTimeout(r, 3000));
  await page.screenshot({ path: '/downloads/live2/fynza-14-reconciliation.png' });
  console.log('reconciliation');
}
await browser.close();
