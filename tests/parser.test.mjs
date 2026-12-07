// 意象解析的单元测试：每条都对应一次真实踩过的误读。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePoem, withOverrides, encodeState, decodeState, splitLines, scrollSegments, MAX_SEGMENTS, IMAGERY } from '../js/parser.js';
import { POEMS } from '../js/poems.js';
import { LEXICON } from '../js/lexicon.js';

const has = (text, key) => parsePoem(text).tags[key];

test('江雪：山、雪、舟、渔翁，冬', () => {
  const p = parsePoem('千山鸟飞绝，万径人踪灭。孤舟蓑笠翁，独钓寒江雪。');
  for (const k of ['mountain', 'snow', 'boat', 'water', 'fishing', 'person']) assert.ok(p.tags[k], k);
  assert.equal(p.season, 'winter');
  assert.equal(p.mood, 'sad');
});

test('「二月花」「六月」里的月是月份，不是月亮', () => {
  assert.equal(has('霜叶红于二月花', 'moon'), false);
  assert.equal(has('毕竟西湖六月中', 'moon'), false);
  assert.equal(has('明月松间照', 'moon'), true);
});

test('「千秋雪」不是秋天', () => {
  assert.equal(parsePoem('两个黄鹂鸣翠柳，一行白鹭上青天。窗含西岭千秋雪，门泊东吴万里船。').season, 'spring');
});

test('「西塞山」不是边塞大漠，「阳关」「大漠」才是', () => {
  assert.equal(has('西塞山前白鹭飞', 'desert'), false);
  assert.equal(has('西出阳关无故人', 'desert'), true);
  assert.equal(has('大漠孤烟直', 'desert'), true);
});

test('「更尽一杯酒」不是更漏之夜；「朝雨」是清晨', () => {
  const p = parsePoem('渭城朝雨浥轻尘，客舍青青柳色新。劝君更尽一杯酒，西出阳关无故人。');
  assert.equal(p.time, 'dawn');
});

test('「别样红」不是离别之愁', () => {
  assert.equal(parsePoem('接天莲叶无穷碧，映日荷花别样红。').mood, 'calm');
});

test('没写出名字的意象：丝绦即柳，疏影暗香即梅，蓑笠即渔舟', () => {
  assert.ok(has('万条垂下绿丝绦', 'willow'));
  const plum = parsePoem('疏影横斜水清浅，暗香浮动月黄昏。');
  assert.ok(plum.tags.flower && plum.tags.plum);
  assert.ok(has('青箬笠，绿蓑衣', 'boat'));
});

test('「荷花」只画荷，不另画花枝', () => {
  const p = parsePoem('接天莲叶无穷碧，映日荷花别样红。');
  assert.ok(p.tags.lotus);
  assert.equal(p.tags.flower, false);
  assert.ok(parsePoem('荷花开后西湖好，桃花依旧').tags.flower);
});

test('直接写出的季节字优先于间接物候', () => {
  assert.equal(parsePoem('银烛秋光冷画屏，轻罗小扇扑流萤。').season, 'autumn');
});

test('孤烟需要上下文：大漠孤烟是烟柱，「烟」单独出现是云雾', () => {
  assert.ok(has('大漠孤烟直', 'smoke'));
  const p = parsePoem('日照香炉生紫烟');
  assert.equal(p.tags.smoke, false);
  assert.ok(p.tags.cloud);
});

test('同一句诗种子固定；换一幅改变种子但仍可复现', () => {
  const a = parsePoem('孤舟蓑笠翁');
  assert.equal(a.seed, parsePoem('孤舟蓑笠翁').seed);
  const v1 = withOverrides(a, { variant: 1 });
  assert.notEqual(v1.seed, a.seed);
  assert.equal(v1.seed, withOverrides(a, { variant: 1 }).seed);
});

test('变奏：改为冬天则下雪、停雨；改为夜晚则日变月', () => {
  const base = parsePoem('好雨知时节，当春乃发生。白日依山尽');
  const w = withOverrides(base, { season: 'winter' });
  assert.ok(w.tags.snow);
  assert.equal(w.tags.rain, false);
  const n = withOverrides(parsePoem('白日依山尽'), { time: 'night' });
  assert.ok(n.tags.moon);
  assert.equal(n.tags.sun, false);
  assert.ok(n.extra.some((e) => e.note.includes('已改')));
});

test('分享链接：编码与解码可往返', () => {
  const opts = { time: 'night', season: 'autumn', variant: 12 };
  const raw = encodeState('江枫渔火对愁眠', opts);
  assert.equal(raw, '江枫渔火对愁眠~夜秋12');
  const back = decodeState(raw);
  assert.equal(back.text, '江枫渔火对愁眠');
  assert.deepEqual(back.opts, opts);
  assert.deepEqual(decodeState('只有诗句').opts, {});
});

test('边界输入不会出错', () => {
  for (const t of ['', '   ', 'Hello', '😀', '，。！', '山'.repeat(200)]) {
    const p = parsePoem(t);
    assert.ok(Number.isInteger(p.seed));
    assert.ok(['dawn', 'day', 'dusk', 'night'].includes(p.time));
  }
});

test('诗库里每首诗都至少识得一个意象', () => {
  for (const poem of POEMS) assert.ok(parsePoem(poem.text).found.length > 0, poem.title);
});

test('长卷：按句切分，最多八段', () => {
  assert.deepEqual(splitLines('千山鸟飞绝，万径人踪灭。\n孤舟蓑笠翁；独钓寒江雪！'), ['千山鸟飞绝', '万径人踪灭', '孤舟蓑笠翁', '独钓寒江雪']);
  assert.equal(splitLines('山，'.repeat(20)).length, MAX_SEGMENTS);
  assert.deepEqual(splitLines(''), []);
});

test('长卷：天时、时令、天气取自整首诗，一卷只有一轮月', () => {
  const segs = scrollSegments('月落乌啼霜满天，江枫渔火对愁眠。姑苏城外寒山寺，夜半钟声到客船。');
  assert.equal(segs.length, 4);
  for (const s of segs) {
    assert.equal(s.time, 'night');
    assert.equal(s.season, 'autumn');
    assert.ok(s.tags.frost, 'frost everywhere');
    assert.equal(s.count, 4);
  }
  assert.ok(segs.filter((s) => s.tags.moon).length <= 1);
  assert.deepEqual(segs.map((s) => s.index), [0, 1, 2, 3]);
  assert.equal(new Set(segs.map((s) => s.seed)).size, 4);
});

test('长卷：「霜叶红于二月花」单拎出来仍是秋，且不画花', () => {
  const segs = scrollSegments('远上寒山石径斜，白云生处有人家。停车坐爱枫林晚，霜叶红于二月花。');
  const last = segs[3];
  assert.equal(last.season, 'autumn');
  assert.equal(last.tags.flower, false);
  assert.ok(segs.every((s) => s.tags.mountain), '群山贯穿全卷');
});

test('长卷：变奏作用于每一段，种子随变奏改变且可复现', () => {
  const text = '好雨知时节，当春乃发生。';
  const a = scrollSegments(text, { season: 'winter', variant: 2 });
  assert.ok(a.every((s) => s.season === 'winter' && s.tags.snow && !s.tags.rain));
  const b = scrollSegments(text, { season: 'winter', variant: 2 });
  assert.deepEqual(a.map((s) => s.seed), b.map((s) => s.seed));
  assert.notDeepEqual(a.map((s) => s.seed), scrollSegments(text).map((s) => s.seed));
});

test('分享链接：长卷标记「卷」可往返', () => {
  const raw = encodeState('江枫渔火对愁眠', { time: 'night', scroll: true, variant: 3 });
  assert.equal(raw, '江枫渔火对愁眠~夜卷3');
  assert.deepEqual(decodeState(raw).opts, { time: 'night', scroll: true, variant: 3 });
});

test('意象词典覆盖每一个可识别的意象', () => {
  const keys = new Set(IMAGERY.map((im) => im.key));
  for (const k of keys) {
    const e = LEXICON[k];
    assert.ok(e, `词典缺少 ${k}`);
    assert.ok(e.meaning && e.line && e.by, k);
  }
});

test('比喻里的雪不下雪，藕花是荷不是花', () => {
  const a = parsePoem('乱石穿空，惊涛拍岸，卷起千堆雪。');
  assert.equal(a.tags.snow, false);
  assert.notEqual(a.season, 'winter');
  assert.equal(parsePoem('回乐峰前沙似雪，受降城外月如霜。').tags.snow, false);
  assert.equal(parsePoem('大漠沙如雪，燕山月似钩。').tags.snow, false);
  const b = parsePoem('兴尽晚回舟，误入藕花深处。');
  assert.equal(b.tags.lotus, true);
  assert.equal(b.tags.flower, false);
  // 真下雪的照旧
  assert.equal(parsePoem('北风卷地白草折，胡天八月即飞雪。').tags.snow, true);
});
