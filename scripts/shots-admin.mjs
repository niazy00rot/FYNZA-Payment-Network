import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';

const pw = readFileSync('/tmp/admin.pw', 'utf8').trim();
const BASE = 'http://transec.test';
const OUT = '/downloads/live2';

const login = await fetch('http://100.29.47.11/api/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ phone: '01000000001', password: pw }),
});
const session = await login.json();
if (!session.token) throw new Error('admin login failed: ' + JSON.stringify(session).slice(0, 200));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--host-resolver-rules=MAP transec.test 100.29.47.11'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });

async function shot(name) {
  await new Promise((r) => setTimeout(r, 1600));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name, page.url());
}

await page.goto(`${BASE}/register`, { waitUntil: 'networkidle2' });
await shot('admin-00-register');

await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
await page.evaluate((token) => { localStorage.setItem('transec.token', token); }, session.token);

await page.goto(`${BASE}/admin/users`, { waitUntil: 'networkidle2' });
await shot('admin-01-users');

await page.goto(`${BASE}/admin/logs`, { waitUntil: 'networkidle2' });
await shot('admin-02-logs');

await page.goto(`${BASE}/admin/transfers`, { waitUntil: 'networkidle2' });
await shot('admin-03-transfers');

await page.goto(`${BASE}/verify`, { waitUntil: 'networkidle2' });
await shot('admin-04-otp');

await browser.close();
