// 刻印：把一到四个字按篆刻章法排进印面，刻成朱文或白文，再做出石章的崩边与印泥的浓淡。
import { hashString, mulberry32 } from './rng.js';

export const SEAL_FONT = '"Noto Serif SC","Songti SC","STSong","SimSun",serif';
export const SEAL_STYLES = { zhu: '朱文', bai: '白文' };
export const SEAL_SHAPES = { square: '方', round: '圆' };
const INK = [176, 34, 26];

// 印文：最多四字；两字名可加「之印」凑成四字，三字名加「印」
export function sealText(name, suffix = false) {
  const chars = [...(name || '').replace(/[^\p{Script=Han}A-Za-z0-9]/gu, '')].slice(0, 4);
  if (suffix && chars.length === 2) chars.push('之', '印');
  else if (suffix && chars.length === 3) chars.push('印');
  return chars.join('');
}

// 章法：返回每个字的格子（以印面内框为 0–1 的坐标），读序为自右而左、自上而下
export function sealLayout(text) {
  const c = [...text];
  switch (c.length) {
    case 0:
      return [];
    case 1:
      return [{ ch: c[0], x: 0, y: 0, w: 1, h: 1 }];
    case 2: // 上下两字，各占半高
      return [
        { ch: c[0], x: 0, y: 0, w: 1, h: 0.5 },
        { ch: c[1], x: 0, y: 0.5, w: 1, h: 0.5 },
      ];
    case 3: // 右一行独占（多为姓），左一行两字
      return [
        { ch: c[0], x: 0.5, y: 0, w: 0.5, h: 1 },
        { ch: c[1], x: 0, y: 0, w: 0.5, h: 0.5 },
        { ch: c[2], x: 0, y: 0.5, w: 0.5, h: 0.5 },
      ];
    default: // 四字：右行上下，再左行上下
      return [
        { ch: c[0], x: 0.5, y: 0, w: 0.5, h: 0.5 },
        { ch: c[1], x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
        { ch: c[2], x: 0, y: 0, w: 0.5, h: 0.5 },
        { ch: c[3], x: 0, y: 0.5, w: 0.5, h: 0.5 },
      ];
  }
}

// 把一个字拉伸填满格子：印文讲究「满」，字形随格子方圆而变
function fillGlyph(ctx, ch, x, y, w, h, stroke) {
  ctx.save();
  ctx.font = `600 100px ${SEAL_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(ch);
  const gw = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
  const gh = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
  let sx = w / gw;
  let sy = h / gh;
  // 拉伸太过就失了字形，限制在 1.7 倍以内
  if (sx / sy > 1.7) sx = sy * 1.7;
  if (sy / sx > 1.7) sy = sx * 1.7;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(sx, sy);
  const ox = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  const oy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke / Math.min(sx, sy);
  ctx.fillText(ch, ox, oy);
  ctx.strokeText(ch, ox, oy);
  ctx.restore();
}

// 刻一方印，返回 size×size 的画布（透明底，朱色）
export function carveSeal(text, { style = 'zhu', shape = 'square', size = 160 } = {}) {
  const S = size;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rng = mulberry32(hashString(`${text}~${style}~${shape}`));
  const red = `rgb(${INK.join(',')})`;
  ctx.fillStyle = red;
  ctx.strokeStyle = red;
  const round = shape === 'round';
  const edge = S * 0.035;
  const path = () => {
    ctx.beginPath();
    if (round) ctx.arc(S / 2, S / 2, S / 2 - edge, 0, Math.PI * 2);
    else ctx.roundRect(edge, edge, S - edge * 2, S - edge * 2, S * 0.04);
  };
  // 印面内框：圆印取内接方形，字更紧凑
  const pad = round ? S * 0.185 : style === 'zhu' ? S * 0.14 : S * 0.12;
  const inner = S - pad * 2;
  const gap = inner * 0.04;
  const cells = sealLayout(text);
  const stroke = style === 'zhu' ? 5 : 3;
  if (style === 'bai') {
    // 白文：满印朱色，字刻去
    path();
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = ctx.strokeStyle = '#000';
  } else {
    // 朱文：粗边框，字留朱
    ctx.lineWidth = S * 0.055;
    path();
    ctx.stroke();
  }
  for (const cell of cells) {
    fillGlyph(ctx, cell.ch, pad + cell.x * inner + gap, pad + cell.y * inner + gap, cell.w * inner - gap * 2, cell.h * inner - gap * 2, stroke);
  }
  // 石章崩边：沿边缘啃出缺口
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < 22; i++) {
    let x;
    let y;
    if (round) {
      const a = rng() * Math.PI * 2;
      const r = S / 2 - edge - (style === 'zhu' ? rng() * S * 0.05 : 0);
      x = S / 2 + Math.cos(a) * r;
      y = S / 2 + Math.sin(a) * r;
    } else {
      const side = Math.floor(rng() * 4);
      const k = rng() * S;
      const d = edge + (style === 'zhu' ? rng() * S * 0.05 : 0);
      [x, y] = [[k, d], [S - d, k], [k, S - d], [d, k]][side];
    }
    ctx.beginPath();
    ctx.arc(x, y, S * (0.006 + rng() * rng() * 0.03), 0, Math.PI * 2);
    ctx.fill();
  }
  // 印泥不匀：细小的飞白与几处轻压
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.3 + rng() * 0.7;
    ctx.beginPath();
    ctx.arc(rng() * S, rng() * S, S * (0.002 + rng() * 0.006), 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 3; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = S * (0.25 + rng() * 0.35);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.12 + rng() * 0.18})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

// ---------- 链接里的印：|张三之印,朱方,k3m9a1b2 ----------
const B = 36 * 36 - 1;
const enc2 = (v) => Math.round(Math.max(0, Math.min(1, v)) * B).toString(36).padStart(2, '0');

export function encodeSeal(seal) {
  if (!seal?.text) return '';
  const pos = (seal.stamps || []).map((s) => enc2(s.x) + enc2(s.y)).join('');
  return `${seal.text},${SEAL_STYLES[seal.style] || '朱文'}${SEAL_SHAPES[seal.shape] || '方'}${pos ? ',' + pos : ''}`;
}

export function decodeSeal(raw) {
  const [text, kind = '', pos = ''] = (raw || '').split(',');
  if (!text) return null;
  const style = kind.includes('白') ? 'bai' : 'zhu';
  const shape = kind.includes('圆') ? 'round' : 'square';
  const stamps = [];
  for (let i = 0; i + 4 <= pos.length && stamps.length < 40; i += 4) {
    const x = parseInt(pos.slice(i, i + 2), 36) / B;
    const y = parseInt(pos.slice(i + 2, i + 4), 36) / B;
    if (Number.isFinite(x) && Number.isFinite(y)) stamps.push({ x, y });
  }
  return { text: sealText(text), style, shape, stamps };
}
