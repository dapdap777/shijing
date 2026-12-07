// 以画寻诗：读懂随手画的几笔（圆是月、三角是山、横线是水、小 v 是飞鸟……），再从诗库里找意象最契合的一首。
// 只用几何特征，不依赖任何模型；纯函数，便于单元测试。

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// 去掉过密的点，让特征不受采样频率影响
function resample(pts, step) {
  const out = [pts[0]];
  for (const p of pts) if (dist(p, out[out.length - 1]) >= step) out.push(p);
  if (out.length === 1 && pts.length > 1) out.push(pts[pts.length - 1]);
  return out;
}

// 竖直方向上的拐点：返回峰（y 最小处）与谷（y 最大处）的个数，忽略小抖动
function turns(pts, tol) {
  let peaks = 0;
  let valleys = 0;
  let dir = 0; // -1 向上，1 向下
  let ext = pts[0][1];
  for (const [, y] of pts) {
    if (dir <= 0 && y > ext + tol) {
      if (dir === -1) peaks++;
      dir = 1;
      ext = y;
    } else if (dir >= 0 && y < ext - tol) {
      if (dir === 1) valleys++;
      dir = -1;
      ext = y;
    } else if ((dir === 1 && y > ext) || (dir === -1 && y < ext)) ext = y;
  }
  return { peaks, valleys, first: dir };
}

// 水平方向来回的次数（画树、画竹的之字形）
function xTurns(pts, tol) {
  let n = 0;
  let dir = 0;
  let ext = pts[0][0];
  for (const [x] of pts) {
    if (dir <= 0 && x > ext + tol) {
      if (dir === -1) n++;
      dir = 1;
      ext = x;
    } else if (dir >= 0 && x < ext - tol) {
      if (dir === 1) n++;
      dir = -1;
      ext = x;
    } else if ((dir === 1 && x > ext) || (dir === -1 && x < ext)) ext = x;
  }
  return n;
}

export const SKETCH_LABELS = {
  moon: '月', sun: '日', mountain: '山', water: '水', cloud: '云', bird: '鸟', boat: '舟',
  tree: '树', flower: '花', lotus: '荷', dot: '点', slash: '丝',
};

// 鸟还是舟：返回 [kind, lean]。主要看底部的形状，其次是宽扁、大小，画在多高只作轻微参考
function birdOrBoat(pts, box, cy, U) {
  const { w, h, y } = box;
  const bottom = y + h;
  // 底部那一截（下方 25%）占了多宽：∨ 尖底很窄，︶ 圆底、\_/ 平底很宽
  let lo = Infinity;
  let hi = -Infinity;
  for (const [px, py] of pts) {
    if (py < bottom - h * 0.25) continue;
    lo = Math.min(lo, px);
    hi = Math.max(hi, px);
  }
  const flat = (hi - lo) / Math.max(1, w);
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  const lean = (flat - 0.36) * 7 + clamp((w / Math.max(1, h) - 2.6) * 0.35, 0.8) + clamp((w / U - 0.11) * 6, 0.7) + (cy - 0.5) * 2;
  return [lean > 0 ? 'boat' : 'bird', lean];
}

// 点标注可以互换的意象：认错时一点就改
export const SKETCH_SWAP = { bird: 'boat', boat: 'bird' };

// 认一笔：points 为 [[x, y], ...]（画布坐标），W、H 为画布尺寸
export function classifyStroke(points, W, H) {
  if (!points?.length) return null;
  const U = Math.min(W, H);
  const pts = resample(points, U * 0.004);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let len = 0;
  pts.forEach((p, i) => {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
    if (i) len += dist(p, pts[i - 1]);
  });
  const w = maxX - minX;
  const h = maxY - minY;
  const size = Math.max(w, h);
  const cx = (minX + maxX) / 2 / W;
  const cy = (minY + maxY) / 2 / H;
  const start = pts[0];
  const end = pts[pts.length - 1];
  const gap = dist(start, end);
  const straight = len ? gap / len : 1;
  const box = { x: minX, y: minY, w, h };
  // 标注落在笔画的最高处（横线则在右端）
  const top = pts.reduce((a, p) => (p[1] < a[1] ? p : a), pts[0]);
  const right = pts.reduce((a, p) => (p[0] > a[0] ? p : a), pts[0]);
  // lean：鸟与舟的倾向，负为鸟、正为舟，整幅图里再参考水面的位置
  const out = (kind, lean) => ({ kind, label: SKETCH_LABELS[kind], box, cx, cy, lean, anchor: kind === 'water' || kind === 'cloud' ? right : top });

  // 点：雪、星
  if (size < U * 0.03) return out('dot');
  // 闭合的圈：日月、花、荷叶
  const closed = gap < size * 0.3 && len > size * 2.2;
  const round = w / Math.max(1, h);
  if (closed && round > 0.55 && round < 1.8) {
    if (size < U * 0.07) return out('flower');
    if (cy > 0.6) return out('lotus');
    // 圈里涂满了是日（朱砂一点），空心是月
    const filled = len > Math.PI * ((w + h) / 2) * 2.2;
    return out(filled ? 'sun' : 'moon');
  }
  // 短而直的斜线：雨丝
  if (straight > 0.85 && size < U * 0.12 && h > w * 0.6) return out('slash');
  // 长而平的线：水（低处）或云（高处）
  if (w > W * 0.18 && h < w * 0.22) return out(cy > 0.42 ? 'water' : 'cloud');
  const tol = Math.max(4, size * 0.12);
  const t = turns(pts, tol);
  // 一笔里绕了好几圈：圆圆的一团在高处是涂实的日，扁长的是云纹
  if (len > size * 3) {
    if (round > 0.7 && round < 1.45 && size > U * 0.06) return out(cy < 0.5 ? 'sun' : 'lotus');
    return out(cy < 0.55 ? 'cloud' : 'flower');
  }
  // 竖长：树干、竹；来回之字形也是树
  if (h > w * 2 && h > H * 0.1) return out('tree');
  if (h > w * 0.9 && xTurns(pts, Math.max(4, w * 0.15)) >= 3) return out('tree');
  // 中间下凹的小弧（∨、︶）：看底是尖是平——尖底（∨、两翅相接）是飞鸟，圆底、平底（︶、\_/）是小舟
  const ends = Math.min(start[1], end[1]);
  const sag = maxY - ends;
  if (w < W * 0.3 && w > h * 1.3 && t.valleys >= 1 && sag > h * 0.6) {
    // 两个以上的凹（︶︶）是展翅的鸟
    if (t.valleys >= 2) return out('bird', -2);
    return out(...birdOrBoat(pts, box, cy, U));
  }
  // 两端低、中间隆起：山（一峰或数峰）；小而扁的「︵︵」是飞鸟，不论画在多高
  const rise = Math.max(start[1], end[1]) - minY;
  if (t.peaks >= 1 && rise > h * 0.5) {
    if (w < U * 0.16 && h < w * 0.8 && (t.peaks >= 2 ? cy < 0.75 : cy < 0.45)) return out('bird', -2);
    return out('mountain');
  }
  // 闭合的扁长圈：画在低处是船身，高处是一朵云
  if (closed && round >= 1.8 && w < W * 0.35) return out(cy > 0.4 ? 'boat' : 'cloud', cy > 0.4 ? 2 : 0);
  if (cy > 0.55 && w > h * 1.6) return out('boat', 1);
  return out(null); // 认不出：仍保留位置，可能是往圈里涂的几笔
}

// 整幅草图 → 意象（含数量），点多是雪，斜线多是雨
// forced：{ 第几笔: 意象 }，用户点标注改过的笔画，以用户为准
export function sketchTags(strokes, W, H, forced = {}) {
  let marks = strokes.map((s, i) => {
    const m = classifyStroke(s, W, H);
    if (m) m.i = i;
    if (m && forced[i]) Object.assign(m, { kind: forced[i], label: SKETCH_LABELS[forced[i]], forced: true, lean: null });
    return m;
  }).filter(Boolean);
  const label = (m) => (m.label = SKETCH_LABELS[m.kind] || '');
  // 先画圈、再往圈里涂几笔：月变成日
  for (const m of marks) {
    if (m.kind !== 'moon') continue;
    const inside = marks.filter((o) => o !== m && o.kind !== 'moon' && o.box.x + o.box.w / 2 > m.box.x && o.box.x + o.box.w / 2 < m.box.x + m.box.w
      && o.box.y + o.box.h / 2 > m.box.y && o.box.y + o.box.h / 2 < m.box.y + m.box.h && Math.max(o.box.w, o.box.h) < Math.max(m.box.w, m.box.h));
    if (inside.length) {
      m.kind = 'sun';
      label(m);
      marks = marks.filter((o) => !inside.includes(o));
    }
  }
  marks = marks.filter((m) => m.kind);
  // 鸟与舟拿不准时看水：贴着水面的是舟，远在水面之上的是鸟
  const waters = marks.filter((m) => m.kind === 'water');
  for (const m of marks) {
    if ((m.kind !== 'bird' && m.kind !== 'boat') || m.lean == null || !waters.length) continue;
    const foot = (m.box.y + m.box.h) / H;
    const near = Math.min(...waters.map((o) => Math.abs(foot - (o.box.y + o.box.h / 2) / H)));
    const above = waters.every((o) => foot < (o.box.y + o.box.h / 2) / H - 0.12);
    const lean = m.lean + (near < 0.06 ? 2.5 : above ? -1.5 : 0);
    m.kind = lean > 0 ? 'boat' : 'bird';
    label(m);
  }
  const tags = {};
  const add = (k) => (tags[k] = (tags[k] || 0) + 1);
  const dots = marks.filter((m) => m.kind === 'dot');
  const slashes = marks.filter((m) => m.kind === 'slash');
  for (const m of marks) if (m.kind !== 'dot' && m.kind !== 'slash') add(m.kind);
  if (dots.length >= 4) {
    // 点在上半是星，满纸都有是雪
    const high = dots.filter((d) => d.cy < 0.45).length;
    tags[high > dots.length * 0.8 && tags.moon ? 'star' : 'snow'] = dots.length;
  }
  if (slashes.length >= 3) tags.rain = slashes.length;
  // 给每一笔一个可见的标注
  for (const m of dots) m.label = tags.snow ? '雪' : tags.star ? '星' : '';
  for (const m of slashes) m.label = tags.rain ? '雨' : '';
  return { tags, marks };
}

// 诗里的意象 → 草图的意象
const POEM_KEYS = {
  moon: ['moon'], sun: ['sun'], mountain: ['mountain'], water: ['water', 'waterfall'], cloud: ['cloud'],
  bird: ['bird', 'goose', 'crane'], boat: ['boat'], tree: ['tree', 'pine', 'willow', 'bamboo', 'maple'],
  flower: ['flower'], lotus: ['lotus'], snow: ['snow'], rain: ['rain'], star: ['star'],
};

// 给诗库打分：画了的意象诗里有，得分；诗里有而没画，轻微扣分；画了而诗里没有，扣分
export function matchPoems(tags, poems, parse) {
  const keys = Object.keys(tags);
  if (!keys.length) return [];
  return poems
    .map((poem) => {
      const pt = parse(poem.text).tags;
      let score = 0;
      const hit = [];
      for (const k of keys) {
        const ok = POEM_KEYS[k].some((pk) => pt[pk]);
        if (ok) {
          score += 1 + Math.min(2, tags[k] - 1) * 0.15;
          hit.push(k);
        } else score -= 0.6;
      }
      const extra = Object.entries(POEM_KEYS).filter(([k, pks]) => !tags[k] && pks.some((pk) => pt[pk])).length;
      score -= extra * 0.12;
      return { poem, score, hit };
    })
    .filter((r) => r.hit.length)
    .sort((a, b) => b.score - a.score);
}
