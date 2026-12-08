// 节气、钤印、以画寻诗的单元测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { termDate, currentTerm, JIEQI, JIEQI_NAMES } from '../js/jieqi.js';
import { sealText, sealLayout, encodeSeal, decodeSeal } from '../js/seal.js';
import { classifyStroke, sketchTags, matchPoems, SKETCH_GUIDE, SKETCH_PICK, guideStrokes } from '../js/sketch.js';
import { parsePoem, withOverrides } from '../js/parser.js';
import { POEMS, CATS, findPoem } from '../js/poems.js';

// ---------- 节气 ----------
const ymd = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

test('节气日期与历书一致', () => {
  // 取自历书：2024 立春 2/4、2025 春分 3/20、2026 清明 4/5、夏至 6/21、秋分 9/23、大雪 12/7、冬至 12/22、2027 小寒 1/5
  const cases = [[2024, '立春', '2024-2-4'], [2025, '春分', '2025-3-20'], [2026, '清明', '2026-4-5'], [2026, '夏至', '2026-6-21'],
    [2026, '秋分', '2026-9-23'], [2026, '大雪', '2026-12-7'], [2026, '冬至', '2026-12-22'], [2027, '小寒', '2027-1-5']];
  for (const [y, name, want] of cases) assert.equal(ymd(termDate(y, JIEQI_NAMES.indexOf(name))), want, name);
});

test('今日节气：第几天、距下一个节气几天，跨年也对', () => {
  const a = currentTerm(new Date(2026, 11, 6));
  assert.equal(a.name, '小雪');
  assert.equal(a.next, '大雪');
  assert.equal(a.nextIn, 1);
  const b = currentTerm(new Date(2027, 0, 3)); // 小寒之前，仍是上一年的冬至
  assert.equal(b.name, '冬至');
  assert.equal(b.next, '小寒');
  assert.equal(b.nextIn, 2);
  assert.equal(currentTerm(new Date(2026, 1, 4)).day, 1);
});

test('诗库：诗题不重、各有题材、标点全角，且每首都能按原文找回', () => {
  assert.ok(POEMS.length >= 150);
  assert.equal(new Set(POEMS.map((p) => p.title)).size, POEMS.length);
  assert.equal(new Set(POEMS.map((p) => p.text)).size, POEMS.length);
  for (const p of POEMS) {
    assert.ok(CATS.includes(p.cat), `${p.title}：${p.cat}`);
    assert.ok(!/[,.?!;:'"]/.test(p.text), `${p.title} 有半角标点`);
    assert.ok(p.author && p.text.length >= 8, p.title);
    assert.equal(findPoem(p.text), p, p.title);
  }
  // 每类都不至于太少
  for (const c of CATS) assert.ok(POEMS.filter((p) => p.cat === c).length >= 8, c);
});

test('二十四节气各有一首诗，且都在诗库里', () => {
  assert.equal(Object.keys(JIEQI).length, 24);
  for (const [name, v] of Object.entries(JIEQI)) assert.ok(POEMS.some((p) => p.title === v.poem), `${name}：${v.poem}`);
});

test('字面上的假意象：几日、灯花、稻花、梅子黄时、荷尽、岁晚', () => {
  assert.equal(parsePoem('田家几日闲').tags.sun, false);
  assert.equal(parsePoem('闲敲棋子落灯花').tags.flower, false);
  assert.equal(parsePoem('稻花香里说丰年').tags.flower, false);
  const meizi = parsePoem('梅子黄时日日晴，小溪泛尽却山行。绿阴不减来时路');
  assert.equal(meizi.season, 'summer');
  assert.equal(meizi.tags.plum, false);
  assert.equal(parsePoem('黄梅时节家家雨').season, 'summer');
  assert.equal(parsePoem('荷尽已无擎雨盖，菊残犹有傲霜枝').tags.lotus, false);
  assert.equal(parsePoem('荷尽已无擎雨盖，菊残犹有傲霜枝').season, 'autumn');
  assert.equal(parsePoem('律回岁晚冰霜少').time, 'day');
  assert.equal(parsePoem('白露为霜').season, 'autumn');
});

test('换季时物候跟着变：春花入夏谢、入秋只剩菊桂，枫叶只在秋天红，萤蝶不过冬', () => {
  const as = (text, season) => withOverrides(parsePoem(text), { season }).tags;
  const peach = '竹外桃花三两枝，春江水暖鸭先知';
  assert.equal(as(peach, 'summer').flower, false);
  assert.equal(as(peach, 'autumn').flower, false);
  assert.equal(as(peach, 'winter').flower, false);
  assert.equal(as('采菊东篱下，悠然见南山', 'autumn').flower, true);
  assert.equal(as('墙角数枝梅，凌寒独自开', 'winter').flower, true);
  const maple = '停车坐爱枫林晚，霜叶红于二月花';
  assert.equal(as(maple, 'spring').maple, false);
  assert.equal(as(maple, 'spring').tree, true);
  assert.equal(as(maple, 'autumn').maple, parsePoem(maple).tags.maple);
  assert.equal(as('银烛秋光冷画屏，轻罗小扇扑流萤', 'winter').firefly, false);
  assert.equal(as('儿童急走追黄蝶，飞入菜花无处寻', 'winter').butterfly, false);
  assert.equal(as('儿童急走追黄蝶，飞入菜花无处寻', 'summer').butterfly, true);
});

// ---------- 钤印 ----------
test('印文：去掉标点，最多四字；两字加「之印」，三字加「印」', () => {
  assert.equal(sealText('李 白！'), '李白');
  assert.equal(sealText('李白', true), '李白之印');
  assert.equal(sealText('林和靖', true), '林和靖印');
  assert.equal(sealText('一二三四五'), '一二三四');
  assert.equal(sealText('欧阳修文', true), '欧阳修文');
});

test('章法：格子铺满印面、互不重叠，读序自右而左', () => {
  for (const text of ['云', '闲云', '林和靖', '李白之印']) {
    const cells = sealLayout(text);
    assert.equal(cells.length, [...text].length);
    const area = cells.reduce((a, c) => a + c.w * c.h, 0);
    assert.ok(Math.abs(area - 1) < 1e-9, text);
  }
  const four = sealLayout('李白之印');
  assert.ok(four[0].x > four[2].x, '第一字在右行');
  assert.ok(four[1].y > four[0].y, '第二字在第一字之下');
  assert.ok(sealLayout('林和靖')[0].h === 1, '三字印：右行一字独占');
});

test('印与盖印位置写进链接，可往返', () => {
  const seal = { text: '和靖之印', style: 'bai', shape: 'round', stamps: [{ x: 0.25, y: 0.5 }, { x: 1, y: 0 }] };
  const raw = encodeSeal(seal);
  assert.match(raw, /^和靖之印,白文圆,/);
  const back = decodeSeal(raw);
  assert.equal(back.text, '和靖之印');
  assert.equal(back.style, 'bai');
  assert.equal(back.shape, 'round');
  back.stamps.forEach((s, i) => {
    assert.ok(Math.abs(s.x - seal.stamps[i].x) < 1e-3);
    assert.ok(Math.abs(s.y - seal.stamps[i].y) < 1e-3);
  });
  assert.equal(decodeSeal(''), null);
  assert.deepEqual(decodeSeal('闲云').stamps, []);
});

// ---------- 以画寻诗 ----------
const W = 1280;
const H = 800;
const line = (x0, y0, x1, y1, n = 30) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
const circle = (cx, cy, r, laps = 1, n = 60) => Array.from({ length: n * laps + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)]);
const poly = (...p) => p.slice(1).flatMap((q, i) => line(...p[i], ...q, 15));
const SHAPES = {
  moon: circle(300, 150, 50),
  mountain: poly([100, 500], [300, 250], [450, 420], [600, 300], [800, 500]),
  water: line(100, 600, 900, 610),
  bird: poly([600, 150], [620, 165], [640, 150]),
  boat: poly([500, 560], [530, 585], [600, 585], [630, 560]),
  tree: line(200, 300, 205, 600),
  dot: circle(400, 300, 3),
  slash: line(400, 300, 410, 340),
};

test('认笔画：圈是月、起伏是山、横线是水、高处的 v 是鸟、水上的 ︶ 是舟', () => {
  for (const [kind, pts] of Object.entries(SHAPES)) assert.equal(classifyStroke(pts, W, H)?.kind, kind, kind);
});

test('鸟与舟看形状，不看高低：低处的 v 仍是鸟，高处的 ︶ 仍是舟；拿不准时贴着水面的是舟', () => {
  const v = (x, y, s) => poly([x - s / 2, y - s * 0.35], [x, y], [x + s / 2, y - s * 0.35]);
  const cup = (x, y, s) => Array.from({ length: 25 }, (_, i) => [x + (s / 2) * Math.cos(Math.PI - (i / 24) * Math.PI), y - s * 0.18 + s * 0.18 * Math.sin((i / 24) * Math.PI)]);
  assert.equal(classifyStroke(v(500, 640, 60), W, H).kind, 'bird');
  assert.equal(classifyStroke(cup(500, 160, 140), W, H).kind, 'boat');
  assert.equal(classifyStroke(poly([400, 120], [440, 150], [560, 150], [600, 120]), W, H).kind, 'boat', '平底');
  assert.equal(classifyStroke([...poly([400, 600], [430, 625], [550, 625], [580, 600]), ...line(580, 600, 400, 600)], W, H).kind, 'boat', '闭合船身');
  // ︶︶ 与 ︵︵ 画得再低也是鸟
  assert.equal(classifyStroke(poly([400, 560], [420, 580], [440, 560], [460, 580], [480, 560]), W, H).kind, 'bird');
  // 又宽又扁的 v 两可：远在水面之上是鸟，贴着水面是舟
  const wide = v(600, 560, 120).map(([x, y]) => [x, 560 - (560 - y) * 0.6]);
  assert.deepEqual(sketchTags([wide, line(100, 700, 1100, 705)], W, H).tags, { bird: 1, water: 1 });
  assert.deepEqual(sketchTags([wide, line(100, 565, 1100, 570)], W, H).tags, { boat: 1, water: 1 });
});

test('用户反馈的笔迹：手机上一个左短右长的对勾 ✓ 是鸟', () => {
  // 取自用户截图（393×740 的画板）
  const keys = [[63, 276], [70, 290], [78, 305], [85, 318], [91, 330], [96, 331], [110, 320], [125, 305], [138, 287], [147, 268], [152, 252]];
  assert.equal(classifyStroke(keys, 393, 740).kind, 'bird');
  // 手机上手指一路都在记点：底部会采到很多点，看上去没那么尖，也要认得出
  const dense = keys.slice(1).flatMap((q, i) => line(...keys[i], ...q, 8));
  assert.equal(classifyStroke(dense, 393, 740).kind, 'bird');
});

test('常见画法：月牙、带光芒的日、棒棒糖树、带帆的舟、几道小浪', () => {
  const w = 393;
  const h = 640;
  const arc = (cx, cy, r, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(a0 + ((a1 - a0) * i) / n), cy + r * Math.sin(a0 + ((a1 - a0) * i) / n)]);
  const tags = (strokes) => sketchTags(strokes, w, h).tags;
  assert.deepEqual(tags([arc(200, 120, 40, Math.PI * 0.35, Math.PI * 1.65)]), { moon: 1 }, '月牙 C');
  const rays = Array.from({ length: 8 }, (_, i) => line(200 + Math.cos((i * Math.PI) / 4) * 34, 120 + Math.sin((i * Math.PI) / 4) * 34, 200 + Math.cos((i * Math.PI) / 4) * 50, 120 + Math.sin((i * Math.PI) / 4) * 50, 6));
  assert.deepEqual(tags([arc(200, 120, 25, 0, Math.PI * 2), ...rays]), { sun: 1 }, '光芒');
  assert.deepEqual(tags([line(200, 500, 200, 420), arc(200, 390, 30, Math.PI / 2, Math.PI * 2.5)]), { tree: 1 }, '棒棒糖树');
  const hull = poly([140, 470], [160, 490], [240, 490], [260, 470]);
  assert.deepEqual(tags([hull, poly([200, 469], [200, 400], [235, 460], [200, 466])]), { boat: 1 }, '帆');
  assert.deepEqual(tags([hull, line(200, 488, 200, 410)]), { boat: 1 }, '桅');
  const wave = (x0) => Array.from({ length: 25 }, (_, i) => [x0 + (80 * i) / 24, 520 + Math.sin((i / 24) * Math.PI * 2) * 9]);
  assert.deepEqual(tags([wave(60), wave(160), wave(260)]), { water: 3 }, '小浪');
});

test('认错了可以改：指定某一笔的意象', () => {
  const tags = sketchTags([SHAPES.bird, SHAPES.water], W, H, { 0: 'boat' }).tags;
  assert.deepEqual(tags, { boat: 1, water: 1 });
  // 认不出的笔画标「?」，指定后算数；「不算」的笔画不再标注
  const scrawl = poly([300, 300], [380, 300], [300, 380], [380, 380]); // 一个「Z」
  const r = sketchTags([scrawl], W, H);
  assert.deepEqual(r.tags, {});
  assert.equal(r.marks[0].label, '?');
  assert.deepEqual(sketchTags([scrawl], W, H, { 0: 'mountain' }).tags, { mountain: 1 });
  const gone = sketchTags([SHAPES.moon, SHAPES.water], W, H, { 0: 'none' });
  assert.deepEqual(gone.tags, { water: 1 });
  assert.equal(gone.marks.length, 1);
});

test('整幅草图：点多为雪、斜线多为雨，往圈里涂几笔，月就成了日', () => {
  const snow = sketchTags([SHAPES.mountain, ...Array.from({ length: 6 }, (_, i) => circle(100 + i * 150, 120 + (i % 3) * 200, 3))], W, H).tags;
  assert.ok(snow.snow >= 4 && snow.mountain);
  const rain = sketchTags(Array.from({ length: 4 }, (_, i) => line(300 + i * 90, 200, 310 + i * 90, 240)), W, H).tags;
  assert.equal(rain.rain, 4);
  const sun = sketchTags([SHAPES.moon, poly([280, 140], [320, 150], [285, 165], [315, 170])], W, H).tags;
  assert.deepEqual(sun, { sun: 1 });
});

test('寻诗：画了什么，排在最前的诗就都有什么', () => {
  const best = (strokes) => {
    const tags = sketchTags(strokes, W, H).tags;
    const ranked = matchPoems(tags, POEMS, parsePoem);
    return { tags, top: ranked[0] };
  };
  // 月、山、水：山居秋暝、枫桥夜泊之类，三样都得有
  const a = best([SHAPES.moon, SHAPES.mountain, SHAPES.water]);
  assert.deepEqual(a.top.hit.sort(), ['moon', 'mountain', 'water']);
  assert.ok(matchPoems(a.tags, POEMS, parsePoem).some((r) => r.poem.title === '山居秋暝'));
  // 舟、水、斜雨：渔歌子之类
  const b = best([SHAPES.boat, SHAPES.water, ...Array.from({ length: 4 }, (_, i) => line(300 + i * 90, 200, 310 + i * 90, 240))]);
  assert.deepEqual(b.top.hit.sort(), ['boat', 'rain', 'water']);
  assert.deepEqual(matchPoems({}, POEMS, parsePoem), []);
});

test('画法图例：每种示范画法，在电脑、手机、平板的画板上都认得出，且不多认别的', () => {
  const keys = SKETCH_GUIDE.map((g) => g.key);
  // 寻诗用得上的意象，图例里都有
  for (const k of ['moon', 'sun', 'mountain', 'water', 'cloud', 'bird', 'boat', 'tree', 'flower', 'lotus', 'rain', 'snow', 'star']) assert.ok(keys.includes(k), k);
  for (const [w, h] of [[1280, 800], [393, 740], [1024, 1366]]) {
    for (const g of SKETCH_GUIDE) {
      const { tags } = sketchTags(guideStrokes(g, w, h), w, h);
      const want = g.key === 'star' ? ['moon', 'star'] : [g.key];
      assert.deepEqual(Object.keys(tags).sort(), want, `${w}x${h} ${g.label}: ${JSON.stringify(tags)}`);
    }
  }
});

test('改标注：选单里有图例的全部意象；雨、雪、星也能指定，点与斜丝整组跟着改', () => {
  for (const g of SKETCH_GUIDE) assert.ok(SKETCH_PICK.includes(g.key), `选单缺「${g.label}」`);
  const dot = (x, y) => [[x, y], [x + 0.5, y + 0.5]];
  const three = [dot(200, 200), dot(500, 300), dot(800, 250)];
  // 三个点还不够数：不算雪，但标「?」可点
  let r = sketchTags(three, W, H);
  assert.deepEqual(r.tags, {});
  assert.ok(r.marks.every((m) => m.label === '?'));
  // 指定其中一点为雪：三点都是雪
  assert.deepEqual(sketchTags(three, W, H, { 1: 'snow' }).tags, { snow: 3 });
  // 满纸的点认作雪，改其中一点为星：整组都是星
  const five = [...three, dot(300, 600), dot(700, 650)];
  assert.deepEqual(sketchTags(five, W, H).tags, { snow: 5 });
  assert.deepEqual(sketchTags(five, W, H, { 0: 'star' }).tags, { star: 5 });
  // 改为「不算」：整组作罢
  assert.deepEqual(sketchTags(five, W, H, { 2: 'none' }).tags, {});
  // 两道斜丝不够数，指定为雨就算
  const two = [line(400, 300, 410, 340), line(460, 300, 470, 340)];
  assert.deepEqual(sketchTags(two, W, H).tags, {});
  assert.deepEqual(sketchTags(two, W, H, { 0: 'rain' }).tags, { rain: 2 });
  // 别的笔画也能指定为雨、雪
  assert.deepEqual(sketchTags([SHAPES.bird], W, H, { 0: 'rain' }).tags, { rain: 1 });
});

test('树与花、鸟与云：常见的几种易混画法', () => {
  const w = 393;
  const h = 640;
  const tags = (strokes) => Object.keys(sketchTags(strokes, w, h).tags).sort().join('+');
  const seg = (x0, y0, x1, y1, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  const arc = (cx, cy, rx, ry, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.cos(a0 + ((a1 - a0) * i) / n), cy + ry * Math.sin(a0 + ((a1 - a0) * i) / n)]);
  const lobes = (cx, cy, r, k, depth) => Array.from({ length: 161 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 160) * Math.PI * 2;
    const m = 1 + depth * Math.abs(Math.sin((a * k) / 2));
    return [cx + Math.cos(a) * r * m, cy + Math.sin(a) * r * m];
  });
  const humps = (x, y, width, n, ry) => Array.from({ length: n }, (_, k) => arc(x - width / 2 + (k + 0.5) * (width / n), y, width / n / 2, ry, Math.PI, 2 * Math.PI).slice(k ? 1 : 0)).flat();

  // 小小一棵棒棒糖树：冠与干的比例像树
  assert.equal(tags([seg(200, 420, 200, 375), arc(200, 360, 15, 15, Math.PI / 2, Math.PI * 2.5)]), 'tree');
  // 大朵的花：花瓣圈 + 茎
  assert.equal(tags([lobes(200, 380, 20, 6, 0.35), seg(200, 405, 200, 470)]), 'flower');
  // 雏菊：花心一点、一圈花丝、下面一根茎（不是日，也不是雪）
  const daisy = [arc(200, 380, 4, 4, 0, Math.PI * 2, 12), ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return seg(200 + Math.cos(a) * 7, 380 + Math.sin(a) * 7, 200 + Math.cos(a) * 14, 380 + Math.sin(a) * 14, 4);
  }), seg(200, 386, 200, 450)];
  assert.equal(tags(daisy), 'flower');
  // 茎上两片叶子：叶子不另算作舟或山
  const leaf = (x, y, dir) => [...arc(x + dir * 9, y, 9, 4, Math.PI, 2 * Math.PI, 12), ...arc(x + dir * 9, y, 9, 4, 0, Math.PI, 12)];
  assert.equal(tags([arc(200, 370, 8, 8, -Math.PI / 2, Math.PI * 1.5), seg(200, 378, 200, 450), leaf(200, 415, 1), leaf(200, 435, -1)]), 'flower');
  // 五片花瓣围着花心：一朵花，不是雪
  const five = [arc(200, 400, 3, 3, 0, Math.PI * 2, 10), ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2;
    return arc(200 + Math.cos(a) * 7, 400 + Math.sin(a) * 7, 4, 4, 0, Math.PI * 2, 10);
  })];
  assert.equal(tags(five), 'flower');
  // 干上几道枝杈：还是树
  assert.equal(tags([seg(200, 480, 200, 330), seg(200, 370, 230, 345, 8), seg(200, 390, 170, 365, 8), seg(200, 410, 230, 385, 8), seg(200, 430, 170, 405, 8)]), 'tree');

  // 展翅的鸟「︵︵」：大一些、扁一些也是鸟
  assert.equal(tags([humps(200, 150, 110, 2, 14)]), 'bird');
  assert.equal(tags([humps(200, 150, 50, 2, 4)]), 'bird');
  // 云的花边「︵︵︵」：在高处是云，不是山
  assert.equal(tags([humps(200, 140, 200, 3, 20)]), 'cloud');
  assert.equal(tags([humps(200, 140, 200, 4, 16)]), 'cloud');
  // 同样一串圆拱，画在中间、拱又高：是连绵的圆丘
  assert.equal(tags([humps(200, 400, 260, 3, 50)]), 'mountain');
});
