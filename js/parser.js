// 意象解析：从诗句里读出山水、天时、季节与情绪。
import { hashString } from './rng.js';

export const IMAGERY = [
  { key: 'mountain', label: '山', chars: '山峰岭岳峦嶂崖巅岑丘', note: '层峦叠嶂' },
  { key: 'moon', label: '月', chars: '月婵蟾', note: '烘云托月' },
  { key: 'sun', label: '日', chars: '日阳晖旭', note: '朱砂一点' },
  { key: 'star', label: '星', chars: '星辰斗', words: ['银河', '河汉'], note: '星斗满天' },
  { key: 'cloud', label: '云', chars: '云雾霭岚', note: '云雾留白' },
  { key: 'rain', label: '雨', chars: '雨霖', note: '斜雨丝丝' },
  { key: 'snow', label: '雪', chars: '雪', note: '飞雪漫天' },
  { key: 'frost', label: '霜', chars: '霜寒冰', note: '清寒' },
  { key: 'wind', label: '风', chars: '风飒', note: '风动万物' },
  { key: 'water', label: '水', chars: '江河湖水溪泉海波浪川潭浦洲渚涛池塘滩', note: '水天一色' },
  { key: 'waterfall', label: '瀑', chars: '瀑', words: ['飞流'], note: '飞流直下' },
  { key: 'boat', label: '舟', chars: '舟船帆棹橹舸蓑笠', words: ['渔火', '渔舟', '渔'], note: '一叶扁舟' },
  { key: 'bridge', label: '桥', chars: '桥', note: '小桥流水' },
  { key: 'bird', label: '鸟', chars: '鸟禽莺燕鹂雀鸦啼鹜鸭鹅鸳鸯鹊鹰', note: '飞鸟' },
  { key: 'goose', label: '雁', chars: '雁鸿', note: '雁阵' },
  { key: 'crane', label: '鹤', chars: '鹤鹭鸥', note: '白鹤' },
  { key: 'pine', label: '松', chars: '松柏', note: '苍松' },
  { key: 'willow', label: '柳', chars: '柳', words: ['丝绦', '垂丝', '絮'], note: '垂柳' },
  { key: 'bamboo', label: '竹', chars: '竹篁', note: '修竹' },
  { key: 'maple', label: '枫', chars: '枫', words: ['霜叶', '红叶'], note: '枫红' },
  { key: 'tree', label: '树', chars: '树林木藤枝桐梧桑槐榆', note: '点叶树' },
  { key: 'flower', label: '花', chars: '花梅桃杏李菊兰桂棠薇', words: ['疏影', '暗香'], note: '花枝' },
  { key: 'lotus', label: '荷', chars: '荷莲藕', note: '接天莲叶' },
  { key: 'pavilion', label: '亭', chars: '亭台楼阁寺塔殿', note: '亭台' },
  { key: 'house', label: '家', chars: '家村舍庐屋墟巷扉篱', words: ['故乡', '故园', '家乡', '火炉', '柴门', '茅檐', '茅店'], note: '人家' },
  { key: 'person', label: '人', chars: '人客翁君我吾僧樵叟童娃郎', note: '点景人物' },
  { key: 'desert', label: '漠', chars: '漠沙', words: ['塞外', '边塞', '出塞', '塞上', '玉门', '阳关'], note: '大漠' },
  { key: 'horse', label: '马', chars: '马骑', note: '古道瘦马' },
  { key: 'firefly', label: '萤', chars: '萤', note: '流萤' },
  { key: 'butterfly', label: '蝶', chars: '蝶', note: '蝶舞' },
  { key: 'bell', label: '钟', chars: '钟磬', note: '钟声' },
];

const TIME_WORDS = {
  night: ['夜', '宵', '星', '三更', '五更', '更深'],
  dusk: ['暮', '夕', '昏', '晚', '斜阳', '落日'],
  dawn: ['晓', '晨', '曙', '旭', '黎明', '朝雨', '朝霞'],
};

const SEASON_WORDS = {
  // 节气名本身就是最准的时令（「雨水」「小雪」「大雪」字面歧义大，交给雨、雪自己判断）
  spring: ['春', '桃', '杏', '燕', '柳', '莺', '鹂', '蝶', '丝绦', '二月', '三月', '惊蛰', '清明', '谷雨'],
  summer: ['夏', '荷', '莲', '蝉', '蜻蜓', '萤', '六月', '蛙', '绿阴', '阴浓', '黄梅', '梅子', '小满', '芒种', '小暑', '大暑'],
  autumn: ['秋', '枫', '菊', '雁', '霜叶', '落叶', '萧萧', '西风', '枯', '蒹葭', '处暑', '白露', '寒露', '霜降'],
  winter: ['冬', '雪', '寒', '冰', '腊'],
};

const MOOD_WORDS = {
  sad: ['愁', '悲', '泪', '恨', '孤', '独', '寂', '寞', '断肠', '思', '故乡', '离', '送别', '别离', '告别', '老', '怨'],
  joy: ['喜', '笑', '欢', '乐', '得意', '春风', '好'],
};

// 字面上含有意象、其实不是的词，识别前先抹去：
// 「二月花」的月是月份，「几日」「今日」的日是日子，「灯花」「稻花」不是花，
// 「梅子黄时」「黄梅时节」是初夏的梅雨而非梅花，「荷尽」是荷已凋尽，「擎雨盖」是比喻，「岁晚」是年末而非黄昏，
// 「卷起千堆雪」是浪、「沙似雪」是沙，都不下雪
const FALSE_FRIENDS = /[一二三四五六七八九十正腊冬]月|[几何今明昨终他近旧每一]日|日日|灯花|稻花|雨盖|岁晚|梅子|黄梅|荷尽|千堆雪|沙[似如]雪/g;

const count = (text, words) => words.reduce((n, w) => n + (text.split(w).length - 1), 0);

export function parsePoem(raw) {
  const text = (raw || '').trim();
  const tags = {};
  const found = [];
  const scan = text.replace(FALSE_FRIENDS, '□');
  for (const im of IMAGERY) {
    const hit =
      [...im.chars].some((c) => scan.includes(c)) || (im.words || []).some((w) => scan.includes(w));
    tags[im.key] = hit;
    if (hit) found.push(im);
  }

  // 一些需要上下文判断的意象
  tags.smoke = /孤烟|炊烟|狼烟/.test(text) || (text.includes('烟') && tags.desert);
  if (text.includes('烟') && !tags.smoke) tags.cloud = true;
  tags.fishing = /钓|渔|蓑|笠/.test(text);
  if (tags.fishing) tags.person = true;
  tags.sunset = /落日|夕阳|斜阳|残阳|日暮|依山尽|夕/.test(text);
  tags.moonset = /月落|残月/.test(text);
  tags.falling = /落|飞|飘|谢/.test(text);
  if (tags.boat || tags.bridge || tags.waterfall || tags.lotus) tags.water = true;
  tags.plum = /梅|疏影|暗香/.test(scan);
  // 「荷花」「莲花」「藕花」的花是荷，不再另画一枝花
  if (tags.lotus && tags.flower && !/[梅桃杏李菊兰]|疏影|暗香/.test(text) && !/花/.test(text.replace(/[荷莲藕]花/g, ''))) tags.flower = false;
  if (tags.willow && !/林|树木/.test(text)) tags.tree = false;

  // 天时
  let time = 'day';
  if (count(scan, TIME_WORDS.night) > 0) time = 'night';
  else if (count(scan, TIME_WORDS.dusk) > 0 || tags.sunset) time = 'dusk';
  else if (tags.moon) time = 'night';
  else if (count(scan, TIME_WORDS.dawn) > 0) time = 'dawn';

  // 季节
  let season = null;
  let best = 0;
  for (const [s, words] of Object.entries(SEASON_WORDS)) {
    // 直接写出的"春夏秋冬"比间接的物候更可信
    // 季节词表里有「黄梅」「梅子」，所以在原文上数，只去掉会误导的词
    const st = text.replace(/千秋|春秋|秋千|荷尽|千堆雪|沙[似如]雪/g, '□');
    const n = count(st, words) + count(st, [words[0]]) * 2;
    if (n > best) {
      best = n;
      season = s;
    }
  }
  if (season === 'autumn' && tags.flower && !/菊|桂/.test(text)) tags.flower = false;

  // 情绪
  const sad = count(text, MOOD_WORDS.sad);
  const joy = count(text, MOOD_WORDS.joy);
  const mood = sad > joy ? 'sad' : joy > sad ? 'joy' : 'calm';

  return finalize({
    text,
    tags,
    time,
    season,
    mood,
    found: found.filter((f) => tags[f.key]),
    seed: hashString(text || '留白'),
    variant: 0,
    overridden: {},
  });
}

export const TIMES = { dawn: '晓', day: '昼', dusk: '暮', night: '夜' };
export const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

function finalize(p) {
  const extra = [{ key: 'time', label: TIMES[p.time], note: p.overridden.time ? '天时 · 已改' : '天时' }];
  if (p.season) extra.push({ key: 'season', label: SEASONS[p.season], note: p.overridden.season ? '时令 · 已改' : '时令' });
  if (p.mood !== 'calm') extra.push({ key: 'mood', label: p.mood === 'sad' ? '愁' : '欢', note: '情绪' });
  return { ...p, extra };
}

// 变奏：在诗意之外，由读者改换时辰、时令，或换一种构图。
export function withOverrides(parsed, { time, season, variant = 0 } = {}) {
  const p = { ...parsed, tags: { ...parsed.tags }, overridden: {} };
  if (time && TIMES[time] && time !== parsed.time) {
    p.time = time;
    p.overridden.time = true;
    if (time !== 'night' && !parsed.tags.star) p.tags.star = false;
    if (time === 'dusk' && !p.tags.moon) p.tags.sunset = true;
    if (time !== 'dusk') p.tags.sunset = false;
    if (time === 'night' && p.tags.sun && !p.tags.moon) {
      p.tags.sun = false;
      p.tags.moon = true;
    }
  }
  if (season && SEASONS[season] && season !== parsed.season) {
    p.season = season;
    p.overridden.season = true;
    const t = p.tags;
    if (season === 'winter') {
      t.snow = true;
      t.rain = false;
      t.flower = t.plum; // 冬天只剩梅花
      t.firefly = t.butterfly = false; // 萤与蝶都过不了冬
    }
    else if (parsed.season === 'winter' || parsed.tags.snow) t.snow = false;
    // 物候跟着季节走：春花入夏已谢，入秋只剩菊桂；枫叶只在秋天红，别的季节是一树青枝（冬天则落尽）
    if (season === 'summer' && t.flower && /桃|杏|梨|李花|海棠|梅(?!子)/.test(parsed.text)) t.flower = false;
    if (season === 'autumn' && t.flower && !/菊|桂/.test(parsed.text)) t.flower = false;
    if (season !== 'autumn' && t.maple) {
      t.maple = false;
      t.tree = true;
    }
  }
  p.variant = variant;
  p.seed = variant ? hashString(`${parsed.text}~${variant}`) : parsed.seed;
  return finalize(p);
}

// 分享链接：#诗句~夜秋3 —— 汉字直接可读
export function encodeState(text, { time, season, variant, scroll } = {}) {
  const tail = (time ? TIMES[time] : '') + (season ? SEASONS[season] : '') + (scroll ? '卷' : '') + (variant ? String(variant) : '');
  return text + (tail ? '~' + tail : '');
}

export function decodeState(raw) {
  const i = raw.lastIndexOf('~');
  if (i < 0) return { text: raw, opts: {} };
  const tail = raw.slice(i + 1);
  const opts = {};
  for (const [k, v] of Object.entries(TIMES)) if (tail.includes(v)) opts.time = k;
  for (const [k, v] of Object.entries(SEASONS)) if (tail.includes(v)) opts.season = k;
  if (tail.includes('卷')) opts.scroll = true;
  const n = tail.match(/\d+/);
  if (n) opts.variant = Number(n[0]);
  return { text: raw.slice(0, i), opts };
}

// ---------- 长卷 ----------
export const MAX_SEGMENTS = 8;

export function splitLines(text) {
  return (text || '')
    .split(/[，。！？；、,.!?;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_SEGMENTS);
}

const WEATHER = ['rain', 'snow', 'wind', 'cloud', 'frost'];
const LANDSCAPE = ['mountain', 'pine', 'tree', 'willow', 'bamboo', 'maple'];

// 把一首诗切成长卷的各段：每句保留自己的意象，
// 但天时、时令、情绪、天气与水面取自整首诗，使相邻段落的纸色、地平线与雨雪连成一片。
export function scrollSegments(text, opts = {}) {
  const whole = withOverrides(parsePoem(text), opts);
  const lines = splitLines(text);
  const shown = { moon: false, sun: false };
  return lines.map((line, i) => {
    const own = parsePoem(line);
    const tags = { ...own.tags };
    // 一卷之中只有一轮月、一个日
    for (const k of ['moon', 'sun']) {
      if (tags[k] && shown[k]) tags[k] = false;
      if (tags[k]) shown[k] = true;
    }
    for (const k of WEATHER) tags[k] = whole.tags[k];
    tags.desert = whole.tags.desert;
    tags.water = whole.tags.water;
    if (!own.found.length) for (const k of LANDSCAPE) tags[k] = whole.tags[k];
    // 群山是全卷的背景；花须整首诗有花才开（「霜叶红于二月花」的花是比喻）
    if (whole.tags.mountain) tags.mountain = true;
    if (!whole.tags.flower) tags.flower = false;
    // 日月只在写到它的那一句出现，但夜色与暮色贯穿全卷
    if (whole.time !== 'night') tags.star = false;
    if (whole.tags.sunset && own.tags.sun) tags.sunset = true;
    return finalize({
      ...own,
      tags,
      time: whole.time,
      season: whole.season,
      mood: whole.mood,
      seed: hashString(`${line}~${i}~${opts.variant || 0}`),
      variant: opts.variant || 0,
      overridden: whole.overridden,
      found: own.found.filter((f) => tags[f.key]),
      index: i,
      count: lines.length,
    });
  });
}
