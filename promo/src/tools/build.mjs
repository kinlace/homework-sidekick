// 一键重建：node tools/build.mjs <slug> [--lang en]   （配音 → 时间轴 → 渲染 → 导出脚本文档）
// 加 --reuse 可跳过重新合成配音（只改了画面时用）。
// 脚本里 voice 为 "kokoro:<音色>" 时，先用本地神经语音 Kokoro 合成（需要 ../.venv-kokoro）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const [slug, ...rest] = process.argv.slice(2);
if (!slug) throw new Error('用法：node tools/build.mjs <slug> [--lang en] [--reuse]');
const run = (f, a) => execFileSync('node', [path.join(here, f), slug, ...a], { stdio: 'inherit' });
const li = rest.indexOf('--lang');
const langArgs = li >= 0 ? rest.slice(li, li + 2) : [];
const lang = langArgs[1] || 'zh';
const script = JSON.parse(fs.readFileSync(path.join(here, '..', 'videos', slug, lang === 'zh' ? 'script.json' : `script.${lang}.json`), 'utf8'));
const ttsArgs = [...rest];
if (String(script.voice).startsWith('kokoro:')) {
  if (!rest.includes('--reuse')) {
    execFileSync((process.env.KOKORO_PY || 'python3'), [path.join(here, 'tts_kokoro.py'), slug, ...langArgs], { stdio: ['ignore', 'inherit', 'ignore'] });
    ttsArgs.push('--reuse');
  }
}
run('tts.mjs', ttsArgs);
run('align.mjs', langArgs); // 字幕逐字对齐朗读
run('audio.mjs', langArgs); // 音效 + 背景音乐（场景没有提示点时自动跳过）
run('render.mjs', langArgs);

