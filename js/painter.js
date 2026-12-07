// 场景：把解析出的意象排布成一幅会呼吸的水墨画。
import { mulberry32, clamp, easeOut } from './rng.js';
import { placeColophons, signature } from './colophon.js';
import {
  rgba, makeRidge, paintMountain, drawPine, drawLeafTree, drawBamboo, drawBlossomBranch,
  drawPavilion, drawCottage, drawBridge, drawFigure, drawSeal, brushStroke, drawHorse, drawLotus,
  drawRocks, drawReeds,
} from './brush.js';

export const FONT = '"Ma Shan Zheng","Zhi Mang Xing","STKaiti","KaiTi","Kaiti SC","楷体",serif';

const PALETTES = {
  day: { top: [236, 230, 214], bottom: [244, 238, 224], ink: [30, 28, 26] },
  dawn: { top: [240, 220, 210], bottom: [245, 236, 224], ink: [36, 30, 32] },
  dusk: { top: [232, 204, 168], bottom: [243, 232, 211], ink: [40, 30, 24] },
  night: { top: [176, 182, 188], bottom: [222, 221, 212], ink: [22, 24, 30] },
  snow: { top: [200, 203, 200], bottom: [236, 235, 228], ink: [26, 28, 32] },
  desert: { top: [234, 214, 176], bottom: [242, 228, 200], ink: [62, 42, 26] },
};

const TINTS = {
  spring: [72, 128, 96],
  summer: [56, 112, 110],
  autumn: [176, 96, 44],
  winter: null,
  desert: [178, 128, 64],
};

// 每幅画约十几张离屏画布：按总像素限制清晰度，避免高分屏 / 手机显存吃紧
export function pickDpr(W, H, budget = 4.2e6) {
  return Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget / (W * H))));
}

// 一幅画：在自己的离屏画布（frame）上作画，由 Stage 合成到屏幕，也可直接导出。
export class Scene {
  constructor(parsed, meta = {}, opts = {}) {
    const {
      width, height, dpr, instant = false, seal = true, vignette = true, horizon = null, watermark = false, inset = 0, stamps = [], colophons = [],
    } = opts;
    this.parsed = parsed;
    this.meta = meta;
    // inset：长卷里两侧各有一段与邻画交融的云雾带，题字与日月要避开它
    this.opts = { seal, vignette, horizon, watermark, inset };
    this.W = width;
    this.H = height;
    this.dpr = dpr || pickDpr(width, height);
    this.frame = document.createElement('canvas');
    this.ctx = this.frame.getContext('2d');
    this.items = [];
    // instant：直接呈现完成的画（尺寸变化、导出时），不播放落笔动画
    this.instant = instant;
    this.t0 = null; // 第一次绘制时才开始计时：长卷里的段落要等进入视野才落笔
    this.merged = false;
    this.pointer = { x: -1e4, y: -1e4, active: false };
    this.ripples = [];
    this.drops = [];
    // 吹气：gust 为此刻风力（0–1），gx 为风累计吹动的距离；flurry 为被风卷起的花叶
    this.gust = 0;
    this.gx = 0;
    this.flurry = [];
    this.lastT = null;
    // 钤印：读者自己盖上的印，坐标为画幅比例；已有的直接呈现，新盖的有一下按压
    this.stamps = stamps.map((st) => ({ ...st, t0: -10 }));
    // 题跋：链接里带来的，在画落成后一则则写上；即时呈现（导出、改尺寸）则直接显出
    this.colophons = colophons.map((c, i) => ({ ...c, t0: instant ? -10 : 3.4 + i * 1.4 }));
    this.build();
    this.buildInteractive();
  }

  // 释放所有离屏画布的显存
  destroy() {
    for (const it of this.items) if (it.canvas) it.canvas.width = it.canvas.height = 0;
    this.items = [];
    this.frame.width = this.frame.height = 0;
  }

  // ---------- 构图 ----------
  layer(z, delay, dur = 1.4) {
    const c = document.createElement('canvas');
    c.width = this.pw;
    c.height = this.ph;
    const ctx = c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.items.push({ z, delay, dur, canvas: c });
    return ctx;
  }

  dynamic(z, delay, draw, dur = 1.6) {
    this.items.push({ z, delay, dur, draw });
  }

  build() {
    const { parsed } = this;
    const { tags, time, season, mood } = parsed;
    const { W, H, dpr } = this;
    this.pw = Math.round(W * dpr);
    this.ph = Math.round(H * dpr);
    this.frame.width = this.pw;
    this.frame.height = this.ph;
    this.items = [];
    const rng = mulberry32(parsed.seed);
    this.rng = rng;
    // 细处（纸晕、山褶、坡石、水草）另用一路随机数：添了细节，构图仍与原来一样
    const detail = mulberry32(parsed.seed ^ 0x2c1b3c6d);
    this.detail = detail;
    const U = Math.min(W, H * 1.4); // 构图基准尺度

    const winter = season === 'winter' || tags.snow;
    let palKey = time;
    if (tags.desert) palKey = 'desert';
    else if (winter && time !== 'night' && time !== 'dusk') palKey = 'snow';
    const pal = PALETTES[palKey];
    const ink = pal.ink;
    this.ink = ink;
    this.pal = pal;
    const paperRGB = pal.bottom;
    this.paperRGB = paperRGB;
    const tint = tags.desert ? TINTS.desert : season ? TINTS[season] : null;
    const wind = tags.wind ? 1 : 0.35;
    this.wind = wind;

    // ---- 纸 ----
    const paper = this.layer(0, 0, 0.6);
    const sky = paper.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, rgba(pal.top, 1));
    sky.addColorStop(0.65, rgba(pal.bottom, 1));
    sky.addColorStop(1, rgba(pal.bottom, 1));
    paper.fillStyle = sky;
    paper.fillRect(0, 0, W, H);
    // 宣纸的晕：几团极淡的深浅斑，大小不一，像纸受过潮、墨气渗过
    for (let i = 0; i < 9; i++) {
      const x = detail() * W;
      const y = detail() * H;
      const r = Math.max(W, H) * (0.08 + detail() * 0.22);
      const g = paper.createRadialGradient(x, y, 0, x, y, r);
      const c = detail() < 0.65 ? ink : [255, 255, 250];
      const a = c === ink ? 0.012 + detail() * 0.016 : 0.05 + detail() * 0.05;
      g.addColorStop(0, rgba(c, a));
      g.addColorStop(0.6, rgba(c, a * 0.45));
      g.addColorStop(1, rgba(c, 0));
      paper.fillStyle = g;
      paper.fillRect(x - r, y - r, r * 2, r * 2);
    }
    this.grain(paper.canvas, rng);
    for (let i = 0; i < 260; i++) {
      paper.strokeStyle = rgba(ink, 0.018 + rng() * 0.02);
      paper.lineWidth = 0.5;
      const x = rng() * W;
      const y = rng() * H;
      paper.beginPath();
      paper.moveTo(x, y);
      paper.quadraticCurveTo(x + (rng() - 0.5) * 30, y + (rng() - 0.5) * 30, x + (rng() - 0.5) * 50, y + (rng() - 0.5) * 50);
      paper.stroke();
    }
    const paperPattern = paper.createPattern(paper.canvas, 'no-repeat');
    paperPattern.setTransform(new DOMMatrix().scale(1 / dpr));
    this.paperCanvas = paper.canvas;

    // ---- 构图参数 ----
    const hasWater = tags.water;
    const jitter = rng();
    const horizon = this.opts.horizon ?? (tags.desert ? 0.66 : 0.55 + jitter * 0.05);
    const waterY = hasWater ? H * horizon : null;
    const groundY = hasWater ? waterY : H * 0.8;
    const bankSide = rng() < 0.5 ? -1 : 1;
    // 题字在岸的对侧，日月再与题字相对，留出呼吸的空白
    const textSide = hasWater ? -bankSide : 1;
    const ins = this.opts.inset;
    const skyX = textSide > 0 ? ins + (W - 2 * ins) * (0.12 + rng() * 0.22) : ins + (W - 2 * ins) * (0.66 + rng() * 0.2);
    this.layout = { waterY, groundY, bankSide, textSide };

    // ---- 日 / 月 ----
    if (tags.moon || tags.sun || tags.sunset) {
      const L = this.layer(2, 0.3);
      const useSun = (tags.sun || tags.sunset) && !(tags.moon && time === 'night');
      let sy = H * (0.13 + rng() * 0.07);
      if (useSun && tags.sunset) sy = groundY - H * 0.1;
      if (!useSun && tags.moonset) sy = groundY - H * 0.16;
      const r = U * (useSun && tags.sunset ? 0.055 : 0.045);
      this.skyBody = { x: skyX, y: sy, r, sun: useSun };
      if (useSun) {
        const glow = L.createRadialGradient(skyX, sy, r * 0.5, skyX, sy, r * 4);
        glow.addColorStop(0, 'rgba(214,92,56,0.22)');
        glow.addColorStop(1, 'rgba(214,92,56,0)');
        L.fillStyle = glow;
        L.fillRect(0, 0, W, H);
        L.fillStyle = 'rgba(196,58,40,0.86)';
        L.beginPath();
        L.arc(skyX, sy, r, 0, Math.PI * 2);
        L.fill();
      } else {
        // 烘云托月：月亮留白，周围以淡墨烘染
        const halo = L.createRadialGradient(skyX, sy, r * 1.05, skyX, sy, r * 5);
        halo.addColorStop(0, rgba(ink, time === 'night' ? 0.16 : 0.1));
        halo.addColorStop(1, rgba(ink, 0));
        L.fillStyle = halo;
        L.fillRect(0, 0, W, H);
        const glow = L.createRadialGradient(skyX, sy, r * 0.2, skyX, sy, r * 1.6);
        glow.addColorStop(0, 'rgba(255,253,244,1)');
        glow.addColorStop(0.6, 'rgba(252,248,236,0.95)');
        glow.addColorStop(1, 'rgba(252,248,236,0)');
        L.fillStyle = glow;
        L.beginPath();
        L.arc(skyX, sy, r * 1.6, 0, Math.PI * 2);
        L.fill();
        L.strokeStyle = rgba(ink, 0.12);
        L.lineWidth = 1;
        L.beginPath();
        L.arc(skyX, sy, r, 0, Math.PI * 2);
        L.stroke();
      }
    }

    // ---- 星 ----
    if (tags.star || (time === 'night' && !tags.rain && !tags.snow && !tags.cloud)) {
      const stars = Array.from({ length: tags.star ? 110 : 35 }, () => ({
        x: rng() * W, y: rng() * H * 0.45, r: 0.5 + rng() * 1.3, f: 0.5 + rng() * 2, p: rng() * 6,
      }));
      if (tags.star && /银河|河汉/.test(parsed.text)) {
        for (let i = 0; i < 260; i++) {
          const t = rng();
          stars.push({ x: W * (0.1 + t * 0.8), y: H * (0.42 - t * 0.38) + rng.gauss() * 26, r: 0.4 + rng() * 0.9, f: 1 + rng() * 2, p: rng() * 6 });
        }
      }
      this.dynamic(1, 0.6, (ctx, t, a) => {
        for (const s of stars) {
          const tw = 0.35 + 0.65 * Math.pow(Math.sin(t * s.f + s.p), 2);
          ctx.fillStyle = `rgba(255,252,240,${0.85 * tw * a})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // ---- 山 ----
    const bigMountains = tags.mountain || tags.waterfall || tags.pavilion;
    const dunes = tags.desert;
    const layers = [];
    if (dunes) {
      layers.push({ height: H * 0.06, peaks: 3, alpha: 0.22, width: [0.25, 0.45], rough: 0.004, sharp: 0.6 });
      layers.push({ height: H * 0.09, peaks: 3, alpha: 0.38, width: [0.2, 0.4], rough: 0.004, sharp: 0.6 });
    } else if (bigMountains) {
      const nearSpread = bankSide < 0 ? [0.5, 1.05] : [-0.05, 0.5];
      layers.push({ height: H * 0.38, peaks: 4, alpha: 0.24, width: [0.06, 0.16], blur: 1.6 });
      layers.push({ height: H * 0.3, peaks: 3, alpha: 0.45, width: [0.07, 0.17], cun: 120, folds: 1, trees: 4 });
      layers.push({ height: H * 0.26, peaks: 2, alpha: 0.78, width: [0.06, 0.14], cun: 380, moss: 55, spread: nearSpread, near: true, folds: 2, trees: 3 });
    } else {
      layers.push({ height: H * 0.12, peaks: 4, alpha: 0.18, width: [0.1, 0.25], blur: 1.4 });
      layers.push({ height: H * 0.1, peaks: 3, alpha: 0.32, width: [0.12, 0.3], cun: 40, folds: 1, trees: 5 });
    }
    this.ridges = [];
    layers.forEach((spec, i) => {
      const baseY = groundY + (hasWater ? 2 : -H * 0.04 * i);
      const ridge = makeRidge(rng, W, {
        baseY,
        height: spec.height,
        peaks: spec.peaks,
        spread: spec.spread,
        width: spec.width,
        rough: spec.rough || 0.012,
        sharp: spec.sharp || 1,
      });
      this.ridges.push(ridge);
      const z = 10 + i * 10;
      const L = this.layer(z, 0.35 + i * 0.55, 1.6);
      // 远山先在清晰的画布上画好，再整体模糊一次（逐笔模糊会极慢）
      const target = spec.blur ? this.scratch() : L;
      paintMountain(target, rng, ridge, {
        paperPattern,
        detail: this.detail,
        ink,
        alpha: spec.alpha,
        bottomY: baseY + 2,
        cun: spec.cun || 0,
        moss: winter ? 0 : spec.moss || 0,
        snowy: winter && !dunes,
        folds: dunes ? 0 : spec.folds || 0,
        trees: dunes ? 0 : spec.trees || 0,
        tint: i > 0 || dunes ? tint : null,
      });
      if (spec.blur) {
        L.save();
        L.setTransform(1, 0, 0, 1, 0, 0);
        L.filter = `blur(${spec.blur * this.dpr}px)`;
        L.drawImage(target.canvas, 0, 0);
        L.restore();
      }
      // 山脚雾带
      this.mistBand(L, paperPattern, baseY - H * 0.07, baseY - H * 0.01, hasWater ? baseY + 1 : baseY + H * 0.08);
      // 云雾在山腰流动
      this.addMist(z + 2, rng, {
        count: (tags.cloud ? 4 : 2) + (mood === 'sad' ? 1 : 0),
        y0: baseY - spec.height * (tags.cloud ? 0.9 : 0.5),
        y1: baseY - spec.height * 0.05,
        delay: 0.8 + i * 0.5,
      });
    });

    // ---- 瀑布 ----
    if (tags.waterfall && this.ridges.length >= 3) {
      const near = this.ridges[2];
      const c = near.centers[0];
      const fx = clamp(c.x + c.w * 0.35 * (c.x > W / 2 ? -1 : 1), W * 0.12, W * 0.62);
      const top = near.at(fx) + H * 0.025;
      const bottom = groundY;
      const fw = Math.max(10, U * 0.028);
      const L = this.layer(32, 1.6);
      L.fillStyle = paperPattern;
      L.beginPath();
      L.moveTo(fx - fw * 0.4, top);
      L.lineTo(fx + fw * 0.4, top);
      L.lineTo(fx + fw * 0.8, bottom);
      L.lineTo(fx - fw * 0.8, bottom);
      L.closePath();
      L.fill();
      L.strokeStyle = rgba(ink, 0.14);
      L.lineWidth = 0.8;
      L.stroke();
      const streaks = Array.from({ length: 26 }, () => ({ o: rng(), x: rng() - 0.5, l: 20 + rng() * 50, s: 80 + rng() * 80 }));
      this.dynamic(33, 1.9, (ctx, t, a) => {
        const span = bottom - top;
        ctx.lineWidth = 1;
        for (const s of streaks) {
          const y = top + ((s.o * span + t * s.s) % span);
          const k = (y - top) / span;
          const x = fx + s.x * fw * (0.8 + k * 0.8);
          ctx.strokeStyle = rgba(ink, 0.18 * a);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, Math.min(bottom, y + s.l));
          ctx.stroke();
        }
      });
      this.addMist(34, rng, { count: 3, y0: bottom - H * 0.05, y1: bottom, xs: [fx - W * 0.08, fx + W * 0.08], delay: 1.8, alphaMul: 1.3 });
    }

    // ---- 孤烟 ----
    if (tags.smoke) {
      const sx = W * (0.55 + rng() * 0.2);
      const sy0 = groundY - H * 0.02;
      const sh = H * 0.42;
      this.dynamic(34, 1.8, (ctx, t, a) => {
        for (let i = 0; i < 40; i++) {
          const k = i / 40;
          const y = sy0 - k * sh;
          const x = sx + Math.sin(k * 3 - t * 0.6) * k * k * 14 * (1 + this.wind) + k * k * this.gust * W * 0.16;
          ctx.fillStyle = rgba(ink, 0.16 * Math.pow(1 - k, 0.7) * a);
          ctx.beginPath();
          ctx.ellipse(x, y, 3 + k * 10, 6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // ---- 水 ----
    if (hasWater) this.buildWater(rng, waterY, paperPattern);

    // ---- 前景 ----
    this.buildForeground(rng, paperPattern, { winter, tint });

    // ---- 舟 ----
    if (tags.boat) this.buildBoat(rng, waterY);

    // ---- 鸟 ----
    this.buildBirds(rng);

    // ---- 天气 ----
    this.buildWeather(rng, { winter });

    // ---- 题字与印 ----
    this.buildInscription();
    this.buildColophons();

    if (this.opts.watermark) this.buildWatermark();

    // 暗角（长卷的各段不加，由舞台统一加，否则接缝处会出现暗带）
    if (!this.opts.vignette) {
      this.items.sort((a, b) => a.z - b.z);
      return;
    }
    const vig = this.layer(95, 0, 0.1);
    const vg = vig.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, rgba(ink, 0));
    vg.addColorStop(1, rgba(ink, 0.16));
    vig.fillStyle = vg;
    vig.fillRect(0, 0, W, H);

    this.items.sort((a, b) => a.z - b.z);
  }

  grain(canvas, rng) {
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 9;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n * 0.9;
    }
    ctx.putImageData(img, 0, 0);
  }

  scratch() {
    const c = document.createElement('canvas');
    c.width = this.pw;
    c.height = this.ph;
    const ctx = c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return ctx;
  }

  // 用纸本身画一条柔和的雾带，遮住后方山脚
  mistBand(ctx, pattern, y0, y1, y2) {
    const W = this.W;
    const t = this.scratch();
    const tmp = t.canvas;
    t.fillStyle = pattern;
    t.fillRect(0, y0, W, y2 - y0);
    t.globalCompositeOperation = 'destination-in';
    const g = t.createLinearGradient(0, y0, 0, y2);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(clamp((y1 - y0) / (y2 - y0)), 'rgba(0,0,0,0.92)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    t.fillStyle = g;
    t.fillRect(0, y0, W, y2 - y0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    ctx.restore();
  }

  addMist(z, rng, { count, y0, y1, xs = [0, this.W], delay, alphaMul = 1 }) {
    const p = this.paperRGB;
    const blobs = Array.from({ length: count }, () => ({
      x: xs[0] + rng() * (xs[1] - xs[0]),
      y: y0 + rng() * (y1 - y0),
      rx: this.W * (0.12 + rng() * 0.18),
      ry: this.H * (0.025 + rng() * 0.035),
      v: (4 + rng() * 8) * (rng() < 0.5 ? -1 : 1),
      a: (0.5 + rng() * 0.35) * alphaMul,
      ox: 0,
      oy: 0,
    }));
    this.dynamic(z, delay, (ctx, t, a) => {
      const W = this.W;
      const pt = this.pointer;
      for (const b of blobs) {
        const span = W + b.rx * 2;
        const x0 = ((b.x + t * b.v * (0.6 + this.wind) + this.gx * (0.6 + b.a * 0.6)) % span + span) % span - b.rx;
        const y0 = b.y + Math.sin(t * 0.2 + b.x) * 3;
        // 指针靠近时，雾团向两侧散开，离开后缓缓合拢
        let tx = 0;
        let ty = 0;
        if (pt.active) {
          const dx = x0 + b.ox - pt.x;
          const dy = (y0 + b.oy - pt.y) / (b.ry / b.rx);
          const d = Math.hypot(dx, dy);
          if (d < b.rx * 0.9) {
            const f = 1 - d / (b.rx * 0.9);
            tx = (dx / (d || 1)) * b.rx * 0.55 * f;
            ty = (dy / (d || 1)) * b.ry * 1.2 * f;
          }
        }
        b.ox += (tx - b.ox) * 0.06;
        b.oy += (ty - b.oy) * 0.06;
        const x = x0 + b.ox;
        ctx.save();
        ctx.translate(x, y0 + b.oy);
        ctx.scale(1, b.ry / b.rx);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, b.rx);
        // 风大时雾被吹薄
        const thin = 1 - this.gust * 0.5;
        g.addColorStop(0, rgba(p, clamp(b.a * a * thin)));
        g.addColorStop(0.6, rgba(p, clamp(b.a * a * 0.5 * thin)));
        g.addColorStop(1, rgba(p, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, b.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
  }

  buildWater(rng, waterY, paperPattern) {
    const { W, H, ink, parsed } = this;
    // 倒影：把已画好的山体翻转压扁，淡淡印在水里
    const L = this.layer(40, 1.5, 1.8);
    L.save();
    L.setTransform(1, 0, 0, 1, 0, 0);
    L.globalAlpha = 0.2;
    L.filter = 'blur(2px)';
    const py = waterY * this.dpr;
    for (const it of this.items) {
      if (!it.canvas || it.z < 2 || it.z >= 40) continue;
      L.save();
      L.translate(0, py);
      L.scale(1, -0.55);
      L.translate(0, -py);
      L.drawImage(it.canvas, 0, 0, this.pw, py, 0, 0, this.pw, py);
      L.restore();
    }
    L.restore();
    L.fillStyle = paperPattern;
    L.globalAlpha = 0.5;
    for (let i = 0; i < 40; i++) {
      const y = waterY + 4 + Math.pow(rng(), 1.3) * (H - waterY);
      L.fillRect(rng() * W - 40, y, 60 + rng() * W * 0.3, 1 + rng() * 2);
    }
    L.globalAlpha = 1;
    const wg = L.createLinearGradient(0, waterY, 0, H);
    wg.addColorStop(0, rgba(ink, 0.03));
    wg.addColorStop(1, rgba(ink, parsed.time === 'night' ? 0.16 : 0.08));
    L.fillStyle = wg;
    L.fillRect(0, waterY, W, H - waterY);
    L.strokeStyle = rgba(ink, 0.25);
    L.lineWidth = 0.8;
    for (let i = 0; i < 6; i++) {
      const x = rng() * W;
      L.beginPath();
      L.moveTo(x, waterY + 1);
      L.lineTo(x + 40 + rng() * 120, waterY + 1);
      L.stroke();
    }

    if (parsed.tags.lotus) {
      const P = this.layer(43, 2.0);
      const cx = W * (this.layout.bankSide < 0 ? 0.4 : 0.6);
      const blossom = parsed.season !== 'autumn' && parsed.season !== 'winter';
      // 秋荷叶黄，冬天只剩残荷枯叶
      const leafInk = { autumn: [104, 100, 62], winter: [96, 90, 80] }[parsed.season];
      drawLotus(P, rng, cx, waterY + (H - waterY) * 0.26, Math.min(W * 0.3, H * 0.4), /接天|满|无穷/.test(parsed.text) ? 26 : 14, ink, { blossom, leafInk });
    }

    if (parsed.tags.bridge) {
      const B = this.layer(42, 2.0);
      const bx = W * (this.layout.bankSide < 0 ? 0.62 : 0.38);
      drawBridge(B, bx, waterY + (H - waterY) * 0.18, Math.min(W, H) * 0.14, ink);
    }

    // 粼粼水纹与月影
    const ripples = Array.from({ length: 70 }, () => {
      const k = Math.pow(rng(), 0.8);
      return { x: rng() * W, y: waterY + 6 + k * (H - waterY - 6), l: 10 + k * 70 * rng() + 8, p: rng() * 6, a: 0.06 + k * 0.12 };
    });
    const body = this.skyBody;
    this.dynamic(45, 1.8, (ctx, t, a) => {
      ctx.lineCap = 'round';
      for (const r of ripples) {
        const dx = Math.sin(t * 0.35 + r.p) * 12 + this.gx * 0.25;
        const x0 = ((r.x + dx) % W + W) % W - r.l / 2;
        ctx.strokeStyle = rgba(ink, r.a * a * (1 + this.gust * 1.4));
        ctx.lineWidth = 1;
        ctx.beginPath();
        // 风过水面，波纹变密、起皱
        const chop = 1.5 + this.gust * 3 * Math.sin(t * 9 + r.p);
        ctx.moveTo(x0, r.y);
        ctx.quadraticCurveTo(x0 + r.l / 2, r.y - chop, x0 + r.l, r.y);
        ctx.stroke();
      }
      if (body) {
        const n = 14;
        for (let i = 0; i < n; i++) {
          const y = waterY + 8 + i * ((H - waterY) * 0.5) / n;
          const w = body.r * (1.4 - i / n) * (0.6 + 0.4 * Math.sin(t * 1.7 + i * 1.3));
          ctx.strokeStyle = body.sun ? `rgba(196,58,40,${0.35 * (1 - i / n) * a})` : `rgba(255,252,240,${0.75 * (1 - i / n) * a})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(body.x - w, y);
          ctx.lineTo(body.x + w, y);
          ctx.stroke();
        }
      }
    });
  }

  buildForeground(rng, paperPattern, { winter, tint }) {
    const { W, H, ink, parsed, layout } = this;
    const { tags, season } = parsed;
    const { waterY, bankSide } = layout;
    const U = Math.min(W, H * 1.4);

    // 地面：有水时是一侧的岸，无水时是横贯的坡
    let ground;
    if (waterY) {
      const bw = W * 0.42;
      const ridge = makeRidge(rng, W, {
        baseY: H + 4,
        height: tags.desert ? H * 0.12 : H - waterY + H * 0.08,
        peaks: 2,
        spread: bankSide < 0 ? [-0.05, 0.15] : [0.85, 1.05],
        width: [0.18, 0.26],
        rough: 0.01,
        sharp: 0.7,
      });
      ground = { ridge, x0: bankSide < 0 ? W * 0.03 : W - bw * 0.55, x1: bankSide < 0 ? bw * 0.55 : W * 0.97 };
    } else if (!tags.desert) {
      const ridge = makeRidge(rng, W, { baseY: H + 4, height: H * 0.17, peaks: 3, width: [0.15, 0.3], rough: 0.01, sharp: 0.7 });
      ground = { ridge, x0: W * 0.05, x1: W * 0.6 };
    }
    const fg = this.layer(50, 2.1, 1.6);
    if (ground) {
      paintMountain(fg, rng, ground.ridge, {
        paperPattern, ink, alpha: 0.92, bottomY: H + 10, cun: 260, moss: winter ? 0 : 40, snowy: winter, tint, edge: 1.2, folds: tags.desert ? 0 : 2, detail: this.detail,
      });
    }
    if (!ground) return;
    const surf = (x) => ground.ridge.at(x) + 3;
    if (!tags.desert) this.buildShore(this.detail, fg, ground, paperPattern, { winter, U });
    const highest = () => {
      let bx = ground.x0;
      let by = Infinity;
      for (let x = ground.x0; x <= ground.x1; x += 4) {
        const y = surf(x);
        if (y < by) {
          by = y;
          bx = x;
        }
      }
      return [bx, by];
    };
    const [hx] = highest();
    const spot = (offset) => {
      const x = clamp(hx + offset, ground.x0, ground.x1);
      return [x, surf(x)];
    };
    const treeH = U * 0.28;
    const inward = -bankSide || (rng() < 0.5 ? 1 : -1);

    // 建筑
    if (tags.pavilion && !tags.mountain) {
      const [x, y] = spot(inward * U * 0.14);
      drawPavilion(fg, rng, x, y, U * 0.06, ink, { tiers: /楼|塔|阁/.test(parsed.text) ? 2 : 1 });
    } else if (tags.pavilion && this.ridges.length >= 2) {
      const r = this.ridges[1];
      const L = this.layer(21, 1.2);
      drawPavilion(L, rng, r.peakX, r.at(r.peakX) + 4, U * 0.035, ink, { tiers: /楼|塔|阁|寺/.test(parsed.text) ? 2 : 1, alpha: 0.7 });
    }
    if (tags.house) {
      const [x, y] = spot(inward * U * 0.2);
      drawCottage(fg, rng, x, y + 2, U * 0.05, ink, rgba(this.paperRGB, 1));
      if (rng() < 0.6) {
        const [x2, y2] = spot(inward * U * 0.28);
        drawCottage(fg, rng, x2, y2 + 2, U * 0.04, ink, rgba(this.paperRGB, 1), 0.85);
      }
    }

    // 树
    const leafColors =
      tags.maple || (season === 'autumn' && tags.tree)
        ? [[176, 48, 32], [196, 96, 40], [140, 40, 30], ink]
        : season === 'spring' || season === 'summer'
          ? [[52, 84, 60], [70, 104, 76], ink]
          : null;
    const planted = [];
    if (tags.pine || (!tags.tree && !tags.willow && !tags.bamboo && !tags.maple && tags.mountain && !winter)) {
      const [x, y] = spot(0);
      drawPine(fg, rng, x, y, treeH * 1.05, ink);
      planted.push(x);
      if (tags.pine && rng() < 0.7) {
        const [x2, y2] = spot(inward * U * 0.07);
        drawPine(fg, rng, x2, y2, treeH * 0.75, ink, 0.9);
      }
    }
    if (tags.tree || tags.maple || (winter && !tags.pine && !tags.bamboo)) {
      const n = tags.tree && /林|树/.test(parsed.text) ? 3 : tags.maple ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const [x, y] = spot(-inward * U * 0.05 + inward * i * U * 0.06);
        drawLeafTree(fg, rng, x, y, treeH * (0.9 - i * 0.15), ink, { leafColors, bare: winter || /枯/.test(parsed.text) });
      }
    }
    if (tags.bamboo) {
      const [x, y] = spot(inward * U * 0.03);
      drawBamboo(fg, rng, x, y, treeH * 1.1, ink);
    }
    if (tags.willow) this.buildWillow(rng, fg, spot(-inward * U * 0.02), treeH);

    // 古道瘦马：有人则为骑者
    const rider = tags.horse && (tags.person || /骑/.test(parsed.text));
    if (tags.horse) {
      const [x, y] = spot(inward * U * 0.16);
      drawHorse(fg, x, y + 2, U * 0.07, ink, { dir: -inward, rider });
    }
    // 人物（无舟、无马时立于岸上）
    if (tags.person && !tags.boat && !rider) {
      const [x, y] = spot(inward * U * 0.1);
      drawFigure(fg, x, y + 1, U * 0.035, ink);
    }

    // 花枝
    if (tags.flower) {
      const L = this.layer(52, 2.6);
      const white = winter || /梨|李|白梅|白花|雪/.test(parsed.text);
      // 桃杏粉、菊桂金黄、梅为胭脂红
      const petal = /桃|杏/.test(parsed.text) ? [222, 120, 140] : /菊|桂/.test(parsed.text) && !/梅/.test(parsed.text) ? [214, 160, 48] : [200, 58, 76];
      drawBlossomBranch(L, rng, W, H, -layout.textSide, ink, { petal, white });
    }
  }

  // 坡岸的细处：岸脚临水几块石、一两丛水草；无水的坡上散几丛草
  buildShore(rng, fg, ground, paperPattern, { winter, U }) {
    const { W, H, ink, parsed, layout } = this;
    const { waterY, bankSide } = layout;
    const grass = { spring: [58, 88, 60], summer: [50, 80, 56], autumn: [116, 100, 66] }[parsed.season] || [96, 92, 84];
    const { ridge } = ground;
    if (waterY) {
      // 岸线朝水的一侧，落在水面中下段的那一截
      const dir = -bankSide;
      const lo = waterY + (H - waterY) * 0.4;
      const hi = H - (H - waterY) * 0.12;
      const shore = [];
      for (let x = 0; x <= W; x += 4) {
        const y = ridge.at(x);
        if (y > lo && y < hi && ridge.at(x + dir * 8) > y + 1) shore.push([x, y]);
      }
      if (!shore.length) return;
      const pick = (t) => shore[clamp(Math.floor(t * shore.length), 0, shore.length - 1)];
      const s = U * (0.032 + rng() * 0.012);
      const [rx, ry] = pick(0.35 + rng() * 0.3);
      drawRocks(fg, rng, rx + dir * s * 0.3, ry + s * 0.35, s, ink, paperPattern, { count: 2 + Math.floor(rng() * 2), dir, snowy: winter });
      if (rng() < 0.6) {
        const [qx, qy] = pick(0.8 + rng() * 0.15);
        drawRocks(fg, rng, qx + dir * s * 0.2, qy + s * 0.3, s * 0.6, ink, paperPattern, { count: 2, dir, snowy: winter, moss: false });
      }
      const reeds = 1 + Math.floor(rng() * 2);
      for (let i = 0; i < reeds; i++) {
        const [gx, gy] = pick(i === 0 ? 0.15 + rng() * 0.15 : 0.55 + rng() * 0.2);
        drawReeds(fg, rng, gx + dir * 3, gy + 4, U * (0.045 + rng() * 0.02), grass, { blades: 6 + Math.floor(rng() * 4), lean: dir * 0.25 });
      }
    } else {
      const x0 = ground.x0;
      const x1 = W * 0.95;
      for (let i = 0; i < 3; i++) {
        const x = x0 + rng() * (x1 - x0);
        drawReeds(fg, rng, x, ridge.at(x) + 5, U * (0.025 + rng() * 0.015), grass, { blades: 5 + Math.floor(rng() * 3), lean: (rng() - 0.5) * 0.4, alpha: 0.6 });
      }
    }
  }

  buildWillow(rng, fg, [x, y], h) {
    const { ink } = this;
    const trunk = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      trunk.push([x + Math.sin(t * 2.5) * h * 0.06, y - h * 0.62 * t]);
    }
    brushStroke(fg, trunk, (t) => h * 0.07 * (1 - t * 0.55), rgba(ink, 0.85));
    const top = trunk[12];
    const origins = [];
    for (let i = 0; i < 7; i++) {
      const ang = -Math.PI / 2 + (i / 6 - 0.5) * 2.2;
      const len = h * (0.18 + rng() * 0.12);
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push([top[0] + Math.cos(ang) * len * t, top[1] + Math.sin(ang) * len * t + t * t * len * 0.45]);
      }
      brushStroke(fg, pts, (t) => h * 0.022 * (1 - t * 0.8), rgba(ink, 0.8));
      for (let k = 2; k <= 8; k++) origins.push(pts[k]);
    }
    const strands = Array.from({ length: 60 }, () => {
      const o = origins[Math.floor(rng() * origins.length)];
      return { x: o[0] + (rng() - 0.5) * 6, y: o[1], l: h * (0.25 + rng() * 0.35), p: rng() * 6 };
    });
    // 春夏青青，秋天泛黄，冬天只剩灰褐的枯条
    const green = { autumn: [120, 110, 60], winter: [118, 112, 100] }[this.parsed.season] || [64, 100, 64];
    this.dynamic(55, 2.4, (ctx, t, a) => {
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 2.5]);
      for (const s of strands) {
        const sway = Math.sin(t * 0.9 + s.p) * s.l * 0.1 * (0.5 + this.wind) + this.wind * s.l * 0.12
          + this.gust * s.l * (0.45 + 0.12 * Math.sin(t * 7 + s.p));
        ctx.strokeStyle = rgba(green, 0.55 * a);
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.quadraticCurveTo(s.x + sway * 0.3, s.y + s.l * 0.55, s.x + sway, s.y + s.l);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
  }

  buildBoat(rng, waterY) {
    const { W, H, ink, parsed } = this;
    const U = Math.min(W, H * 1.4);
    const wy = waterY ? waterY + (H - waterY) * (0.12 + rng() * 0.12) : H * 0.75;
    const L = U * 0.085;
    const x0 = W * (0.35 + rng() * 0.3);
    const dir = rng() < 0.5 ? -1 : 1;
    const sail = /帆/.test(parsed.text);
    const fishing = parsed.tags.fishing;
    const lamp = /渔火/.test(parsed.text) || (parsed.time === 'night' && rng() < 0.5);
    const drawBoat = (ctx, a, ink) => {
      ctx.fillStyle = rgba(ink, 0.88 * a);
      ctx.beginPath();
      ctx.moveTo(-L * 0.55, -L * 0.1);
      ctx.quadraticCurveTo(-L * 0.2, L * 0.12, L * 0.3, L * 0.06);
      ctx.quadraticCurveTo(L * 0.5, L * 0.02, L * 0.6, -L * 0.14);
      ctx.quadraticCurveTo(L * 0.1, -L * 0.02, -L * 0.55, -L * 0.1);
      ctx.fill();
      // 蓑笠翁
      const fx = -L * 0.05;
      const fy = -L * 0.04;
      ctx.beginPath();
      ctx.moveTo(fx - L * 0.12, fy);
      ctx.lineTo(fx + L * 0.1, fy);
      ctx.lineTo(fx, fy - L * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(fx - L * 0.13, fy - L * 0.2);
      ctx.lineTo(fx + L * 0.12, fy - L * 0.2);
      ctx.lineTo(fx, fy - L * 0.3);
      ctx.closePath();
      ctx.fill();
      if (fishing) {
        ctx.strokeStyle = rgba(ink, 0.7 * a);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fx + L * 0.05, fy - L * 0.1);
        ctx.lineTo(fx + L * 0.75, fy - L * 0.45);
        ctx.stroke();
        ctx.strokeStyle = rgba(ink, 0.35 * a);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(fx + L * 0.75, fy - L * 0.45);
        ctx.lineTo(fx + L * 0.78, L * 0.25);
        ctx.stroke();
      }
      if (sail) {
        ctx.fillStyle = rgba(ink, 0.3 * a);
        ctx.beginPath();
        ctx.moveTo(L * 0.15, -L * 0.1);
        ctx.lineTo(L * 0.2, -L * 0.75);
        ctx.lineTo(-L * 0.25, -L * 0.62);
        ctx.lineTo(-L * 0.2, -L * 0.12);
        ctx.closePath();
        ctx.fill();
      }
    };
    this.dynamic(48, 2.2, (ctx, t, a) => {
      const span = W + L * 2;
      const x = ((x0 + dir * t * 6) % span + span) % span - L;
      const bob = Math.sin(t * 1.2) * 1.5;
      ctx.save();
      ctx.translate(x, wy + bob);
      ctx.scale(dir, 1);
      ctx.rotate(Math.sin(t * 0.9) * 0.025);
      // 倒影
      ctx.save();
      ctx.scale(1, -0.6);
      ctx.translate(0, -L * 0.05);
      drawBoat(ctx, a * 0.18, ink);
      ctx.restore();
      drawBoat(ctx, a, ink);
      if (lamp) {
        const g = ctx.createRadialGradient(L * 0.45, -L * 0.2, 0, L * 0.45, -L * 0.2, L * 0.35);
        const f = 0.8 + 0.2 * Math.sin(t * 5);
        g.addColorStop(0, `rgba(240,150,60,${0.9 * f * a})`);
        g.addColorStop(1, 'rgba(240,150,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(L * 0.45, -L * 0.2, L * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      // 船边涟漪
      ctx.strokeStyle = rgba(ink, 0.15 * a);
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 3; i++) {
        const k = ((t * 0.4 + i / 3) % 1);
        ctx.beginPath();
        ctx.ellipse(x, wy + L * 0.08, L * (0.6 + k * 0.6), L * (0.05 + k * 0.05), 0, 0, Math.PI);
        ctx.globalAlpha = 1 - k;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  }

  buildBirds(rng) {
    const { W, H, ink, parsed } = this;
    const { tags } = parsed;
    const U = Math.min(W, H * 1.4);
    const flock = [];
    if (tags.goose) {
      const n = 7 + Math.floor(rng() * 4);
      const lx = W * (0.3 + rng() * 0.4);
      const ly = H * (0.15 + rng() * 0.1);
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        const k = Math.ceil(i / 2);
        flock.push({ x: lx + k * U * 0.022, y: ly + side * k * U * 0.014, vx: -10, s: U * 0.008, f: 3, p: i * 0.4, wander: 0 });
      }
    }
    if (tags.crane) {
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        flock.push({ x: rng() * W, y: H * (0.2 + rng() * 0.2), vx: 14 + rng() * 6, s: U * 0.018, f: 2, p: rng() * 6, wander: 8, crane: true });
      }
    }
    if (tags.bird) {
      const n = /千山鸟飞绝|鸟飞绝/.test(parsed.text) ? 0 : 3 + Math.floor(rng() * 4);
      const dark = /鸦|乌/.test(parsed.text);
      for (let i = 0; i < n; i++) {
        flock.push({ x: rng() * W, y: H * (0.15 + rng() * 0.3), vx: (rng() < 0.5 ? -1 : 1) * (18 + rng() * 14), s: U * (0.007 + rng() * 0.004), f: 5 + rng() * 3, p: rng() * 6, wander: 18, dark });
      }
    }
    if (!flock.length) return;
    this.dynamic(60, 2.4, (ctx, t, a) => {
      for (const b of flock) {
        const span = W + 80;
        const x = ((b.x + b.vx * t) % span + span) % span - 40;
        const y = b.y + Math.sin(t * 0.5 + b.p) * b.wander;
        const flap = Math.sin(t * b.f + b.p);
        const s = b.s;
        ctx.strokeStyle = rgba(ink, (b.dark ? 0.9 : 0.75) * a);
        ctx.lineWidth = Math.max(1, s * 0.22);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - s * 1.2, y - flap * s * 0.6);
        ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.4 - flap * s * 0.2, x, y);
        ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.4 - flap * s * 0.2, x + s * 1.2, y - flap * s * 0.6);
        ctx.stroke();
        if (b.crane) {
          const d = Math.sign(b.vx);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + d * s * 1.1, y - s * 0.15);
          ctx.moveTo(x, y);
          ctx.lineTo(x - d * s * 1.3, y + s * 0.15);
          ctx.stroke();
          ctx.fillStyle = `rgba(190,40,30,${0.9 * a})`;
          ctx.beginPath();
          ctx.arc(x + d * s * 1.1, y - s * 0.17, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  buildWeather(rng, { winter }) {
    const { W, H, ink, parsed } = this;
    const { tags, season, text } = parsed;
    const wind = this.wind;
    const low = this.layout.groundY;

    // 流萤：在低处游走、明灭
    if (tags.firefly || (parsed.time === 'night' && season === 'summer')) {
      const flies = Array.from({ length: 30 }, () => ({ x: rng() * W, y: low - H * 0.15 + rng() * H * 0.3, p: rng() * 6, f: 0.3 + rng() * 0.5, r: 12 + rng() * 30 }));
      this.dynamic(66, 2.5, (ctx, t, a) => {
        for (const f of flies) {
          const x = f.x + Math.sin(t * f.f + f.p) * f.r;
          const y = f.y + Math.cos(t * f.f * 1.3 + f.p) * f.r * 0.5;
          const glow = Math.pow(Math.max(0, Math.sin(t * 1.6 + f.p * 3)), 3) * a;
          if (glow < 0.02) continue;
          const g = ctx.createRadialGradient(x, y, 0, x, y, 9);
          g.addColorStop(0, `rgba(236,244,150,${0.95 * glow})`);
          g.addColorStop(1, 'rgba(236,244,150,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // 蝶：沿李萨如曲线翩跹
    if (tags.butterfly) {
      const side = -this.layout.textSide;
      const flutter = Array.from({ length: 3 }, (_, i) => ({
        cx: W * (0.5 + side * (0.12 + rng() * 0.18)), cy: H * (0.45 + rng() * 0.15),
        ax: W * (0.06 + rng() * 0.06), ay: H * (0.04 + rng() * 0.05), p: rng() * 6, s: 6 + rng() * 4,
        c: [[226, 168, 60], [236, 236, 226], [200, 80, 70]][i % 3],
      }));
      this.dynamic(64, 2.8, (ctx, t, a) => {
        for (const b of flutter) {
          const x = b.cx + Math.sin(t * 0.45 + b.p) * b.ax;
          const y = b.cy + Math.sin(t * 0.9 + b.p * 2) * b.ay;
          const flap = 0.25 + Math.abs(Math.sin(t * 11 + b.p)) * 0.75;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.cos(t * 0.45 + b.p) * 0.4);
          for (const d of [-1, 1]) {
            ctx.fillStyle = rgba(b.c, 0.85 * a);
            ctx.strokeStyle = rgba(ink, 0.6 * a);
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.ellipse(d * b.s * 0.55 * flap, -b.s * 0.25, b.s * 0.6 * flap, b.s * 0.5, d * 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(d * b.s * 0.4 * flap, b.s * 0.3, b.s * 0.38 * flap, b.s * 0.32, -d * 0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.strokeStyle = rgba(ink, 0.9 * a);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, -b.s * 0.5);
          ctx.lineTo(0, b.s * 0.5);
          ctx.stroke();
          ctx.restore();
        }
      });
    }
    if (tags.rain) {
      const drops = Array.from({ length: 220 }, () => ({ x: rng() * W, y: rng() * H, l: 10 + rng() * 16, v: 480 + rng() * 260, a: 0.08 + rng() * 0.14 }));
      const slant = 0.15 + wind * 0.25;
      this.dynamic(70, 1.0, (ctx, t, a) => {
        ctx.lineWidth = 0.8;
        for (const d of drops) {
          const y = (d.y + t * d.v) % (H + 40) - 20;
          const sl = slant + this.gust * 0.9;
          const x = ((d.x + y * sl + this.gx * 1.5) % W + W) % W;
          ctx.strokeStyle = rgba(ink, d.a * a);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + d.l * sl, y + d.l);
          ctx.stroke();
        }
      });
    }
    if (tags.snow && (/[飘飞落下]|风雪|雪/.test(text) || winter)) {
      const flakes = Array.from({ length: 240 }, () => ({ x: rng() * W, y: rng() * H, r: 0.8 + rng() * 2.2, v: 14 + rng() * 30, p: rng() * 6 }));
      this.dynamic(70, 1.0, (ctx, t, a) => {
        for (const f of flakes) {
          const y = (f.y + t * f.v) % (H + 10) - 5;
          const x = ((f.x + Math.sin(t * 0.8 + f.p) * 12 + t * wind * 12 + this.gx * (1.2 + f.r * 0.3)) % W + W) % W;
          ctx.fillStyle = `rgba(255,255,252,${0.9 * a})`;
          ctx.beginPath();
          ctx.arc(x, y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }
    const petals = tags.flower && (tags.falling || tags.wind || season === 'spring');
    const leaves = (tags.maple || season === 'autumn') && !winter;
    if (petals || leaves) {
      const colors = petals
        ? /桃|杏/.test(text) ? [[222, 120, 140], [236, 160, 170]] : [[200, 58, 76], [214, 96, 110]]
        : [[176, 48, 32], [196, 110, 40], [150, 70, 30]];
      const n = petals ? 34 : 22;
      const bits = Array.from({ length: n }, () => ({ x: rng() * W, y: rng() * H, v: 16 + rng() * 22, s: petals ? 2.2 + rng() * 1.6 : 3 + rng() * 3, p: rng() * 6, c: colors[Math.floor(rng() * colors.length)] }));
      this.dynamic(68, 2.6, (ctx, t, a) => {
        for (const b of bits) {
          const y = (b.y + t * b.v) % (H + 20) - 10;
          const x = ((b.x + Math.sin(t * 0.7 + b.p) * 20 + t * (6 + wind * 18) + this.gx * 2) % W + W) % W;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t * 1.2 + b.p + this.gx * 0.02);
          ctx.fillStyle = rgba(b.c, 0.75 * a);
          ctx.beginPath();
          ctx.ellipse(0, 0, b.s, b.s * (0.45 + 0.35 * Math.sin(t * 2 + b.p)), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      });
    }
  }

  buildInscription() {
    const { W, H, ink, parsed, meta } = this;
    const lines = parsed.text
      .split(/[，。！？；、,.!?;\n\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const L = this.layer(80, 3.0, 1.8);
    const maxLen = Math.max(...lines.map((l) => [...l].length));
    const cols = lines.length + (meta.author ? 1 : 0);
    let size = Math.min(H * 0.6 / maxLen / 1.12, W * 0.32 / cols / 1.35, 44);
    size = Math.max(size, 14);
    const gap = size * 1.35;
    const side = this.layout.textSide;
    const margin = Math.max(28, W * 0.05) + this.opts.inset;
    const blockW = (lines.length + (meta.author ? 0.7 : 0)) * gap;
    const right = side > 0 ? W - margin : margin + blockW;
    // 左上角有品牌标识与节气签；长卷里任何一段都可能滑到左上角，也一并避开
    const top = side > 0 && !this.opts.inset ? Math.max(64, H * 0.07) : Math.max(118, H * 0.14); // 右上角让出「◐」
    L.fillStyle = rgba(ink, 0.86);
    L.font = `${size}px ${FONT}`;
    L.textAlign = 'center';
    L.textBaseline = 'top';
    let x = right - size / 2;
    let lastBottom = top;
    lines.forEach((line, i) => {
      const chars = [...line];
      const y0 = top + (i % 2) * size * 0.35;
      chars.forEach((ch, k) => L.fillText(ch, x, y0 + k * size * 1.12));
      lastBottom = y0 + chars.length * size * 1.12;
      x -= gap;
    });
    if (meta.author) {
      const s2 = size * 0.62;
      L.font = `${s2}px ${FONT}`;
      L.fillStyle = rgba(ink, 0.7);
      const label = [...(meta.title || ''), '·', ...meta.author];
      const y0 = top + size * 1.6;
      label.forEach((ch, k) => L.fillText(ch === '·' ? '・' : ch, x + size * 0.1, y0 + k * s2 * 1.12));
      lastBottom = Math.max(lastBottom, y0 + label.length * s2 * 1.12);
      x -= gap * 0.7;
    }
    // 诗题占去的一段，题跋要避开
    this.poemBox = { left: right - blockW - size * 0.3, right: right + size * 0.1, size };
    const seal = Math.max(22, size * 0.9);
    if (this.opts.seal) drawSeal(L, x + gap - seal / 2 - (meta.author ? -gap * 0.15 : 0) - seal * 0.1, Math.min(lastBottom + size * 0.4, H * 0.82), seal, '诗境', FONT);
  }

  // ---------- 交互 ----------
  setPointer(x, y, active = true) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.active = active;
  }

  // 点画面：落在水上泛起涟漪，落在别处晕开一滴墨。返回落点类型，供声音使用。
  poke(x, y) {
    const now = this.now();
    const { waterY } = this.layout;
    if (waterY && y > waterY + 4) {
      this.ripples.push({ x, y, t0: now });
      if (this.ripples.length > 10) this.ripples.shift();
      return 'water';
    }
    const r = Math.min(this.W, this.H) * (0.035 + Math.random() * 0.035);
    const blots = Array.from({ length: 7 }, () => ({ dx: (Math.random() - 0.5) * r, dy: (Math.random() - 0.5) * r, k: 0.4 + Math.random() * 0.6 }));
    this.drops.push({ x, y, r, t0: now, blots });
    if (this.drops.length > 14) this.drops.shift();
    return 'ink';
  }

  buildInteractive() {
    const ink = this.ink;
    const L = this.layout;
    this.dynamic(47, 0, (ctx, t) => {
      for (const r of this.ripples) {
        const age = t - r.t0;
        if (age > 4) continue;
        const persp = 0.22 + ((r.y - L.waterY) / (this.H - L.waterY)) * 0.18;
        for (let k = 0; k < 3; k++) {
          const a2 = age - k * 0.35;
          if (a2 <= 0) continue;
          const rad = 6 + a2 * 46;
          ctx.strokeStyle = rgba(ink, 0.32 * Math.max(0, 1 - a2 / 3.2));
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, rad, rad * persp, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }, 0.01);
    this.dynamic(76, 0, (ctx, t) => {
      for (const d of this.drops) {
        const age = t - d.t0;
        if (age > 9) continue;
        const grow = easeOut(age / 2.2);
        const fade = age < 4 ? 1 : Math.max(0, 1 - (age - 4) / 5);
        for (const b of d.blots) {
          const rr = d.r * (0.35 + grow * 0.75) * b.k;
          const g = ctx.createRadialGradient(d.x + b.dx * grow, d.y + b.dy * grow, 0, d.x + b.dx * grow, d.y + b.dy * grow, rr);
          g.addColorStop(0, rgba(ink, 0.2 * fade));
          g.addColorStop(0.7, rgba(ink, 0.12 * fade));
          g.addColorStop(1, rgba(ink, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(d.x + b.dx * grow, d.y + b.dy * grow, rr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = rgba(ink, 0.55 * fade * (1 - grow * 0.6));
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 0.16 * (1 + grow * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }, 0.01);
    // 被风卷起的东西：随时令而变，大漠里是沙
    const { season, tags } = this.parsed;
    const kind = tags.desert ? 'sand' : season === 'winter' || tags.snow ? 'snow' : season === 'autumn' || tags.maple ? 'leaf' : season === 'summer' ? 'green' : 'petal';
    const COLORS = {
      petal: /桃|杏/.test(this.parsed.text) ? [[222, 120, 140], [236, 160, 170]] : [[214, 110, 130], [236, 170, 180], [250, 240, 240]],
      leaf: [[176, 48, 32], [196, 110, 40], [150, 70, 30], [204, 150, 50]],
      green: [[84, 120, 70], [110, 140, 80], [70, 96, 60]],
      snow: [[255, 255, 252]],
      sand: [[176, 140, 96], [150, 116, 80]],
    }[kind];
    this.flurryKind = kind;
    this.dynamic(69, 0, (ctx) => {
      for (const f of this.flurry) {
        const fade = Math.min(1, f.life * 2) * Math.min(1, (f.max - f.life) * 4);
        ctx.fillStyle = rgba(f.c, (kind === 'snow' ? 0.95 : 0.8) * fade);
        if (kind === 'snow' || kind === 'sand') {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.s * (kind === 'sand' ? 0.45 : 0.8), 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.r);
        ctx.beginPath();
        ctx.ellipse(0, 0, f.s, f.s * (0.35 + 0.3 * Math.abs(Math.sin(f.r * 2))), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }, 0.01);
    this.flurryColors = COLORS;
    // 读者的印：用「正片叠底」盖上去，纸纹会透过印泥
    this.dynamic(85, 0, (ctx, t) => {
      if (!this.stamps.length) return;
      const size = this.stampSize();
      ctx.globalCompositeOperation = 'multiply';
      this.stamps.forEach((st, i) => {
        const age = t - st.t0;
        if (age < 0) return;
        const press = Math.min(1, age / 0.18);
        const k = 1 + (1 - press) * 0.25;
        ctx.save();
        ctx.translate(st.x * this.W, st.y * this.H);
        ctx.rotate((((i * 7919) % 13) - 6) * 0.006);
        ctx.globalAlpha = 0.92 * press;
        ctx.drawImage(st.img, (-size * k) / 2, (-size * k) / 2, size * k, size * k);
        ctx.restore();
      });
      ctx.globalCompositeOperation = 'source-over';
    }, 0.01);
    this.items.sort((a, b) => a.z - b.z);
    this.revealEnd = Math.max(...this.items.map((it) => it.delay + it.dur));
  }

  // 落笔动画结束后，把相邻的静态层压成一张，释放其余离屏画布的显存
  mergeStatic() {
    // 压层之后就分不出纸与墨了：先把墨色量好，日后题跋要用
    if (!this.inkMap && !this.opts.inset) this.inkAt(0, 0, 1, 1);
    const out = [];
    let run = null;
    for (const it of this.items) {
      if (it.canvas) {
        if (!run) {
          const c = document.createElement('canvas');
          c.width = this.pw;
          c.height = this.ph;
          run = { z: it.z, delay: 0, dur: 0.01, canvas: c, ctx: c.getContext('2d') };
          out.push(run);
        }
        run.ctx.drawImage(it.canvas, 0, 0);
        it.canvas.width = it.canvas.height = 0;
      } else {
        run = null;
        out.push(it);
      }
    }
    out.forEach((it) => delete it.ctx);
    this.items = out;
    this.merged = true;
  }

  // 导出用的小落款
  buildWatermark() {
    const { W, H, ink } = this;
    const L = this.layer(90, 0, 0.1);
    const size = Math.max(12, Math.min(W, H) * 0.014);
    L.font = `${size}px ${FONT}`;
    L.fillStyle = rgba(ink, 0.42);
    L.textAlign = 'left';
    L.textBaseline = 'bottom';
    L.fillText('诗境 · dapdap777.github.io/shijing', size * 1.6, H - size * 1.4);
  }

  // ---------- 题跋 ----------
  layoutColophons() {
    const { W, H } = this;
    if (!this.colophons.length) {
      this.colo = null;
      return;
    }
    const side = this.layout?.textSide || 1;
    const box = this.poemBox || { left: W / 2, right: W / 2, size: 30 };
    const gap = box.size * 0.9;
    const margin = Math.max(24, W * 0.04);
    // 诗题对面的一段留白；整组可贴画边、居中或挨着诗题
    const [x0, x1] = side > 0 ? [margin, box.left - gap] : [box.right + gap, W - margin];
    const base = Math.max(76, H * 0.1);
    const tops = [base, base + H * 0.07, Math.max(118, H * 0.15)];
    const maxSize = Math.max(14, Math.min(26, box.size * 0.62));
    const candidates = [];
    for (const top of tops) {
      for (const anchor of side > 0 ? ['left', 'center', 'right'] : ['right', 'center', 'left']) {
        candidates.push({ x0, x1, anchor, top, bottom: top + Math.max(160, H * 0.42), maxSize });
      }
    }
    this.colo = placeColophons(this.colophons, candidates, (x, y, w, h) => this.inkAt(x, y, w, h));
  }

  // 画面上一块地方有多少墨（0–1）：把已画好的静态层缩成小图量一量；左上角品牌、右上角按钮也算「有墨」
  inkAt(x, y, w, h) {
    if (!this.inkMap) {
      const k = 8;
      const cw = Math.max(1, Math.ceil(this.W / k));
      const ch = Math.max(1, Math.ceil(this.H / k));
      const shot = (filter) => {
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const g = c.getContext('2d', { willReadFrequently: true });
        for (const it of this.items) if (it.canvas && filter(it)) g.drawImage(it.canvas, 0, 0, cw, ch);
        return g.getImageData(0, 0, cw, ch).data;
      };
      const all = shot(() => true);
      const paper = shot((it) => it.z === 0);
      const lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      const dark = new Float32Array(cw * ch);
      for (let i = 0; i < cw * ch; i++) {
        const p = lum(paper, i * 4) || 235;
        dark[i] = Math.max(0, Math.min(1, (p - lum(all, i * 4)) / (p * 0.75)));
      }
      this.inkMap = { k, cw, ch, dark };
    }
    const { k, cw, ch, dark } = this.inkMap;
    const busy = [{ x: 0, y: 0, w: Math.min(this.W * 0.62, 300), h: 112 }, { x: this.W - 72, y: 0, w: 72, h: 72 }];
    if (busy.some((r) => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y)) return 1;
    if (x < 0 || y < 0 || x + w > this.W || y + h > this.H) return 1;
    let sum = 0;
    let n = 0;
    for (let gy = Math.floor(y / k); gy <= Math.min(ch - 1, Math.floor((y + h) / k)); gy++) {
      for (let gx = Math.floor(x / k); gx <= Math.min(cw - 1, Math.floor((x + w) / k)); gx++) {
        sum += dark[gy * cw + gx];
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  buildColophons() {
    this.layoutColophons();
    // 逐字写上：一字约 0.1 秒，写完落款，再钤名章
    const STEP = 0.1;
    this.dynamic(82, 0, (ctx, t) => {
      if (!this.colo?.blocks.length) return;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const b of this.colo.blocks) {
        const age = t - b.c.t0;
        if (age < 0) continue;
        let k = 0;
        const write = (ch, x, y, alpha) => {
          const a = clamp((age - k++ * STEP) / 0.35, 0, 1);
          if (a <= 0) return;
          ctx.globalAlpha = a * alpha;
          ctx.fillText(ch, x, y);
        };
        ctx.fillStyle = rgba(this.ink, 1);
        ctx.font = `${b.size}px ${FONT}`;
        for (const col of b.columns) col.chars.forEach((ch, i) => write(ch, col.x, col.y + i * b.size * 1.12, 0.8));
        const sg = b.sign;
        ctx.font = `${sg.size}px ${FONT}`;
        sg.chars.forEach((ch, i) => write(ch, sg.x, sg.y + i * sg.size * 1.12, 0.6));
        ctx.globalAlpha = 1;
        // 名章：落款写完，按一下
        const img = b.c.sealImg;
        const sa = age - k * STEP - 0.15;
        if (img && sa > 0) {
          const press = Math.min(1, sa / 0.18);
          const z = b.seal.size * (1 + (1 - press) * 0.25);
          ctx.globalCompositeOperation = 'multiply';
          ctx.globalAlpha = 0.9 * press;
          ctx.drawImage(img, b.seal.x - z / 2, b.seal.y - z / 2, z, z);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
        }
      }
    }, 0.01);
  }

  // 题上一则（新写的从此刻起逐字显出）；返回写完所需的秒数
  addColophon(c) {
    this.colophons.push({ ...c, t0: this.now() });
    this.layoutColophons();
    return ([...c.text].length + signature(c).length) * 0.1 + 0.4;
  }

  removeColophon() {
    this.colophons.pop();
    this.layoutColophons();
  }

  stampSize() {
    return Math.max(40, Math.min(120, Math.min(this.W, this.H) * 0.09));
  }

  // 盖一方印（x、y 为画面坐标），返回它在画幅中的比例坐标
  addStamp(img, x, y) {
    const st = { img, x: x / this.W, y: y / this.H, t0: this.now() };
    this.stamps.push(st);
    return { x: st.x, y: st.y };
  }

  // 撤去最后一方，或全部
  removeStamp(all = false) {
    if (all) this.stamps = [];
    else this.stamps.pop();
  }

  // 吹气：每帧由舞台传入风力 0–1
  setGust(g) {
    this.gust = g;
  }

  // 风的累计位移与被卷起的花叶：按真实的帧间隔推进
  stepWind(t) {
    const dt = this.lastT === null ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const g = this.gust;
    const { W, H } = this;
    this.gx += g * g * W * 0.32 * dt;
    // 风越大，卷起的越多；从画面左侧与近景处飞入
    if (g > 0.15 && this.flurry.length < 160) {
      const n = Math.random() < g * dt * 60 ? 1 + Math.floor(g * 3) : 0;
      for (let i = 0; i < n; i++) {
        const fromEdge = Math.random() < 0.55;
        const max = 2.5 + Math.random() * 2.5;
        this.flurry.push({
          x: fromEdge ? -10 : Math.random() * W * 0.6,
          y: fromEdge ? H * (0.15 + Math.random() * 0.75) : H * (0.55 + Math.random() * 0.4),
          vx: 0,
          vy: (Math.random() - 0.6) * 40,
          s: (this.flurryKind === 'snow' ? 1.6 : 3) + Math.random() * 2.5,
          r: Math.random() * 6,
          spin: (Math.random() - 0.5) * 8,
          p: Math.random() * 6,
          life: 0,
          max,
          c: this.flurryColors[Math.floor(Math.random() * this.flurryColors.length)],
        });
      }
    }
    if (!this.flurry.length) return;
    const target = W * (0.2 + g * 0.9);
    for (const f of this.flurry) {
      f.life += dt;
      f.vx += (target * (0.6 + Math.sin(f.p) * 0.4) - f.vx) * Math.min(1, dt * 2.5);
      f.vy += (Math.sin(t * 3 + f.p) * 60 + (this.flurryKind === 'sand' ? 0 : 18) - f.vy * 0.5) * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.r += f.spin * dt * (1 + g * 2);
    }
    this.flurry = this.flurry.filter((f) => f.life < f.max && f.x < W + 20 && f.y > -20 && f.y < H + 20);
  }

  // ---------- 渲染 ----------
  now() {
    return this.t0 === null ? 0 : (performance.now() - this.t0) / 1000;
  }

  // 把当前一帧画进 frame 并返回它
  draw(now = performance.now()) {
    if (this.t0 === null) this.t0 = now - (this.instant ? 30000 : 0);
    const t = (now - this.t0) / 1000;
    if (!this.merged && t > this.revealEnd + 0.5) this.mergeStatic();
    this.stepWind(t);
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.pw, this.ph);
    for (const it of this.items) {
      const a = easeOut((t - it.delay) / it.dur);
      if (a <= 0) continue;
      if (it.canvas) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = a;
        ctx.drawImage(it.canvas, 0, 0);
        ctx.globalAlpha = 1;
      } else {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.save();
        it.draw(ctx, t, a);
        ctx.restore();
      }
    }
    return this.frame;
  }

  get revealed() {
    return this.now() > this.revealEnd;
  }
}
