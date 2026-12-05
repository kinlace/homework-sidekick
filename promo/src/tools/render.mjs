// 渲染：用本机 Chrome（无头）逐帧绘制 player.html 的画布 → 管道送入 ffmpeg → 合成旁白，输出 MP4 + 封面 + SRT。
//
// 用法：
//   node tools/render.mjs <slug>                 完整渲染
//   node tools/render.mjs <slug> --frames 3,12.5 只导出指定时间点的静帧（检查用）
//   node tools/render.mjs <slug> --cover         只导出封面

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, '..', 'output');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
const FPS = 30;
const lang = opt('lang', 'zh');
const buildDir = lang === 'zh' ? 'build' : `build-${lang}`;
const cast = opt('cast', ''); // 角色试验：--cast a / ab
const until = +opt('until', 0); // 只渲染前 N 秒（试看片）
const suffix = (lang === 'zh' ? '' : `.${lang}`) + (cast ? `.cast-${cast}` : '');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
export function serve(port = 0) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}

if (slug && process.argv[1] === fileURLToPath(import.meta.url)) {
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });
  page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await page.goto(`http://127.0.0.1:${port}/player.html?v=${slug}&render=1&lang=${lang}${cast ? `&cast=${cast}` : ''}`);
  await page.waitForFunction('window.READY === true', { timeout: 20000 });
  const duration = until || (await page.evaluate('window.DURATION'));
  const grab = async (type = 'image/png', q) => Buffer.from((await page.evaluate((ty, qq) => window.frameData(ty, qq), type, q)).split(',')[1], 'base64');
  const dir = path.join(OUT, slug);
  fs.mkdirSync(dir, { recursive: true });

  const saveCover = async () => {
    await page.evaluate('window.renderCover()');
    fs.writeFileSync(path.join(dir, `cover${suffix}.png`), await grab());
    if (await page.evaluate('!!window.renderCover && document.querySelector("canvas") && true')) { // 第二版场景另出一张横版封面
      const isV2 = await page.evaluate(() => { try { window.renderCover(true); return document.getElementById('c').width === 1920; } catch (e) { return false; } });
      if (isV2) fs.writeFileSync(path.join(dir, `cover-wide${suffix}.png`), await grab());
    }
  };

  if (args.includes('--frames')) {
    const fdir = path.join(ROOT, 'videos', slug, buildDir, 'frames');
    fs.mkdirSync(fdir, { recursive: true });
    for (const t of opt('frames').split(',').map(Number)) {
      await page.evaluate((x) => window.renderAt(x), t);
      fs.writeFileSync(path.join(fdir, `t${t.toFixed(2).padStart(6, '0')}.jpg`), await grab('image/jpeg', 0.8));
    }
    console.log('静帧 →', fdir);
  } else if (args.includes('--cover')) {
    await saveCover();
  } else {
    const total = Math.round(duration * FPS);
    const mp4 = path.join(dir, `${slug}${suffix}.mp4`);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-i', path.join(ROOT, 'videos', slug, buildDir, fs.existsSync(path.join(ROOT, 'videos', slug, buildDir, 'mix.wav')) ? 'mix.wav' : 'narration.wav'),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      ...(until ? ['-af', `afade=t=out:st=${Math.max(0, until - 0.6)}:d=0.6`] : []),
      '-t', String(total / FPS), '-movflags', '+faststart', mp4,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg ' + c)))));
    const t0 = Date.now();
    for (let f = 0; f < total; f++) {
      await page.evaluate((x) => window.renderAt(x), f / FPS);
      const buf = await grab();
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
      if (f % 150 === 0) console.log(`${slug} ${f}/${total}`);
    }
    ff.stdin.end();
    await done;
    if (!until) await saveCover();
    if (!until) fs.copyFileSync(path.join(ROOT, 'videos', slug, buildDir, 'subtitles.srt'), path.join(dir, `${slug}${suffix}.srt`));
    console.log(`完成 ${mp4}  (${total} 帧, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  await browser.close();
  srv.close();
}
