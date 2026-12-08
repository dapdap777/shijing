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

// 一路转过的角度：signed 为正负相抵后的净转角（画一圈约 2π），angs 为每一步的转角
function turning(c) {
  let signed = 0;
  let abs = 0;
  const angs = [];
  for (let i = 1; i < c.length - 1; i++) {
    const a1 = Math.atan2(c[i][1] - c[i - 1][1], c[i][0] - c[i - 1][0]);
    const a2 = Math.atan2(c[i + 1][1] - c[i][1], c[i + 1][0] - c[i][0]);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    // 原路折返（尖角近 180°）往哪边转说不准：算作往回转，抵消之前的转向
    if (Math.abs(d) > 2.6 && signed) d = -Math.sign(signed) * Math.abs(d);
    signed += d;
    abs += Math.abs(d);
    angs.push(d);
  }
  return { signed, abs, angs };
}

// 尖角：相邻三步合起来转过 70° 以上
function countCorners(angs) {
  let n = 0;
  let last = -9;
  for (let i = 0; i < angs.length; i++) {
    const turn = (angs[i - 1] || 0) + angs[i] + (angs[i + 1] || 0);
    if (Math.abs(turn) > 1.2 && i - last > 2) {
      n++;
      last = i;
    }
  }
  return n;
}

function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export const SKETCH_LABELS = {
  moon: '月', sun: '日', mountain: '山', water: '水', cloud: '云', bird: '鸟', boat: '舟',
  tree: '树', flower: '花', lotus: '荷', rain: '雨', snow: '雪', star: '星', dot: '点', slash: '丝',
};

// 鸟还是舟：返回 [kind, lean]。看底是尖是平：∨、✓ 的转弯全挤在最低处的一个尖角上，
// ︶、\_/ 的转弯摊在整条弧上、底部也宽。宽扁、大小、高低只作轻微参考
function birdOrBoat(pts, box, cy, U, c, angs) {
  const { w, h, y } = box;
  const bottom = y + h;
  // 底部那一截（下方 25%）占了多宽：直边的 ∨ 约占四分之一，圆底、平底过半
  let lo = Infinity;
  let hi = -Infinity;
  for (const [px, py] of pts) {
    if (py < bottom - h * 0.25) continue;
    lo = Math.min(lo, px);
    hi = Math.max(hi, px);
  }
  const flat = (hi - lo) / Math.max(1, w);
  // 最低点附近（前后各一成半的笔长）转过的角度，占全笔净转角的多少
  let k = 0;
  c.forEach((p, i) => (p[1] > c[k][1] ? (k = i) : 0));
  const win = Math.max(1, Math.round(c.length * 0.15));
  let near = 0;
  let all = 0;
  angs.forEach((d, i) => {
    all += d;
    if (Math.abs(i + 1 - k) <= win) near += d;
  });
  const share = Math.min(1.2, Math.abs(near) / Math.max(0.6, Math.abs(all)));
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  const lean = (flat - 0.42) * 5 + (0.55 - share) * 4 + clamp((w / Math.max(1, h) - 2.6) * 0.3, 0.6)
    + clamp((w / U - 0.15) * 3, 0.4) + (cy - 0.5) * 1.5;
  return [lean > 0 ? 'boat' : 'bird', lean];
}

// 点标注时可选的意象：认错、认不出，都能自己指定；none 为「这笔不算」
export const SKETCH_PICK = ['moon', 'sun', 'mountain', 'water', 'cloud', 'bird', 'boat', 'tree', 'flower', 'lotus', 'rain', 'snow', 'star', 'none'];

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
  // 转了多少圈、有几个尖角：在粗一些的采样上量，手抖的细碎起伏不算数
  // 首尾相接：周长够长，或扁扁的一圈（船身）围出了面积
  const closed = gap < size * 0.3 && (len > size * 2.2 || (len > size * 1.8 && polygonArea(pts) > w * h * 0.3));
  const c = resample(pts, Math.max(2.5, size * 0.04));
  const T = turning(closed ? [...c, c[0], c[1] || c[0]] : c);
  const laps = Math.abs(T.signed) / (Math.PI * 2);
  const round = w / Math.max(1, h);
  const t = turns(pts, Math.max(4, size * 0.12));

  // 团团转了好几圈（螺旋、涂实）：圆的在高处是日、低处是荷，扁的是云纹
  if (laps >= 1.6) {
    if (size < U * 0.1) return out('flower');
    if (round > 0.6 && round < 1.65) return out(cy < 0.5 ? 'sun' : 'lotus');
    return out(cy < 0.6 ? 'cloud' : 'flower');
  }
  // 竖长：树干、竹
  if (h > w * 2 && h > H * 0.1) return out('tree');
  // 来回之字形：松、树（转向一正一反，抵消了）
  if (!closed && h > w * 0.9 && laps < 0.5 && xTurns(pts, Math.max(4, w * 0.15)) >= 3) return out('tree');

  // 闭合的圈（或画了大半圈）：日月、花、荷叶、月牙、船身、云朵
  if (closed || laps >= 0.72) {
    if (size < U * 0.08) return out('flower');
    // 小小的一团、转来转去：花瓣
    if (size < U * 0.15 && T.abs / (Math.PI * 2) > 2.6 && cy > 0.3) return out('flower');
    const corners = countCorners(T.angs);
    const circ = closed ? (4 * Math.PI * polygonArea(pts)) / Math.max(1, (len + gap) ** 2) : 1;
    if (round >= 1.65) {
      // 扁长的圈：起伏多的是云朵，平平的在低处是船身
      // 平平的一圈在高处像云，挨着水面就是船身（整幅里再看水）
      if (t.peaks >= 3) return out('cloud');
      if (cy < 0.4) return { ...out('cloud'), hull: true };
      return out('boat', 2);
    }
    // 瘦瘦的一弯：月牙——两道弧都在转，比三角形转得多
    const curvy = T.abs / (Math.PI * 2);
    if (closed && circ < 0.6 && curvy > 1.5 && cy < 0.6) return out('moon');
    // 三个尖角、边是直的：山（画在舟上则是帆，整幅里再合）
    if (closed && corners === 3 && circ < 0.8) return out('mountain');
    if (closed && circ < 0.6 && cy < 0.6) return out('moon');
    if (cy > 0.62) return out('lotus');
    // 圈里涂满了是日（朱砂一点），空心是月
    return out('moon');
  }
  // 开口朝左或朝右的一弯（大半个圆）：月牙
  if (laps >= 0.45 && round < 1.35 && Math.abs(end[1] - start[1]) > Math.abs(end[0] - start[0]) && cy < 0.6) return out('moon');

  // 短而直的斜线：雨丝
  if (straight > 0.85 && size < U * 0.12 && h > w * 0.6) return out('slash');
  // 长而平的线：水（低处）或云（高处）；很长的线即使有些弯也是水
  const flatLine = w > W * 0.18 && (h < w * 0.12 || (w > W * 0.5 && h < w * 0.2));
  // 波浪：起伏几回而不高
  const wavy = w > W * 0.25 && h < w * 0.25 && t.peaks + t.valleys >= 3;
  // 一道小浪「～」：最高处、最低处都在笔画中段，两端停在半腰
  const mid = (p) => p[1] > minY + h * 0.15 && p[1] < maxY - h * 0.15;
  const tilde = h < w * 0.45 && size > U * 0.06 && mid(start) && mid(end);
  if (flatLine || wavy || tilde) return out(cy > 0.42 ? 'water' : 'cloud');

  // 中间下凹（∨、✓、︶、\_/）：看底是尖是平——尖底是飞鸟，圆底、平底是小舟
  const ends = Math.min(start[1], end[1]);
  const sag = maxY - ends;
  const lowEnd = maxY - Math.max(start[1], end[1]);
  if (w < W * 0.5 && w > h * 0.5 && t.valleys >= 1 && sag > h * 0.6 && lowEnd > h * 0.2) {
    // 两个以上的凹（︶︶）是展翅的鸟
    if (t.valleys >= 2) return out('bird', -2);
    return out(...birdOrBoat(pts, box, cy, U, c, T.angs));
  }
  // 两端低、中间隆起：山（一峰或数峰）；小而扁的「︵︵」是飞鸟，不论画在多高
  const rise = Math.max(start[1], end[1]) - minY;
  if (t.peaks >= 1 && rise > h * 0.5) {
    if (t.peaks >= 2 && w < U * 0.25 && h < w * 0.45 && cy < 0.75) return out('bird', -2);
    if (t.peaks === 1 && w < U * 0.12 && h < w * 0.8 && cy < 0.45) return out('bird', -2);
    return out('mountain');
  }
  if (cy > 0.55 && w > h * 1.6) return out('boat', 1);
  return out(null); // 认不出：仍保留位置，可能是往圈里涂的几笔
}

// 整幅草图 → 意象（含数量），点多是雪，斜线多是雨
// forced：{ 第几笔: 意象 }，用户点标注改过的笔画，以用户为准
export function sketchTags(strokes, W, H, forced = {}) {
  const dropped = new Set(); // 被指定为「不算」的笔画原本认成什么：点、丝整组一起作罢
  let marks = strokes.map((s, i) => {
    const m = classifyStroke(s, W, H);
    if (m) m.i = i;
    if (m && forced[i] === 'none') dropped.add(m.kind);
    if (m && forced[i]) {
      const none = forced[i] === 'none';
      Object.assign(m, { kind: none ? null : forced[i], label: none ? '' : SKETCH_LABELS[forced[i]], forced: true, ignored: none, lean: null, hull: false });
    }
    return m;
  }).filter(Boolean);
  const label = (m) => (m.label = SKETCH_LABELS[m.kind] || '');
  const inBox = (o, b, pad = 0) => o.box.x + o.box.w / 2 > b.x - pad && o.box.x + o.box.w / 2 < b.x + b.w + pad;
  const drop = (gone) => (marks = marks.filter((o) => !gone.includes(o)));
  // 舟上竖一笔是桅杆，舟上的三角是帆：都归入舟
  for (const m of marks.filter((o) => o.kind === 'boat')) {
    const parts = marks.filter((o) => o !== m && !o.forced && ['tree', 'slash', 'mountain', 'moon', 'cloud', null].includes(o.kind)
      && inBox(o, m.box) && o.box.y + o.box.h > m.box.y - m.box.h * 0.3 && o.box.y + o.box.h < m.box.y + m.box.h * 1.2 && o.box.y < m.box.y);
    drop(parts);
  }
  // 圈的四周一圈短线：光芒四射的日
  for (const m of marks.filter((o) => o.kind === 'moon' || o.kind === 'lotus' || o.kind === 'flower')) {
    const r = Math.max(m.box.w, m.box.h) / 2;
    const [mx, my] = [m.box.x + m.box.w / 2, m.box.y + m.box.h / 2];
    const rays = marks.filter((o) => o !== m && !o.forced && ['dot', 'slash', 'tree', 'water', 'cloud', 'bird', null].includes(o.kind) && Math.max(o.box.w, o.box.h) < r * 1.6
      && Math.hypot(o.box.x + o.box.w / 2 - mx, o.box.y + o.box.h / 2 - my) < r * 2.4);
    if (rays.length >= 3 && !m.forced) {
      m.kind = 'sun';
      label(m);
      drop(rays);
    }
  }
  // 竖线顶上一个圈：大的是树冠，小的是一朵花
  const stems = marks.filter((o) => o.kind === 'tree' || o.kind === 'slash' || (!o.kind && o.box.h > o.box.w * 1.5));
  for (const m of stems) {
    const top = m.box.y;
    const crown = marks.find((o) => o !== m && !o.forced && ['moon', 'sun', 'lotus', 'flower', 'cloud', 'mountain', null].includes(o.kind)
      && Math.abs(m.box.x + m.box.w / 2 - (o.box.x + o.box.w / 2)) < o.box.w * 0.6 && Math.abs(o.box.y + o.box.h - top) < Math.max(o.box.h * 0.45, 8) && o.box.y < top);
    if (!crown) continue;
    if (!m.forced) {
      m.kind = Math.max(crown.box.w, crown.box.h) < Math.min(W, H) * 0.1 ? 'flower' : 'tree';
      label(m);
      m.anchor = [crown.box.x + crown.box.w / 2, crown.box.y];
    }
    drop([crown]);
  }
  // 贴着树干的几笔短画：枝桠
  for (const m of marks.filter((o) => o.kind === 'tree')) {
    const b = m.box;
    const twigs = marks.filter((o) => o !== m && !o.forced && ['slash', 'bird', 'boat', 'mountain', 'water', null].includes(o.kind)
      && Math.max(o.box.w, o.box.h) < Math.max(b.h, b.w) * 0.6
      && o.box.x < b.x + b.w + 4 && o.box.x + o.box.w > b.x - 4 && o.box.y < b.y + b.h && o.box.y + o.box.h > b.y);
    drop(twigs);
  }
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
  // 认不出的笔画也留着，标一个「?」，等用户点开指定
  const unknown = marks.filter((m) => !m.kind && !m.ignored);
  for (const m of unknown) m.label = '?';
  marks = marks.filter((m) => m.kind);
  // 鸟与舟拿不准时看水：贴着水面的是舟，远在水面之上的是鸟
  const waters = marks.filter((m) => m.kind === 'water');
  for (const m of marks) {
    if (!waters.length || m.forced) continue;
    const foot = (m.box.y + m.box.h) / H;
    const near = Math.min(...waters.map((o) => Math.abs(foot - (o.box.y + o.box.h / 2) / H)));
    if (m.hull && near < 0.06) {
      m.kind = 'boat';
      label(m);
      continue;
    }
    if ((m.kind !== 'bird' && m.kind !== 'boat') || m.lean == null) continue;
    const above = waters.every((o) => foot < (o.box.y + o.box.h / 2) / H - 0.12);
    const lean = m.lean + (near < 0.06 ? 2.5 : above ? -1.5 : 0);
    m.kind = lean > 0 ? 'boat' : 'bird';
    label(m);
  }
  const tags = {};
  const add = (k, n = 1) => (tags[k] = (tags[k] || 0) + n);
  const GROUPED = ['dot', 'slash', 'rain', 'snow', 'star'];
  for (const m of marks) if (!GROUPED.includes(m.kind)) add(m.kind);
  // 点与斜丝成组算。一组里有一笔被指定过，整组跟着改：把「雪」标注改成「星」，所有的点都是星
  const dots = dropped.has('dot') ? [] : marks.filter((m) => m.kind === 'dot');
  const slashes = dropped.has('slash') ? [] : marks.filter((m) => m.kind === 'slash');
  const picked = (k) => marks.filter((m) => m.forced && m.kind === k).length;
  for (const k of ['rain', 'snow', 'star']) if (picked(k)) add(k, picked(k));
  // 点：指定过就听用户的；否则四点以上才算，在上半、又有月是星，满纸都有是雪
  let dotKind = picked('star') ? 'star' : picked('snow') ? 'snow' : null;
  if (!dotKind && dots.length >= 4) {
    const high = dots.filter((d) => d.cy < 0.45).length;
    dotKind = high > dots.length * 0.8 && tags.moon ? 'star' : 'snow';
  }
  if (dotKind && dots.length) add(dotKind, dots.length);
  // 斜丝：三道以上是雨；指定过「雨」也算
  const rainy = picked('rain') > 0 || slashes.length >= 3;
  if (rainy && slashes.length) add('rain', slashes.length);
  // 每组只标一个字（画板上按字去重）；不够数、还说不准的标「?」，点开可指定
  for (const m of dots) {
    m.group = dotKind;
    m.label = dotKind ? SKETCH_LABELS[dotKind] : '?';
  }
  for (const m of slashes) {
    m.group = rainy ? 'rain' : null;
    m.label = rainy ? '雨' : '?';
  }
  return { tags, marks: [...marks.filter((m) => (m.kind !== 'dot' && m.kind !== 'slash') || dots.includes(m) || slashes.includes(m)), ...unknown] };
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

// ---------- 画法图例 ----------
// 每样意象一种示范画法：strokes 画在一个单位方框里（0–1），place 说明方框放在画板何处（中心的横、纵比例）、
// 多大（占画板短边的比例）。图例的小图、点一下示范落笔、单元测试，用的都是这同一份笔画。
const ring = (cx, cy, r, ry = r, a0 = 0, a1 = Math.PI * 2, n = 28) =>
  Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(a0 + ((a1 - a0) * i) / n), cy + ry * Math.sin(a0 + ((a1 - a0) * i) / n)]);
const seg = (x0, y0, x1, y1, n = 8) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
const path = (...pts) => pts.slice(1).flatMap((q, i) => seg(...pts[i], ...q, 6).slice(i ? 1 : 0));
const wave = (x0, x1, y, amp, n) => Array.from({ length: 41 }, (_, i) => [x0 + ((x1 - x0) * i) / 40, y + amp * Math.sin((i / 40) * Math.PI * 2 * n)]);

export const SKETCH_GUIDE = [
  { key: 'moon', label: '月', how: '画一个圈', place: [0.72, 0.22, 0.16], strokes: [ring(0.5, 0.5, 0.42)] },
  {
    key: 'sun', label: '日', how: '圈外一圈短线，或往圈里涂几笔', place: [0.26, 0.22, 0.24],
    strokes: [ring(0.5, 0.5, 0.24), ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return seg(0.5 + Math.cos(a) * 0.33, 0.5 + Math.sin(a) * 0.33, 0.5 + Math.cos(a) * 0.46, 0.5 + Math.sin(a) * 0.46, 4);
    })],
  },
  { key: 'mountain', label: '山', how: '一笔起伏，两头低、中间高', place: [0.5, 0.48, 0.55], strokes: [path([0.02, 0.85], [0.3, 0.2], [0.5, 0.6], [0.72, 0.35], [0.98, 0.85])] },
  { key: 'water', label: '水', how: '低处一道长长的横线', place: [0.5, 0.84, 0.75], strokes: [seg(0, 0.5, 1, 0.52, 20)] },
  { key: 'cloud', label: '云', how: '高处一道波浪线', place: [0.5, 0.3, 0.5], strokes: [wave(0, 1, 0.5, 0.07, 2)] },
  { key: 'bird', label: '鸟', how: '小小的尖底 ∨，像展开的双翅', place: [0.62, 0.3, 0.08], strokes: [path([0.05, 0.25], [0.5, 0.65], [0.95, 0.25])] },
  {
    key: 'boat', label: '舟', how: '圆底或平底的 ︶，可加桅杆和帆', place: [0.5, 0.72, 0.2],
    strokes: [path([0.05, 0.62], [0.25, 0.85], [0.75, 0.85], [0.95, 0.62]), seg(0.5, 0.8, 0.5, 0.15), path([0.52, 0.18], [0.8, 0.6], [0.52, 0.6])],
  },
  { key: 'tree', label: '树', how: '一道竖线，顶上加一个大圈作树冠', place: [0.2, 0.55, 0.4], strokes: [seg(0.5, 0.98, 0.5, 0.45, 12), ring(0.5, 0.27, 0.2, 0.18)] },
  { key: 'flower', label: '花', how: '细茎顶上一个小圈', place: [0.8, 0.62, 0.14], strokes: [seg(0.5, 1, 0.5, 0.42, 10), ring(0.5, 0.25, 0.17)] },
  { key: 'lotus', label: '荷', how: '低处画一个圈，是一片荷叶', place: [0.35, 0.78, 0.15], strokes: [ring(0.5, 0.5, 0.45, 0.4)] },
  {
    key: 'rain', label: '雨', how: '三道以上短短的斜线', place: [0.5, 0.4, 0.3],
    strokes: Array.from({ length: 5 }, (_, i) => seg(0.08 + i * 0.2, 0.2 + (i % 2) * 0.2, 0.14 + i * 0.2, 0.5 + (i % 2) * 0.2, 4)),
  },
  {
    key: 'snow', label: '雪', how: '满纸点上四点以上', place: [0.5, 0.5, 0.8],
    strokes: [[0.1, 0.15], [0.45, 0.1], [0.85, 0.2], [0.25, 0.45], [0.7, 0.5], [0.15, 0.8], [0.55, 0.85], [0.9, 0.75]].map((p) => [p]),
  },
  {
    key: 'star', label: '星', how: '画了月，再在高处点几点', place: [0.5, 0.22, 0.4],
    strokes: [ring(0.5, 0.5, 0.15), ...[[0.08, 0.15], [0.3, 0.08], [0.75, 0.12], [0.92, 0.3], [0.15, 0.6]].map((p) => [p])],
  },
];

// 示范笔画落在画板上的坐标；一个点的「笔画」补成极短的一笔，和手点下去时一样
export function guideStrokes(entry, W, H) {
  const [px, py, s] = entry.place;
  const u = Math.min(W, H) * s;
  const ox = px * W - u / 2;
  const oy = py * H - u / 2;
  return entry.strokes.map((st) => {
    const pts = st.map(([x, y]) => [ox + x * u, oy + y * u]);
    return pts.length === 1 ? [pts[0], [pts[0][0] + 0.5, pts[0][1] + 0.5]] : pts;
  });
}
