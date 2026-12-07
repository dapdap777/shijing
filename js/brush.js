// 笔墨：所有静态元素的画法。坐标均为 CSS 像素。
import { clamp, fbm, makeNoise } from './rng.js';

export const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

// 变宽笔触：沿折线两侧按宽度展开成多边形，模拟起笔、行笔、收笔的粗细变化。
export function brushStroke(ctx, pts, widths, color) {
  if (pts.length < 2) return;
  const left = [];
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[Math.min(pts.length - 1, i + 1)];
    let nx = -(p1[1] - p0[1]);
    let ny = p1[0] - p0[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const w = (typeof widths === 'function' ? widths(i / (pts.length - 1)) : widths[i]) / 2;
    left.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
    right.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const p of left) ctx.lineTo(p[0], p[1]);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

// 一根略带抖动的曲线（用于树干、枝条）
export function wobblyPath(rng, x0, y0, angle, length, segs, bend = 0.25) {
  const pts = [[x0, y0]];
  let a = angle;
  let x = x0;
  let y = y0;
  const step = length / segs;
  for (let i = 0; i < segs; i++) {
    a += (rng() - 0.5) * bend;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push([x, y]);
  }
  return pts;
}

// ---------- 山 ----------

// 生成山脊：若干高斯峰取最大值，再叠加分形噪声让轮廓有皴擦的毛边。
export function makeRidge(rng, W, { baseY, height, peaks, spread = [0, 1], width = [0.08, 0.22], rough = 0.012, sharp = 1 }) {
  const noise = makeNoise(rng);
  const centers = Array.from({ length: peaks }, (_, i) => ({
    x: W * (spread[0] + (spread[1] - spread[0]) * ((i + rng() * 0.9) / peaks)),
    w: W * (width[0] + rng() * (width[1] - width[0])),
    h: height * (i === 0 ? 1 : 0.45 + rng() * 0.55),
  }));
  const step = 3;
  const ys = [];
  for (let x = -step; x <= W + step; x += step) {
    let bump = 0;
    for (const c of centers) {
      const d = (x - c.x) / c.w;
      bump = Math.max(bump, c.h * Math.pow(Math.exp(-d * d), sharp));
    }
    const n = fbm(noise, x * rough) - 0.5;
    const n2 = fbm(noise, x * rough * 6 + 99, 3) - 0.5;
    ys.push(baseY - bump * (1 + n * 0.5) - n2 * Math.min(bump, height) * 0.12);
  }
  const at = (x) => {
    const i = clamp((x + step) / step, 0, ys.length - 1);
    const i0 = Math.floor(i);
    const i1 = Math.min(ys.length - 1, i0 + 1);
    return ys[i0] + (ys[i1] - ys[i0]) * (i - i0);
  };
  const pts = ys.map((y, i) => [i * step - step, y]);
  const minY = Math.min(...ys);
  let peakX = 0;
  ys.forEach((y, i) => {
    if (y === minY) peakX = i * step - step;
  });
  return { pts, at, minY, peakX, baseY, centers };
}

// 画一层山：纸色填充遮挡后景 → 由浓到淡的墨色渐变 → 山脊勾线的晕染 → 皴擦与苔点。
export function paintMountain(ctx, rng, ridge, opts) {
  const { paperPattern, ink, alpha, bottomY, cun = 0, moss = 0, snowy = false, tint = null, edge = 1, folds = 0, trees = 0, detail = rng } = opts;
  const { pts, minY, baseY } = ridge;
  const relief = (x) => clamp((baseY - ridge.at(x)) / 60);

  // 纸色遮挡
  ctx.beginPath();
  ctx.moveTo(pts[0][0], bottomY);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(pts[pts.length - 1][0], bottomY);
  ctx.closePath();
  ctx.fillStyle = paperPattern;
  ctx.fill();

  // 墨色体积
  const g = ctx.createLinearGradient(0, minY, 0, baseY);
  g.addColorStop(0, rgba(ink, alpha * (snowy ? 0.35 : 0.85)));
  g.addColorStop(0.45, rgba(ink, alpha * 0.45));
  g.addColorStop(1, rgba(ink, 0));
  ctx.fillStyle = g;
  ctx.fill();

  // 季节设色（青绿 / 赭石），只染在山体上
  if (tint) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const tg = ctx.createLinearGradient(0, minY, 0, baseY);
    tg.addColorStop(0, rgba(tint, 0.38 * alpha + 0.1));
    tg.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = tg;
    ctx.fillRect(0, minY, ctx.canvas.width, baseY - minY);
    ctx.restore();
  }

  // 山中有山：内层的褶皱与背光面（先画，外轮廓的晕染压在上面）
  if (folds) mountainFolds(ctx, detail, ridge, { paperPattern, ink, alpha, bottomY, folds, snowy });

  // 山脊晕染：沿轮廓向下多次描边，越往下越淡
  ctx.lineCap = 'round';
  const passes = 14;
  const startOff = snowy ? 7 : 0;
  for (let k = 0; k < passes; k++) {
    const off = startOff + k * 1.6;
    const a = alpha * edge * 0.16 * Math.pow(1 - k / passes, 1.6);
    ctx.lineWidth = 2.4;
    for (let i = 1; i < pts.length; i++) {
      const r = relief(pts[i][0]);
      if (r <= 0.02) continue;
      ctx.strokeStyle = rgba(ink, a * r);
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1] + off);
      ctx.lineTo(pts[i][0], pts[i][1] + off);
      ctx.stroke();
    }
  }
  // 轮廓线
  ctx.lineWidth = snowy ? 1.1 : 1.4;
  for (let i = 1; i < pts.length; i++) {
    const r = relief(pts[i][0]);
    if (r <= 0.02) continue;
    ctx.strokeStyle = rgba(ink, alpha * edge * 0.55 * r);
    ctx.beginPath();
    ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
    ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  // 披麻皴：自山脊向下的细长弯曲笔触
  const W = pts[pts.length - 1][0];
  for (let i = 0; i < cun; i++) {
    const x = rng() * W;
    const top = ridge.at(x);
    if (baseY - top < 20) continue;
    const depth = Math.pow(rng(), 1.4) * (baseY - top) * 0.75;
    const y = top + (snowy ? 8 : 2) + depth;
    const fade = 1 - depth / (baseY - top);
    const len = 8 + rng() * 26;
    const slope = (ridge.at(x + 6) - ridge.at(x - 6)) / 12;
    ctx.strokeStyle = rgba(ink, alpha * (0.05 + rng() * 0.12) * fade);
    ctx.lineWidth = 0.6 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + slope * len * 0.5 + (rng() - 0.5) * 6, y + len * 0.5, x + slope * len * 0.8, y + len);
    ctx.stroke();
  }

  // 苔点
  for (let i = 0; i < moss; i++) {
    const x = rng() * W;
    const top = ridge.at(x);
    if (baseY - top < 30) continue;
    const y = top + 2 + rng() * 14;
    ctx.fillStyle = rgba(ink, alpha * (0.5 + rng() * 0.4));
    ctx.beginPath();
    ctx.ellipse(x, y, 1 + rng() * 2.2, 0.8 + rng() * 1.4, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // 山脊上的远树：几簇小树点景
  if (trees) ridgeTrees(ctx, detail, ridge, { ink, alpha, count: trees, bare: snowy });
}

// 山体内部的层次：
//  · 背光面：每座峰右侧（光从左来）罩一层淡墨，越近峰脊越浓
//  · 褶皱：在山体里再起两三道低一些的山脊，下方先用纸色压淡，再沿它晕一道墨边——山中有山
function mountainFolds(ctx, rng, ridge, { paperPattern, ink, alpha, bottomY, folds, snowy }) {
  const { pts, baseY, centers } = ridge;
  const W = pts[pts.length - 1][0];
  ctx.save();
  // 只画在山体之内
  ctx.beginPath();
  ctx.moveTo(pts[0][0], bottomY);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(W, bottomY);
  ctx.closePath();
  ctx.clip();

  for (const c of centers) {
    const top = ridge.at(c.x);
    const hgt = baseY - top;
    if (hgt < 24) continue;
    // 以峰顶为心的径向渐淡：近峰脊浓，往右、往下都淡去
    const a = alpha * (snowy ? 0.1 : 0.17);
    const g = ctx.createRadialGradient(c.x + c.w * 0.1, top, 0, c.x + c.w * 0.1, top, Math.max(c.w * 1.1, hgt * 0.95));
    g.addColorStop(0, rgba(ink, a));
    g.addColorStop(0.5, rgba(ink, a * 0.5));
    g.addColorStop(1, rgba(ink, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(c.x - c.w * 0.04, top);
    // 背光面的左缘斜向山脚，像一道山梁的阴影
    ctx.quadraticCurveTo(c.x + c.w * 0.14, top + hgt * 0.55, c.x + c.w * 0.05, baseY);
    ctx.lineTo(c.x + c.w * 1.4, baseY);
    ctx.lineTo(c.x + c.w * 1.4, top - 4);
    ctx.closePath();
    ctx.fill();
  }

  // 内层山脊：每座峰前另起一道矮些、错开半个身位的山梁，像前山叠着后山。
  // 山梁的峰位、高矮、宽窄各自不同，不是外轮廓的复写；外轮廓的细碎起伏留一半，笔意才一致
  const smooth = [];
  const R = 7; // 前后各 7 个采样点（约 20px）取平均
  for (let i = 0; i < pts.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - R); j <= Math.min(pts.length - 1, i + R); j++) {
      sum += pts[j][1];
      n++;
    }
    smooth.push(sum / n);
  }
  for (let k = 0; k < folds; k++) {
    const humps = centers
      .filter((c) => baseY - ridge.at(c.x) > 40)
      .map((c) => {
        const hgt = baseY - ridge.at(c.x);
        return {
          x: c.x + (rng() < 0.5 ? -1 : 1) * c.w * (0.18 + rng() * 0.3),
          h: hgt * (0.62 - k * 0.16 + rng() * 0.14),
          w: c.w * (0.55 + rng() * 0.35),
          lean: (rng() - 0.5) * 0.5, // 一侧陡、一侧缓
        };
      });
    if (!humps.length) continue;
    const inner = pts.map(([x], i) => {
      let rise = 0;
      for (const m of humps) {
        const d = (x - m.x) / (m.w * (x < m.x ? 1 - m.lean : 1 + m.lean));
        rise = Math.max(rise, m.h * Math.exp(-Math.pow(Math.abs(d), 1.5) * 1.9)); // 峰头略尖，不成圆拱
      }
      const y = baseY - rise + (pts[i][1] - smooth[i]) * 0.8;
      return [x, Math.max(y, pts[i][1] + 3)];
    });
    // 与外轮廓贴得太近、或太矮的地方不勾，免得像描了两遍边
    const show = inner.map(([, y], i) => baseY - y > 28 && y - pts[i][1] > 10);
    const a = alpha * (0.5 - k * 0.12);
    // 下方压淡：与上一层拉开
    ctx.fillStyle = paperPattern;
    ctx.globalAlpha = snowy ? 0.42 : 0.2;
    ctx.beginPath();
    ctx.moveTo(inner[0][0], bottomY);
    for (const p of inner) ctx.lineTo(p[0], p[1] + 6);
    ctx.lineTo(W, bottomY);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // 墨边：沿内脊向下几道，越往下越淡；只在够高的地方画（山脚处自然隐去）
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let pass = 0; pass < 8; pass++) {
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = rgba(ink, a * 0.12 * Math.pow(1 - pass / 8, 1.5));
      ctx.beginPath();
      let pen = false;
      inner.forEach(([x, y], i) => {
        if (!show[i]) {
          pen = false;
          return;
        }
        if (pen) ctx.lineTo(x, y + pass * 1.7);
        else ctx.moveTo(x, y + pass * 1.7);
        pen = true;
      });
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(ink, a * 0.42);
    ctx.beginPath();
    let pen = false;
    inner.forEach(([x, y], i) => {
      // 勾线断断续续，像笔意未尽
      if (!show[i] || rng() < 0.012) {
        pen = false;
        return;
      }
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    });
    ctx.stroke();
  }
  ctx.restore();
}

// 山脊上点几簇小树：一竖为干、一团为冠；雪中只剩枯枝
function ridgeTrees(ctx, rng, ridge, { ink, alpha, count, bare }) {
  const { pts, baseY } = ridge;
  const W = pts[pts.length - 1][0];
  const relief = baseY - ridge.minY;
  for (let i = 0; i < count; i++) {
    const cx = rng() * W;
    if (baseY - ridge.at(cx) < relief * 0.35) continue;
    const n = 3 + Math.floor(rng() * 5);
    const size = 3 + rng() * 3 + relief * 0.012;
    for (let j = 0; j < n; j++) {
      const x = cx + (j - n / 2) * size * (0.9 + rng() * 0.6);
      const y = ridge.at(x) + 1 + rng() * size * 0.4;
      const h = size * (1.2 + rng() * 1.1);
      const a = alpha * (0.45 + rng() * 0.35);
      ctx.strokeStyle = rgba(ink, a);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 1.2, y - h);
      ctx.stroke();
      if (bare) {
        for (let b = 0; b < 3; b++) {
          const by = y - h * (0.45 + b * 0.18);
          const dir = b % 2 ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(x, by);
          ctx.lineTo(x + dir * h * 0.3, by - h * 0.22);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = rgba(ink, a * 0.85);
        ctx.beginPath();
        ctx.ellipse(x, y - h * 0.78, size * (0.45 + rng() * 0.25), h * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

// ---------- 树 ----------

function needleFan(ctx, rng, cx, cy, r, ink, alpha) {
  ctx.fillStyle = rgba(ink, 0.1 * alpha);
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.15, r * 1.35, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(ink, 0.78 * alpha);
  ctx.lineWidth = 1;
  for (let row = 0; row < 2; row++) {
    const oy = row * r * 0.28;
    const n = 15 + Math.floor(rng() * 6);
    for (let j = 0; j < n; j++) {
      const a = Math.PI + 0.15 + (j / (n - 1)) * (Math.PI - 0.3);
      const rr = r * (0.75 + rng() * 0.35) * (row ? 0.8 : 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy + oy);
      ctx.lineTo(cx + Math.cos(a) * rr, cy + oy + Math.sin(a) * rr * 0.5);
      ctx.stroke();
    }
  }
}

export function drawPine(ctx, rng, x, y, h, ink, alpha = 1) {
  const lean = (rng() - 0.5) * 0.6;
  const phase = rng() * 6;
  const trunk = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    trunk.push([x + lean * h * t * t + Math.sin(t * 3.2 + phase) * h * 0.05, y - h * t]);
  }
  brushStroke(ctx, trunk, (t) => h * 0.055 * (1 - t * 0.78), rgba(ink, 0.82 * alpha));
  // 鳞皮
  for (let i = 0; i < 14; i++) {
    const t = 0.05 + rng() * 0.8;
    const p = trunk[Math.floor(t * n)];
    const w = h * 0.05 * (1 - t * 0.78);
    ctx.strokeStyle = `rgba(240,232,215,${0.35 * alpha})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(p[0], p[1], w * 0.35, w * 0.18, 0, 0, Math.PI);
    ctx.stroke();
  }
  const k = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < k; i++) {
    const t = 0.42 + (i / k) * 0.5 + rng() * 0.05;
    const p = trunk[Math.floor(t * n)];
    const dir = i % 2 ? 1 : -1;
    const len = h * (0.22 + rng() * 0.22) * (1 - t * 0.45);
    const ang = dir > 0 ? -0.15 - rng() * 0.3 : Math.PI + 0.15 + rng() * 0.3;
    const br = wobblyPath(rng, p[0], p[1], ang, len, 8, 0.3);
    brushStroke(ctx, br, (q) => h * 0.016 * (1 - q * 0.8), rgba(ink, 0.8 * alpha));
    const end = br[br.length - 1];
    needleFan(ctx, rng, end[0], end[1] - 2, h * (0.09 + rng() * 0.04), ink, alpha);
    const mid = br[4];
    if (rng() < 0.7) needleFan(ctx, rng, mid[0], mid[1] - 2, h * 0.07, ink, alpha);
  }
  const top = trunk[n];
  needleFan(ctx, rng, top[0], top[1], h * 0.1, ink, alpha);
}

// 点叶树：枝干 + 墨点
export function drawLeafTree(ctx, rng, x, y, h, ink, { alpha = 1, leafColors = null, bare = false } = {}) {
  const trunk = wobblyPath(rng, x, y, -Math.PI / 2 + (rng() - 0.5) * 0.3, h * 0.55, 10, 0.25);
  brushStroke(ctx, trunk, (t) => h * 0.05 * (1 - t * 0.6), rgba(ink, 0.85 * alpha));
  const tips = [];
  const grow = (px, py, ang, len, w, depth) => {
    const br = wobblyPath(rng, px, py, ang, len, 6, 0.35);
    brushStroke(ctx, br, (q) => w * (1 - q * 0.75), rgba(ink, 0.82 * alpha));
    const end = br[br.length - 1];
    if (depth <= 0) {
      tips.push(end);
      return;
    }
    const kids = 2 + (rng() < 0.4 ? 1 : 0);
    for (let i = 0; i < kids; i++) {
      grow(end[0], end[1], ang + (rng() - 0.5) * 1.2, len * (0.6 + rng() * 0.2), w * 0.6, depth - 1);
    }
  };
  const top = trunk[trunk.length - 1];
  const kids = 3 + Math.floor(rng() * 2);
  for (let i = 0; i < kids; i++) {
    grow(top[0], top[1], -Math.PI / 2 + (i / (kids - 1) - 0.5) * 1.6, h * 0.22, h * 0.03, bare ? 3 : 2);
  }
  if (bare) return tips;
  const colors = leafColors || [ink];
  const cx = top[0];
  const cy = top[1] - h * 0.18;
  const R = h * 0.32;
  ctx.fillStyle = rgba(colors[0], 0.08 * alpha);
  ctx.beginPath();
  ctx.ellipse(cx, cy, R * 1.1, R * 0.75, 0, 0, Math.PI * 2);
  ctx.fill();
  const dots = 160;
  for (let i = 0; i < dots; i++) {
    const tip = tips[Math.floor(rng() * tips.length)];
    const px = (rng() < 0.6 ? tip[0] : cx) + (rng() - 0.5) * R * 0.9;
    const py = (rng() < 0.6 ? tip[1] : cy) + (rng() - 0.5) * R * 0.6;
    const c = colors[Math.floor(rng() * colors.length)];
    ctx.fillStyle = rgba(c, (0.3 + rng() * 0.5) * alpha);
    ctx.beginPath();
    ctx.ellipse(px, py, 1.5 + rng() * 2.8, 1 + rng() * 1.6, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return tips;
}

function leaf(ctx, x, y, ang, len, wid, color) {
  const cx = Math.cos(ang);
  const sy = Math.sin(ang);
  const tx = x + cx * len;
  const ty = y + sy * len;
  const nx = -sy * wid;
  const ny = cx * wid;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + cx * len * 0.4 + nx, y + sy * len * 0.4 + ny, tx, ty);
  ctx.quadraticCurveTo(x + cx * len * 0.4 - nx * 0.6, y + sy * len * 0.4 - ny * 0.6, x, y);
  ctx.fill();
}

export function drawBamboo(ctx, rng, x, y, h, ink, alpha = 1) {
  const stalks = 3 + Math.floor(rng() * 4);
  for (let s = 0; s < stalks; s++) {
    const bx = x + (rng() - 0.5) * h * 0.35;
    const sh = h * (0.65 + rng() * 0.45);
    const lean = (rng() - 0.5) * 0.25;
    const w = 2.5 + rng() * 3;
    const shade = 0.45 + rng() * 0.45;
    let cy = y;
    let cx = bx;
    let seg = 0;
    while (y - cy < sh) {
      const sl = Math.max(8, (12 + rng() * 14) * (1 - seg * 0.03));
      const nx = cx + lean * sl;
      const ny = cy - sl;
      ctx.strokeStyle = rgba(ink, shade * alpha);
      ctx.lineWidth = w * (1 - (y - cy) / sh * 0.5);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 1.5);
      ctx.lineTo(nx, ny + 1.5);
      ctx.stroke();
      if ((y - cy) / sh > 0.45 && rng() < 0.6) {
        const n = 2 + Math.floor(rng() * 3);
        const side = rng() < 0.5 ? -1 : 1;
        for (let k = 0; k < n; k++) {
          const ang = Math.PI / 2 + side * (0.5 + rng() * 0.9);
          leaf(ctx, nx, ny, ang + Math.PI * (side > 0 ? 0 : 0), 12 + rng() * 16, 2.2 + rng() * 1.5, rgba(ink, (0.55 + rng() * 0.35) * alpha));
        }
      }
      cx = nx;
      cy = ny;
      seg++;
    }
  }
}

// 花枝：自画面边缘斜伸而入
export function drawBlossomBranch(ctx, rng, W, H, side, ink, { petal, white = false, alpha = 1 }) {
  const x0 = side < 0 ? -10 : W + 10;
  const y0 = H * (0.18 + rng() * 0.22);
  const ang0 = side < 0 ? 0.25 + rng() * 0.35 : Math.PI - 0.25 - rng() * 0.35;
  const len = Math.min(W, H) * 0.5;
  const spots = [];
  const grow = (px, py, ang, l, w, depth) => {
    const br = wobblyPath(rng, px, py, ang, l, 7, 0.5);
    brushStroke(ctx, br, (q) => w * (1 - q * 0.7), rgba(ink, 0.88 * alpha));
    for (let i = 2; i < br.length; i++) if (rng() < 0.45) spots.push(br[i]);
    const end = br[br.length - 1];
    spots.push(end);
    if (depth <= 0) return;
    const kids = 2;
    for (let i = 0; i < kids; i++) {
      const a = ang + (i ? 1 : -1) * (0.35 + rng() * 0.5);
      const at = br[3 + Math.floor(rng() * 4)];
      grow(at[0], at[1], a, l * (0.5 + rng() * 0.2), w * 0.55, depth - 1);
    }
  };
  grow(x0, y0, ang0, len, Math.min(W, H) * 0.016, 3);
  for (const s of spots) {
    if (rng() < 0.25) continue;
    const r = 3 + rng() * 3;
    const rot = rng() * Math.PI;
    for (let p = 0; p < 5; p++) {
      const a = rot + (p / 5) * Math.PI * 2;
      const px = s[0] + Math.cos(a) * r * 0.9;
      const py = s[1] + Math.sin(a) * r * 0.9;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.62, 0, Math.PI * 2);
      if (white) {
        ctx.fillStyle = `rgba(252,250,244,${0.95 * alpha})`;
        ctx.fill();
        ctx.strokeStyle = rgba(ink, 0.55 * alpha);
        ctx.lineWidth = 0.7;
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(petal, (0.55 + rng() * 0.35) * alpha);
        ctx.fill();
      }
    }
    ctx.fillStyle = rgba([150, 110, 30], 0.9 * alpha);
    for (let d = 0; d < 4; d++) {
      ctx.beginPath();
      ctx.arc(s[0] + (rng() - 0.5) * r, s[1] + (rng() - 0.5) * r, 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ---------- 建筑 ----------

export function drawPavilion(ctx, rng, x, y, s, ink, { tiers = 1, alpha = 1 } = {}) {
  ctx.fillStyle = rgba(ink, 0.75 * alpha);
  ctx.fillRect(x - s * 0.55, y - s * 0.08, s * 1.1, s * 0.08);
  let base = y - s * 0.08;
  for (let t = 0; t < tiers; t++) {
    const k = 1 - t * 0.28;
    const ph = s * 0.42 * k;
    ctx.strokeStyle = rgba(ink, 0.8 * alpha);
    ctx.lineWidth = Math.max(1, s * 0.035);
    for (const px of [-0.38, -0.13, 0.13, 0.38]) {
      ctx.beginPath();
      ctx.moveTo(x + px * s * k, base);
      ctx.lineTo(x + px * s * k, base - ph);
      ctx.stroke();
    }
    const rb = base - ph;
    const rw = s * 0.75 * k;
    const rh = s * 0.32 * k;
    ctx.fillStyle = rgba(ink, 0.88 * alpha);
    ctx.beginPath();
    ctx.moveTo(x - rw, rb - rh * 0.35);
    ctx.quadraticCurveTo(x - rw * 0.55, rb + rh * 0.05, x - rw * 0.25, rb - rh * 0.7);
    ctx.lineTo(x, rb - rh * 1.05);
    ctx.lineTo(x + rw * 0.25, rb - rh * 0.7);
    ctx.quadraticCurveTo(x + rw * 0.55, rb + rh * 0.05, x + rw, rb - rh * 0.35);
    ctx.quadraticCurveTo(x + rw * 0.6, rb + rh * 0.15, x, rb + rh * 0.08);
    ctx.quadraticCurveTo(x - rw * 0.6, rb + rh * 0.15, x - rw, rb - rh * 0.35);
    ctx.fill();
    base = rb - rh * 0.55;
  }
  ctx.beginPath();
  ctx.arc(x, base - s * 0.08, s * 0.04, 0, Math.PI * 2);
  ctx.fill();
}

export function drawCottage(ctx, rng, x, y, s, ink, paper, alpha = 1) {
  const w = s * 1.1;
  const h = s * 0.45;
  ctx.fillStyle = paper;
  ctx.fillRect(x - w / 2, y - h, w, h);
  ctx.strokeStyle = rgba(ink, 0.7 * alpha);
  ctx.lineWidth = 1;
  ctx.strokeRect(x - w / 2, y - h, w, h);
  ctx.fillStyle = rgba(ink, 0.6 * alpha);
  ctx.fillRect(x - w * 0.12, y - h * 0.7, w * 0.2, h * 0.7);
  ctx.fillStyle = rgba(ink, 0.82 * alpha);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.68, y - h + 2);
  ctx.lineTo(x - w * 0.32, y - h - s * 0.42);
  ctx.lineTo(x + w * 0.36, y - h - s * 0.42);
  ctx.lineTo(x + w * 0.68, y - h + 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,232,215,0.35)';
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.6 + t * w * 1.1, y - h);
    ctx.lineTo(x - w * 0.3 + t * w * 0.62, y - h - s * 0.4);
    ctx.stroke();
  }
}

export function drawBridge(ctx, x, y, span, ink, alpha = 1) {
  const rise = span * 0.32;
  ctx.strokeStyle = rgba(ink, 0.85 * alpha);
  ctx.lineWidth = Math.max(2, span * 0.04);
  ctx.beginPath();
  ctx.moveTo(x - span * 0.65, y);
  ctx.quadraticCurveTo(x, y - rise * 1.5, x + span * 0.65, y);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.5, span * 0.025);
  ctx.beginPath();
  ctx.moveTo(x - span * 0.4, y + 2);
  ctx.quadraticCurveTo(x, y - rise * 1.05, x + span * 0.4, y + 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  for (let i = -3; i <= 3; i++) {
    const t = i / 3.5;
    const bx = x + t * span * 0.55;
    const by = y - rise * 0.75 * (1 - t * t) - 1;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by - span * 0.07);
    ctx.stroke();
  }
  // 倒影成环
  ctx.strokeStyle = rgba(ink, 0.18 * alpha);
  ctx.lineWidth = Math.max(1.5, span * 0.025);
  ctx.beginPath();
  ctx.moveTo(x - span * 0.4, y + 4);
  ctx.quadraticCurveTo(x, y + rise * 0.9, x + span * 0.4, y + 4);
  ctx.stroke();
}

export function drawFigure(ctx, x, y, s, ink, alpha = 1, staff = true) {
  ctx.fillStyle = rgba(ink, 0.85 * alpha);
  ctx.beginPath();
  ctx.moveTo(x - s * 0.22, y);
  ctx.quadraticCurveTo(x - s * 0.16, y - s * 0.6, x, y - s * 0.78);
  ctx.quadraticCurveTo(x + s * 0.16, y - s * 0.6, x + s * 0.2, y);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y - s * 0.86, s * 0.09, 0, Math.PI * 2);
  ctx.fill();
  if (staff) {
    ctx.strokeStyle = rgba(ink, 0.8 * alpha);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + s * 0.28, y + 1);
    ctx.lineTo(x + s * 0.18, y - s * 0.85);
    ctx.stroke();
  }
}

// 篆印
export function drawSeal(ctx, x, y, size, text, font) {
  ctx.save();
  ctx.fillStyle = 'rgba(178,42,32,0.88)';
  const r = size * 0.12;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, r);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.font = `${size * 0.42}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  ctx.fillText(chars[0] || '', x + size / 2, y + size * 0.29);
  ctx.fillText(chars[1] || '', x + size / 2, y + size * 0.72);
  ctx.restore();
}

// 瘦马（可带骑者），dir: 1 朝右，-1 朝左
export function drawHorse(ctx, x, y, s, ink, { dir = 1, rider = false, alpha = 1 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.fillStyle = rgba(ink, 0.85 * alpha);
  ctx.strokeStyle = rgba(ink, 0.85 * alpha);
  ctx.lineCap = 'round';
  // 腿：瘦长，前后各一对，略带行走姿态
  ctx.lineWidth = Math.max(1, s * 0.055);
  const legs = [[-0.32, -0.04], [-0.22, 0.06], [0.26, -0.05], [0.36, 0.05]];
  for (const [lx, sw] of legs) {
    ctx.beginPath();
    ctx.moveTo(lx * s, -s * 0.52);
    ctx.quadraticCurveTo((lx + sw) * s, -s * 0.25, (lx + sw * 1.6) * s, 0);
    ctx.stroke();
  }
  // 躯干：瘦，背微塌
  ctx.beginPath();
  ctx.moveTo(-s * 0.42, -s * 0.55);
  ctx.quadraticCurveTo(-s * 0.1, -s * 0.72, s * 0.34, -s * 0.66);
  ctx.quadraticCurveTo(s * 0.46, -s * 0.55, s * 0.36, -s * 0.46);
  ctx.quadraticCurveTo(0, -s * 0.4, -s * 0.38, -s * 0.46);
  ctx.closePath();
  ctx.fill();
  // 颈与头：低垂
  ctx.beginPath();
  ctx.moveTo(s * 0.3, -s * 0.66);
  ctx.quadraticCurveTo(s * 0.5, -s * 0.8, s * 0.58, -s * 0.62);
  ctx.lineTo(s * 0.7, -s * 0.48);
  ctx.quadraticCurveTo(s * 0.66, -s * 0.42, s * 0.6, -s * 0.47);
  ctx.quadraticCurveTo(s * 0.48, -s * 0.56, s * 0.38, -s * 0.5);
  ctx.closePath();
  ctx.fill();
  // 尾
  ctx.lineWidth = Math.max(1, s * 0.04);
  ctx.beginPath();
  ctx.moveTo(-s * 0.42, -s * 0.56);
  ctx.quadraticCurveTo(-s * 0.58, -s * 0.48, -s * 0.54, -s * 0.22);
  ctx.stroke();
  if (rider) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, -s * 0.66);
    ctx.quadraticCurveTo(-s * 0.08, -s * 1.0, s * 0.02, -s * 1.08);
    ctx.quadraticCurveTo(s * 0.12, -s * 0.95, s * 0.1, -s * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 0.03, -s * 1.15, s * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 1.2);
    ctx.lineTo(s * 0.16, -s * 1.2);
    ctx.lineTo(s * 0.03, -s * 1.28);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// 荷叶荷花：叶以透视压扁的墨团表现，花为粉色尖瓣
export function drawLotus(ctx, rng, cx, cy, spread, count, ink, { blossom = true, alpha = 1, leafInk = [48, 76, 58] } = {}) {
  const items = Array.from({ length: count }, () => {
    const dx = rng.gauss() * spread;
    const dy = rng.gauss() * spread * 0.18;
    return { x: cx + dx, y: cy + dy, r: spread * (0.12 + rng() * 0.12) };
  }).sort((a, b) => a.y - b.y);
  for (const l of items) {
    const tall = rng() < 0.35;
    const ly = tall ? l.y - l.r * (1 + rng() * 1.5) : l.y;
    if (tall) {
      ctx.strokeStyle = rgba(leafInk, 0.6 * alpha);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.quadraticCurveTo(l.x + l.r * 0.2, (l.y + ly) / 2, l.x, ly);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(l.x, ly, 0, l.x, ly, l.r);
    g.addColorStop(0, rgba(leafInk, 0.75 * alpha));
    g.addColorStop(0.8, rgba(leafInk, 0.55 * alpha));
    g.addColorStop(1, rgba(leafInk, 0.15 * alpha));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(l.x, ly, l.r, l.r * (tall ? 0.5 : 0.3), (rng() - 0.5) * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(ink, 0.25 * alpha);
    ctx.lineWidth = 0.6;
    for (let v = 0; v < 6; v++) {
      const a = (v / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(l.x, ly);
      ctx.lineTo(l.x + Math.cos(a) * l.r * 0.85, ly + Math.sin(a) * l.r * (tall ? 0.42 : 0.25));
      ctx.stroke();
    }
  }
  if (!blossom) return;
  const flowers = Math.max(1, Math.round(count / 3));
  for (let i = 0; i < flowers; i++) {
    const l = items[Math.floor(rng() * items.length)];
    const fx = l.x + (rng() - 0.5) * l.r * 2;
    const fy = l.y - l.r * (1.6 + rng() * 1.6);
    ctx.strokeStyle = rgba(leafInk, 0.7 * alpha);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.quadraticCurveTo(fx + l.r * 0.3, (fy + l.y) / 2, fx, fy);
    ctx.stroke();
    const pr = l.r * (0.55 + rng() * 0.25);
    for (let k = -2; k <= 2; k++) {
      const a = -Math.PI / 2 + k * 0.42;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = `rgba(222,120,140,${(0.65 + Math.abs(k) * 0.08) * alpha})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-pr * 0.42, -pr * 0.55, 0, -pr);
      ctx.quadraticCurveTo(pr * 0.42, -pr * 0.55, 0, 0);
      ctx.fill();
      ctx.restore();
    }
  }
}

// 坡脚石：几块圆中带方的石头挨着，先以纸色衬底，再上淡墨（上浓下淡），
// 勾出外廓，石面加两三道短皴，石顶点苔；石脚两三道水纹
export function drawRocks(ctx, rng, x, y, s, ink, paper, { count = 3, dir = 1, alpha = 1, water = true, moss = true, snowy = false } = {}) {
  const rocks = [];
  for (let i = 0; i < count; i++) {
    const r = s * (i === 0 ? 1 : 0.45 + rng() * 0.4);
    rocks.push({ x: x + dir * (i === 0 ? 0 : (0.75 + rng() * 0.5) * s * i * 0.8), r, h: r * (0.78 + rng() * 0.32) });
  }
  // 后画大石，小石压在前面
  rocks.sort((a, b) => b.r - a.r);
  for (const k of rocks) {
    const n = 7;
    const pts = [];
    // 一条从左脚起、经石顶、到右脚止的折线，顶部偏向一侧
    const lean = (rng() - 0.5) * 0.5;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ang = Math.PI * (1 - t);
      const bump = 1 + (rng() - 0.5) * 0.22;
      pts.push([k.x + Math.cos(ang) * k.r * bump + lean * k.r * Math.sin(ang), y - Math.sin(ang) * k.h * bump]);
    }
    pts[0][1] = y;
    pts[n][1] = y;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [px, py] = pts[i - 1];
        const [qx, qy] = pts[i];
        ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
      }
      ctx.lineTo(pts[n][0], pts[n][1]);
      ctx.closePath();
    };
    ctx.fillStyle = paper;
    ctx.globalAlpha = alpha;
    path();
    ctx.fill();
    const g = ctx.createLinearGradient(0, y - k.h, 0, y);
    // 雪中石顶留白，墨积在下半
    g.addColorStop(0, rgba(ink, (snowy ? 0.03 : 0.34) * alpha));
    g.addColorStop(1, rgba(ink, (snowy ? 0.3 : 0.1) * alpha));
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    path();
    ctx.fill();
    // 石分三面：一道从石顶斜下的分界，背光那面再罩一层墨
    const top = pts[Math.round(n / 2 + (lean > 0 ? -1 : 1))];
    const foot = [k.x + dir * k.r * (0.1 + rng() * 0.2), y];
    ctx.save();
    path();
    ctx.clip();
    ctx.fillStyle = rgba(ink, (snowy ? 0.12 : 0.2) * alpha);
    ctx.beginPath();
    ctx.moveTo(top[0], top[1] - 2);
    ctx.quadraticCurveTo(top[0] + dir * k.r * 0.05, (top[1] + y) / 2, foot[0], foot[1] + 2);
    ctx.lineTo(k.x + dir * k.r * 2, y + 2);
    ctx.lineTo(k.x + dir * k.r * 2, top[1] - k.h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    brushStroke(ctx, [top, [top[0] + dir * k.r * 0.05, (top[1] + y) / 2], foot], (t) => Math.max(0.5, k.r * 0.06 * (1 - t * 0.8)), rgba(ink, 0.5 * alpha));
    // 外廓：上缘粗重、两脚收细
    brushStroke(ctx, pts, (t) => Math.max(0.6, k.r * 0.1 * Math.sin(Math.PI * (0.12 + t * 0.76))), rgba(ink, 0.66 * alpha));
    // 石面短皴：从顶向下的弯笔
    ctx.lineCap = 'round';
    for (let j = 0; j < 3; j++) {
      const sx = k.x + (rng() - 0.5) * k.r * 1.1;
      const sy = y - k.h * (0.55 + rng() * 0.3);
      ctx.strokeStyle = rgba(ink, (0.25 + rng() * 0.2) * alpha);
      ctx.lineWidth = 0.6 + rng() * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + (rng() - 0.5) * k.r * 0.3, sy + k.h * 0.25, sx + (rng() - 0.3) * k.r * 0.35, sy + k.h * (0.35 + rng() * 0.2));
      ctx.stroke();
    }
    if (moss && !snowy) {
      for (let j = 0; j < 3 + rng() * 3; j++) {
        const t = 0.25 + rng() * 0.5;
        const p = pts[Math.round(t * n)];
        ctx.fillStyle = rgba(ink, (0.6 + rng() * 0.3) * alpha);
        ctx.beginPath();
        ctx.ellipse(p[0] + (rng() - 0.5) * 4, p[1] + 1, 1 + rng() * k.r * 0.05, 0.8 + rng() * k.r * 0.03, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (water) {
    ctx.lineCap = 'round';
    for (let j = 0; j < 3; j++) {
      const w = s * (1.6 - j * 0.35) * (0.8 + rng() * 0.4);
      const cx = x + dir * s * 0.5 + (rng() - 0.5) * s * 0.6;
      ctx.strokeStyle = rgba(ink, (0.32 - j * 0.08) * alpha);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, y + 2 + j * s * 0.16);
      ctx.quadraticCurveTo(cx, y + 1 + j * s * 0.16 + (rng() - 0.5) * 2, cx + w / 2, y + 2 + j * s * 0.16);
      ctx.stroke();
    }
  }
}

// 一丛水草或坡草：几片细叶从一处生出，向外弯垂，尖细根粗
export function drawReeds(ctx, rng, x, y, h, color, { blades = 7, lean = 0, alpha = 0.75 } = {}) {
  for (let i = 0; i < blades; i++) {
    const t = blades > 1 ? i / (blades - 1) - 0.5 : 0;
    const len = h * (0.55 + rng() * 0.5) * (1 - Math.abs(t) * 0.5);
    const ang = -Math.PI / 2 + t * 1.5 + lean + (rng() - 0.5) * 0.25;
    const droop = (t + lean * 0.6 + (rng() - 0.5) * 0.2) * len * 0.5;
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const u = k / 8;
      pts.push([x + t * 4 + Math.cos(ang) * len * u + droop * u * u, y + Math.sin(ang) * len * u + Math.abs(droop) * u * u * 0.6]);
    }
    brushStroke(ctx, pts, (u) => Math.max(0.35, h * 0.045 * (1 - u)), rgba(color, alpha * (0.7 + rng() * 0.3)));
  }
}
