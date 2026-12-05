// 旁白生成：读取 videos/<slug>/script.json → 用 macOS `say` 逐句合成 →
// 拼接为 narration.wav，并输出 timeline.json（每句/每个字幕块的起止时间）与 SRT 字幕。
//
// 用法：node tools/tts.mjs <slug> [--voice Tingting] [--rate 205]
// 想换成别的配音（真人录音或其他 TTS），只要把每句存成 build/tts/<id>.wav 再加 --reuse 即可。

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
const reuse = args.includes('--reuse');
if (!slug) throw new Error('用法：node tools/tts.mjs <slug>');

const lang = opt('lang', 'zh'); // 其他语言：script.<lang>.json → build-<lang>/
const dir = path.join(ROOT, 'videos', slug);
const script = JSON.parse(fs.readFileSync(path.join(dir, lang === 'zh' ? 'script.json' : `script.${lang}.json`), 'utf8'));
const voice = opt('voice', script.voice || 'Tingting');
const rate = opt('rate', script.rate || 205);
const SR = 44100;
const LEAD = script.lead ?? 0.5; // 片头留白
const GAP = script.gap ?? 0.32; // 句间停顿
const TAIL = script.tail ?? 1.4; // 片尾留白

const build = path.join(dir, lang === 'zh' ? 'build' : `build-${lang}`);
const ttsDir = path.join(build, 'tts');
fs.mkdirSync(ttsDir, { recursive: true });

function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, fmt = null, data = null;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4);
    const size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + size)); break; }
    p += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.sr !== SR || fmt.bits !== 16 || fmt.ch !== 1) throw new Error(`WAV 格式不符：${file} ${JSON.stringify(fmt)}`);
  return new Int16Array(data.buffer, data.byteOffset, Math.floor(data.length / 2));
}

// 去掉首尾静音，让句间停顿可控
function trim(pcm, thr = 300) {
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < thr) a++;
  while (b > a && Math.abs(pcm[b]) < thr) b--;
  const pad = Math.floor(SR * 0.03);
  return pcm.subarray(Math.max(0, a - pad), Math.min(pcm.length, b + pad));
}

const parts = [];
let cursor = LEAD;
const sentences = [];
for (const s of script.sentences) {
  const wav = path.join(ttsDir, `${s.id}.wav`);
  if (!(reuse && fs.existsSync(wav))) {
    // s.say 可覆盖朗读文本（纠正多音字、数字读法），字幕仍用 s.text
    execFileSync('say', ['-v', voice, '-r', String(s.rate || rate), '-o', wav, `--data-format=LEI16@${SR}`, s.say || s.text]);
  }
  const pcm = trim(readWav(wav));
  const dur = pcm.length / SR;
  const start = cursor + (s.before || 0);
  const end = start + dur;

  // 字幕块：默认按逗号/句号切分，也可在 script.json 里用 sub 数组手动指定
  const chunksText = s.sub || splitChunks(s.text);
  const weights = chunksText.map((c) => weight(c));
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = start;
  const chunks = chunksText.map((c, i) => {
    const d = (dur * weights[i]) / total;
    const { text: ctext, hl } = parseHl(clean(c));
    const ch = { start: +acc.toFixed(3), end: +(acc + d).toFixed(3), text: ctext };
    if (hl.length) ch.hl = hl; // 关键词高亮：sub 里用 *星号* 括起来
    acc += d;
    return ch;
  });
  // 最后一个字幕块多停留到下一句开始前，保证阅读时间
  chunks[chunks.length - 1].end = +(end + Math.min(GAP, 0.25)).toFixed(3);

  sentences.push({ id: s.id, start: +start.toFixed(3), end: +end.toFixed(3), text: s.text, chunks, ...(s.beats ? { beats: s.beats } : {}), ...(s.zh ? { zh: s.zh } : {}) }); // zh：可选的整句中文译文（双语字幕） // beats：画面节拍落在第几个字幕块（可带小数）
  parts.push({ at: start, pcm });
  cursor = end + (s.gap ?? GAP);
}
const duration = +(cursor - GAP + TAIL).toFixed(3);

function splitChunks(text) {
  // 在 ，。？！； 处切分；过短的块与后一块合并
  const raw = text.match(/[^，。？！；：]+[，。？！；：”]*/g) || [text];
  const out = [];
  for (const r of raw) {
    if (out.length && (clean(out[out.length - 1]).length < 6 || clean(out[out.length - 1]).length + clean(r).length <= 13)) out[out.length - 1] += r;
    else out.push(r);
  }
  if (out.length > 1 && clean(out[out.length - 1]).length < 5) out.splice(out.length - 2, 2, out[out.length - 2] + out[out.length - 1]);
  return out;
}
function weight(c) {
  // 朗读时长近似：汉字 1，句内逗号 ≈ 1.2 个字的停顿
  const chars = c.replace(/[，。？！；：“”、\s,.?!;:'’"*-]/g, '').length * (lang === 'zh' ? 1 : 0.45);
  const pauses = (c.trim().slice(0, -1).match(/[，；：、,;:.]/g) || []).length;
  return chars + pauses * 1.2 + (/[，；：,;:.]$/.test(c.trim()) ? 1.0 : 0);
}
function parseHl(str) {
  let out = '', open = -1;
  const hl = [];
  for (const ch of str) {
    if (ch !== '*') { out += ch; continue; }
    const n = [...out].length;
    if (open < 0) open = n; else { hl.push([open, n]); open = -1; }
  }
  return { text: out, hl };
}
function clean(c) {
  // 字幕不显示块尾的逗号/句号，保留问号感叹号
  return c.trim().replace(/[，。；：、,.;:]+$/g, '');
}

// 混合成一条 WAV
const total = Math.ceil(duration * SR);
const out = new Int16Array(total);
for (const p of parts) out.set(p.pcm.subarray(0, Math.max(0, total - Math.floor(p.at * SR))), Math.floor(p.at * SR));
const header = Buffer.alloc(44);
header.write('RIFF', 0); header.writeUInt32LE(36 + out.length * 2, 4); header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
header.write('data', 36); header.writeUInt32LE(out.length * 2, 40);
fs.writeFileSync(path.join(build, 'narration.wav'), Buffer.concat([header, Buffer.from(out.buffer)]));

fs.writeFileSync(path.join(build, 'timeline.json'), JSON.stringify({ slug, lang, voice, rate: +rate, duration, sentences }, null, 2));

// SRT
const ts = (x) => {
  const ms = Math.round(x * 1000);
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
let n = 1, srt = '';
for (const s of sentences) for (const c of s.chunks) srt += `${n++}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n\n`;
fs.writeFileSync(path.join(build, 'subtitles.srt'), srt);

const chars = script.sentences.map((s) => s.text).join('').replace(/[，。？！；：“”、\s]/g, '').length;
console.log(`${slug}: ${sentences.length} 句 / ${chars} 字 / ${duration}s / voice=${voice} rate=${rate}`);
for (const s of sentences) console.log(`  ${s.id} ${s.start.toFixed(2)}–${s.end.toFixed(2)}  ${s.chunks.map((c) => c.text).join(' | ')}`);
