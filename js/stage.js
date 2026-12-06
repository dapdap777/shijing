// 舞台：唯一的屏幕画布与主循环。负责单幅 / 长卷两种呈现、晕染过渡和指针映射。
import { pickDpr } from './painter.js';
import { easeOut, clamp } from './rng.js';

export const SCROLL_STEP = 0.78; // 长卷相邻两段的间距（画幅宽度的比例），其余为云雾交融的重叠
const TRANSITION = 1.6;

// 接缝蒙版：左缘在重叠宽度 ov 内由透明渐至不透明，让相邻两段在云雾里交融
export function seamMask(w, h, ov) {
  const m = document.createElement('canvas');
  m.width = w;
  m.height = h;
  const c = m.getContext('2d');
  const g = c.createLinearGradient(0, 0, ov, 0);
  for (let k = 0; k <= 8; k++) g.addColorStop(k / 8, `rgba(0,0,0,${easeOut(k / 8) * (k / 8) ** 0.5})`);
  c.fillStyle = g;
  c.fillRect(0, 0, ov, h);
  c.fillStyle = '#000';
  c.fillRect(ov, 0, w - ov, h);
  return m;
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'single';
    this.scene = null;
    this.segs = [];
    this.snapshot = null;
    this.onScroll = null;
    // 吹气：外部给出目标风力，这里做「来得快、去得慢」的平滑
    this.gustTarget = 0;
    this.gust = 0;
    this.measure();
    this.loop = this.loop.bind(this);
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  measure() {
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const changed = W !== this.W || H !== this.H;
    this.W = W;
    this.H = H;
    // 长卷同时存在两三段画，清晰度预算更紧
    this.dpr = pickDpr(W, H, this.mode === 'scroll' ? 2.6e6 : 4.2e6);
    this.pw = Math.round(W * this.dpr);
    this.ph = Math.round(H * this.dpr);
    if (this.canvas.width !== this.pw || this.canvas.height !== this.ph) {
      this.canvas.width = this.pw;
      this.canvas.height = this.ph;
    }
    return changed;
  }

  // 截下当前画面，盖在新画上慢慢淡去：墨色褪去，新画从纸上浮现
  beginTransition() {
    if (!this.canvas.width || (!this.scene && !this.segs.length)) return;
    const snap = document.createElement('canvas');
    snap.width = this.canvas.width;
    snap.height = this.canvas.height;
    snap.getContext('2d').drawImage(this.canvas, 0, 0);
    this.snapshot = { canvas: snap, t0: performance.now() };
  }

  clear() {
    this.scene?.destroy();
    this.scene = null;
    for (const s of this.segs) s.scene?.destroy();
    this.segs = [];
  }

  // ---------- 单幅 ----------
  // make(W, H, dpr) → Scene
  show(make, { transition = true } = {}) {
    if (transition) this.beginTransition();
    this.clear();
    this.mode = 'single';
    this.measure();
    this.scene = make(this.W, this.H, this.dpr);
  }

  // ---------- 长卷 ----------
  // makers[i](W, H, dpr, { instant }) → Scene；第 0 段在最右（卷首），向左展开
  showScroll(makers, { transition = true, progress = 0 } = {}) {
    if (transition) this.beginTransition();
    this.clear();
    this.mode = 'scroll';
    this.measure();
    this.segs = makers.map((make) => ({ make, scene: null, seen: false }));
    this.layoutScroll(progress);
    this.auto = true;
    this.lastInput = -1e9;
  }

  layoutScroll(progress) {
    const n = this.segs.length;
    this.step = this.W * SCROLL_STEP;
    this.total = this.step * (n - 1) + this.W;
    this.maxCam = Math.max(0, this.total - this.W);
    this.cam = this.maxCam * (1 - progress);
    this.camTarget = this.cam;
    this.buildMasks();
  }

  segX(i) {
    return (this.segs.length - 1 - i) * this.step;
  }

  buildMasks() {
    // 只有重叠的那一条需要渐变蒙版，其余部分直接贴上
    this.ov = Math.max(1, Math.round((this.W - this.step) * this.dpr));
    this.mask = seamMask(this.ov, this.ph, this.ov);
    this.tmp = document.createElement('canvas');
    this.tmp.width = this.ov;
    this.tmp.height = this.ph;
    // 长卷统一的暗角
    const v = document.createElement('canvas');
    v.width = this.pw;
    v.height = this.ph;
    const vc = v.getContext('2d');
    const vg = vc.createRadialGradient(this.pw / 2, this.ph * 0.48, Math.min(this.pw, this.ph) * 0.35, this.pw / 2, this.ph / 2, Math.max(this.pw, this.ph) * 0.75);
    vg.addColorStop(0, 'rgba(30,28,26,0)');
    vg.addColorStop(1, 'rgba(30,28,26,0.14)');
    vc.fillStyle = vg;
    vc.fillRect(0, 0, this.pw, this.ph);
    this.vignette = v;
  }

  get progress() {
    return this.maxCam ? 1 - this.cam / this.maxCam : 1;
  }

  // 用户移动长卷：dx 为向左展开的像素数（正 = 往卷尾走）
  pan(dx, { smooth = false } = {}) {
    if (this.mode !== 'scroll') return;
    this.camTarget = clamp(this.camTarget - dx, 0, this.maxCam);
    if (!smooth) this.cam = this.camTarget;
    this.lastInput = performance.now();
  }

  replay() {
    if (this.mode !== 'scroll') return;
    this.cam = this.camTarget = this.maxCam;
    this.lastInput = -1e9;
  }

  visible() {
    const out = [];
    this.segs.forEach((s, i) => {
      const x = this.segX(i);
      if (x < this.cam + this.W && x + this.W > this.cam) out.push(i);
    });
    return out;
  }

  ensureScenes(now) {
    const vis = new Set(this.visible());
    let built = false;
    for (const i of vis) {
      const s = this.segs[i];
      if (!s.scene) {
        s.scene = s.make(this.W, this.H, this.dpr, { instant: s.seen });
        built = true;
      }
      s.seen = true;
    }
    // 预先备好下一段（每帧至多一段，避免卡顿）
    if (!built) {
      const ahead = this.segs.findIndex((s, i) => !s.scene && this.segX(i) + this.W > this.cam - this.step * 0.9 && this.segX(i) < this.cam + this.W);
      if (ahead >= 0) this.segs[ahead].scene = this.segs[ahead].make(this.W, this.H, this.dpr, { instant: false });
    }
    // 远离视野的段落释放显存，回看时以成画直接重建
    this.segs.forEach((s, i) => {
      const x = this.segX(i);
      const far = x > this.cam + this.W + this.step * 1.5 || x + this.W < this.cam - this.step * 1.5;
      if (far && s.scene) {
        s.scene.destroy();
        s.scene = null;
      }
    });
    void now;
  }

  // ---------- 指针 ----------
  locate(x) {
    if (this.mode === 'single') return this.scene ? { scene: this.scene, x } : null;
    for (const i of this.visible()) {
      const lx = x + this.cam - this.segX(i);
      if (lx >= 0 && lx <= this.W && this.segs[i].scene) return { scene: this.segs[i].scene, x: lx };
    }
    return null;
  }

  setPointer(x, y, active = true) {
    if (this.mode === 'scroll') for (const s of this.segs) s.scene?.setPointer(-1e4, -1e4, false);
    const hit = this.locate(x);
    hit?.scene.setPointer(hit.x, y, active);
  }

  poke(x, y) {
    const hit = this.locate(x);
    return hit ? hit.scene.poke(hit.x, y) : null;
  }

  // ---------- 主循环 ----------
  loop(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (this.gustSource) this.gustTarget = this.gustSource();
    const k = this.gustTarget > this.gust ? 6 : 1.2;
    this.gust += (this.gustTarget - this.gust) * Math.min(1, dt * k);
    if (this.gust < 0.002) this.gust = 0;
    this.scene?.setGust(this.gust);
    for (const s of this.segs) s.scene?.setGust(this.gust);

    if (this.mode === 'single' && this.scene) {
      ctx.drawImage(this.scene.draw(now), 0, 0);
    } else if (this.mode === 'scroll' && this.segs.length) {
      // 自动展卷：静置 3.5 秒后继续向左缓行
      // 吹一口气，画卷被吹着向左展开
      if (this.gust > 0.05 && this.camTarget > 0) {
        this.camTarget = Math.max(0, this.camTarget - this.gust * this.W * 0.5 * dt);
        this.cam = this.camTarget;
      } else if (now - this.lastInput > 3500 && this.camTarget > 0) {
        const v = Math.max(24, this.W * 0.028);
        this.camTarget = Math.max(0, this.camTarget - v * dt);
        this.cam = this.camTarget;
      } else {
        this.cam += (this.camTarget - this.cam) * Math.min(1, dt * 8);
      }
      this.ensureScenes(now);
      ctx.clearRect(0, 0, this.pw, this.ph);
      const vis = this.visible().sort((a, b) => b - a); // 先画左边（卷尾方向），右边的段落以渐变边缘压在上面
      const last = this.segs.length - 1;
      for (const i of vis) {
        const sc = this.segs[i].scene;
        if (!sc) continue;
        const frame = sc.draw(now);
        const dx = Math.round((this.segX(i) - this.cam) * this.dpr);
        if (i === last || frame.width !== this.pw) {
          ctx.drawImage(frame, dx, 0);
          continue;
        }
        const { ov, pw, ph } = this;
        ctx.drawImage(frame, ov, 0, pw - ov, ph, dx + ov, 0, pw - ov, ph);
        if (dx + ov <= 0) continue;
        const t = this.tmp.getContext('2d');
        t.globalCompositeOperation = 'copy';
        t.drawImage(frame, 0, 0, ov, ph, 0, 0, ov, ph);
        t.globalCompositeOperation = 'destination-in';
        t.drawImage(this.mask, 0, 0);
        ctx.drawImage(this.tmp, dx, 0);
      }
      ctx.drawImage(this.vignette, 0, 0);
      this.onScroll?.(this.progress);
    }

    if (this.snapshot) {
      const k = (now - this.snapshot.t0) / 1000 / TRANSITION;
      if (k >= 1) {
        this.snapshot.canvas.width = 0;
        this.snapshot = null;
      } else {
        ctx.globalAlpha = 1 - easeOut(k);
        ctx.drawImage(this.snapshot.canvas, 0, 0, this.pw, this.ph);
        ctx.globalAlpha = 1;
      }
    }
    requestAnimationFrame(this.loop);
  }
}
