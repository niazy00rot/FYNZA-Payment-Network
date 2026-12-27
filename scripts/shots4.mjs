import puppeteer from 'puppeteer-core';
const BASE = 'http://transec.test';
const SHOTS = '/downloads/live';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--host-resolver-rules=MAP transec.test 100.29.47.11'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
const shot = async (n, full = false) => { await sleep(400); await page.screenshot({ path: `${SHOTS}/${n}.png`, full }); console.log('shot', n); };
async function type(sel, v) {
  await page.waitForSelector(sel, { timeout: 20000 });
  await page.click(sel);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace'); await page.type(sel, v, { delay: 12 });
}
async function clickText(t) {
  const hs = await page.$$('button, a');
  for (const h of hs) {
    const c = await page.evaluate((el) => el.textContent ?? '', h);
    if (c.trim().includes(t)) { await h.click(); return true; }
  }
  throw new Error('no clickable: ' + t);
}
async function clickExact(t) {
  const box = await page.evaluate((label) => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === label && el.offsetParent !== null);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, t);
  if (!box) throw new Error('no exact button: ' + t);
  await page.mouse.click(box.x, box.y);
  return true;
}
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await type('#username', '01233445566'); await type('#password', 'demo1234');
  await clickText('Sign in');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 25000 });
  await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
  await type('input.input.num', '01122334455');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Sara Mahmoud'), { timeout: 20000 });
  await clickText('Sara Mahmoud'); await clickText('Continue');
  await page.waitForSelector('input.num.w-40', { timeout: 20000 });
  await page.click('input.num.w-40'); await page.keyboard.type('175', { delay: 45 });
  await clickText('Review');
  await page.waitForSelector('text/Confirm transfer', { timeout: 20000 });
  await sleep(500);
  await clickExact('Confirm transfer');
  await page.waitForFunction(() => /complete|sent|success/i.test(document.body.innerText), { timeout: 20000 });
  await sleep(1000);
  await shot('live-16-transfer-success');
  console.log('OK:', JSON.stringify((await page.evaluate(() => document.body.innerText)).split('\n').filter(Boolean).slice(0, 12)));
  await page.goto(`${BASE}/history`, { waitUntil: 'networkidle2' });
  await sleep(1100); await shot('live-17-history');
  await page.goto(`${BASE}/beneficiaries`, { waitUntil: 'networkidle2' });
  await sleep(800); await shot('live-18-beneficiaries');
  await page.evaluate(() => localStorage.setItem('transec.theme', 'dark'));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
  await sleep(1200); await shot('live-19-home-dark');
} catch (e) { console.log('FAILED:', e.message); await shot('live-err2'); }
await browser.close();
