/**
 * Runs the real stack (Postgres + 7 services + built SPA) and drives the new UI
 * in Chrome: login, cross-bank transfer, fraud refusal, history, beneficiaries.
 */
import { mkdirSync, rmSync } from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { startBank } from '../src/bank-core/service';
import { startIpn } from '../src/ipn/service';
import { startCentral } from '../src/central/service';

const PG_PORT = 55900 + Math.floor(Math.random() * 80);
const DATA_DIR = `/tmp/transec-e2e2-pg-${PG_PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? 'screenshots';

async function shot(page: Page, name: string, fullPage = false) {
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
  console.log('  shot', name);
}

async function type(page: Page, selector: string, value: string) {
  await page.waitForSelector(selector, { timeout: 15000 });
  await page.click(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(selector, value, { delay: 15 });
}

async function clickText(page: Page, text: string) {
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

async function login(page: Page, username: string) {
  await page.goto(`${page.url().split('/').slice(0, 3).join('/')}/login`, { waitUntil: 'networkidle2' });
  await type(page, '#username', username);
  await type(page, '#password', 'demo1234');
  await clickText(page, 'Sign in');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 20000 });
  await page.waitForSelector('text/Available balance', { timeout: 15000 }).catch(() => null);
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  rmSync(DATA_DIR, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({ databaseDir: DATA_DIR, user: 'transec', password: 'transec', port: PG_PORT, persistent: false });
  await pg.initialise();
  await pg.start();
  for (const name of ['central', 'bank_a', 'bank_b', 'bank_c', 'bank_d', 'bank_e', 'ipn']) await pg.createDatabase(`e2e_${name}`);
  const base = `postgres://transec:transec@127.0.0.1:${PG_PORT}`;
  const key = 'e2e-key';
  const bankA = await startBank('bank-a', { port: 0, databaseUrl: `${base}/e2e_bank_a`, internalKey: key });
  const bankB = await startBank('bank-b', { port: 0, databaseUrl: `${base}/e2e_bank_b`, internalKey: key });
  const bankC = await startBank('bank-c', { port: 0, databaseUrl: `${base}/e2e_bank_c`, internalKey: key });
  const bankD = await startBank('bank-d', { port: 0, databaseUrl: `${base}/e2e_bank_d`, internalKey: key });
  const bankE = await startBank('bank-e', { port: 0, databaseUrl: `${base}/e2e_bank_e`, internalKey: key });
  const bankUrls = { 'bank-a': bankA.url, 'bank-b': bankB.url, 'bank-c': bankC.url, 'bank-d': bankD.url, 'bank-e': bankE.url };
  const ipn = await startIpn({ port: 0, databaseUrl: `${base}/e2e_ipn`, internalKey: key, bankUrls });
  const central = await startCentral({
    port: 0,
    databaseUrl: `${base}/e2e_central`,
    internalKey: key,
    bankUrls,
    ipnUrl: ipn.url,
    seed: true,
    webDist: 'web/dist',
  });
  console.log('stack up at', central.url);

  const browser: Browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb'],
  });
  const errors: string[] = [];
  const watch = (page: Page) => {
    page.on('pageerror', (err: any) => errors.push(`pageerror: ${err?.message ?? err}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('403')) errors.push(`console: ${msg.text()}`);
    });
  };

  const page = await browser.newPage();
  watch(page);
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.goto(central.url, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#username');
  await shot(page, 'live-01-login', true);

  await login(page, '01000000000');
  await shot(page, 'live-02-home');

  // cross-bank transfer
  await page.goto(`${central.url}/transfer`, { waitUntil: 'networkidle2' });
  await type(page, 'input.input.num', '01122334455');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Sara Mahmoud'), { timeout: 15000 });
  await clickText(page, 'Sara Mahmoud');
  await clickText(page, 'Continue');
  await page.waitForSelector('input.num.w-40');
  await page.type('input.num.w-40', '250');
  await shot(page, 'live-03-amount');
  await clickText(page, 'Review');
  await page.waitForSelector('text/Confirm transfer');
  await shot(page, 'live-04-review');
  await clickText(page, 'Confirm transfer');
  await page.waitForFunction(() => document.body.innerText.includes('Transfer complete'), { timeout: 20000 });
  await shot(page, 'live-05-success');

  await page.goto(`${central.url}/history`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 800));
  await shot(page, 'live-06-history');

  await page.goto(`${central.url}/beneficiaries`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 700));
  await shot(page, 'live-07-beneficiaries');

  // fraud: different account, two distinct recipients
  await page.goto(`${central.url}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear());
  await login(page, '01144556677');
  await page.goto(`${central.url}/transfer`, { waitUntil: 'networkidle2' });
  await type(page, 'input.input.num', '01122334455');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Sara Mahmoud'), { timeout: 15000 });
  await clickText(page, 'Sara Mahmoud');
  await clickText(page, 'Continue');
  await page.waitForSelector('input.num.w-40');
  await page.type('input.num.w-40', '10');
  await clickText(page, 'Review');
  await clickText(page, 'Confirm transfer');
  await page.waitForFunction(() => document.body.innerText.includes('Transfer complete'), { timeout: 20000 });

  await page.goto(`${central.url}/transfer`, { waitUntil: 'networkidle2' });
  await type(page, 'input.input.num', '01555667788');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Nour Hassan'), { timeout: 15000 });
  await clickText(page, 'Nour Hassan');
  await clickText(page, 'Continue');
  await page.waitForSelector('input.num.w-40');
  await page.type('input.num.w-40', '10');
  await clickText(page, 'Review');
  await clickText(page, 'Confirm transfer');
  await page.waitForFunction(() => document.body.innerText.includes('Transfer rejected'), { timeout: 20000 });
  await shot(page, 'live-08-fraud');

  await page.goto(`${central.url}/`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 900));
  await shot(page, 'live-09-home-flagged');

  // mobile + dark
  const context = await browser.createBrowserContext();
  const mobile = await context.newPage();
  watch(mobile);
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await mobile.goto(`${central.url}/login`, { waitUntil: 'networkidle2' });
  await login(mobile, '01000000000');
  await shot(mobile, 'live-10-mobile-home');
  await mobile.goto(`${central.url}/transfer`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 700));
  await shot(mobile, 'live-11-mobile-transfer');

  await page.evaluate(() => {
    localStorage.setItem('transec.theme', 'dark');
    document.documentElement.classList.add('dark');
  });
  await page.goto(`${central.url}/`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 900));
  await shot(page, 'live-12-home-dark');

  await browser.close();
  await central.close();
  await ipn.close();
  await bankA.close();
  await bankB.close();
  await bankC.close();
  await bankD.close();
  await bankE.close();
  await pg.stop();
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log(errors.length ? `BROWSER ERRORS:\n${errors.join('\n')}` : 'no browser errors');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
