// 公共舞台：画布尺寸、配色、缓动、文字排版、字幕与片头片尾。
// 所有视频共用，保证系列观感一致。全部基于 Canvas 2D，按时间 t（秒）确定性绘制。

export const W = 1080;
export const H = 1920;
export const FPS = 30;

// 竖屏安全区：顶部 ~200px、底部 ~360px、右侧 ~130px 常被平台 UI 遮挡。
export const SAFE = { top: 200, bottom: 1560, left: 60, right: 1020 };
// 主动画区域
export const STAGE = { x: 60, y: 450, w: 960, h: 860, cx: 540, cy: 880 };

export const C = {
  bg: '#F4EEE2',
  paper: '#FFFDF8',
  ink: '#1F2430',
  soft: '#6B7280',
  line: '#D9D0BE',
  orange: '#F26B38',
  red: '#E5484D',
  teal: '#1B9E9A',
  blue: '#3B6FE0',
  yellow: '#FFC53D',
  green: '#3FA34D',
  brown: '#6B4226',
};

// 多语言：系列名随语言切换；各视频的画面文字在各自 scene.js 的 STR 表里
export const SERIES = { zh: '一分钟小问号', en: 'Snip Asks Why', fi: 'Minuutin miksi' };

export const FONT = '"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const prog = (t, a, b) => clamp((t - a) / (b - a));
export const ease = {
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  out: (k) => 1 - Math.pow(1 - k, 3),
  in: (k) => k * k * k,
  back: (k) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
  },
};
// 在 [a,b] 内可见，带淡入淡出
export const fade = (t, a, b, d = 0.35) => clamp(Math.min((t - a) / d, (b - t) / d));
// 从 a 时刻开始弹出（0→1）
export const pop = (t, a, d = 0.45) => ease.back(prog(t, a, a + d));
export const appear = (t, a, d = 0.4) => ease.out(prog(t, a, a + d));

// 可复现的伪随机
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function setFont(ctx, size, weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
}

const NO_LINE_START = '，。！？、；：）》”’…—';
const NO_LINE_END = '（《“‘';

// 中文按字换行，避免标点出现在行首
export function wrap(ctx, str, maxWidth) {
  const lines = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    // 英文单词/数字作为整体
    const tokens = para.match(/[A-Za-zÀ-ÿ0-9.,:;!?%·'’()+→\-]+|\s+|[\s\S]/g) || [];
    for (const tk of tokens) {
      if (ctx.measureText(line + tk).width > maxWidth && line) {
        if (NO_LINE_START.includes(tk)) {
          line += tk; // 标点挤在行尾
          continue;
        }
        let carry = '';
        while (line && NO_LINE_END.includes(line[line.length - 1])) {
          carry = line[line.length - 1] + carry;
          line = line.slice(0, -1);
        }
        lines.push(line.trim());
        line = carry + tk.trimStart();
      } else line += tk;
    }
    lines.push(line.trim());
  }
  return lines;
}

// 通用文字。返回占用高度。
export function text(ctx, str, x, y, o = {}) {
  const {
    size = 48, weight = 600, color = C.ink, align = 'center', maxWidth = 900,
    lineHeight = 1.3, alpha = 1, baseline = 'middle', stroke = null, strokeWidth = 10,
  } = o;
  ctx.save();
  ctx.globalAlpha *= alpha;
  setFont(ctx, size, weight);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  const lines = wrap(ctx, str, maxWidth);
  const lh = size * lineHeight;
  const y0 = baseline === 'middle' ? y - ((lines.length - 1) * lh) / 2 : y;
  lines.forEach((ln, i) => {
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = stroke;
      ctx.strokeText(ln, x, y0 + i * lh);
    }
    ctx.fillStyle = color;
    ctx.fillText(ln, x, y0 + i * lh);
  });
  ctx.restore();
  return lines.length * lh;
}

export function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// 标签胶囊：带底色的小标注
export function label(ctx, str, x, y, o = {}) {
  const { size = 40, bg = C.ink, color = '#fff', alpha = 1, padX = 26, padY = 14, weight = 600, scale = 1 } = o;
  if (alpha <= 0 || scale <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  setFont(ctx, size, weight);
  const w = ctx.measureText(str).width + padX * 2;
  const h = size + padY * 2;
  rrect(ctx, -w / 2, -h / 2, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, 0, 2);
  ctx.restore();
}

export function arrow(ctx, x1, y1, x2, y2, o = {}) {
  const { color = C.ink, width = 8, head = 26, alpha = 1, k = 1, dash = null } = o;
  if (alpha <= 0 || k <= 0) return;
  const ex = lerp(x1, x2, k), ey = lerp(y1, y2, k);
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(ex - Math.cos(a) * head * 0.6, ey - Math.sin(a) * head * 0.6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(a - 0.45) * head, ey - Math.sin(a - 0.45) * head);
  ctx.lineTo(ex - Math.cos(a + 0.45) * head, ey - Math.sin(a + 0.45) * head);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// 圆弧箭头（角度制为弧度，顺时针为正）
export function arcArrow(ctx, cx, cy, r, a0, a1, o = {}) {
  const { color = C.ink, width = 8, head = 26, alpha = 1, k = 1, dash = null } = o;
  if (alpha <= 0 || k <= 0.01) return;
  const end = lerp(a0, a1, k);
  const dir = Math.sign(a1 - a0) || 1;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  const headAng = (head * 0.7) / r;
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, end - dir * headAng, dir < 0);
  ctx.stroke();
  ctx.setLineDash([]);
  const ex = cx + Math.cos(end) * r, ey = cy + Math.sin(end) * r;
  const tang = end + (dir * Math.PI) / 2 - dir * headAng * 0.5;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(tang - 0.45) * head, ey - Math.sin(tang - 0.45) * head);
  ctx.lineTo(ex - Math.cos(tang + 0.45) * head, ey - Math.sin(tang + 0.45) * head);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function check(ctx, x, y, s, color = C.green, k = 1) {
  if (k <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.5, y);
  const k1 = clamp(k * 2), k2 = clamp(k * 2 - 1);
  ctx.lineTo(x - s * 0.5 + s * 0.35 * k1, y + s * 0.35 * k1);
  if (k2 > 0) ctx.lineTo(x - s * 0.15 + s * 0.65 * k2, y + s * 0.35 - s * 0.8 * k2);
  ctx.stroke();
  ctx.restore();
}

export function cross(ctx, x, y, s, color = C.red, k = 1) {
  if (k <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.2;
  ctx.lineCap = 'round';
  const k1 = clamp(k * 2), k2 = clamp(k * 2 - 1);
  ctx.beginPath();
  ctx.moveTo(x - s / 2, y - s / 2);
  ctx.lineTo(x - s / 2 + s * k1, y - s / 2 + s * k1);
  if (k2 > 0) {
    ctx.moveTo(x + s / 2, y - s / 2);
    ctx.lineTo(x + s / 2 - s * k2, y - s / 2 + s * k2);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- 系列通用元素 ----------

export function background(ctx) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  // 细点阵纹理
  ctx.fillStyle = 'rgba(31,36,48,0.045)';
  for (let y = 30; y < H; y += 60) for (let x = 30; x < W; x += 60) ctx.fillRect(x - 2, y - 2, 4, 4);
}

// 顶部：系列角标 + 本期问题
export function header(ctx, t, meta) {
  const a = appear(t, 0.05, 0.5);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(0, (1 - a) * -30);
  // 角标
  const bx = 96, by = 236;
  ctx.fillStyle = C.orange;
  ctx.beginPath();
  ctx.arc(bx, by, 34, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, '?', bx, by + 2, { size: 46, weight: 800, color: '#fff' });
  text(ctx, meta.series || SERIES.zh, bx + 52, by + 2, { size: 34, weight: 600, color: C.soft, align: 'left' });
  // 问题
  text(ctx, meta.title, 60, 290, {
    size: meta.titleSize || 68, weight: 800, align: 'left', baseline: 'top', maxWidth: 940, lineHeight: 1.22,
  });
  ctx.restore();
}

// 字幕：白底圆角卡片，位于安全区下部
export function subtitle(ctx, t, timeline) {
  let cur = null;
  for (const s of timeline.sentences) for (const c of s.chunks) if (t >= c.start && t < c.end) cur = c;
  if (!cur) return;
  const a = clamp(Math.min((t - cur.start) / 0.08, (cur.end - t) / 0.06) + 0.35);
  ctx.save();
  ctx.globalAlpha = a;
  // 拉丁字母的字幕更宽：字号略小，尽量保持一行
  const latin = /[A-Za-z]/.test(cur.text);
  setFont(ctx, latin ? 45 : 54, 700);
  const lines = wrap(ctx, cur.text, latin ? 880 : 840);
  const lh = latin ? 62 : 74;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 72;
  const h = lines.length * lh + 36;
  const cy = 1446;
  ctx.shadowColor = 'rgba(31,36,48,0.14)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  rrect(ctx, 540 - w / 2, cy - h / 2, w, h, 28);
  ctx.fillStyle = C.ink;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => ctx.fillText(ln, 540, cy - ((lines.length - 1) * lh) / 2 + i * lh + 2));
  ctx.restore();
}

// 底部进度条（位于字幕下方、安全区内）
export function progress(ctx, t, duration) {
  const x = 130, y = 1540, w = 820;
  ctx.fillStyle = C.line;
  rrect(ctx, x, y, w, 8, 4);
  ctx.fill();
  ctx.fillStyle = C.orange;
  rrect(ctx, x, y, Math.max(8, w * clamp(t / duration)), 8, 4);
  ctx.fill();
}

// 小字注释（来源、示意说明）
export function footnote(ctx, str, alpha = 1) {
  text(ctx, str, 540, 1338, { size: 27, weight: 500, color: C.soft, alpha, maxWidth: 900 });
}

// 时间轴辅助：按句子 id 取时间
export function makeT(timeline) {
  const s = {};
  for (const x of timeline.sentences) s[x.id] = x;
  return {
    s,
    duration: timeline.duration,
    // 句子 id 内的进度 0..1
    p: (id, t) => prog(t, s[id].start, s[id].end),
    // 场景透明度：从句子 a 开始到句子 b 结束（含），自带淡入淡出
    scene: (t, a, b = a, d = 0.3) => {
      const st = s[a].start - d * 0.5;
      const idx = timeline.sentences.findIndex((x) => x.id === b);
      const next = timeline.sentences[idx + 1];
      const en = next ? next.start - d * 0.5 : timeline.duration + 1;
      return clamp(Math.min((t - st) / d, (en - t) / d));
    },
  };
}

// 封面
export function cover(ctx, meta, drawArt) {
  background(ctx);
  ctx.save();
  drawArt(ctx);
  ctx.restore();
  // 标题大字
  const lines = meta.coverTitle || [meta.title];
  let y = 330;
  ctx.fillStyle = C.orange;
  ctx.beginPath();
  ctx.arc(110, 230, 44, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, '?', 110, 233, { size: 60, weight: 800, color: '#fff' });
  text(ctx, meta.series || SERIES.zh, 176, 233, { size: 42, weight: 600, color: C.soft, align: 'left' });
  for (const ln of lines) {
    text(ctx, ln.text || ln, 70, y, {
      size: meta.coverSize || 124, weight: 900, align: 'left', baseline: 'top', color: ln.color || C.ink, maxWidth: 1100,
      stroke: C.bg, strokeWidth: 18,
    });
    y += 156;
  }
}
