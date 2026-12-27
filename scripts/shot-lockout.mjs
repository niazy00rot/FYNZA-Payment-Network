import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP transec.test 100.29.47.11'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto('http://transec.test/login', { waitUntil: 'networkidle2' });
const set = async (sel, value) => {
  await page.click(sel); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace'); await page.type(sel, value, { delay: 20 });
};
await set('#username', '01198765432');
await set('#password', 'demo1234');
await page.click('button.btn-primary');
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: '/downloads/live2/fynza-10-locked-desktop.png' });
console.log('desktop ok');
await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: '/downloads/live2/fynza-10-locked-phone.png' });
console.log('phone ok');
await browser.close();
