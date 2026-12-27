import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = 'http://transec.test';
const SHOTS = '/downloads/live';
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--host-resolver-rules=MAP transec.test 100.29.47.11'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });

async function shot(name, full = false) {
  await sleep(450);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, full });
  console.log('shot', name);
}
async function type(sel, v) {
  await page.waitForSelector(sel, { timeout: 20000 });
  await page.click(sel);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(sel, v, { delay: 12 });
}
async function clickText(t) {
  const hs = await page.$$('button, a');
  for (const h of hs) {
    const c = await page.evaluate((el) => el.textContent ?? '', h);
    if (c.trim().includes(t)) { await h.click(); return true; }
  }
  throw new Error('no clickable: ' + t);
}

// login as Ahmed Samir (fresh, unflagged)
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
await type('#username', '01233445566');
await type('#password', 'demo1234');
await clickText('Sign in');
await page.waitForFunction(() => location.pathname === '/', { timeout: 25000 });
await sleep(900);
await shot('live-10-ahmed-home');

await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
await sleep(600);
await shot('live-11-transfer-start');
await type('input.input.num', '01122334455');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.body.innerText.includes('Sara Mahmoud'), { timeout: 20000 });
await sleep(400);
await shot('live-12-transfer-resolved');
await clickText('Sara Mahmoud');
await clickText('Continue');
await sleep(900);
const inputs = await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => `${i.type}|${i.className}|${i.placeholder}|${i.value}`));
console.log('INPUTS:', JSON.stringify(inputs));
await shot('live-13-transfer-amount');
const amountSel = await page.evaluate(() => {
  const el = [...document.querySelectorAll('input')].find((i) => i.type !== 'tel' && i.offsetParent !== null);
  if (!el) return null;
  if (!el.className.includes('x')) el.setAttribute('data-probe', 'amount');
  return el.className;
});
console.log('AMOUNT CLASS:', amountSel);
try {
  await page.click('input[data-probe="amount"]');
} catch (e) { console.log('probe click failed', e.message); }
await page.keyboard.type('175', { delay: 40 });
await sleep(400);
await shot('live-14-transfer-typed');
await clickText('Review');
await sleep(900);
await shot('live-15-transfer-review');
await clickText('Confirm transfer');
await page.waitForFunction(() => /complete|sent|success/i.test(document.body.innerText), { timeout: 25000 });
await sleep(800);
await shot('live-16-transfer-success');
await page.goto(`${BASE}/history`, { waitUntil: 'networkidle2' });
await sleep(1000);
await shot('live-17-history');
await page.goto(`${BASE}/beneficiaries`, { waitUntil: 'networkidle2' });
await sleep(800);
await shot('live-18-beneficiaries');
await browser.close();
console.log('done');
