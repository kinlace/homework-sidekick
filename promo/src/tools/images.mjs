// 四张 1080×1440 图：images/img-N.html → ../output/img-N.png。用法：node tools/images.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { serve } from './render.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srv = await serve();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1440, deviceScaleFactor: 1 });
for (const n of [1, 2, 3, 4]) {
  await page.goto(`http://127.0.0.1:${srv.address().port}/images/img-${n}.html`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => 0))));
  await page.screenshot({ path: path.resolve(ROOT, '..', 'output', `img-${n}.png`), clip: { x: 0, y: 0, width: 1080, height: 1440 } });
  console.log('img-' + n);
}
await browser.close(); srv.close();
