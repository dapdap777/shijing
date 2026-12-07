// 题跋：观者在画上题一句话，落款、钤一方名章。题跋随链接传阅，
// 一幅画经过几个人之手，就多几则题跋——像古画上历代收藏者留下的笔墨。纯函数，便于单元测试。
import { termDate, currentTerm, JIEQI_NAMES } from './jieqi.js';

const GAN = '甲乙丙丁戊己庚辛壬癸';
const ZHI = '子丑寅卯辰巳午未申酉戌亥';
export const MAX_COLOPHONS = 4;
export const MAX_COLOPHON_CHARS = 24;
export const MAX_NAME_CHARS = 6;

// 干支纪年，以立春为岁首
export function ganzhiYear(date = new Date()) {
  let y = date.getFullYear();
  if (date < termDate(y, JIEQI_NAMES.indexOf('立春'))) y -= 1;
  const k = (((y - 4) % 60) + 60) % 60;
  return GAN[k % 10] + ZHI[k % 12];
}

// 落款里的时日：「丙午大雪」
export const colophonDate = (date = new Date()) => ganzhiYear(date) + currentTerm(date).name;

// 正文：去掉会搅乱链接的符号，半角逗号换成全角，最多 24 字
export function cleanColophon(text) {
  const s = (text || '')
    .replace(/[|^~#\u0000-\u001f]/g, '')
    .replace(/,/g, '，')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, MAX_COLOPHON_CHARS).join('');
}

// 落款的名字：只留汉字、字母与数字
export const cleanName = (name) => [...(name || '').replace(/[^\p{Script=Han}A-Za-z0-9]/gu, '')].slice(0, MAX_NAME_CHARS).join('');

// 链接里的一则题跋：正文,名字,时日
export function encodeColophon({ text, name, date }) {
  return `${cleanColophon(text)},${cleanName(name)},${(date || '').replace(/[^\p{Script=Han}]/gu, '').slice(0, 6)}`;
}

export function decodeColophon(raw) {
  const [text = '', name = '', date = ''] = (raw || '').split(',');
  const t = cleanColophon(text);
  if (!t) return null;
  return { text: t, name: cleanName(name), date: date.replace(/[^\p{Script=Han}]/gu, '').slice(0, 6) };
}

// 整条链接：诗句~变奏|印^题跋^题跋……（旧链接没有「^」，照常解析）
export function splitColophons(raw) {
  const [main, ...rest] = (raw || '').split('^');
  return { main, colophons: rest.map(decodeColophon).filter(Boolean).slice(0, MAX_COLOPHONS) };
}
export const joinColophons = (main, list) => main + (list || []).map((c) => '^' + encodeColophon(c)).join('');

// 落款一行：「丙午大雪 某某题」；没留名就是「过客题」
export const signature = (c) => `${c.date || ''}${c.name || '过客'}题`;

// 印文：两字名加「之印」，三字加「印」
export const nameSealText = (name) => {
  const n = [...cleanName(name)];
  if (!n.length) return '';
  if (n.length === 2) return n.join('') + '之印';
  if (n.length === 3) return n.join('') + '印';
  return n.slice(0, 4).join('');
};

/*
 * 版面：在 [x0, x1] 这一段里，按竖排右起左行排下所有题跋，整组贴着 anchor 一侧（left / right / center）。
 *   top/bottom 竖排的上下界；maxSize 字号上限，挤不下时逐步缩小
 * 返回 { size, blocks, cells }：每则题跋一块（正文各列、落款一列、名章位置），第一则在最右；
 * cells 为每个字与名章占的方块，用来估量压到了多少墨。
 */
export function layoutColophons(list, { x0, x1, anchor = 'left', top, bottom, maxSize = 26, minSize = 11 }) {
  if (!list.length) return { size: 0, blocks: [], cells: [] };
  const avail = Math.max(40, x1 - x0);
  const plan = (s) => {
    const per = Math.max(4, Math.floor((bottom - top) / (s * 1.12)));
    const blocks = list.map((c) => {
      // 古人题跋不加标点：画上只写字，原文仍留在链接里
      const plain = [...c.text].filter((ch) => !/[\p{P}\p{S}\s]/u.test(ch));
      const chars = plain.length ? plain : [...c.text];
      const nCols = Math.ceil(chars.length / per);
      const each = Math.ceil(chars.length / nCols); // 各列字数匀开
      const cols = Array.from({ length: nCols }, (_, i) => chars.slice(i * each, (i + 1) * each));
      return { c, cols, w: nCols * s * 1.3 + s * 1.1 };
    });
    const total = blocks.reduce((a, b) => a + b.w, 0) + (blocks.length - 1) * s * 0.9;
    return { blocks, total };
  };
  let size = maxSize;
  let p = plan(size);
  while (p.total > avail && size > minSize) {
    size = Math.max(minSize, size - 0.5);
    p = plan(size);
  }
  const width = Math.min(p.total, avail);
  let right = anchor === 'right' ? x1 : anchor === 'center' ? (x0 + x1 + width) / 2 : x0 + width;
  const cells = [];
  const blocks = p.blocks.map(({ c, cols, w }) => {
    const s = size;
    const columns = cols.map((chars, i) => ({ x: right - s / 2 - i * s * 1.3, y: top, chars }));
    const sx = right - cols.length * s * 1.3 - s * 0.45;
    const sSize = s * 0.7;
    const sChars = [...signature(c)];
    // 落款低一格起笔
    const sy = top + s * 1.2;
    const sealSize = s * 1.25;
    const seal = { x: sx, y: Math.min(bottom + sealSize, sy + sChars.length * sSize * 1.12 + sealSize * 0.65), size: sealSize };
    for (const col of columns) col.chars.forEach((_, i) => cells.push({ x: col.x - s / 2, y: col.y + i * s * 1.12, w: s, h: s }));
    sChars.forEach((_, i) => cells.push({ x: sx - sSize / 2, y: sy + i * sSize * 1.12, w: sSize, h: sSize }));
    cells.push({ x: seal.x - sealSize / 2, y: seal.y - sealSize / 2, w: sealSize, h: sealSize });
    const block = { c, size: s, columns, sign: { x: sx, y: sy, size: sSize, chars: sChars }, seal };
    right -= w + s * 0.9;
    return block;
  });
  return { size, blocks, cells };
}

// 在几种摆法里挑压墨最少的：ink(x, y, w, h) 返回这一块的平均墨色（0 白 – 1 黑）
export function placeColophons(list, candidates, ink) {
  let best = null;
  candidates.forEach((opt, i) => {
    const lay = layoutColophons(list, opt);
    // 压墨越少越好；字小一些略扣分，排在前面的摆法略占先
    const cost = lay.cells.reduce((a, c) => a + ink(c.x, c.y, c.w, c.h), 0) / Math.max(1, lay.cells.length)
      + (opt.maxSize - lay.size) * 0.004 + i * 0.002;
    if (!best || cost < best.cost) best = { ...lay, cost, opt };
  });
  return best;
}
