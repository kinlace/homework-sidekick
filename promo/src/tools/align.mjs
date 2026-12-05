// 字幕对齐：用本机 Whisper 给 narration.wav 打逐词时间戳，再按字数比例把每个字幕块、每个字对到真实朗读时间。
// 用法：node tools/align.mjs <slug> [--lang en]     结果写回 timeline.json（chunks[].start/end/ct）和 subtitles.srt
// 转写即使有错字也没关系：只用它的时间，不用它的文字。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const lang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'zh';
const build = path.join(ROOT, 'videos', slug, lang === 'zh' ? 'build' : `build-${lang}`);
const adir = path.join(build, 'align');
fs.mkdirSync(adir, { recursive: true });
if (!(process.env.ALIGN_REUSE && fs.existsSync(path.join(adir, 'narration.json')))) execFileSync('whisper', [path.join(build, 'narration.wav'), '--model', process.env.ALIGN_MODEL || 'medium', '--language', lang, '--word_timestamps', 'True',
  '--output_format', 'json', '--output_dir', adir], { stdio: ['ignore', 'ignore', 'ignore'] });
const words = JSON.parse(fs.readFileSync(path.join(adir, 'narration.json'), 'utf8')).segments.flatMap((s) => s.words || []);
const norm = (x) => [...x.replace(/[^\p{L}\p{N}]/gu, '')].length;
const tl = JSON.parse(fs.readFileSync(path.join(build, 'timeline.json'), 'utf8'));

let aligned = 0;
tl.sentences.forEach((s, si) => {
  const next = tl.sentences[si + 1];
  const ws = words.filter((w) => { const m = (w.start + w.end) / 2; return m >= s.start - 0.12 && m <= s.end + 0.12 && norm(w.word) > 0; })
    .map((w) => ({ n: norm(w.word), a: Math.max(s.start, Math.min(s.end, w.start)), b: Math.max(s.start, Math.min(s.end, w.end)) }));
  const N = ws.reduce((a, w) => a + w.n, 0);
  const M = s.chunks.reduce((a, c) => a + norm(c.text), 0);
  if (!N || !M) return;
  // 第 f 比例处的字开始被读出的时间
  const at = (f) => {
    let cum = 0;
    for (const w of ws) {
      const f0 = cum / N, f1 = (cum + w.n) / N;
      if (f < f1 - 1e-9) return f <= f0 ? w.a : w.a + ((f - f0) / (f1 - f0)) * (w.b - w.a);
      cum += w.n;
    }
    return s.end;
  };
  let k = 0, prev = s.start;
  s.chunks.forEach((c, ci) => {
    c.ct = [...c.text].map((ch) => {
      const tm = Math.max(prev, at(k / M));
      if (norm(ch)) k++;
      prev = tm;
      return +tm.toFixed(3);
    });
    c.start = ci === 0 ? s.start : c.ct[0];
  });
  // 中英混读时按字数比例会偏：如果某个字幕块开头的词正好被 Whisper 单独识别出来（如“比如”），就把这一块的起点吸附到那个词
  s.chunks.forEach((c, ci) => {
    if (!ci) return;
    const hit = words.find((w) => { const t = w.word.trim(); return t.length >= 2 && c.text.startsWith(t) && w.start >= s.start - 0.1 && w.start <= s.end && Math.abs(w.start - c.start) < 0.6; });
    if (!hit) return;
    c.start = +hit.start.toFixed(3);
    c.ct = c.ct.map((x) => Math.max(x, c.start));
    const pv = s.chunks[ci - 1]; pv.ct = pv.ct.map((x) => Math.min(x, c.start));
  });
  s.chunks.forEach((c, ci) => {
    const nx = s.chunks[ci + 1];
    c.end = +(nx ? nx.start : Math.min(s.end + 0.3, next ? next.start : tl.duration)).toFixed(3);
  });
  aligned++;
});
tl.aligned = true;
fs.writeFileSync(path.join(build, 'timeline.json'), JSON.stringify(tl, null, 2));
const ts = (x) => { const ms = Math.round(x * 1000), p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
let n = 1, srt = '';
for (const s of tl.sentences) for (const c of s.chunks) srt += `${n++}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n\n`;
fs.writeFileSync(path.join(build, 'subtitles.srt'), srt);
console.log(`对齐 ${aligned}/${tl.sentences.length} 句`);
