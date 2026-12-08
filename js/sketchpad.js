// 画板：在画上铺一层半透明的纸，随手画几笔，边画边标出认得的意象。
import { sketchTags, SKETCH_PICK, SKETCH_LABELS, guideStrokes } from './sketch.js';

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
    // 点标注弹出的意象选单
    this.picker = document.createElement('div');
    this.picker.className = 'sketch-pick';
    this.picker.hidden = true;
    this.picker.setAttribute('role', 'menu');
    for (const k of SKETCH_PICK) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = k;
      b.textContent = k === 'none' ? '不算' : SKETCH_LABELS[k];
      b.addEventListener('click', () => this.pick(k));
      this.picker.append(b);
    }
    root.append(this.picker);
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
    cancelAnimationFrame(this.demoRaf);
    this.closePicker();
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
    cancelAnimationFrame(this.demoRaf);
    this.closePicker();
    this.strokes = [];
    this.forced = {};
    this.update();
  }

  undo() {
    this.closePicker();
    this.strokes.pop();
    delete this.forced[this.strokes.length];
    this.update();
  }

  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  // 点到标注：弹出选单，指定这一笔画的是什么
  openPicker(x, y) {
    const hit = this.hits.find((h) => Math.hypot(x - h.x, y - h.y) < 22);
    if (!hit) return false;
    this.picking = hit;
    const p = this.picker;
    for (const b of p.children) b.classList.toggle('on', b.dataset.kind === (hit.kind || ''));
    p.hidden = false;
    const r = this.canvas.getBoundingClientRect();
    const pw = p.offsetWidth;
    const ph = p.offsetHeight;
    p.style.left = `${Math.max(8, Math.min(r.width - pw - 8, x - pw / 2))}px`;
    p.style.top = `${y + 20 + ph < r.height ? y + 18 : y - ph - 18}px`;
    return true;
  }

  closePicker() {
    this.picker.hidden = true;
    this.picking = null;
  }

  pick(kind) {
    if (!this.picking) return;
    this.forced[this.picking.i] = kind;
    this.closePicker();
    this.update();
  }

  down(e) {
    const [x, y] = this.local(e);
    if (!this.picker.hidden) {
      // 选单开着时点别处：先收起选单，这一下不落笔
      this.closePicker();
      return;
    }
    if (this.openPicker(x, y)) return;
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

  // 示范：照图例的画法一笔一笔画出来，画完照常识别
  demo(entry) {
    this.closePicker();
    cancelAnimationFrame(this.demoRaf);
    const strokes = guideStrokes(entry, this.W, this.H).map((st) => st.map(([x, y], i) => [x, y, 3 + 3 * Math.sin((Math.PI * (i + 1)) / (st.length + 1))]));
    let k = 0;
    let shown = 0;
    let t0 = performance.now();
    const step = (now) => {
      const st = strokes[k];
      // 一笔约 0.35 秒（点是一下），笔与笔之间稍停
      const n = Math.min(st.length, Math.ceil(((now - t0) / (st.length > 2 ? 350 : 60)) * st.length));
      for (let i = Math.max(1, shown); i < n; i++) this.seg(st[i - 1], st[i]);
      shown = n;
      if (n >= st.length) {
        this.strokes.push(st);
        k++;
        shown = 0;
        t0 = now + 90;
        if (k >= strokes.length) return this.update();
        this.update();
      }
      this.demoRaf = requestAnimationFrame(step);
    };
    this.demoRaf = requestAnimationFrame(step);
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
      // 「?」的点与「?」的丝是两组，各标一个
      const key = m.label === '?' ? `${m.kind}?` : m.label;
      if (['dot', 'slash', 'rain', 'snow', 'star'].includes(m.kind)) {
        // 雨、雪、星成组，只标一次
        if (placed.some((p) => p.key === key)) continue;
      }
      const [ax, ay] = m.anchor;
      const x = Math.min(this.W - r - 4, ax + r * 1.4);
      const y = Math.max(r + 4, ay - r * 1.2);
      placed.push({ key });
      const unknown = !m.kind || m.label === '?';
      ctx.fillStyle = unknown ? 'rgba(120,112,100,0.75)' : 'rgba(178,42,32,0.9)';
      ctx.beginPath();
      ctx.roundRect(x - r, y - r, r * 2, r * 2, 3);
      ctx.fill();
      ctx.fillStyle = '#f4eee0';
      ctx.fillText(m.label, x, y + 1);
      // 每个标注都可以点开改；点、丝这一组以它们合起来的意象为准
      this.hits.push({ x, y, i: m.i, kind: m.kind === 'dot' || m.kind === 'slash' ? m.group : m.kind });
    }
  }
}

