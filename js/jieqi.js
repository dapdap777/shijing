// 二十四节气：用「寿星通式」推算 21 世纪每个节气落在哪一天（误差一般不超过一天），
// 并为每个节气配一首诗。打开诗境时若没有带链接，就画今天这个节气。
const NAMES = ['小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至',
  '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'];
// 21 世纪各节气的 C 值，节气 i 在 floor(i/2)+1 月
const C = [5.4055, 20.12, 3.87, 18.73, 5.63, 20.646, 4.81, 20.1, 5.52, 21.04, 5.678, 21.37,
  7.108, 22.83, 7.5, 23.13, 7.646, 23.042, 8.318, 23.438, 7.438, 22.36, 7.18, 21.94];

// 每个节气的诗（诗题须在 poems.js 中）与一句物候
export const JIEQI = {
  立春: { poem: '立春偶成', hint: '东风解冻' },
  雨水: { poem: '早春呈水部张十八员外', hint: '草木萌动' },
  惊蛰: { poem: '观田家', hint: '春雷始鸣' },
  春分: { poem: '惠崇春江晚景', hint: '昼夜平分' },
  清明: { poem: '清明', hint: '杏花纷纷' },
  谷雨: { poem: '春晓', hint: '雨生百谷' },
  立夏: { poem: '山亭夏日', hint: '万物并秀' },
  小满: { poem: '小池', hint: '小荷初露' },
  芒种: { poem: '三衢道中', hint: '梅子黄时' },
  夏至: { poem: '晓出净慈寺送林子方', hint: '日长之至' },
  小暑: { poem: '约客', hint: '黄梅时雨' },
  大暑: { poem: '西江月·夜行黄沙道中', hint: '蛙声一片' },
  立秋: { poem: '秋夕', hint: '凉风至' },
  处暑: { poem: '山居秋暝', hint: '暑气止' },
  白露: { poem: '蒹葭', hint: '露凝而白' },
  秋分: { poem: '秋词', hint: '鸿雁来' },
  寒露: { poem: '山行', hint: '霜叶渐红' },
  霜降: { poem: '枫桥夜泊', hint: '草木黄落' },
  立冬: { poem: '赠刘景文', hint: '水始冰' },
  小雪: { poem: '问刘十九', hint: '天欲雪' },
  大雪: { poem: '江雪', hint: '千山暮雪' },
  冬至: { poem: '邯郸冬至夜思家', hint: '一阳来复' },
  小寒: { poem: '逢雪宿芙蓉山主人', hint: '风雪夜归' },
  大寒: { poem: '山园小梅', hint: '梅花破寒' },
};

// 某年第 i 个节气的日期（本地时区的当天零点）
export function termDate(year, i) {
  const y = year % 100;
  // 小寒、大寒、立春、雨水用上一年的闰年数
  const leap = Math.floor((i < 4 ? y - 1 : y) / 4);
  const day = Math.floor(y * 0.2422 + C[i]) - leap;
  return new Date(year, Math.floor(i / 2), day);
}

const DAY = 864e5;
const strip = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// 今天所在的节气，以及下一个节气还有几天
export function currentTerm(date = new Date()) {
  const today = strip(date);
  const year = today.getFullYear();
  let cur = null;
  for (let i = 23; i >= 0 && !cur; i--) if (termDate(year, i) <= today) cur = { i, year };
  if (!cur) cur = { i: 23, year: year - 1 }; // 一月初、小寒之前：仍是上一年的冬至
  const start = termDate(cur.year, cur.i);
  const ni = (cur.i + 1) % 24;
  const nextDate = termDate(cur.i === 23 ? cur.year + 1 : cur.year, ni);
  const name = NAMES[cur.i];
  return {
    name,
    ...JIEQI[name],
    day: Math.round((today - start) / DAY) + 1, // 节气第几天
    next: NAMES[ni],
    nextIn: Math.round((nextDate - today) / DAY),
  };
}

export { NAMES as JIEQI_NAMES };
