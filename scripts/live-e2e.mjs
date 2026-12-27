/**
 * Live verification against the deployed instance (no local stack).
 * Usage: node scripts/live-e2e.mjs http://100.29.47.11 /downloads/live
 */
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'http://transec.test';
const SHOTS = process.argv[3] ?? '/downloads/live';
mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(page, name, fullPage = false) {
  await sleep(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
  console.log('  shot', name);
}

async function type(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 20000 });
  await page.click(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(selector, value, { delay: 15 });
}

async function clickText(page, text) {
  const handles = await page.$$('button, a');
  for (const handle of handles) {
    const content = await page.evaluate((el) => el.textContent ?? '', handle);
    if (content.trim().includes(text)) {
      await handle.click();
      return true;
    }
  }
  throw new Error(`no clickable element with text: ${text}`);
}

async function login(page, username) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await type(page, '#username', username);
  await type(page, '#password', 'demo1234');
  await clickText(page, 'Sign in');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 25000 });
  await sleep(600);
}

async function transfer(page, recipient, name, amount, expect) {
  await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
  await type(page, 'input.input.num', recipient);
  await page.keyboard.press('Enter');
  await page.waitForFunction((n) => document.body.innerText.includes(n), { timeout: 20000 }, name);
  await clickText(page, name);
  await clickText(page, 'Continue');
  await page.waitForSelector('input.num.w-40');
  await page.type('input.num.w-40', amount);
  await clickText(page, 'Review');
  await page.waitForSelector('text/Confirm transfer');
  await clickText(page, 'Confirm transfer');
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 25000 }, expect);
  const body = await page.evaluate(() => document.body.innerText);
  return body;
}

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--host-resolver-rules=MAP transec.test 100.29.47.11'],
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e?.message ?? e}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('403')) errors.push(`console: ${m.text()}`);
});
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });

await page.goto(BASE, { waitUntil: 'networkidle2' });
await page.waitForSelector('#username');
await shot(page, 'live-01-login', true);

await login(page, '01000000000');
await shot(page, 'live-02-home');

const body1 = await transfer(page, '01122334455', 'Sara Mahmoud', '250', 'Transfer complete');
console.log('  transfer1 ok; has "Transfer complete":', body1.includes('Transfer complete'));
await shot(page, 'live-03-success');

await page.goto(`${BASE}/history`, { waitUntil: 'networkidle2' });
await sleep(900);
await shot(page, 'live-04-history');

// fraud: second account, two distinct recipients inside 5 minutes
await page.evaluate(() => localStorage.clear());
await login(page, '01144556677');
await transfer(page, '01122334455', 'Sara Mahmoud', '10', 'Transfer complete');
await page.goto(`${BASE}/transfer`, { waitUntil: 'networkidle2' });
await type(page, 'input.input.num', '01555667788');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.body.innerText.includes('Nour Hassan'), { timeout: 20000 });
await clickText(page, 'Nour Hassan');
await clickText(page, 'Continue');
await page.waitForSelector('input.num.w-40');
await page.type('input.num.w-40', '10');
await clickText(page, 'Review');
await clickText(page, 'Confirm transfer');
await page.waitForFunction(() => document.body.innerText.includes('Transfer rejected'), { timeout: 25000 });
const fraudBody = await page.evaluate(() => document.body.innerText);
await shot(page, 'live-05-fraud');

await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
await sleep(900);
const homeBody = await page.evaluate(() => document.body.innerText);
await shot(page, 'live-06-home-flagged');

await browser.close();
console.log('FRAUD SCREEN TEXT:', JSON.stringify(fraudBody.split('\n').filter(Boolean).slice(0, 14)));
console.log('HOME SCREEN TEXT:', JSON.stringify(homeBody.split('\n').filter(Boolean).slice(0, 12)));
console.log(errors.length ? `BROWSER ERRORS:\n${errors.join('\n')}` : 'no browser errors');
