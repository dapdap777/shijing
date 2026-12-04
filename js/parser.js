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
  { key: 'water', label: '水', chars: '江河湖水溪泉海波浪川潭浦洲渚涛', note: '水天一色' },
  { key: 'waterfall', label: '瀑', chars: '瀑', words: ['飞流'], note: '飞流直下' },
  { key: 'boat', label: '舟', chars: '舟船帆棹橹舸', words: ['渔火', '渔舟', '渔'], note: '一叶扁舟' },
  { key: 'bridge', label: '桥', chars: '桥', note: '小桥流水' },
  { key: 'bird', label: '鸟', chars: '鸟禽莺燕鹂雀鸦啼鹜鸭', note: '飞鸟' },
  { key: 'goose', label: '雁', chars: '雁鸿', note: '雁阵' },
  { key: 'crane', label: '鹤', chars: '鹤鹭鸥', note: '白鹤' },
  { key: 'pine', label: '松', chars: '松柏', note: '苍松' },
  { key: 'willow', label: '柳', chars: '柳', note: '垂柳' },
  { key: 'bamboo', label: '竹', chars: '竹篁', note: '修竹' },
  { key: 'maple', label: '枫', chars: '枫', words: ['霜叶', '红叶'], note: '枫红' },
  { key: 'tree', label: '树', chars: '树林木藤枝', note: '点叶树' },
  { key: 'flower', label: '花', chars: '花梅桃杏李荷莲菊兰', note: '花枝' },
  { key: 'pavilion', label: '亭', chars: '亭台楼阁寺塔殿', note: '亭台' },
  { key: 'house', label: '家', chars: '家村舍庐屋', note: '人家' },
  { key: 'person', label: '人', chars: '人客翁君我吾僧樵叟', note: '点景人物' },
  { key: 'desert', label: '漠', chars: '漠沙塞', note: '大漠' },
  { key: 'bell', label: '钟', chars: '钟磬', note: '钟声' },
];

const TIME_WORDS = {
  night: ['夜', '宵', '星', '更'],
  dusk: ['暮', '夕', '昏', '晚', '斜阳', '落日'],
  dawn: ['晓', '晨', '曙', '旭', '黎明'],
};

const SEASON_WORDS = {
  spring: ['春', '桃', '杏', '燕', '柳', '莺', '鹂'],
  summer: ['夏', '荷', '莲', '蝉', '蜻蜓'],
  autumn: ['秋', '枫', '菊', '雁', '霜叶', '落叶', '萧萧'],
  winter: ['冬', '雪', '寒', '冰', '腊'],
};

const MOOD_WORDS = {
  sad: ['愁', '悲', '泪', '恨', '孤', '独', '寂', '寞', '断肠', '思', '故乡', '离', '别', '老'],
  joy: ['喜', '笑', '欢', '乐', '得意', '春风', '好'],
};

const count = (text, words) => words.reduce((n, w) => n + (text.split(w).length - 1), 0);

export function parsePoem(raw) {
  const text = (raw || '').trim();
  const tags = {};
  const found = [];
  for (const im of IMAGERY) {
    const hit =
      [...im.chars].some((c) => text.includes(c)) || (im.words || []).some((w) => text.includes(w));
    tags[im.key] = hit;
    if (hit) found.push(im);
  }

  // 一些需要上下文判断的意象
  tags.smoke = /孤烟|炊烟|狼烟/.test(text) || (text.includes('烟') && tags.desert);
  if (text.includes('烟') && !tags.smoke) tags.cloud = true;
  tags.fishing = /钓|渔|蓑|笠/.test(text);
  tags.sunset = /落日|夕阳|斜阳|残阳|日暮|依山尽|夕/.test(text);
  tags.moonset = /月落|残月/.test(text);
  tags.falling = /落|飞|飘|谢/.test(text);
  if (tags.boat || tags.bridge || tags.waterfall) tags.water = true;
  if (text.includes('月') && /月[光色]?照/.test(text)) tags.moon = true;

  // 天时
  let time = 'day';
  if (count(text, TIME_WORDS.night) > 0) time = 'night';
  else if (count(text, TIME_WORDS.dusk) > 0 || tags.sunset) time = 'dusk';
  else if (tags.moon) time = 'night';
  else if (count(text, TIME_WORDS.dawn) > 0) time = 'dawn';

  // 季节
  let season = null;
  let best = 0;
  for (const [s, words] of Object.entries(SEASON_WORDS)) {
    const n = count(text, words);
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

  const extra = [];
  const timeLabel = { night: '夜', dusk: '暮', dawn: '晓', day: '昼' }[time];
  const seasonLabel = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' }[season];
  extra.push({ key: 'time', label: timeLabel, note: '天时' });
  if (seasonLabel) extra.push({ key: 'season', label: seasonLabel, note: '时令' });
  if (mood !== 'calm') extra.push({ key: 'mood', label: mood === 'sad' ? '愁' : '欢', note: '情绪' });

  return {
    text,
    tags,
    time,
    season,
    mood,
    found,
    extra,
    seed: hashString(text || '留白'),
  };
}
