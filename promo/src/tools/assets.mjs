// 把 ui/assets.html 里的每个 [data-asset] 组件截成透明底 PNG（2 倍），并记录各行位置 → videos/promo/assets/
// 同时把 demo-harjoitus.html（A4 小卷）第一页截成 sheet.png。用法：node tools/assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { serve } from './render.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'videos', 'promo', 'assets');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const srv = await serve();
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 1200, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${srv.address().port}/ui/assets.html`);
await page.waitForFunction('window.READY === true');
const meta = {};
for (const el of await page.$$('[data-asset]')) {
  const info = await el.evaluate((e) => {
    const b = e.firstElementChild.getBoundingClientRect();
    const rows = {};
    e.querySelectorAll('[data-row]').forEach((r) => { const q = r.getBoundingClientRect(); rows[r.dataset.row] = [q.left - b.left, q.top - b.top, q.width, q.height].map((v) => +v.toFixed(1)); });
    return { id: e.dataset.asset, w: b.width, h: b.height, rows };
  });
  const child = await el.$(':scope > *');
  // 留出 30px 的阴影边
  const bb = await child.boundingBox();
  const pad = 30;
  await page.screenshot({ path: path.join(OUT, `${info.id}.png`), omitBackground: true, clip: { x: bb.x - pad, y: bb.y - pad, width: bb.width + pad * 2, height: bb.height + pad * 2 } });
  meta[info.id] = { w: info.w, h: info.h, pad, rows: info.rows };
}
// A4 小卷：只截第一页（答案页隐藏；不改原文件）
const sheet = process.env.SHEET || path.resolve(ROOT, '..', '..', 'demo', 'demo-harjoitus.html');
await page.setViewport({ width: 640, height: 905, deviceScaleFactor: 2.5 });
await page.goto(pathToFileURL(sheet).href);
await page.addStyleTag({ content: '.tear{display:none} html{background:#fff} body{margin:0 auto !important;padding:44px 44px 0}' });
await page.screenshot({ path: path.join(OUT, 'sheet.png'), clip: { x: 0, y: 0, width: 640, height: 905 } });
meta.sheet = { w: 640, h: 905, pad: 0 };
fs.writeFileSync(path.join(OUT, 'assets.json'), JSON.stringify(meta, null, 1));
console.log(Object.entries(meta).map(([k, v]) => `${k} ${v.w}×${v.h}`).join('\n'));
await browser.close(); srv.close();
