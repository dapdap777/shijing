// 题跋：干支落款、链接往返、版面
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ganzhiYear, colophonDate, cleanColophon, cleanName, encodeColophon, decodeColophon, splitColophons, joinColophons,
  signature, nameSealText, layoutColophons, placeColophons, MAX_COLOPHONS,
} from '../js/colophon.js';

test('干支纪年以立春为界', () => {
  assert.equal(ganzhiYear(new Date(2026, 11, 7)), '丙午');
  assert.equal(ganzhiYear(new Date(2024, 5, 1)), '甲辰');
  assert.equal(ganzhiYear(new Date(2026, 0, 20)), '乙巳'); // 立春之前仍是上一年
  assert.equal(ganzhiYear(new Date(2026, 1, 4)), '丙午'); // 2026 立春 2/4
  assert.equal(colophonDate(new Date(2026, 11, 7)), '丙午大雪');
});

test('正文与名字：去掉会搅乱链接的符号，限长', () => {
  assert.equal(cleanColophon('  雪夜,读诗|^~#  '), '雪夜，读诗');
  assert.equal([...cleanColophon('一'.repeat(40))].length, 24);
  assert.equal(cleanName('小 林!'), '小林');
  assert.equal(cleanName('欧阳修文忠公是也'), '欧阳修文忠公');
});

test('题跋写进链接，可往返；旧链接照常解析', () => {
  const list = [{ text: '此景只应梦中见', name: '小林', date: '丙午大雪' }, { text: '同看,一场雪', name: '', date: '丙午冬至' }];
  const raw = joinColophons('孤舟蓑笠翁~夜|闲云,朱文方,0a0b', list);
  const back = splitColophons(raw);
  assert.equal(back.main, '孤舟蓑笠翁~夜|闲云,朱文方,0a0b');
  assert.deepEqual(back.colophons, [list[0], { text: '同看，一场雪', name: '', date: '丙午冬至' }]);
  assert.deepEqual(splitColophons('孤舟蓑笠翁').colophons, []);
  assert.equal(decodeColophon(',小林,丙午'), null);
  const many = joinColophons('诗', Array.from({ length: 6 }, (_, i) => ({ text: '题' + i, name: 'a', date: '' })));
  assert.equal(splitColophons(many).colophons.length, MAX_COLOPHONS);
  assert.equal(encodeColophon({ text: 'a', name: 'b', date: 'x丙午y' }), 'a,b,丙午');
});

test('落款与名章', () => {
  assert.equal(signature({ date: '丙午大雪', name: '小林' }), '丙午大雪小林题');
  assert.equal(signature({ date: '丙午大雪', name: '' }), '丙午大雪过客题');
  assert.equal(nameSealText('小林'), '小林之印');
  assert.equal(nameSealText('林和靖'), '林和靖印');
  assert.equal(nameSealText('欧阳修文忠'), '欧阳修文');
  assert.equal(nameSealText(''), '');
});

test('版面：在给定的一段里排开、不越界，第一则在最右；挤不下时字变小', () => {
  const list = [{ text: '此景只应梦中见', name: '小林', date: '丙午大雪' }, { text: '一'.repeat(24), name: '阿青', date: '丙午冬至' }];
  const punct = layoutColophons([{ text: '天地皆白，此心亦静。', name: '', date: '' }], { x0: 0, x1: 800, top: 0, bottom: 400 });
  assert.equal(punct.blocks[0].columns.map((c) => c.chars.join('')).join(''), '天地皆白此心亦静');
  for (const anchor of ['left', 'center', 'right']) {
    const opt = { x0: 40, x1: 800, anchor, top: 120, bottom: 460 };
    const { size, blocks, cells } = layoutColophons(list, opt);
    assert.equal(blocks.length, 2);
    assert.ok(blocks[0].columns[0].x > blocks[1].columns[0].x, '第一则在右');
    for (const c of cells) {
      assert.ok(c.x >= opt.x0 - 1 && c.x + c.w <= opt.x1 + 1, `${anchor} 越界 ${c.x}`);
    }
    for (const b of blocks) {
      for (const col of b.columns) assert.ok(col.y + col.chars.length * size * 1.12 <= opt.bottom + 1);
      assert.equal(b.columns.reduce((a, c) => a + c.chars.length, 0), [...b.c.text].length);
      assert.ok(b.columns.every((col) => col.chars.every((ch) => !/[，。！？]/.test(ch))));
    }
  }
  const left = layoutColophons(list, { x0: 40, x1: 800, anchor: 'left', top: 120, bottom: 460 });
  const right = layoutColophons(list, { x0: 40, x1: 800, anchor: 'right', top: 120, bottom: 460 });
  assert.ok(Math.min(...left.cells.map((c) => c.x)) < 50 && Math.max(...right.cells.map((c) => c.x + c.w)) > 790);
  const narrow = layoutColophons(list, { x0: 20, x1: 200, top: 120, bottom: 400 });
  assert.ok(narrow.size < left.size);
});

test('摆法：挑压墨最少的一处', () => {
  const list = [{ text: '此景只应梦中见', name: '小林', date: '丙午大雪' }];
  // 左半边画满了树石
  const ink = (x) => (x < 400 ? 0.8 : 0);
  const best = placeColophons(list, ['left', 'center', 'right'].map((anchor) => ({ x0: 40, x1: 800, anchor, top: 120, bottom: 460, maxSize: 26 })), ink);
  assert.equal(best.opt.anchor, 'right');
  assert.ok(Math.min(...best.cells.map((c) => c.x)) >= 400);
});
