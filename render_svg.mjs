import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--force-device-scale-factor=2']});
const p = await b.newPage();
await p.setViewport({width:2060,height:1520,deviceScaleFactor:2});
await p.goto('file:///workspace/fynza-report/build/aws-detail.svg',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:'/downloads/fynza-aws-detail.png',fullPage:true});
await b.close();
console.log('rendered');
