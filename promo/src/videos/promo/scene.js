// 「辅导锦囊」推广短片。画面是时间的纯函数，时间全部取自配音时间轴。
// 演示内容只来自 demo/demo-content.md（虚构作业）；聊天界面是通用样式，不是任何真实产品的界面。
import { rng } from '../../lib/stage.js';
import {
  P, clamp, lerp, prog, ease, rrect, setFont, spring, springAt, outAt, ioAt, vis, shadow, noShadow, finish, sticker, bigText, note,
} from '../../lib/stage2.js';

export const style = 'v2';
export const music = 'calm';
export const meta = { title: '辅导锦囊' };

const K = { night: '#0F1B33', night2: '#1C2D52', cream: '#FBF6EA', ink: '#1A1D27', yellow: '#FFD23F', orange: '#FF6B35', teal: '#17A398', blue: '#2457D6', red: '#E5392E', chat: '#EEF1F7', panel: '#0E1830' };
const AS = 1.2; // 组件素材（680 CSS 像素宽）在画面里的放大倍数
const PH = { x: 40, y: 280, w: 1000, h: 1500, r: 78, sx: 58, sy: 298, sw: 964, sh: 1464, head: 98, bottom: 1296 }; // 手机；内容区 y 396–1296
const CT = PH.sy + PH.head; // 内容区顶
const CH = PH.bottom - CT; // 内容区高 900

// ---------- 素材 ----------
const A = {};
let META = null;
export async function init(T, lang, o = {}) {
  TT = T;
  M = marks(T);
  if (typeof Image === 'undefined') return; // node（混音工具）里不需要图片
  const base = o.base || './';
  META = await (await fetch(base + 'assets/assets.json')).json();
  const load = (id) => new Promise((res, rej) => { const im = new Image(); im.onload = () => { A[id] = { img: im, ...(META[id] || {}) }; res(); }; im.onerror = rej; im.src = `${base}assets/${id}.png`; });
  await Promise.all(['homework', 'user', 'intro', 'table', 'tonight', 'review', 'notif', 'sheet'].map(load));
}
// 把组件画在 (x,y)（组件左上角，不含阴影边），可只露出上面 clipH（CSS 像素）
function asset(ctx, id, x, y, s = AS, o = {}) {
  const a = A[id];
  const { alpha = 1, clipH = null, k = 1 } = o;
  if (alpha <= 0 || k <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  if (k !== 1) { const cx = x + (a.w * s) / 2, cy = y + (a.h * s) / 2; ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy); }
  if (clipH != null) { ctx.beginPath(); ctx.rect(x - a.pad * s, y - a.pad * s, (a.w + a.pad * 2) * s, (clipH + a.pad) * s); ctx.clip(); }
  ctx.drawImage(a.img, x - a.pad * s, y - a.pad * s, (a.w + a.pad * 2) * s, (a.h + a.pad * 2) * s);
  ctx.restore();
}

// ---------- 时间 ----------
let TT = null, M = null;
const B = (id, i) => { const c = TT.s[id].chunks; return c[Math.min(c.length - 1, i)].start; };
function marks(T) {
  const s = T.s;
  const m = {};
  m.phoneIn = s.s2.start - 0.12;
  m.flash = B('s2', 0) + 0.62;
  m.chat = B('s2', 1) - 0.05;
  m.userIn = m.chat + 0.3;
  m.scroll3 = s.s3.start - 0.15;
  m.intro = B('s3', 0) + 0.3;
  m.tbl = B('s3', 1) - 0.1;
  m.z4 = s.s4.start - 0.1;
  m.x1 = B('s4', 1) + 0.05; m.x2 = B('s4', 2) + 0.05; m.x3 = B('s4', 3) + 0.05;
  m.card = s.s5.start - 0.2;
  m.l1 = B('s5', 1) - 0.05; m.l2 = B('s5', 2) - 0.05; m.l3a = B('s5', 3); m.l3 = B('s5', 4) - 0.05;
  m.keys = s.s5.end - 0.25;
  m.out5 = s.s6.start - 0.22;
  m.sheet = s.s6.start;
  m.cal = B('s6', 1) - 0.15;
  m.notif = B('s6', 2) - 0.1;
  m.s7 = s.s7.start - 0.2;
  m.paper = B('s7', 1) - 0.1; m.noScreen = B('s7', 2) - 0.05;
  m.end = s.s8.start - 0.25;
  m.e1 = B('s8', 1) - 0.05; m.e2 = B('s8', 2) - 0.05; m.e3 = s.s8.end - 0.9;
  return m;
}
// 分段展开：steps = [[时间, 高度], …]
const reveal = (t, steps, d = 0.32) => { let h = 0; for (const [t0, hh] of steps) h = lerp(h, hh, ease.out(prog(t, t0, t0 + d))); return h; };

// ---------- 背景 ----------
const flakes = (() => { const r = rng(7); return Array.from({ length: 70 }, () => ({ x: r() * 1080, y: r() * 1920, s: 2 + r() * 5, v: 40 + r() * 70, ph: r() * 6.28 })); })();
function night(ctx, t, glow = 0) {
  const g = ctx.createLinearGradient(0, 0, 0, 1920);
  g.addColorStop(0, '#0B1429'); g.addColorStop(0.55, K.night2); g.addColorStop(1, '#131F3C');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  if (glow > 0) { // 台灯的暖光
    const l = ctx.createRadialGradient(540, 860, 60, 540, 860, 760);
    l.addColorStop(0, `rgba(255,214,140,${0.5 * glow})`); l.addColorStop(0.5, `rgba(255,190,110,${0.16 * glow})`); l.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = l; ctx.fillRect(0, 0, 1080, 1920);
  }
  ctx.fillStyle = '#fff';
  for (const f of flakes) { // 窗外的雪，一直在落
    const y = (f.y + t * f.v) % 1960 - 20, x = f.x + Math.sin(t * 0.8 + f.ph) * 18;
    ctx.globalAlpha = 0.16 + 0.05 * f.s;
    ctx.beginPath(); ctx.arc(x, y, f.s, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function creamBg(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, 1920);
  g.addColorStop(0, '#FFF9EC'); g.addColorStop(1, '#F3E8D2');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  ctx.fillStyle = 'rgba(36,87,214,0.06)'; // 淡淡的方格纸
  for (let x = 30 + ((t * 6) % 60); x < 1080; x += 60) ctx.fillRect(x, 0, 2, 1920);
  for (let y = 30; y < 1920; y += 60) ctx.fillRect(0, y, 1080, 2);
}
// 左上角产品角标
function badge(ctx, t, alpha = 1, dark = true) {
  const k = springAt(t, 0.1, 0.6);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(64, 214); ctx.scale(k, k);
  setFont(ctx, 31, 800);
  const name = '辅导锦囊';
  const w = ctx.measureText(name).width + 92;
  shadow(ctx, 14, 5, 0.22);
  rrect(ctx, 0, -29, w, 58, 29); ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fill();
  noShadow(ctx);
  ctx.beginPath(); ctx.arc(29, 0, 21, 0, 6.283); ctx.fillStyle = K.blue; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; setFont(ctx, 25, 900); ctx.fillText('锦', 29, 2);
  setFont(ctx, 31, 800); ctx.fillStyle = K.ink; ctx.textAlign = 'left'; ctx.fillText(name, 62, 2);
  ctx.restore();
}

// ---------- 作业纸（只取纸面，不带相纸底色） ----------
const CROP = { x: 112, y: 106, w: 856, h: 930 };
function paper(ctx, cx, cy, s, rot = 0) {
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(rot);
  const w = CROP.w * s, h = CROP.h * s;
  shadow(ctx, 40, 22, 0.45, '0,0,0');
  rrect(ctx, -w / 2, -h / 2, w, h, 10); ctx.fillStyle = '#FBFAF4'; ctx.fill();
  noShadow(ctx);
  ctx.save(); rrect(ctx, -w / 2, -h / 2, w, h, 10); ctx.clip();
  ctx.drawImage(A.homework.img, CROP.x, CROP.y, CROP.w, CROP.h, -w / 2, -h / 2, w, h);
  ctx.restore();
  ctx.restore();
}
function qmark(ctx, x, y, size, k, rot) {
  if (k <= 0.01) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(k, k);
  shadow(ctx, 16, 8, 0.35);
  ctx.beginPath(); ctx.arc(0, 0, size * 0.62, 0, 6.283); ctx.fillStyle = K.yellow; ctx.fill();
  noShadow(ctx);
  ctx.lineWidth = 6; ctx.strokeStyle = K.ink; ctx.stroke();
  setFont(ctx, size, 900); ctx.fillStyle = K.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, 4);
  ctx.restore();
}
// 家长的背影（一个简单的剪影，不指向任何真人）
function parent(ctx, t, dy = 0) {
  ctx.save();
  ctx.translate(540, dy + Math.sin(t * 1.6) * 4);
  const tilt = Math.sin(t * 1.1) * 0.035;
  // 肩膀
  ctx.fillStyle = '#22335C';
  ctx.beginPath(); ctx.moveTo(-360, 1920); ctx.bezierCurveTo(-350, 1500, -230, 1400, 0, 1392); ctx.bezierCurveTo(230, 1400, 350, 1500, 360, 1920); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.55)'; ctx.lineWidth = 6; // 灯光勾边
  ctx.beginPath(); ctx.moveTo(-352, 1700); ctx.bezierCurveTo(-330, 1500, -230, 1404, 0, 1395); ctx.bezierCurveTo(230, 1404, 330, 1500, 352, 1700); ctx.stroke();
  // 头
  ctx.translate(0, 1262); ctx.rotate(tilt);
  ctx.fillStyle = '#E9B48C'; rrect(ctx, -44, 70, 88, 90, 30); ctx.fill(); // 脖子
  ctx.fillStyle = '#16203A'; ctx.beginPath(); ctx.ellipse(0, 0, 118, 126, 0, 0, 6.283); ctx.fill(); // 头发（背面）
  ctx.strokeStyle = 'rgba(255,205,130,0.6)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(0, 0, 115, 123, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.fillStyle = '#E9B48C'; ctx.beginPath(); ctx.ellipse(-120, 14, 16, 26, 0, 0, 6.283); ctx.fill(); ctx.beginPath(); ctx.ellipse(120, 14, 16, 26, 0, 0, 6.283); ctx.fill(); // 耳朵
  ctx.restore();
}

// ---------- 场景 1：夜里看不懂的作业 ----------
function sceneHook(ctx, t, o = {}) {
  const T = TT;
  night(ctx, t, 1);
  const sway = Math.sin(t * 1.3) * 0.012;
  const pk = o.still ? 1 : spring((t + 0.25) / 0.6, 5, 8);
  paper(ctx, 540, 900 + (1 - pk) * 80, 0.62, -0.05 + sway);
  // 两只手捏着纸的下角
  ctx.fillStyle = '#E9B48C';
  for (const sx of [-1, 1]) { ctx.save(); ctx.translate(540 + sx * 262, 1168 + Math.sin(t * 1.3) * 3); ctx.rotate(sx * 0.5); rrect(ctx, -30, -46, 60, 96, 30); ctx.fill(); ctx.restore(); }
  parent(ctx, t);
  if (!o.noTitle) {
    const l1 = o.title ? o.title[0] : '看不懂孩子的', l2 = o.title ? o.title[1] : '芬兰语作业？';
    bigText(ctx, l1, 540, 368, { size: 112, k: o.still ? 1 : 0.9 + 0.1 * spring((t + 0.1) / 0.5, 6, 9) });
    const k2 = o.still ? 1 : t < 0.5 ? 1 : 1 + 0.04 * Math.sin((t - 0.5) * 5);
    bigText(ctx, l2, 540, 510, { size: 128, color: K.yellow, k: k2, rot: -0.02 });
  }
  const qs = [[236, 742, 92, -0.2, 0.55], [846, 800, 78, 0.18, 0.95], [770, 1030, 64, -0.1, 1.35]];
  qs.forEach(([x, y, sz, r, t0], i) => qmark(ctx, x, y + Math.sin(t * 2.2 + i * 2) * 10, sz, o.still ? 1 : springAt(t, t0, 0.5), r + Math.sin(t * 1.7 + i) * 0.08));
}

// ---------- 手机 ----------
function phone(ctx, t, dy, drawScreen) {
  ctx.save();
  ctx.translate(0, dy);
  shadow(ctx, 60, 30, 0.5, '0,0,0');
  rrect(ctx, PH.x, PH.y, PH.w, PH.h, PH.r); ctx.fillStyle = '#0A0D16'; ctx.fill();
  noShadow(ctx);
  ctx.save();
  rrect(ctx, PH.sx, PH.sy, PH.sw, PH.sh, PH.r - 16); ctx.clip();
  drawScreen();
  ctx.restore();
  ctx.restore();
}
function viewfinder(ctx, t) {
  ctx.fillStyle = '#05070C'; ctx.fillRect(PH.sx, PH.sy, PH.sw, PH.sh);
  const z = 1.06 - 0.06 * ease.out(prog(t, M.phoneIn, M.flash)); // 对焦时轻轻推近
  ctx.save();
  ctx.beginPath(); ctx.rect(PH.sx, PH.sy, PH.sw, PH.bottom - PH.sy); ctx.clip();
  const w = 964 * z, h = w * (1440 / 1080);
  ctx.drawImage(A.homework.img, 540 - w / 2, 800 - h * 0.42, w, h);
  ctx.restore();
  // 四角取景框
  const k = ease.out(prog(t, M.phoneIn + 0.1, M.flash - 0.1)), m = 150 - 50 * k;
  const x0 = PH.sx + m, x1 = PH.sx + PH.sw - m, y0 = PH.sy + m + 20, y1 = PH.bottom - m + 30, L = 70;
  ctx.strokeStyle = t > M.flash - 0.18 ? K.yellow : '#fff'; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x + dx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * L); ctx.stroke(); }
  // 快门键
  const press = 1 - 0.14 * vis(t, M.flash - 0.1, M.flash + 0.12, 0.08, 0.1);
  ctx.beginPath(); ctx.arc(540, 1650, 58, 0, 6.283); ctx.lineWidth = 8; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.arc(540, 1650, 44 * press, 0, 6.283); ctx.fillStyle = '#fff'; ctx.fill();
  const fl = clamp(1 - (t - M.flash) / 0.3) * (t >= M.flash ? 1 : 0);
  if (fl > 0) { ctx.fillStyle = `rgba(255,255,255,${fl})`; ctx.fillRect(PH.sx, PH.sy, PH.sw, PH.sh); }
}
const POS = { user: 24, intro: 612, table: 800, tonight: 1450 }; // 聊天内容里各块的 y
function tableH(t) {
  const r = A.table.rows;
  return reveal(t, [[M.tbl, r.r1[1]], [M.tbl + 0.18, r.r3[1]], [M.tbl + 0.5, r.r4[1]], [M.tbl + 0.82, r.rf[1]], [M.tbl + 1.5, A.table.h]]);
}
function tonightH(t) {
  const r = A.tonight.rows;
  return reveal(t, [[M.card + 0.15, r.praise[1]], [M.card + 0.5, r.dinner[1]], [M.card + 0.8, r.desk[1]], [M.card + 1.1, r.l1[1] - 4], [M.l1, r.l2[1] - 3], [M.l2, r.l3[1] - 3], [M.l3a, r.keys[1]], [M.keys, r.next[1]], [M.keys + 0.3, A.tonight.h]]);
}
function scrollY(t) {
  let y = lerp(0, 520, ioAt(t, M.scroll3, 0.6));
  if (t > M.card - 0.1) y = lerp(520, Math.max(1410, POS.tonight + tonightH(t) * AS - CH + 46), ioAt(t, M.card - 0.1, 0.55));
  return y;
}
function dots(ctx, t, x, y, a) {
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha *= a;
  rrect(ctx, x, y, 150, 76, 38); ctx.fillStyle = '#fff'; ctx.fill();
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + 43 + i * 32, y + 38 - Math.max(0, Math.sin(t * 7 - i * 0.9)) * 9, 9, 0, 6.283); ctx.fillStyle = '#9AA3B8'; ctx.fill(); }
  ctx.restore();
}
function rowBox(ctx, id, row, x, y, o = {}) { // 高亮组件里的一行
  const { a = 1, color = K.orange, fill = null, grow = 8, lw = 7 } = o;
  if (a <= 0) return;
  const [rx, ry, rw, rh] = A[id].rows[row];
  ctx.save(); ctx.globalAlpha *= clamp(a);
  rrect(ctx, x + rx * AS - grow, y + ry * AS - grow, rw * AS + grow * 2, rh * AS + grow * 2, 20);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.shadowColor = color; ctx.shadowBlur = 24; ctx.lineWidth = lw; ctx.strokeStyle = color; ctx.stroke();
  ctx.restore();
}
function chat(ctx, t) {
  ctx.fillStyle = K.chat; ctx.fillRect(PH.sx, PH.sy, PH.sw, PH.bottom - PH.sy);
  const sy = scrollY(t);
  const LX = 84, RX = 996;
  // 第 4 句：推近错因表
  const zk = ioAt(t, M.z4, 0.6) * (1 - ioAt(t, M.card - 0.15, 0.4));
  const zs = 1 + 0.06 * zk;
  ctx.save();
  ctx.beginPath(); ctx.rect(PH.sx, CT, PH.sw, CH); ctx.clip();
  ctx.translate(540, 980); ctx.scale(zs, zs); ctx.translate(-540, -980 - 24 * zk);
  ctx.translate(0, CT - sy);
  // 家长发的消息
  const uk = spring((t - M.userIn) / 0.5, 6, 9);
  if (t > M.userIn) asset(ctx, 'user', RX - A.user.w * AS, POS.user + (1 - clamp(uk)) * 120, AS, { alpha: clamp((t - M.userIn) / 0.15) });
  dots(ctx, t, LX, POS.intro, vis(t, M.userIn + 0.7, M.intro, 0.2, 0.12));
  // AI 的回复
  if (t > M.intro) asset(ctx, 'intro', LX, POS.intro, AS, { k: 0.9 + 0.1 * spring((t - M.intro) / 0.45, 6, 9), alpha: (t - M.intro) / 0.15 });
  if (t > M.tbl) {
    asset(ctx, 'table', LX, POS.table, AS, { clipH: tableH(t) });
    const hl = vis(t, M.z4 + 0.25, M.card, 0.25, 0.3);
    if (hl > 0) {
      const r4 = A.table.rows.r4, rf = A.table.rows.rf; // 第三处错先淡下去
      ctx.fillStyle = `rgba(255,255,255,${0.66 * hl})`;
      ctx.fillRect(LX, POS.table + r4[1] * AS + 2, 680 * AS, (rf[1] + rf[3] - r4[1]) * AS - 4);
      const pulse = 0.75 + 0.25 * Math.sin(t * 5);
      rowBox(ctx, 'table', 'r1', LX, POS.table, { a: hl * clamp((t - M.z4 - 0.25) / 0.2) * pulse, color: K.orange, grow: -5 });
      rowBox(ctx, 'table', 'r3', LX, POS.table, { a: hl * clamp((t - M.z4 - 0.5) / 0.2) * pulse, color: K.orange, grow: -5 });
    }
  }
  // 今晚卡片
  if (t > M.card) {
    asset(ctx, 'tonight', LX, POS.tonight, AS, { clipH: tonightH(t) });
    const seg = [['l1', M.l1, M.l2], ['l2', M.l2, M.l3a], ['l3', M.l3a + 0.1, M.keys + 0.1]];
    for (const [row, a, b] of seg) rowBox(ctx, 'tonight', row, LX, POS.tonight, { a: vis(t, a + 0.1, b, 0.18, 0.25) * (0.8 + 0.2 * Math.sin(t * 6)), grow: 5 });
  }
  ctx.restore();
  // 顶栏（通用聊天界面）
  ctx.fillStyle = '#fff'; ctx.fillRect(PH.sx, PH.sy, PH.sw, PH.head);
  ctx.fillStyle = '#E2E6EF'; ctx.fillRect(PH.sx, CT - 2, PH.sw, 2);
  rrect(ctx, 96, PH.sy + 19, 60, 60, 20); ctx.fillStyle = K.teal; ctx.fill();
  setFont(ctx, 28, 900); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('AI', 126, PH.sy + 51);
  ctx.textAlign = 'left'; ctx.fillStyle = K.ink; setFont(ctx, 34, 800); ctx.fillText('AI 助手 · 辅导锦囊', 176, PH.sy + 33);
  ctx.fillStyle = '#6A6F80'; setFont(ctx, 25, 600); ctx.fillText('在 ChatGPT 或 Claude 里 · 演示内容为虚构作业', 176, PH.sy + 72);
}
function lowerPanel(ctx, t) { // 手机下半：深色，字幕落在这里
  ctx.fillStyle = K.panel; ctx.fillRect(PH.sx, PH.bottom, PH.sw, PH.sy + PH.sh - PH.bottom);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(PH.sx, PH.bottom, PH.sw, 2);
  rrect(ctx, 96, 1604, 888, 84, 42); ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fill();
  setFont(ctx, 30, 600); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('发消息…', 136, 1647);
}
function scenePhone(ctx, t) {
  const T = TT;
  const inK = spring((t - M.phoneIn) / 0.55, 6.5, 7);
  const outK = ease.in(prog(t, M.out5, M.out5 + 0.4));
  const dy = (1 - clamp(inK, 0, 1.1)) * 1700 + outK * 1750;
  phone(ctx, t, dy, () => {
    const ck = clamp((t - M.chat) / 0.25);
    if (ck < 1) viewfinder(ctx, t);
    if (ck > 0) { ctx.save(); ctx.globalAlpha = ck; chat(ctx, t); lowerPanel(ctx, t); ctx.restore(); }
  });
  if (dy > 20) return;
  // —— 贴纸（不随镜头缩放）——
  sticker(ctx, '在 ChatGPT 或 Claude 里', 540, 1130, { size: 50, bg: K.yellow, color: K.ink, k: springAt(t, M.userIn + 0.45, 0.5) * vis(t, M.userIn, M.scroll3 + 0.1, 0.01, 0.2) * (1 + 0.035 * Math.sin(t * 6)), rot: -0.03 + 0.02 * Math.sin(t * 3.1) });
  // 第 4 句
  const s4out = vis(t, 0, M.card - 0.1, 0.01, 0.25);
  if (t > M.z4 && s4out > 0) {
    const kA = springAt(t, M.x1, 0.5) * s4out, kB = springAt(t, M.x2, 0.5) * s4out;
    sticker(ctx, '不会算', 300, 1222, { size: 62, bg: '#fff', color: '#8A90A3', border: K.ink, k: kA, rot: -0.05 });
    if (kA > 0.3) { // 划掉
      const sk = ease.out(prog(t, M.x1 + 0.28, M.x1 + 0.55));
      ctx.save(); ctx.strokeStyle = K.red; ctx.lineWidth = 12; ctx.lineCap = 'round'; ctx.globalAlpha = s4out;
      ctx.beginPath(); ctx.moveTo(176, 1242); ctx.lineTo(176 + 250 * sk, 1242 - 34 * sk); ctx.stroke(); ctx.restore();
    }
    sticker(ctx, '没读懂题', 730, 1216, { size: 70, bg: K.yellow, color: K.ink, border: K.ink, k: kB * (1 + 0.03 * Math.sin(t * 6)), rot: 0.04 });
    // 两个芬兰语信号词（只显示，不朗读）
    const r1 = A.table.rows.r1, r3 = A.table.rows.r3, base = CT - 520 + POS.table;
    const w1 = springAt(t, M.x3, 0.5) * s4out, w2 = springAt(t, M.x3 + 0.35, 0.5) * s4out;
    sticker(ctx, 'jäljellä = 剩下', 640, base + (r1[1] + r1[3]) * AS - 52, { size: 54, bg: K.blue, k: w1, rot: -0.03 });
    sticker(ctx, 'viikossa = 一周里', 660, base + (r3[1] + r3[3]) * AS - 46, { size: 54, bg: K.blue, k: w2, rot: 0.025 });
  }
  // 第 5 句：夸 → 问 → 兜底
  const s5 = vis(t, M.l1 - 0.35, M.out5, 0.01, 0.2);
  if (s5 > 0) {
    const items = [['夸', 316, M.l1], ['问', 540, M.l2], ['兜底', 790, M.l3]];
    const kk = springAt(t, M.l1 - 0.35, 0.5) * s5;
    ctx.save(); ctx.globalAlpha = clamp(kk * 2);
    shadow(ctx, 20, 8, 0.3); rrect(ctx, 84, 302, 912, 92, 46); ctx.fillStyle = K.ink; ctx.fill(); noShadow(ctx);
    setFont(ctx, 44, 800); ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('→', 430, 350); ctx.fillText('→', 652, 350);
    ctx.restore();
    for (const [w, x, t0] of items) {
      const on = t >= t0;
      sticker(ctx, w, x, 348, { size: 54, bg: on ? K.orange : '#3A4058', color: on ? '#fff' : '#9AA3B8', border: on ? '#fff' : '#3A4058', bw: 5, padX: 34, k: kk * (on ? 0.82 + 0.18 * spring((t - t0) / 0.4, 5, 10) : 0.88) });
    }
  }
}

// ---------- 场景 6：练习纸 + 日历提醒 ----------
function sceneSheet(ctx, t) {
  creamBg(ctx, t);
  const a = A.sheet;
  const mv = ioAt(t, M.cal, 0.6);
  const s = lerp(1.0, 0.62, mv), cx = lerp(540, 330, mv), rot = lerp(-0.015, -0.09, mv) + Math.sin(t * 1.4) * 0.006;
  const w = a.w * s, h = a.h * s;
  const top = lerp(372, 318, mv);
  const slide = 1 - ease.out(prog(t, M.sheet, M.sheet + 1.0)); // 从出纸口滑出来
  ctx.save();
  if (mv < 0.02) { ctx.beginPath(); ctx.rect(0, 352, 1080, 1600); ctx.clip(); }
  ctx.translate(cx, top - slide * (h + 40)); ctx.rotate(rot);
  shadow(ctx, 36, 18, 0.25);
  ctx.fillStyle = '#fff'; ctx.fillRect(-w / 2, 0, w, h);
  noShadow(ctx);
  ctx.drawImage(a.img, -w / 2, 0, w, h);
  ctx.restore();
  // 出纸口
  const pk = 1 - mv;
  if (pk > 0.01) {
    ctx.save(); ctx.globalAlpha = clamp(pk * 2) * clamp((t - M.out5) / 0.3);
    shadow(ctx, 24, 10, 0.3); rrect(ctx, 150, 296, 780, 72, 30); ctx.fillStyle = '#2B3350'; ctx.fill(); noShadow(ctx);
    rrect(ctx, 200, 346, 680, 14, 7); ctx.fillStyle = '#0E1322'; ctx.fill();
    ctx.beginPath(); ctx.arc(872, 322, 9, 0, 6.283); ctx.fillStyle = Math.sin(t * 9) > 0 ? '#5BE39A' : '#2F8F5F'; ctx.fill();
    ctx.restore();
  }
  sticker(ctx, 'A4 练习纸 · 可打印', lerp(540, 742, mv), lerp(1190, 400, mv), { size: 50, bg: K.teal, k: springAt(t, M.sheet + 0.75, 0.5), rot: -0.03 + 0.05 * mv });
  // 手机锁屏 + 日历通知
  const pIn = spring((t - M.cal) / 0.6, 6, 7);
  if (t > M.cal) {
    const dy = (1 - clamp(pIn, 0, 1.08)) * 1500;
    ctx.save(); ctx.translate(0, dy);
    shadow(ctx, 50, 24, 0.4, '0,0,0'); rrect(ctx, 150, 560, 850, 1500, 76); ctx.fillStyle = '#0A0D16'; ctx.fill(); noShadow(ctx);
    ctx.save(); rrect(ctx, 168, 578, 814, 1470, 60); ctx.clip();
    const g = ctx.createLinearGradient(0, 578, 0, 1900); g.addColorStop(0, '#22407E'); g.addColorStop(0.6, '#152548'); g.addColorStop(1, '#0E1830');
    ctx.fillStyle = g; ctx.fillRect(168, 578, 814, 1470);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    setFont(ctx, 40, 600); ctx.globalAlpha = 0.9; ctx.fillText('12月4日 星期五', 575, 668);
    ctx.globalAlpha = 1; setFont(ctx, 170, 700); ctx.fillText('18:30', 575, 800);
    ctx.restore();
    const nk = spring((t - M.notif) / 0.5, 5.5, 10);
    if (t > M.notif) asset(ctx, 'notif', 575 - (A.notif.w * 1.12) / 2, 930 - (1 - clamp(nk)) * 90, 1.12, { alpha: (t - M.notif) / 0.12, k: 0.9 + 0.1 * nk });
    sticker(ctx, '第 1 · 3 · 7 天各提醒一次', 575, 1210, { size: 44, bg: K.yellow, color: K.ink, k: springAt(t, M.notif + 0.55, 0.5), rot: 0.02 });
    ctx.restore();
  }
}

// ---------- 场景 7：5–10 分钟，作业本上做 ----------
function sceneTime(ctx, t) {
  creamBg(ctx, t);
  const T = TT;
  const k = spring((t - M.s7) / 0.55, 6, 8);
  // 计时圆环
  ctx.save(); ctx.translate(540, 590); ctx.scale(0.8 + 0.2 * clamp(k, 0, 1.1), 0.8 + 0.2 * clamp(k, 0, 1.1)); ctx.globalAlpha = clamp(k * 2);
  shadow(ctx, 30, 14, 0.18); ctx.beginPath(); ctx.arc(0, 0, 232, 0, 6.283); ctx.fillStyle = '#fff'; ctx.fill(); noShadow(ctx);
  ctx.lineWidth = 30; ctx.strokeStyle = '#E8EDF7'; ctx.beginPath(); ctx.arc(0, 0, 186, 0, 6.283); ctx.stroke();
  const sweep = ease.inOut(prog(t, M.s7 + 0.3, M.s7 + 1.5)) * (10 / 60) + 0.004 * Math.sin(t * 3);
  ctx.strokeStyle = K.teal; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, 186, -Math.PI / 2, -Math.PI / 2 + sweep * 6.283); ctx.stroke();
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; ctx.fillStyle = '#C5CCDC'; ctx.beginPath(); ctx.arc(Math.cos(a) * 146, Math.sin(a) * 146, 4, 0, 6.283); ctx.fill(); }
  ctx.fillStyle = K.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; setFont(ctx, 118, 900); ctx.fillText('5–10', 0, -14);
  setFont(ctx, 44, 800); ctx.fillStyle = K.teal; ctx.fillText('分钟 / 天', 0, 70);
  ctx.restore();
  // 一张纸 + 铅笔
  const pk = spring((t - M.paper) / 0.55, 6, 8);
  if (t > M.paper) {
    ctx.save(); ctx.translate(500, 1070 + (1 - clamp(pk)) * 500); ctx.rotate(-0.045);
    shadow(ctx, 30, 16, 0.22); ctx.fillStyle = '#fff'; ctx.fillRect(-330, -190, 660, 400); noShadow(ctx);
    ctx.fillStyle = '#D8DEEA'; for (let i = 0; i < 4; i++) ctx.fillRect(-280, -90 + i * 86, 560, 3);
    setFont(ctx, 30, 700); ctx.fillStyle = '#6A6F80'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('1.  … Paljonko rahaa on jäljellä?', -280, -136);
    // 手写：一笔一笔露出来
    const wk = prog(t, M.paper + 0.4, M.paper + 1.6);
    ctx.font = 'italic 700 78px "Bradley Hand","Chalkboard SE","Marker Felt",cursive'; ctx.fillStyle = '#23409A';
    const str = '30 − 12 = 18', tw = ctx.measureText(str).width;
    ctx.save(); ctx.beginPath(); ctx.rect(-250, -80, tw * wk + 6, 150); ctx.clip(); ctx.fillText(str, -246, -18); ctx.restore();
    // 铅笔
    const px = -246 + tw * wk + 6, py = -6 + Math.sin(t * 22) * (wk < 1 ? 9 : 0);
    ctx.save(); ctx.translate(px, py); ctx.rotate(-0.62);
    ctx.fillStyle = '#F2C230'; ctx.fillRect(26, -15, 250, 30); ctx.fillStyle = '#D9A91C'; ctx.fillRect(26, 3, 250, 12);
    ctx.fillStyle = '#F3D9B5'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28, -15); ctx.lineTo(28, 15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#23409A'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(10, -5.5); ctx.lineTo(10, 5.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#E98A8A'; rrect(ctx, 276, -15, 36, 30, 8); ctx.fill();
    ctx.restore();
    ctx.restore();
    sticker(ctx, '孩子在作业本上做', 300, 838, { size: 56, bg: K.blue, k: springAt(t, M.paper + 0.25, 0.5), rot: -0.04 });
  }
  // 不看屏幕
  const nk = springAt(t, M.noScreen, 0.5);
  if (nk > 0.01) {
    ctx.save(); ctx.translate(850, 880); ctx.rotate(0.1); ctx.scale(nk, nk);
    shadow(ctx, 20, 10, 0.25); rrect(ctx, -58, -100, 116, 200, 22); ctx.fillStyle = '#2B3350'; ctx.fill(); noShadow(ctx);
    rrect(ctx, -46, -84, 92, 160, 10); ctx.fillStyle = '#8FA3D6'; ctx.fill();
    ctx.strokeStyle = K.red; ctx.lineWidth = 16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 124, 0, 6.283); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-88, -88); ctx.lineTo(88, 88); ctx.stroke();
    ctx.restore();
    sticker(ctx, '不看屏幕', 850, 1062, { size: 52, bg: K.red, k: nk * (1 + 0.03 * Math.sin(t * 6)), rot: 0.04 });
  }
}

// ---------- 场景 8：片尾卡 ----------
function pill(ctx, str, x, y, k, o = {}) {
  sticker(ctx, str, x, y, { size: 44, bg: 'rgba(255,255,255,0.14)', border: 'rgba(255,255,255,0.5)', bw: 3, padX: 30, padY: 18, k, ...o });
}
function sceneEnd(ctx, t, o = {}) {
  night(ctx, t, 0.35);
  const st = o.still;
  const k0 = st ? 1 : springAt(t, M.end + 0.1, 0.55);
  ctx.save(); ctx.translate(540, 372 + Math.sin(t * 2.4) * 9); ctx.rotate(Math.sin(t * 1.7) * 0.05); ctx.scale(k0, k0); ctx.globalAlpha = clamp(k0 * 2);
  shadow(ctx, 24, 10, 0.3); rrect(ctx, -70, -70, 140, 140, 40); ctx.fillStyle = K.blue; ctx.fill(); noShadow(ctx);
  ctx.fillStyle = '#fff'; setFont(ctx, 86, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('锦', 0, 6);
  ctx.restore();
  bigText(ctx, '辅导锦囊', 540, 540, { size: 124, k: k0, stroke: '#0A1124' });
  note(ctx, 'Homework Sidekick · 在 ChatGPT 或 Claude 里用的 Skill', 540, 640, { size: 31, alpha: st ? 1 : clamp((t - M.end - 0.3) / 0.3), color: 'rgba(255,255,255,0.78)' });
  bigText(ctx, '拍一张芬兰语作业', 540, 800, { size: 84, sw: 18, stroke: '#0A1124', k: st ? 1 : springAt(t, M.e1, 0.5) });
  bigText(ctx, '得到今晚 5 分钟的中文讲法', 540, 916, { size: 74, sw: 18, color: K.yellow, stroke: '#0A1124', k: st ? 1 : springAt(t, M.e2, 0.5) * (1 + 0.018 * Math.sin(t * 4.2)) });
  pill(ctx, '不用装新 App', 320, 1062, st ? 1 : springAt(t, M.e2 + 0.7, 0.5));
  pill(ctx, '每天 5–10 分钟', 730, 1062, st ? 1 : springAt(t, M.e2 + 0.9, 0.5));
  const ck = st ? 1 : springAt(t, M.e3, 0.55);
  sticker(ctx, '免费使用：见链接', 540, 1208, { size: 62, bg: K.orange, padX: 54, padY: 26, k: ck * (1 + 0.025 * Math.sin(t * 5)) });
  note(ctx, '演示内容为虚构作业', 540, 1300, { size: 26, alpha: ck, color: 'rgba(255,255,255,0.55)' });
}

export function draw(ctx, t, T) {
  TT = T;
  if (!M) M = marks(T);
  if (t < M.end) {
    if (t < M.out5 + 0.45) {
      if (t < M.chat + 0.3) sceneHook(ctx, t); else night(ctx, t, 0);
      if (t > M.phoneIn) { // 手机升起时把背景压暗
        ctx.fillStyle = `rgba(6,10,22,${0.55 * clamp((t - M.phoneIn) / 0.4) * (1 - prog(t, M.out5, M.out5 + 0.4))})`; ctx.fillRect(0, 0, 1080, 1920);
      }
    }
    if (t >= M.out5) {
      ctx.save(); ctx.globalAlpha = clamp((t - M.out5) / 0.35);
      if (t < M.s7) sceneSheet(ctx, t); else { sceneTime(ctx, t); }
      ctx.restore();
      if (t >= M.s7 && t < M.s7 + 0.3) { ctx.fillStyle = `rgba(251,246,234,${1 - (t - M.s7) / 0.3})`; ctx.fillRect(0, 0, 1080, 1920); }
    }
    if (t > M.phoneIn && t < M.out5 + 0.45) scenePhone(ctx, t);
    const fo = clamp((t - (M.end - 0.25)) / 0.25);
    if (fo > 0) { ctx.fillStyle = `rgba(15,27,51,${fo})`; ctx.fillRect(0, 0, 1080, 1920); }
  } else {
    sceneEnd(ctx, t);
    const fi = 1 - clamp((t - M.end) / 0.25);
    if (fi > 0) { ctx.fillStyle = `rgba(15,27,51,${fi})`; ctx.fillRect(0, 0, 1080, 1920); }
  }
  badge(ctx, t, 1 - clamp((t - M.end + 0.25) / 0.25));
  finish(ctx, 0.7);
}

export function cues(T) {
  const m = marks(T);
  return [
    { t: 0.55, s: 'pop', g: 0.6 }, { t: 0.95, s: 'pop', g: 0.6 }, { t: 1.35, s: 'pop', g: 0.6 },
    { t: m.phoneIn, s: 'whoosh', g: 0.7, d: 0.5 }, { t: m.flash - 0.02, s: 'tick', g: 1 }, { t: m.flash + 0.04, s: 'tok', g: 0.7 },
    { t: m.userIn, s: 'slide', g: 0.6 }, { t: m.userIn + 0.45, s: 'pop', g: 0.5 },
    { t: m.intro, s: 'pop', g: 0.6 }, { t: m.tbl + 0.18, s: 'tick', g: 0.6 }, { t: m.tbl + 0.5, s: 'tick', g: 0.6 }, { t: m.tbl + 0.82, s: 'tick', g: 0.6 },
    { t: m.z4, s: 'whoosh', g: 0.4, d: 0.5 }, { t: m.x1 + 0.3, s: 'cross', g: 0.7 }, { t: m.x2 + 0.05, s: 'ding', g: 0.6 }, { t: m.x3 + 0.05, s: 'pop', g: 0.7 }, { t: m.x3 + 0.4, s: 'pop', g: 0.7 },
    { t: m.card - 0.1, s: 'whoosh', g: 0.5, d: 0.5 }, { t: m.card + 0.15, s: 'shimmer', g: 0.5 },
    { t: m.l1, s: 'pop', g: 0.7 }, { t: m.l2, s: 'pop', g: 0.7 }, { t: m.l3, s: 'pop', g: 0.7 },
    { t: m.out5, s: 'whoosh', g: 0.6, d: 0.5 }, { t: m.sheet + 0.05, s: 'rise', g: 0.4, d: 1.0 }, { t: m.sheet + 0.8, s: 'pop', g: 0.6 },
    { t: m.cal, s: 'slide', g: 0.6 }, { t: m.notif, s: 'ding', g: 0.9 }, { t: m.notif + 0.6, s: 'pop', g: 0.5 },
    { t: m.s7, s: 'whoosh', g: 0.5, d: 0.4 }, { t: m.s7 + 0.3, s: 'rise', g: 0.3, d: 1.2 }, { t: m.paper + 0.3, s: 'pop', g: 0.6 }, { t: m.noScreen + 0.05, s: 'cross', g: 0.7 },
    { t: m.end, s: 'whoosh', g: 0.6, d: 0.5 }, { t: m.end + 0.2, s: 'shimmer', g: 0.7 }, { t: m.e1, s: 'pop', g: 0.5 }, { t: m.e2, s: 'pop', g: 0.5 }, { t: m.e3, s: 'ding', g: 0.8 },
  ];
}

// 封面：钩子画面 + 产品名和口号
export function cover(ctx, mta, T) {
  TT = T; M = marks(T);
  sceneHook(ctx, 2.2, { still: true });
  const g = ctx.createLinearGradient(0, 1240, 0, 1920);
  g.addColorStop(0, 'rgba(10,17,36,0)'); g.addColorStop(0.25, 'rgba(10,17,36,0.94)'); g.addColorStop(1, 'rgba(10,17,36,1)');
  ctx.fillStyle = g; ctx.fillRect(0, 1240, 1080, 680);
  sticker(ctx, '辅导锦囊', 540, 1440, { size: 60, bg: K.blue, padX: 44, padY: 22 });
  bigText(ctx, '拍一张芬兰语作业', 540, 1580, { size: 76, sw: 16, stroke: '#0A1124' });
  bigText(ctx, '得到今晚 5 分钟的中文讲法', 540, 1684, { size: 66, sw: 16, color: K.yellow, stroke: '#0A1124' });
  note(ctx, '在 ChatGPT 或 Claude 里用 · 不用装新 App', 540, 1790, { size: 34, color: 'rgba(255,255,255,0.8)' });
  finish(ctx, 0.7);
}
