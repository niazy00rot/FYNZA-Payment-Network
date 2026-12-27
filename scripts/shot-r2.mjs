import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const B = 'http://transec.test';
const login = async (phone, password) => (await fetch('http://100.29.47.11/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 };
const shot = async (name, vp, full = false, wait = 1500) => {
  await page.setViewport(vp);
  await new Promise((r) => setTimeout(r, wait));
  await page.screenshot({ path: `/downloads/live2/${name}.png`, fullPage: full });
  console.log(name);
};
const as = async (phone, password = 'demo1234', path = '/') => {
  const u = await login(phone, password);
  if (!u.token) { console.log('login failed', phone, JSON.stringify(u).slice(0, 120)); return false; }
  await page.setViewport(D);
  await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate((t) => localStorage.setItem('transec.token', t), u.token);
  await page.goto(`${B}${path}`, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1800));
  return true;
};
const clickText = async (label) => {
  const handles = await page.$$('button, a');
  for (const h of handles) {
    const t = (await page.evaluate((e) => e.textContent || '', h)).trim();
    if (t === label || t.includes(label)) { await h.click(); return true; }
  }
  return false;
};

await as('01000000000');
await shot('r2-home-desktop', D, true);
await shot('r2-home-phone', M, true);

await page.goto(`${B}/receive`, { waitUntil: 'networkidle2' });
await shot('r2-receive-desktop', D, true);
await shot('r2-receive-phone', M, true);

await page.goto(`${B}/history`, { waitUntil: 'networkidle2' });
await shot('r2-history-desktop', D, true);

await page.goto(`${B}/identity`, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 800));
const input = await page.$('input[type=file]');
if (input) {
  await input.uploadFile('/tmp/id-card.png');
  await new Promise((r) => setTimeout(r, 900));
  await shot('r2-identity-picked', D, false, 600);
  if (await clickText('Verify document')) {
    await new Promise((r) => setTimeout(r, 7000));
    await shot('r2-identity-result', D, true, 500);
  } else { console.log('verify button not found'); }
} else { console.log('file input not found'); }

const adminPw = readFileSync('/tmp/admin.pw.keep', 'utf8').trim();
if (await as('01000000001', adminPw, '/admin/reconciliation')) {
  await clickText('Run check');
  await new Promise((r) => setTimeout(r, 3500));
  await shot('r2-recon-desktop', D, true, 500);
}
await browser.close();
