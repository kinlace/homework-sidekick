// 声音设计：按场景给出的提示点（scene.js 的 cues(T)）合成音效，再加一条程序生成的背景音乐，与旁白混成 mix.wav。
// 所有声音都是本文件用正弦波和噪声算出来的，没有使用任何外部素材。
// 用法：node tools/audio.mjs <slug> [--lang en] [--no-music] [--no-sfx]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const lang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'zh';
const build = path.join(ROOT, 'videos', slug, lang === 'zh' ? 'build' : `build-${lang}`);
const SR = 44100;
const TAU = Math.PI * 2;

const mod = await import(pathToFileURL(path.join(ROOT, 'videos', slug, 'scene.js')).href);
const mixPath = path.join(build, 'mix.wav');
if (!mod.cues) { fs.rmSync(mixPath, { force: true }); console.log('该视频没有声音提示点，沿用纯旁白'); process.exit(0); }

const tl = JSON.parse(fs.readFileSync(path.join(build, 'timeline.json'), 'utf8'));
const { makeT } = await import(pathToFileURL(path.join(ROOT, 'lib', 'stage.js')).href);
const T = makeT(tl);
if (mod.init) mod.init(T, lang);

function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'data') { const d = b.subarray(p + 8, Math.min(b.length, p + 8 + size)); return new Int16Array(d.buffer, d.byteOffset, d.length >> 1); }
    p += 8 + size + (size % 2);
  }
  throw new Error('bad wav');
}
const voice = Float32Array.from(readWav(path.join(build, 'narration.wav')), (x) => x / 32768);
const N = voice.length;
const rms = (a, thr = 0) => { let s = 0, n = 0; for (const x of a) if (Math.abs(x) > thr) { s += x * x; n++; } return Math.sqrt(s / Math.max(1, n)); };
const voiceRms = rms(voice, 0.01);

let seed = 11;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const buf = (sec) => new Float32Array(Math.ceil(sec * SR));
// 一阶低通 / 高通
function lp(a, hz) { const k = 1 - Math.exp((-TAU * hz) / SR); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] = y; } return a; }
function hp(a, hz) { const c = a.slice(); lp(c, hz); for (let i = 0; i < a.length; i++) a[i] -= c[i]; return a; }
function sweep(sec, f0, f1, decay, shape = 1) {
  const a = buf(sec); let ph = 0;
  for (let i = 0; i < a.length; i++) { const k = i / a.length; ph += (TAU * (f0 + (f1 - f0) * Math.pow(k, shape))) / SR; a[i] = Math.sin(ph) * Math.exp(-i / SR / decay) * Math.min(1, i / (0.003 * SR)); }
  return a;
}
const add = (dst, src, at = 0, g = 1) => { const o = Math.floor(at * SR); for (let i = 0; i < src.length && o + i < dst.length; i++) if (o + i >= 0) dst[o + i] += src[i] * g; return dst; };

// ---------- 音效库 ----------
const SFX = {
  pop: () => sweep(0.09, 520, 980, 0.03),
  tick: () => sweep(0.03, 1900, 1700, 0.008),
  drip: () => add(add(buf(0.3), sweep(0.12, 1350, 520, 0.035, 0.6)), sweep(0.1, 620, 1500, 0.03), 0.07, 0.6),
  tok: () => { const a = add(buf(0.2), sweep(0.16, 210, 80, 0.045)); const n = buf(0.012); for (let i = 0; i < n.length; i++) n[i] = (rnd() * 2 - 1) * (1 - i / n.length); return add(a, hp(n, 1500), 0, 0.5); },
  whoosh: (d = 0.45) => { const a = buf(d); for (let i = 0; i < a.length; i++) a[i] = rnd() * 2 - 1; lp(a, 2600); hp(a, 300); for (let i = 0; i < a.length; i++) { const k = i / a.length; a[i] *= Math.pow(Math.sin(k * Math.PI), 2) * (0.6 + 0.4 * k); } return a; },
  rise: (d = 1.6) => { const a = buf(d); for (let i = 0; i < a.length; i++) a[i] = rnd() * 2 - 1; hp(a, 2200); lp(a, 7000); for (let i = 0; i < a.length; i++) a[i] *= Math.pow(Math.sin((i / a.length) * Math.PI), 1.5) * 0.6; return a; },
  shimmer: () => { const a = buf(0.9); [1046.5, 1318.5, 1568, 2093].forEach((f, j) => add(a, sweep(0.6, f, f, 0.16), j * 0.055, 0.5)); return a; },
  ding: () => add(add(buf(1.4), sweep(1.3, 880, 880, 0.35)), sweep(1.3, 1320, 1320, 0.25), 0, 0.5),
  cross: () => add(add(buf(0.3), sweep(0.1, 300, 180, 0.04)), sweep(0.12, 240, 130, 0.05), 0.1),
  slide: () => sweep(0.25, 300, 700, 0.12, 2),
  // 持续的警笛音，可带多普勒变调。提示点写法：{ s: 'siren', t, d, pass, mach, near, f, hilo, still, g }
  //   pass  从 t 起第几秒经过听者（默认 d/2）；mach 车速 / 声速（默认 0.1，约降 3.5 个半音；真实救护车约 0.05–0.08）
  //   near  最近距离 / 车速，单位秒，越小音高掉得越陡（默认 0.3）；f 警笛本身的频率（默认 620 Hz）
  //   hilo: true 为高低两音交替；still: true 为静止的警笛（不变调、音量不变），用来对比「警笛本身没变」
  // 听到的频率 = f / (1 + mach·u/√(u²+near²))，u = 距经过时刻的秒数。场景里画波纹时可用同一个式子保持声画一致。
  siren: (d = 3, c = {}) => {
    const { f = 620, mach = 0.1, near = 0.3, pass = d / 2, hilo = false, still = false } = c;
    const a = buf(d); let ph = 0;
    for (let i = 0; i < a.length; i++) {
      const t = i / SR, u = t - pass, r = Math.sqrt(u * u + near * near);
      const base = hilo && Math.floor(t / 0.5) % 2 ? f * 1.26 : f;
      ph += (TAU * (still ? base : base / (1 + (mach * u) / r))) / SR;
      const amp = (still ? 0.6 : Math.max(0.12, near / r)) * Math.min(1, t / 0.12, (d - t) / 0.2);
      a[i] = (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * amp;
    }
    return lp(a, 3200);
  },
};

const sfx = buf(N / SR);
const cues = args.includes('--no-sfx') ? [] : mod.cues(T);
for (const c of cues) {
  const fn = SFX[c.s];
  if (!fn) { console.warn('未知音效', c.s); continue; }
  add(sfx, fn(c.d, c), c.t, c.g ?? 1);
}

// ---------- 背景音乐：按预设生成，每条视频可以选不同风格（scene.js 里 export const music = '名字'）----------
// 和弦写法：[低音根音, [和弦音...]]（MIDI 音高）
const MUSIC = {
  // 咖啡馆：慢速电钢 + 随机木琴
  cafe: { bpm: 92, chords: [[36, [60, 64, 67, 74]], [33, [57, 60, 64, 67]], [29, [57, 60, 64, 65]], [31, [55, 59, 62, 64]]], pad: 0.16, padTau: 1.3, arp: 'random', arpGain: 0.11, arpTau: 0.11, bass: 'long', kick: 0, hat: 'off' },
  // 公路：小调、八分音符脉冲低音 + 轻鼓点，有行进感
  drive: { bpm: 108, chords: [[33, [57, 60, 64, 67]], [29, [53, 57, 60, 64]], [36, [55, 60, 64, 67]], [31, [55, 59, 62, 67]]], pad: 0.1, padTau: 0.9, arp: 'synco', arpGain: 0.1, arpTau: 0.09, bass: 'pulse', kick: 0.5, hat: '16' },
  // 旋转：明亮大调、上下行拨弦琶音 + 钟琴
  spin: { bpm: 118, chords: [[38, [62, 66, 69, 76]], [35, [59, 62, 66, 69]], [31, [59, 62, 67, 71]], [33, [57, 61, 64, 69]]], pad: 0.08, padTau: 1.0, arp: 'updown', arpGain: 0.13, arpTau: 0.14, bass: 'two', kick: 0, hat: 'clap', bell: 0.07 },
  // 安静：慢速铺底，几乎没有节奏
  calm: { bpm: 72, chords: [[41, [60, 65, 69, 72]], [38, [57, 62, 65, 69]], [34, [58, 62, 65, 70]], [36, [55, 60, 64, 67]]], pad: 0.2, padTau: 2.2, arp: 'sparse', arpGain: 0.09, arpTau: 0.3, bass: 'long', kick: 0, hat: 'none' },
  // 雨后：A 大调、慢速竖琴式上下行琶音 + 钟琴，清亮但不赶（05-rainbow-fable）
  // 极光：D 大调、很慢的长铺底 + 稀疏高音 + 钟琴，冷而空旷（06-aurora）
  aurora: { bpm: 64, chords: [[38, [62, 66, 69, 73]], [35, [62, 66, 69, 71]], [31, [62, 66, 67, 71]], [33, [61, 64, 69, 71]]], pad: 0.22, padTau: 2.8, arp: 'sparse', arpGain: 0.1, arpTau: 0.45, bass: 'long', kick: 0, hat: 'none', bell: 0.07 },
  prism: { bpm: 84, chords: [[33, [57, 61, 64, 68]], [30, [57, 61, 64, 66]], [38, [57, 61, 62, 66]], [28, [56, 59, 64, 66]]], pad: 0.15, padTau: 1.6, arp: 'updown', arpGain: 0.1, arpTau: 0.22, bass: 'long', kick: 0, hat: 'none', bell: 0.06 },
};
const music = buf(N / SR);
const preset = MUSIC[mod.music] || MUSIC.cafe;
if (!args.includes('--no-music')) {
  const M = preset, beat = 60 / M.bpm, bar = beat * 4;
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const note = (f, dur, tau, h2 = 0.3, h3 = 0) => { const a = buf(dur); for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = (Math.sin(TAU * f * t) + h2 * Math.sin(TAU * 2 * f * t) * Math.exp(-t * 4) + h3 * Math.sin(TAU * 3 * f * t) * Math.exp(-t * 14)) * Math.exp(-t / tau) * Math.min(1, t / 0.012); } return a; };
  const noise = (dur, tau, hpHz) => { const n = buf(dur); for (let i = 0; i < n.length; i++) n[i] = (rnd() * 2 - 1) * Math.exp(-i / (tau * SR)); return hp(n, hpHz); };
  for (let b = 0; b * bar < N / SR; b++) {
    const [root, tones] = M.chords[b % M.chords.length];
    const t0 = b * bar;
    tones.forEach((m, j) => add(music, note(hz(m), bar * 1.1, M.padTau), t0 + j * 0.012, M.pad));
    if (M.bass === 'long') { add(music, note(hz(root), beat * 1.6, 0.5, 0.15), t0, 0.34); add(music, note(hz(root), beat, 0.35, 0.15), t0 + beat * 2.5, 0.24); }
    if (M.bass === 'pulse') for (let e = 0; e < 8; e++) add(music, note(hz(root + (e === 6 ? 7 : 0)), beat * 0.45, 0.12, 0.25), t0 + e * beat * 0.5, e % 2 ? 0.2 : 0.3);
    if (M.bass === 'two') { add(music, note(hz(root), beat * 1.2, 0.4, 0.15), t0, 0.32); add(music, note(hz(root + 7), beat * 1.2, 0.4, 0.15), t0 + beat * 2, 0.26); }
    for (let e = 0; e < 8; e++) {
      let m = null, g = M.arpGain;
      if (M.arp === 'random') { if (rnd() >= 0.38) m = tones[Math.floor(rnd() * tones.length)] + (rnd() < 0.6 ? 12 : 24); g += rnd() * 0.05; }
      if (M.arp === 'updown') { const seq = [0, 1, 2, 3, 2, 1, 2, 3]; m = tones[seq[e]] + 12 + (e === 7 && b % 2 ? 12 : 0); g *= e % 2 ? 0.8 : 1; }
      if (M.arp === 'synco') { if ([0, 3, 5, 6].includes(e)) m = tones[(e + b) % tones.length] + 12; }
      if (M.arp === 'sparse') { if (e === 2 || (e === 6 && b % 2)) m = tones[(b + e) % tones.length] + 24; }
      if (m !== null) add(music, note(hz(m), 0.6, M.arpTau, 0.1, 0.35), t0 + e * beat * 0.5, g);
    }
    if (M.bell && b % 2 === 1) add(music, note(hz(tones[3] + 24), 1.2, 0.4, 0.05, 0.1), t0 + beat * 3, M.bell);
    if (M.kick) for (const e of [0, 2]) add(music, sweep(0.16, 110, 45, 0.06), t0 + e * beat, M.kick);
    if (M.hat === 'off') for (let e = 1; e < 8; e += 2) add(music, noise(0.04, 0.008, 5000), t0 + e * beat * 0.5, 0.05);
    if (M.hat === '16') for (let e = 0; e < 16; e++) add(music, noise(0.03, 0.005, 6000), t0 + e * beat * 0.25, e % 4 === 2 ? 0.06 : 0.025);
    if (M.hat === 'clap') for (const e of [1, 3]) add(music, noise(0.08, 0.018, 1800), t0 + e * beat, 0.07);
  }
  lp(music, 5200);
  for (let i = 0; i < N; i++) { const t = i / SR; music[i] *= Math.min(1, t / 0.8) * Math.min(1, (N / SR - t) / 1.6); }
}

// ---------- 混音：音乐、音效的响度都相对旁白来定 ----------
const scaleTo = (a, target) => { const r = rms(a, 1e-4); if (r > 0) { const g = target / r; for (let i = 0; i < a.length; i++) a[i] *= g; } };
scaleTo(music, voiceRms * 0.1); // 约比旁白低 20 dB
let peak = 0; for (const x of sfx) peak = Math.max(peak, Math.abs(x));
if (peak > 0) { const g = (voiceRms * 1.5) / peak; for (let i = 0; i < N; i++) sfx[i] *= g; }
const out = new Int16Array(N);
let clip = 0;
for (let i = 0; i < N; i++) { let v = voice[i] + music[i] + sfx[i]; if (Math.abs(v) > 0.98) { clip++; v = Math.sign(v) * 0.98; } out[i] = Math.round(v * 32767); }
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + N * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(N * 2, 40);
fs.writeFileSync(mixPath, Buffer.concat([h, Buffer.from(out.buffer)]));
const db = (x) => (20 * Math.log10(x)).toFixed(1);
console.log(`混音：${cues.length} 个音效；旁白 ${db(voiceRms)} dB，音乐 ${db(rms(music, 1e-4) || 1e-9)} dB，音效峰值 ${db(peak ? voiceRms * 1.5 : 1e-9)} dB，削波 ${clip} 个采样`);
