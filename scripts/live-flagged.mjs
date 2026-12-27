import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'http://transec.test';
const SHOTS = process.argv[3] ?? '/downloads/live';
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
  await sleep(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, full });
  console.log('shot', name);
}
async function type(sel, v) {
  await page.waitForSelector(sel, { timeout: 20000 });
  await page.click(sel);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(sel, v, { delay: 15 });
}
async function clickText(t) {
  const hs = await page.$$('button, a');
  for (const h of hs) {
    const c = await page.evaluate((el) => el.textContent ?? '', h);
    if (c.trim().includes(t)) { await h.click(); return true; }
  }
  throw new Error('no clickable: ' + t);
}

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await type('#username', '01144556677');
  await type('#password', 'demo1234');
  await clickText('Sign in');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 25000 });
  await sleep(1200);
  await shot('live-07-flagged-home', true);

  await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
  await type('input.input.num', '01555667788');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Nour Hassan'), { timeout: 20000 });
  await clickText('Nour Hassan');
  await clickText('Continue');
  await page.waitForSelector('input.num.w-40');
  await page.type('input.num.w-40', '10');
  await clickText('Review');
  await page.waitForSelector('text/Confirm transfer');
  await clickText('Confirm transfer');
  await page.waitForFunction(() => /rejected|blocked|flagged/i.test(document.body.innerText), { timeout: 25000 });
  const body = await page.evaluate(() => document.body.innerText);
  await shot('live-08-fraud-rejected');
  console.log('REJECT SCREEN:', JSON.stringify(body.split('\n').filter(Boolean).slice(0, 12)));
} catch (e) {
  console.log('STEP FAILED:', e.message);
  await shot('live-08-fraud-fallback');
  const body = await page.evaluate(() => document.body.innerText).catch(() => '');
  console.log('SCREEN NOW:', JSON.stringify(body.split('\n').filter(Boolean).slice(0, 12)));
}
await browser.close();
