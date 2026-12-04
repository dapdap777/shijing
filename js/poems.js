// 内置诗句（均为公有领域的古典诗词）
export const POEMS = [
  { text: '千山鸟飞绝，万径人踪灭。孤舟蓑笠翁，独钓寒江雪。', author: '柳宗元', title: '江雪' },
  { text: '空山新雨后，天气晚来秋。明月松间照，清泉石上流。', author: '王维', title: '山居秋暝' },
  { text: '月落乌啼霜满天，江枫渔火对愁眠。姑苏城外寒山寺，夜半钟声到客船。', author: '张继', title: '枫桥夜泊' },
  { text: '两个黄鹂鸣翠柳，一行白鹭上青天。窗含西岭千秋雪，门泊东吴万里船。', author: '杜甫', title: '绝句' },
  { text: '远上寒山石径斜，白云生处有人家。停车坐爱枫林晚，霜叶红于二月花。', author: '杜牧', title: '山行' },
  { text: '好雨知时节，当春乃发生。随风潜入夜，润物细无声。', author: '杜甫', title: '春夜喜雨' },
  { text: '白日依山尽，黄河入海流。欲穷千里目，更上一层楼。', author: '王之涣', title: '登鹳雀楼' },
  { text: '春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。', author: '孟浩然', title: '春晓' },
  { text: '大漠孤烟直，长河落日圆。', author: '王维', title: '使至塞上' },
  { text: '野旷天低树，江清月近人。', author: '孟浩然', title: '宿建德江' },
  { text: '独坐幽篁里，弹琴复长啸。深林人不知，明月来相照。', author: '王维', title: '竹里馆' },
  { text: '日照香炉生紫烟，遥看瀑布挂前川。飞流直下三千尺，疑是银河落九天。', author: '李白', title: '望庐山瀑布' },
  { text: '枯藤老树昏鸦，小桥流水人家，古道西风瘦马。夕阳西下，断肠人在天涯。', author: '马致远', title: '天净沙·秋思' },
  { text: '疏影横斜水清浅，暗香浮动月黄昏。', author: '林逋', title: '山园小梅' },
  { text: '竹外桃花三两枝，春江水暖鸭先知。', author: '苏轼', title: '惠崇春江晚景' },
  { text: '床前明月光，疑是地上霜。举头望明月，低头思故乡。', author: '李白', title: '静夜思' },
  { text: '横看成岭侧成峰，远近高低各不同。', author: '苏轼', title: '题西林壁' },
  { text: '落霞与孤鹜齐飞，秋水共长天一色。', author: '王勃', title: '滕王阁序' },
  { text: '碧玉妆成一树高，万条垂下绿丝绦。', author: '贺知章', title: '咏柳' },
  { text: '青箬笠，绿蓑衣，斜风细雨不须归。', author: '张志和', title: '渔歌子' },
];

const norm = (s) => s.replace(/[\s，。！？；、,.!?;:：·]/g, '');

export function findPoem(text) {
  const t = norm(text);
  if (!t) return null;
  return POEMS.find((p) => norm(p.text) === t || (t.length >= 5 && norm(p.text).includes(t))) || null;
}
