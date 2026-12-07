// 画板：在画上铺一层半透明的纸，随手画几笔，边画边标出认得的意象。
import { sketchTags, SKETCH_SWAP } from './sketch.js';

const INK = '30,28,26';

export class SketchPad {
  constructor(root, { onChange } = {}) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.onChange = onChange;
    this.strokes = []; // 每笔：[[x, y, 笔宽], ...]
    this.cur = null;
    this.marks = [];
    this.tags = {};
    this.forced = {}; // 用户点标注改过的笔画：{ 第几笔: 意象 }
    this.hits = []; // 可点的标注
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
  }

  get open() {
    return !this.root.hidden;
  }

  show() {
    this.root.hidden = false;
    this.root.classList.remove('leaving');
    this.resize();
    this.clear();
  }

  hide() {
    // 纸慢慢淡去，底下的画显出来
    this.root.classList.add('leaving');
    setTimeout(() => {
      this.root.hidden = true;
      this.root.classList.remove('leaving');
    }, 700);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = this.canvas.clientWidth;
    this.H = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }

  clear() {
    this.strokes = [];
    this.forced = {};
    this.update();
  }

  undo() {
    this.strokes.pop();
    delete this.forced[this.strokes.length];
    this.update();
  }

  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  // 点到鸟、舟的红字：两者互换，不落笔
  swapAt(x, y) {
    const hit = this.hits.find((h) => Math.hypot(x - h.x, y - h.y) < 22);
    if (!hit) return false;
    this.forced[hit.i] = SKETCH_SWAP[hit.kind];
    this.update();
    return true;
  }

  down(e) {
    const [x, y] = this.local(e);
    if (this.swapAt(x, y)) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.cur = [[x, y, 3]];
    this.lastT = performance.now();
    this.width = 6;
  }

  // 运笔越快线越细，慢处墨重
  move(e) {
    if (!this.cur) return;
    const [x, y] = this.local(e);
    const last = this.cur[this.cur.length - 1];
    const d = Math.hypot(x - last[0], y - last[1]);
    if (d < 1.5) return;
    const now = performance.now();
    const v = d / Math.max(1, now - this.lastT);
    this.lastT = now;
    const target = Math.max(2.2, Math.min(9, 9 - v * 3.2));
    this.width += (target - this.width) * 0.35;
    const p = [x, y, this.width];
    this.cur.push(p);
    this.seg(last, p);
  }

  up() {
    if (!this.cur) return;
    if (this.cur.length === 1) this.cur.push([this.cur[0][0] + 0.5, this.cur[0][1] + 0.5, 5]);
    this.strokes.push(this.cur);
    this.cur = null;
    this.update();
  }

  // 实笔：不透明的墨色，接头处不会叠出深点
  seg(a, b) {
    const { ctx } = this;
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgb(${INK})`;
    ctx.lineWidth = b[2];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }

  update() {
    const { tags, marks } = sketchTags(this.strokes.map((s) => s.map(([x, y]) => [x, y])), this.W, this.H, this.forced);
    this.tags = tags;
    this.marks = marks;
    this.redraw();
    this.onChange?.(tags);
  }

  redraw() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.W, this.H);
    // 每笔先整条描一道淡淡的晕（一条路径，不重叠），再上实笔
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of this.strokes) {
      ctx.strokeStyle = `rgba(${INK},0.07)`;
      ctx.lineWidth = 16;
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    for (const s of this.strokes) for (let i = 1; i < s.length; i++) this.seg(s[i - 1], s[i]);
    // 认出的意象：在笔画右上角钤一个朱红小字
    const r = 11;
    ctx.font = `15px "Ma Shan Zheng","STKaiti","KaiTi",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    this.hits = [];
    for (const m of this.marks) {
      if (!m.label) continue;
      if (m.kind === 'dot' || m.kind === 'slash') {
        // 雨雪只标一次
        if (placed.some((p) => p.label === m.label)) continue;
      }
      const [ax, ay] = m.anchor;
      const x = Math.min(this.W - r - 4, ax + r * 1.4);
      const y = Math.max(r + 4, ay - r * 1.2);
      placed.push({ label: m.label });
      ctx.fillStyle = 'rgba(178,42,32,0.9)';
      ctx.beginPath();
      ctx.roundRect(x - r, y - r, r * 2, r * 2, 3);
      ctx.fill();
      ctx.fillStyle = '#f4eee0';
      ctx.fillText(m.label, x, y + 1);
      // 鸟、舟可点：右下角一个小小的「互换」角标
      if (SKETCH_SWAP[m.kind]) {
        this.hits.push({ x, y, i: m.i, kind: m.kind });
        swapMark(ctx, x + r + 7, y + r - 3);
      }
    }
  }
}

// 互换角标：上一道向右、下一道向左的小箭头
function swapMark(ctx, x, y) {
  ctx.save();
  ctx.strokeStyle = 'rgba(178,42,32,0.9)';
  ctx.lineWidth = 1.4;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 4.5, y - 2.5);
  ctx.lineTo(x + 4.5, y - 2.5);
  ctx.lineTo(x + 2, y - 5);
  ctx.moveTo(x + 4.5, y + 2.5);
  ctx.lineTo(x - 4.5, y + 2.5);
  ctx.lineTo(x - 2, y + 5);
  ctx.stroke();
  ctx.restore();
}
