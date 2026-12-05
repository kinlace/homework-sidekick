// 第二版画面系统：全屏场景 + 镜头 + 贴纸式标注 + 逐字高亮的大字幕。
// 场景文件导出 `style = 'v2'` 即启用；旧版视频仍走 stage.js，互不影响。
import { W, H, C, FONT, SERIES, clamp, lerp, prog, ease, setFont, wrap, rrect } from './stage.js';

export const P = {
  cream: '#F7F0E3', ink: '#1A1D27', espresso: '#2E1A0E', coffee: '#6B4226', latte: '#C9A27A',
  orange: '#FF6B35', yellow: '#FFD23F', teal: '#17A398', blue: '#3E8BFF', sky: '#CFEAFF', red: '#F0483E',
  wood: '#E3C196', woodHi: '#F0D5AE', woodLo: '#C79E6C', woodSeam: '#A9804F',
};

// 带过冲的弹簧：0→1
export const spring = (k, damp = 5.5, freq = 11) => (k <= 0 ? 0 : k >= 1.6 ? 1 : 1 - Math.exp(-damp * k) * Math.cos(freq * k));
export const springAt = (t, t0, dur = 0.55) => spring((t - t0) / dur);
export const outAt = (t, t0, dur = 0.4) => ease.out(prog(t, t0, t0 + dur));
export const ioAt = (t, t0, dur = 0.6) => ease.inOut(prog(t, t0, t0 + dur));
// 在 [a,b] 可见（快进快出）
export const vis = (t, a, b, din = 0.18, dout = 0.22) => clamp(Math.min((t - a) / din, (b - t) / dout));

// 镜头：把世界坐标 (x,y) 放到画面中心 (540,960)，缩放 s，旋转 r
export function camera(ctx, { x = 540, y = 960, s = 1, r = 0, sx = 0, sy = 0 }, fn) {
  ctx.save();
  ctx.translate(540 + sx, 960 + sy);
  if (r) ctx.rotate(r);
  ctx.scale(s, s);
  ctx.translate(-x, -y);
  fn();
  ctx.restore();
}
// 冲击抖动：t0 起衰减
export const shake = (t, t0, amp = 14, dur = 0.35) => {
  const k = (t - t0) / dur;
  if (k < 0 || k > 1) return { sx: 0, sy: 0 };
  const a = amp * (1 - k) * (1 - k);
  return { sx: Math.sin(t * 91) * a, sy: Math.cos(t * 77) * a };
};

// 柔和投影
export function shadow(ctx, blur = 30, oy = 12, alpha = 0.22, color = '20,12,6') {
  ctx.shadowColor = `rgba(${color},${alpha})`;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = oy;
  ctx.shadowOffsetX = 0;
}
export const noShadow = (ctx) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };

// 颗粒质感 + 暗角，盖在场景最上层（静态，不影响压缩）
let grainCanvas = null;
export function finish(ctx, strength = 1, w = W, h = H) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = 270; grainCanvas.height = 480;
    const g = grainCanvas.getContext('2d');
    const img = g.createImageData(270, 480);
    let s = 12345;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const v = (s >>> 24);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 22;
    }
    g.putImageData(img, 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = 0.5 * strength;
  ctx.globalCompositeOperation = 'overlay';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(grainCanvas, 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const v = ctx.createRadialGradient(w / 2, h * 0.47, Math.max(w, h) * 0.27, w / 2, h / 2, Math.max(w, h) * 0.65);
  v.addColorStop(0, 'rgba(30,15,5,0)');
  v.addColorStop(1, `rgba(30,15,5,${0.28 * strength})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// 贴纸式标注：白描边 + 投影 + 轻微倾斜
export function sticker(ctx, str, x, y, o = {}) {
  const { size = 46, bg = P.ink, color = '#fff', k = 1, rot = 0, padX = 30, padY = 16, weight = 800, border = '#fff', bw = 7, alpha = 1, tail = null } = o;
  if (k <= 0.01 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha) * clamp(k * 3);
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  setFont(ctx, size, weight);
  const lines = String(str).split('\n');
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
  const lh = size * 1.22;
  const h = lines.length * lh + padY * 2 - size * 0.22;
  shadow(ctx, 22, 9, 0.28);
  rrect(ctx, -w / 2, -h / 2, w, h, Math.min(h / 2, 34));
  ctx.fillStyle = border;
  ctx.fill();
  noShadow(ctx);
  rrect(ctx, -w / 2 + bw, -h / 2 + bw, w - bw * 2, h - bw * 2, Math.min(h / 2, 34) - bw);
  ctx.fillStyle = bg;
  ctx.fill();
  if (tail) { // 指向某处的小尖角
    ctx.beginPath();
    ctx.moveTo(tail * 26 - 16, h / 2 - bw - 1); ctx.lineTo(tail * 40, h / 2 + 20); ctx.lineTo(tail * 26 + 16, h / 2 - bw - 1);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + 2));
  ctx.restore();
}

// 描边大字（标题、数字）
export function bigText(ctx, str, x, y, o = {}) {
  const { size = 110, color = '#fff', stroke = P.ink, sw = 22, weight = 900, k = 1, rot = 0, align = 'center', alpha = 1 } = o;
  if (k <= 0.01 || alpha <= 0) return 0;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha) * clamp(k * 3);
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  setFont(ctx, size, weight);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  shadow(ctx, 18, 10, 0.3);
  ctx.lineWidth = sw;
  ctx.strokeStyle = stroke;
  ctx.strokeText(str, 0, 0);
  noShadow(ctx);
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

// 手绘感的弯箭头：从 (x1,y1) 到 (x2,y2)，bend 为弯曲量
export function curveArrow(ctx, x1, y1, x2, y2, o = {}) {
  const { bend = 0.25, color = P.orange, width = 12, head = 34, k = 1, alpha = 1, outline = '#fff', ow = 8 } = o;
  if (k <= 0.01 || alpha <= 0) return;
  const mx = (x1 + x2) / 2 - (y2 - y1) * bend, my = (y1 + y2) / 2 + (x2 - x1) * bend;
  const pt = (u) => [(1 - u) * (1 - u) * x1 + 2 * (1 - u) * u * mx + u * u * x2, (1 - u) * (1 - u) * y1 + 2 * (1 - u) * u * my + u * u * y2];
  const kk = clamp(k);
  const [ex, ey] = pt(kk), [px, py] = pt(Math.max(0, kk - 0.06));
  const a = Math.atan2(ey - py, ex - px);
  const path = (w) => {
    ctx.lineWidth = w;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const [x, y] = pt((kk * 0.96 * i) / 24); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(a) * head * 0.35, ey + Math.sin(a) * head * 0.35);
    ctx.lineTo(ex - Math.cos(a - 0.5) * head, ey - Math.sin(a - 0.5) * head);
    ctx.lineTo(ex - Math.cos(a + 0.5) * head, ey - Math.sin(a + 0.5) * head);
    ctx.closePath();
    ctx.fill();
    if (w > width) ctx.stroke();
  };
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (outline) { ctx.strokeStyle = outline; ctx.fillStyle = outline; path(width + ow); }
  ctx.strokeStyle = color; ctx.fillStyle = color; path(width);
  ctx.restore();
}

// ---------- 系列通用层（由 player 画在场景之上）----------

// 左上角的系列角标
export function badge(ctx, t, meta) {
  const k = springAt(t, 0.1, 0.6);
  ctx.save();
  ctx.translate(72, 232);
  ctx.scale(k, k);
  setFont(ctx, 32, 800);
  const name = meta.series || SERIES.zh;
  const w = ctx.measureText(name).width + 96;
  shadow(ctx, 16, 6, 0.2);
  rrect(ctx, 0, -30, w, 60, 30);
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.fill();
  noShadow(ctx);
  ctx.beginPath();
  ctx.arc(30, 0, 22, 0, Math.PI * 2);
  ctx.fillStyle = P.orange;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFont(ctx, 30, 900);
  ctx.fillText('?', 30, 2);
  setFont(ctx, 32, 800);
  ctx.fillStyle = P.ink;
  ctx.textAlign = 'left';
  ctx.fillText(name, 64, 2);
  ctx.restore();
}

// 中文译文行（双语字幕用）：整句显示，从句子开始到最后一块结束，不逐字点亮
function zhLine(ctx, t, s) {
  const a = s.chunks[0].start, b = s.chunks[s.chunks.length - 1].end;
  const k = clamp((t - a) / 0.2) * clamp((b - t) / 0.12);
  // *星号* 标出要高亮的词（和英文高亮词对应），显示成黄色
  const raw = [...String(s.zh)], hl = [];
  let plain = '', on = false;
  for (const ch of raw) { if (ch === '*') { on = !on; continue; } hl.push(on); plain += ch; }
  const pc = [...plain];
  ctx.save();
  ctx.globalAlpha = k;
  setFont(ctx, 46, 800);
  const lines = wrap(ctx, plain, 940);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  let idx = 0;
  lines.forEach((ln, i) => {
    const y = 1500 + (i - (lines.length - 1)) * 58;
    const lc = [...ln];
    while (idx < pc.length && pc[idx] !== lc[0]) idx++;
    const x0 = 540 - ctx.measureText(ln).width / 2;
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(20,22,40,0.92)';
    ctx.strokeText(ln, x0, y);
    let pre = '';
    lc.forEach((ch, j) => {
      ctx.fillStyle = hl[idx + j] ? P.yellow : '#FFFFFF';
      ctx.fillText(ch, x0 + ctx.measureText(pre).width, y);
      pre += ch;
    });
    idx += lc.length;
  });
  ctx.restore();
  return lines.length;
}

// 大字幕：白字深描边，跟着朗读逐字点亮，关键词用黄色
export function captions(ctx, t, timeline) {
  let cur = null, curS = null;
  for (const s of timeline.sentences) for (const c of s.chunks) if (t >= c.start && t < c.end) { cur = c; curS = s; }
  if (!cur) return;
  const zhN = curS.zh ? zhLine(ctx, t, curS) : 0; // 双语字幕：整句中文显示在英文下方，返回行数
  const chars = [...cur.text];
  const latin = /[A-Za-zÀ-ÿ]/.test(cur.text) && !/[\u4e00-\u9fff]/.test(cur.text); // 中英混排仍按中文字号
  const size = latin ? 58 : 74;
  const lh = size * 1.28;
  const inK = spring((t - cur.start) / 0.32, 6, 9);
  const outA = clamp((cur.end - t) / 0.05 + 0.4);
  ctx.save();
  setFont(ctx, size, 900);
  let lines = wrap(ctx, cur.text, 900);
  if (lines.length > 1) { // 多行时把各行宽度拉匀，避免最后一行只剩一个词
    const total = ctx.measureText(cur.text).width;
    for (let w = (total / lines.length) * 1.04; w <= 900; w += 20) { const l2 = wrap(ctx, cur.text, w); if (l2.length <= lines.length) { lines = l2; break; } }
  }
  ctx.translate(540, zhN ? 1457 - (zhN - 1) * 58 - lines.length * lh * 0.5 : 1408);
  ctx.scale(0.86 + 0.14 * inK, 0.86 + 0.14 * inK);
  ctx.globalAlpha = clamp(inK * 3) * outA;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const isHl = (i) => (cur.hl || []).some(([a, b]) => i >= a && i < b);
  const ct = cur.ct || chars.map((_, i) => lerp(cur.start, cur.end, i / chars.length));
  // 每行：先画整行描边，再逐字填色
  let idx = 0;
  const rows = lines.map((ln) => {
    // wrap 会吃掉行首尾空格：在原文里定位这一行
    const lc = [...ln];
    while (idx < chars.length && chars[idx] !== lc[0]) idx++;
    const row = { ln, lc, i0: idx };
    idx += lc.length;
    return row;
  });
  rows.forEach((row, r) => {
    const y = (r - (rows.length - 1) / 2) * lh;
    const w = ctx.measureText(row.ln).width;
    const x0 = -w / 2;
    ctx.textAlign = 'left';
    shadow(ctx, 14, 8, 0.35);
    ctx.lineWidth = size * 0.3;
    ctx.strokeStyle = P.ink;
    ctx.strokeText(row.ln, x0, y);
    noShadow(ctx);
    let pre = '';
    row.lc.forEach((ch, j) => {
      const gi = row.i0 + j;
      const x = x0 + ctx.measureText(pre).width;
      pre += ch;
      if (ch === ' ') return;
      const said = clamp((t - ct[gi]) / 0.1);
      const hl = isHl(gi);
      const bump = hl ? Math.sin(clamp((t - ct[gi]) / 0.28) * Math.PI) * 0.16 : 0;
      ctx.fillStyle = hl ? (said > 0 ? P.yellow : '#D9C9A0') : said > 0 ? '#FFFFFF' : '#C8C2B8';
      if (said > 0 && said < 1 && !hl) ctx.fillStyle = `rgb(${Math.round(lerp(200, 255, said))},${Math.round(lerp(194, 255, said))},${Math.round(lerp(184, 255, said))})`;
      if (bump > 0.005) {
        const cw = ctx.measureText(ch).width;
        ctx.save();
        ctx.translate(x + cw / 2, y);
        ctx.scale(1 + bump, 1 + bump);
        ctx.lineWidth = size * 0.3; ctx.strokeStyle = P.ink;
        ctx.strokeText(ch, -cw / 2, 0);
        ctx.fillText(ch, -cw / 2, 0);
        ctx.restore();
      } else ctx.fillText(ch, x, y);
    });
  });
  ctx.restore();
}

// 底部细进度条
export function progress(ctx, t, duration) {
  const x = 60, y = 1548, w = 960;
  ctx.save();
  rrect(ctx, x, y, w, 8, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fill();
  rrect(ctx, x, y, Math.max(8, w * clamp(t / duration)), 8, 4);
  ctx.fillStyle = P.orange;
  ctx.fill();
  ctx.restore();
}

// 小字注释
export function note(ctx, str, x, y, o = {}) {
  const { size = 26, color = 'rgba(255,255,255,0.8)', alpha = 1, align = 'center' } = o;
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  setFont(ctx, size, 600);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export { W, H, C, FONT, clamp, lerp, prog, ease, setFont, wrap, rrect };
