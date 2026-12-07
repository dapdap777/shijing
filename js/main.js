import { parsePoem, withOverrides, encodeState, decodeState, scrollSegments, splitLines, TIMES, SEASONS } from './parser.js';
import { Scene, FONT } from './painter.js';
import { Stage, SCROLL_STEP, seamMask } from './stage.js';
import { Ambience } from './sound.js';
import { POEMS, CATS, findPoem } from './poems.js';
import { LEXICON } from './lexicon.js';
import { currentTerm, JIEQI } from './jieqi.js';
import { Breath } from './breath.js';
import { SketchPad } from './sketchpad.js';
import { matchPoems, SKETCH_LABELS, SKETCH_GUIDE } from './sketch.js';
import { carveSeal, sealText, encodeSeal, decodeSeal, SEAL_FONT } from './seal.js';
import { colophonDate, cleanColophon, cleanName, splitColophons, joinColophons, signature, nameSealText, MAX_COLOPHONS } from './colophon.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scroll');
const input = $('#poem');
const chips = $('#chips');
const soundBtn = $('#sound');
const recordBtn = $('#record');
const saveBtn = $('#save');
const blowBtn = $('#blow');
const variantBtn = $('#variant');
const toast = $('#toast');
const library = $('#library');

const scrollBtn = $('#scrollMode');
const cycleBtn = $('#cycle');
const scrollbar = $('#scrollbar');
const lexCard = $('#lexCard');

const ambience = new Ambience();
const stage = new Stage(canvas);
let base = null; // 诗句本身解析出的结果（未经变奏）
// 当前状态：诗句 + 变奏（时辰 / 时令 / 构图序号）+ 是否长卷
const state = { text: '', time: null, season: null, variant: 0, scroll: false, stamps: [], colophons: [] };
const horizonOf = (parsed) => (parsed.tags.desert ? 0.66 : 0.58);

function notify(msg, ms = 2400) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(notify.t);
  notify.t = setTimeout(() => toast.classList.remove('show'), ms);
}

// ---------- 意象标签 ----------
function renderChips(parsed) {
  chips.replaceChildren();
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = parsed.found.length ? '识得意象' : '未识得意象 · 以留白作画';
  chips.append(hint);
  const all = [...parsed.found.map((f) => ({ ...f, meta: false })), ...parsed.extra.map((e) => ({ ...e, meta: true }))];
  all.forEach((item, i) => {
    const lex = !item.meta && LEXICON[item.key];
    const el = document.createElement(lex ? 'button' : 'span');
    el.className = 'chip' + (item.meta ? ' meta' : '') + (lex ? ' lex' : '');
    el.style.animationDelay = `${i * 60}ms`;
    const b = document.createElement('b');
    b.textContent = item.label;
    el.append(b, item.note);
    if (lex) {
      el.type = 'button';
      el.title = '这个意象在诗里意味着什么？';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        showLexicon(item, el);
      });
    }
    chips.append(el);
  });
}

// ---------- 意象词典 ----------
function showLexicon(item, anchor) {
  const lex = LEXICON[item.key];
  if (!lexCard.hidden && lexCard.dataset.key === item.key) return hideLexicon();
  lexCard.dataset.key = item.key;
  lexCard.querySelector('.glyph').textContent = item.label;
  lexCard.querySelector('.name').textContent = item.note;
  lexCard.querySelector('.meaning').textContent = lex.meaning;
  lexCard.querySelector('.line').textContent = lex.line;
  lexCard.querySelector('.by').textContent = '—— ' + lex.by;
  lexCard.hidden = false;
  const panel = $('#panel').getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  const w = lexCard.offsetWidth;
  lexCard.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, a.left + a.width / 2 - w / 2))}px`;
  lexCard.style.bottom = `${innerHeight - panel.top + 10}px`;
}
function hideLexicon() {
  lexCard.hidden = true;
  delete lexCard.dataset.key;
}
document.addEventListener('click', (e) => {
  if (!lexCard.hidden && !lexCard.contains(e.target)) hideLexicon();
});

// ---------- 变奏控件 ----------
function segButtons(host, dict, key) {
  host.replaceChildren();
  for (const [k, label] of Object.entries(dict)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.dataset.value = k;
    btn.setAttribute('role', 'radio');
    btn.addEventListener('click', () => {
      // 再点一次「诗中原本的」那个，或点已选中的，即回到诗意本身
      state[key] = state[key] === k || base?.[key] === k ? null : k;
      if (key === 'time') stopCycle();
      render({ keepVariant: true });
    });
    host.append(btn);
  }
}
segButtons($('#times'), TIMES, 'time');
segButtons($('#seasons'), SEASONS, 'season');

function syncControls(parsed) {
  for (const [host, key] of [[$('#times'), 'time'], [$('#seasons'), 'season']]) {
    for (const btn of host.children) {
      const v = btn.dataset.value;
      btn.setAttribute('aria-checked', String(parsed[key] === v));
      btn.classList.toggle('auto', base[key] === v);
      btn.title = base[key] === v ? '诗中本来的' + (key === 'time' ? '时辰' : '时令') : '';
    }
  }
  variantBtn.innerHTML = state.variant ? `↻ 换一幅 <b>${state.variant + 1}</b>` : '↻ 换一幅';
  const multi = splitLines(state.text).length >= 2;
  scrollBtn.disabled = !multi;
  scrollBtn.title = multi ? '长卷：一句一景，右起左行（J）' : '长卷需要两句以上';
  scrollBtn.setAttribute('aria-pressed', String(state.scroll));
  scrollbar.hidden = !state.scroll;
}

// ---------- 作画 ----------
// 书法字体按字分片加载：作画前先取齐这首诗要用到的字形（最多等 1.2 秒）
function ensureGlyphs(text) {
  if (!document.fonts?.load) return Promise.resolve();
  return Promise.race([
    document.fonts.load(`40px ${FONT}`, text).catch(() => {}),
    new Promise((r) => setTimeout(r, 1200)),
  ]);
}

let renderToken = 0;
async function render({ push = true, instant = false, transition = !instant } = {}) {
  if (!state.text) return;
  const token = ++renderToken;
  const meta = findPoem(state.text) || {};
  await Promise.all([
    ensureGlyphs(state.text + (meta.title || '') + (meta.author || '') + '诗境・' + state.colophons.map((c) => c.text + signature(c)).join('')),
    state.stamps.length ? ensureSealFont() : null,
    ...state.colophons.map((c) => ensureSealFont(nameSealText(c.name))),
  ]);
  if (token !== renderToken) return; // 期间又换了诗，放弃这一幅
  base = parsePoem(state.text);
  const parsed = withOverrides(base, state);
  if (state.scroll && splitLines(state.text).length < 2) state.scroll = false;
  if (state.scroll) {
    const segs = scrollSegments(state.text, state);
    const last = segs.length - 1;
    const horizon = horizonOf(parsed);
    const progress = instant && stage.mode === 'scroll' ? stage.progress : 0;
    stage.showScroll(
      segs.map((sp, i) => (W, H, dpr, o) => new Scene(sp, i === last ? meta : {}, {
        width: W, height: H, dpr, instant: o.instant, seal: i === last, vignette: false, horizon, inset: W * (1 - SCROLL_STEP),
      })),
      { transition, progress },
    );
  } else {
    stage.show((W, H, dpr) => new Scene(parsed, meta, { width: W, height: H, dpr, instant, stamps: stampsForScene(), colophons: colophonsForScene() }), { transition });
  }
  renderChips(parsed);
  syncControls(parsed);
  ambience.setScene(parsed);
  input.value = state.text;
  canvas.setAttribute('aria-label', `水墨画：${state.text}。意象：${parsed.found.map((f) => f.note).join('、') || '留白'}`);
  if (push) writeHash();
  document.title = `${state.text.slice(0, 12)} · 诗境`;
  markLibrary();
}

function writeHash() {
  history.replaceState(null, '', '#' + encodeURIComponent(stateKey()));
}
// 链接：诗句~变奏|印文,朱方,盖印位置^题跋,落款,时日^……
function stateKey() {
  const seal = state.stamps.length ? encodeSeal({ ...sealSpec(), stamps: state.stamps }) : '';
  return joinColophons(encodeState(state.text, state) + (seal ? '|' + seal : ''), state.colophons);
}

function paint(text, opts = {}) {
  text = (text || '').trim();
  if (!text) return;
  // 换一首诗就是换一张纸：印也随之撤去（同一首重新落笔则保留）
  const same = text === state.text;
  const stamps = same ? state.stamps : [];
  const colophons = same ? state.colophons : [];
  Object.assign(state, { text, time: null, season: null, variant: 0, scroll: state.scroll, stamps, colophons }, opts.state || {});
  render(opts);
}

function randomPoem() {
  const pool = POEMS.filter((p) => p.text !== state.text);
  paint(pool[Math.floor(Math.random() * pool.length)].text);
}

function reroll() {
  state.variant += 1;
  render();
}

// ---------- 长卷 ----------
function toggleScroll() {
  if (scrollBtn.disabled) return notify('长卷需要两句以上的诗');
  state.scroll = !state.scroll;
  if (state.scroll) {
    stopCycle();
    closeSeal();
    notify('长卷徐徐展开 · 拖动、滚轮或 ← → 可前后浏览');
  }
  render();
}
stage.onScroll = (p) => {
  scrollbar.style.setProperty('--p', p.toFixed(4));
};
scrollbar.addEventListener('click', (e) => {
  if (stage.mode !== 'scroll') return;
  const r = scrollbar.getBoundingClientRect();
  // 右为卷首、左为卷尾
  const p = 1 - (e.clientX - r.left) / r.width;
  stage.pan((p - stage.progress) * stage.maxCam, { smooth: true });
});

// ---------- 光阴流转：晓 → 昼 → 暮 → 夜 ----------
let cycleTimer = null;
const ORDER = ['dawn', 'day', 'dusk', 'night'];
function advanceTime() {
  const cur = state.time || base?.time || 'day';
  const next = ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length];
  state.time = next === base?.time ? null : next;
  render({ push: false });
}
function startCycle() {
  if (state.scroll) {
    state.scroll = false;
  }
  cycleBtn.setAttribute('aria-pressed', 'true');
  advanceTime();
  cycleTimer = setInterval(advanceTime, 13000);
  notify('光阴流转 · 晓、昼、暮、夜，周而复始');
}
function stopCycle() {
  clearInterval(cycleTimer);
  cycleTimer = null;
  cycleBtn.setAttribute('aria-pressed', 'false');
}
function toggleCycle() {
  if (cycleTimer) stopCycle();
  else startCycle();
}

// ---------- 诗库 ----------
// 题材：全部、八类，再加一类「节气」（二十四节气各配的那首）
let libCat = '';
const inCat = (p, cat) => !cat || (cat === '节气' ? Boolean(termOf[p.title]) : p.cat === cat);
function buildCats() {
  const nav = $('#libCats');
  nav.replaceChildren();
  for (const cat of ['', ...CATS, '节气']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = cat || '全部';
    const n = document.createElement('small');
    n.textContent = POEMS.filter((p) => inCat(p, cat)).length;
    b.append(n);
    b.setAttribute('aria-pressed', String(cat === libCat));
    b.addEventListener('click', () => {
      libCat = cat;
      buildCats();
      buildLibrary($('#libSearch').value);
      $('#libList').scrollTop = 0;
    });
    nav.append(b);
  }
}

function buildLibrary(filter = '') {
  const list = $('#libList');
  list.replaceChildren();
  const q = filter.trim();
  const hits = POEMS.filter((p) => inCat(p, libCat) && (!q || p.text.includes(q) || p.title.includes(q) || p.author.includes(q) || p.cat === q || termOf[p.title]?.includes(q)));
  if (!hits.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = libCat && q ? `「${libCat}」里没有找到，换到「全部」看看？也可以直接把它写进输入框作画。` : '诗库里没有找到。也可以直接把它写进输入框作画。';
    list.append(li);
    return;
  }
  for (const p of hits) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.text = p.text;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = p.title;
    const a = document.createElement('span');
    a.className = 'a';
    a.textContent = p.author;
    const l = document.createElement('span');
    l.className = 'l';
    l.textContent = p.text;
    const tags = document.createElement('span');
    tags.className = 'tags';
    tags.textContent = parsePoem(p.text).found.map((f) => f.label).join(' ');
    btn.append(t, a, l, tags);
    if (termOf[p.title]) {
      const j = document.createElement('span');
      j.className = 'term' + (termOf[p.title] === term.name ? ' now' : '');
      j.textContent = termOf[p.title];
      btn.append(j);
    }
    btn.addEventListener('click', () => {
      paint(p.text);
      if (matchMedia('(max-width: 560px)').matches) closeLibrary();
    });
    li.append(btn);
    list.append(li);
  }
  markLibrary();
}

function markLibrary() {
  for (const b of library.querySelectorAll('li button')) b.setAttribute('aria-current', String(b.dataset.text === state.text));
}

function openLibrary() {
  library.hidden = false;
  buildCats();
  buildLibrary($('#libSearch').value);
  // 打开时，正在画的那首滚到眼前
  library.querySelector('li button[aria-current="true"]')?.scrollIntoView({ block: 'center' });
  if (!matchMedia('(pointer: coarse)').matches) $('#libSearch').focus({ preventScroll: true });
}
function closeLibrary() {
  library.hidden = true;
}

// ---------- 声景 ----------
async function toggleSound() {
  if (ambience.enabled) {
    ambience.disable();
    soundBtn.innerHTML = '<span aria-hidden="true">🔇</span> 声景';
    soundBtn.setAttribute('aria-pressed', 'false');
  } else {
    try {
      await ambience.enable();
    } catch {
      notify('此浏览器不允许播放声音');
      return;
    }
    soundBtn.innerHTML = '<span aria-hidden="true">🔊</span> 声景';
    soundBtn.setAttribute('aria-pressed', 'true');
    notify('声随境生 · 古筝与天籁皆为实时合成');
  }
}

// ---------- 吹一口气 ----------
// 麦克风里的气声 → 风力；没有麦克风时，按住「吹气」键或空格也能吹
const breath = new Breath();
let holdBlow = false;
let shownGust = 0;
stage.gustSource = () => {
  const g = Math.max(breath.read(), holdBlow ? 0.85 : 0);
  ambience.gust(g);
  // 「吹气」键像一支风力计：风越大，朱色填得越满
  const smooth = stage.gust;
  if (Math.abs(smooth - shownGust) > 0.01) {
    shownGust = smooth;
    blowBtn.style.setProperty('--gust', smooth.toFixed(2));
  }
  return g;
};
async function toggleBreath() {
  if (breath.active) {
    breath.stop();
    blowBtn.setAttribute('aria-pressed', 'false');
    return;
  }
  try {
    await breath.start();
  } catch {
    notify('没有麦克风权限 · 也可以按住「吹气」或空格来吹', 3600);
    return;
  }
  blowBtn.setAttribute('aria-pressed', 'true');
  notify('对着麦克风轻轻吹一口气 · 云会散开，花叶随风');
}
// 轻点：开 / 关麦克风；按住：直接吹
let blowHold = null;
blowBtn.addEventListener('pointerdown', () => {
  blowHold = setTimeout(() => {
    blowHold = 'held';
    holdBlow = true;
  }, 260);
});
const releaseBlow = () => {
  if (blowHold === 'held') holdBlow = false;
  else if (blowHold) {
    clearTimeout(blowHold);
    toggleBreath();
  }
  blowHold = null;
};
blowBtn.addEventListener('pointerup', releaseBlow);
blowBtn.addEventListener('pointerleave', () => {
  if (blowHold === 'held') holdBlow = false;
  else clearTimeout(blowHold);
  blowHold = null;
});
blowBtn.addEventListener('contextmenu', (e) => e.preventDefault());
blowBtn.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') toggleBreath();
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') holdBlow = false;
});
window.addEventListener('blur', () => (holdBlow = false));

// ---------- 钤印：刻一方自己的印，盖在画上 ----------
const sealCard = $('#sealCard');
const sealBtn = $('#sealBtn');
const sealGhost = $('#sealGhost');
const sealName = $('#sealName');
const sealPrefs = { name: '闲云', style: 'zhu', shape: 'square', suffix: false };
try {
  Object.assign(sealPrefs, JSON.parse(localStorage.getItem('shijing.seal') || '{}'));
} catch {}
let sealImg = null;
let sealMode = false;
const sealSpec = () => ({ text: sealText(sealPrefs.name, sealPrefs.suffix) || '闲云', style: sealPrefs.style, shape: sealPrefs.shape });
function sealImage() {
  if (!sealImg) {
    const sp = sealSpec();
    sealImg = carveSeal(sp.text, { style: sp.style, shape: sp.shape, size: 240 });
  }
  return sealImg;
}
const stampsForScene = () => state.stamps.map((st) => ({ ...st, img: sealImage() }));

// 印文用宋体，按字加载：刻之前先取齐字形，否则刻进去的是回落字体
function ensureSealFont(text = sealSpec().text) {
  if (!document.fonts?.load || !text) return Promise.resolve();
  return Promise.race([
    document.fonts.load(`600 100px ${SEAL_FONT}`, text).then(() => (sealImg = null)).catch(() => {}),
    new Promise((r) => setTimeout(r, 1200)),
  ]);
}

async function refreshSeal() {
  sealImg = null;
  await ensureSealFont();
  const img = sealImage();
  const pv = $('#sealPreview').getContext('2d');
  pv.clearRect(0, 0, 240, 240);
  pv.drawImage(img, 0, 0);
  for (const [id, key] of [['#sealStyle', 'style'], ['#sealShape', 'shape']]) {
    for (const b of $(id).children) b.setAttribute('aria-checked', String(b.dataset.v === sealPrefs[key]));
  }
  const n = [...sealText(sealPrefs.name)].length;
  const suf = $('#sealSuffix');
  suf.disabled = n !== 2 && n !== 3;
  suf.checked = sealPrefs.suffix && !suf.disabled;
  suf.nextElementSibling.textContent = n === 3 ? '加「印」' : '加「之印」';
  // 已盖的印随印文一起改
  for (const st of stage.scene?.stamps || []) st.img = img;
  const g = sealGhost.getContext('2d');
  sealGhost.width = sealGhost.height = 240;
  g.drawImage(img, 0, 0);
  try {
    localStorage.setItem('shijing.seal', JSON.stringify(sealPrefs));
  } catch {}
  if (state.stamps.length) writeHash();
  updateSealCount();
}

function updateSealCount() {
  sealCard.querySelector('.count').textContent = state.stamps.length ? ` · 已钤 ${state.stamps.length} 方` : '';
}

function openSeal() {
  if (state.scroll) return notify('长卷上暂不能钤印，切回单幅再盖吧');
  closeColophon();
  sealMode = true;
  sealBtn.setAttribute('aria-pressed', 'true');
  sealName.value = sealPrefs.name;
  sealCard.classList.remove('compact');
  sealCard.hidden = false;
  refreshSeal();
  const b = sealBtn.getBoundingClientRect();
  const w = sealCard.offsetWidth;
  sealCard.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, b.left + b.width / 2 - w / 2))}px`;
  sealCard.style.bottom = `${innerHeight - $('#panel').getBoundingClientRect().top + 10}px`;
}
function closeSeal() {
  sealMode = false;
  sealBtn.setAttribute('aria-pressed', 'false');
  sealCard.hidden = true;
  sealGhost.hidden = true;
}
sealBtn.addEventListener('click', () => (sealMode ? closeSeal() : openSeal()));
$('#sealDone').addEventListener('click', closeSeal);
$('#sealEdit').addEventListener('click', () => sealCard.classList.remove('compact'));
sealName.addEventListener('input', () => {
  sealPrefs.name = sealName.value.trim();
  refreshSeal();
});
for (const [id, key] of [['#sealStyle', 'style'], ['#sealShape', 'shape']]) {
  for (const b of $(id).children) {
    b.addEventListener('click', () => {
      sealPrefs[key] = b.dataset.v;
      refreshSeal();
    });
  }
}
$('#sealSuffix').addEventListener('change', (e) => {
  sealPrefs.suffix = e.target.checked;
  refreshSeal();
});
$('#sealUndo').addEventListener('click', () => {
  state.stamps.pop();
  stage.scene?.removeStamp();
  writeHash();
  updateSealCount();
});
$('#sealClear').addEventListener('click', () => {
  state.stamps = [];
  stage.scene?.removeStamp(true);
  writeHash();
  updateSealCount();
});

// 盖得太多时的几句话
const SEAL_QUIPS = { 6: '印已不少 · 留些白吧', 10: '再盖下去，就要赶上乾隆了', 16: '此画已可入《石渠宝笈》', 24: '画上快没有落印之处了' };
function stampAt(x, y) {
  if (!stage.scene || state.stamps.length >= 40) return notify('一幅画最多钤四十方印');
  state.stamps.push(stage.scene.addStamp(sealImage(), x, y));
  // 盖过一方后，印卡收成一条，让出画面
  sealCard.classList.add('compact');
  ambience.touch('seal');
  writeHash();
  updateSealCount();
  const quip = SEAL_QUIPS[state.stamps.length];
  if (quip) notify(quip, 3000);
}
function moveGhost(e) {
  if (!sealMode || e.pointerType !== 'mouse') return (sealGhost.hidden = true);
  const size = stage.scene ? stage.scene.stampSize() : 80;
  sealGhost.hidden = false;
  sealGhost.style.width = sealGhost.style.height = `${size}px`;
  sealGhost.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size / 2}px)`;
}

// ---------- 题跋：在画上题一句，落款、钤名章，随链接传阅 ----------
const coloCard = $('#coloCard');
const coloBtn = $('#colophonBtn');
const coloText = $('#coloText');
const coloName = $('#coloName');
const nameSeals = new Map();
// 名章：白文方印，按名字刻一次
function nameSeal(name) {
  const text = nameSealText(name);
  if (!text) return null;
  if (!nameSeals.has(text)) nameSeals.set(text, carveSeal(text, { style: 'bai', shape: 'square', size: 160 }));
  return nameSeals.get(text);
}
const colophonsForScene = () => (state.scroll ? [] : state.colophons.map((c) => ({ ...c, sealImg: nameSeal(c.name) })));

function coloPreview() {
  const name = cleanName(coloName.value);
  const c = { date: colophonDate(), name };
  $('#coloSign').textContent = signature(c);
  const pv = $('#coloSeal').getContext('2d');
  pv.clearRect(0, 0, 120, 120);
  const img = nameSeal(name);
  if (img) pv.drawImage(img, 0, 0, 120, 120);
  $('#coloSeal').style.visibility = img ? 'visible' : 'hidden';
  $('#coloDone').disabled = !cleanColophon(coloText.value);
  $('#coloUndo').hidden = !state.colophons.length;
  const n = state.colophons.length;
  $('#coloCount').textContent = n ? `已有 ${n} 则` : '';
}

function openColophon() {
  if (state.scroll) return notify('长卷上暂不能题跋，切回单幅再题吧');
  if (state.colophons.length >= MAX_COLOPHONS) {
    notify('画上已题满四则 · 留些白吧');
    return;
  }
  closeSeal();
  hideLexicon();
  coloBtn.setAttribute('aria-pressed', 'true');
  try {
    coloName.value = localStorage.getItem('shijing.name') || '';
  } catch {}
  coloText.value = '';
  coloCard.hidden = false;
  const b = coloBtn.getBoundingClientRect();
  const w = coloCard.offsetWidth;
  coloCard.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, b.left + b.width / 2 - w / 2))}px`;
  coloCard.style.bottom = `${innerHeight - $('#panel').getBoundingClientRect().top + 10}px`;
  coloPreview();
  // 名字的字形先取来，名章才刻得像
  ensureSealFont(nameSealText(coloName.value)).then(() => {
    nameSeals.clear();
    coloPreview();
  });
  coloText.focus();
}
function closeColophon() {
  coloCard.hidden = true;
  coloBtn.setAttribute('aria-pressed', 'false');
}

async function addColophon() {
  const text = cleanColophon(coloText.value);
  if (!text || !stage.scene) return;
  const name = cleanName(coloName.value);
  try {
    localStorage.setItem('shijing.name', name);
  } catch {}
  const c = { text, name, date: colophonDate() };
  closeColophon();
  await Promise.all([ensureGlyphs(text + signature(c)), ensureSealFont(nameSealText(name))]);
  nameSeals.delete(nameSealText(name));
  state.colophons.push(c);
  writeHash();
  const dur = stage.scene.addColophon({ ...c, sealImg: nameSeal(name) });
  ambience.touch();
  if (name) setTimeout(() => ambience.touch('seal'), dur * 1000);
  const left = MAX_COLOPHONS - state.colophons.length;
  setTimeout(() => notify(left ? '题上了 · 把链接分享出去，请朋友接着题' : '四则题满 · 这幅画可以收藏了', 3600), dur * 1000 + 300);
}

coloBtn.addEventListener('click', () => (coloCard.hidden ? openColophon() : closeColophon()));
$('#coloCancel').addEventListener('click', closeColophon);
$('#coloDone').addEventListener('click', addColophon);
coloText.addEventListener('input', coloPreview);
coloName.addEventListener('input', () => {
  coloPreview();
  ensureSealFont(nameSealText(coloName.value)).then(() => {
    nameSeals.delete(nameSealText(coloName.value));
    coloPreview();
  });
});
// 回车即题上（输入法选字时的回车不算）
coloText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!$('#coloDone').disabled) addColophon();
  }
});
$('#coloUndo').addEventListener('click', () => {
  state.colophons.pop();
  stage.scene?.removeColophon();
  writeHash();
  coloPreview();
});

// ---------- 以画寻诗 ----------
const NAMES = { ...SKETCH_LABELS, snow: '雪', rain: '雨', star: '星' };
const sketchFind = $('#sketchFind');
const pad = new SketchPad($('#sketch'), {
  onChange(tags) {
    const keys = Object.keys(tags);
    $('#sketchSeen').textContent = pad.strokes.length
      ? `${keys.length ? `认出：${keys.map((k) => NAMES[k]).join('、')}` : '还认不出画的是什么'}\n认错了、认不出（?）的，点一下标注就能改`
      : '还没有落笔';
    sketchFind.disabled = !keys.length;
  },
});
// 画法图例：每样意象一张小图（与示范、测试同一份笔画），点一下就在纸上示范一遍
const sketchGuide = $('#sketchGuide');
function buildSketchGuide() {
  const list = $('#sketchGuideList');
  if (list.childElementCount) return;
  const NS = 'http://www.w3.org/2000/svg';
  for (const g of SKETCH_GUIDE) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-0.08 -0.08 1.16 1.16');
    svg.setAttribute('aria-hidden', 'true');
    for (const st of g.strokes) {
      if (st.length === 1) {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', st[0][0]);
        c.setAttribute('cy', st[0][1]);
        c.setAttribute('r', 0.035);
        svg.append(c);
        continue;
      }
      const pl = document.createElementNS(NS, 'polyline');
      pl.setAttribute('points', st.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' '));
      svg.append(pl);
    }
    const name = document.createElement('b');
    name.textContent = g.label;
    const how = document.createElement('span');
    how.textContent = g.how;
    b.append(svg, name, how);
    b.addEventListener('click', () => {
      toggleSketchGuide(false);
      pad.demo(g);
    });
    li.append(b);
    list.append(li);
  }
}
function toggleSketchGuide(open = sketchGuide.hidden) {
  if (open) buildSketchGuide();
  sketchGuide.hidden = !open;
}
$('#sketchGuideBtn').addEventListener('click', () => toggleSketchGuide());
$('#sketchGuideClose').addEventListener('click', () => toggleSketchGuide(false));

function openSketch() {
  closeSeal();
  hideLexicon();
  stopCycle();
  pad.show();
  // 头一回打开，先把画法摊开
  let seen = true;
  try {
    seen = localStorage.getItem('shijing.sketchGuide') === '1';
    localStorage.setItem('shijing.sketchGuide', '1');
  } catch {}
  toggleSketchGuide(!seen);
}
function findBySketch() {
  const ranked = matchPoems(pad.tags, POEMS, parsePoem);
  if (!ranked.length) return notify('诗库里没有这样的诗 · 换几笔试试');
  // 分数相近的几首里随机挑一首：同样的画，也可能寻到不同的诗
  const best = ranked[0].score;
  const near = ranked.filter((r) => r.score >= best - 0.13 && r.poem.text !== state.text);
  const pick = (near.length ? near : ranked)[Math.floor(Math.random() * (near.length || 1))];
  const drew = Object.keys(pad.tags).map((k) => NAMES[k]).join('、');
  pad.hide();
  paint(pick.poem.text, { state: { scroll: false } });
  notify(`你画了${drew} —— 寻得${pick.poem.author}《${pick.poem.title}》`, 4200);
}
$('#sketchBtn').addEventListener('click', openSketch);
sketchFind.addEventListener('click', findBySketch);
$('#sketchUndo').addEventListener('click', () => pad.undo());
$('#sketchClear').addEventListener('click', () => pad.clear());
$('#sketchCancel').addEventListener('click', () => pad.hide());

// ---------- 存画 / 录制 / 分享 ----------
const fileStem = () => `诗境-${state.text.replace(/[，。！？；、,.!?;\s]/g, '').slice(0, 8)}`;

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const toBlob = (c) => new Promise((r) => c.toBlob(r, 'image/png'));
const breathe = () => new Promise((r) => setTimeout(r, 30));

// 存画：当前画面 / 手机壁纸 / 高清横幅 / 长卷全图
async function exportImage(kind) {
  const menu = $('#exportMenu');
  menu.hidden = true;
  const meta = findPoem(state.text) || {};
  let blob;
  let suffix = '';
  if (kind === 'view') {
    blob = await toBlob(canvas);
  } else if (kind === 'wall' || kind === 'banner') {
    notify('正在落笔…', 8000);
    await breathe();
    const [w, h] = kind === 'wall' ? [1080, 1920] : [2560, 1440];
    const sc = new Scene(withOverrides(parsePoem(state.text), state), meta, { width: w, height: h, dpr: 1, instant: true, watermark: true, stamps: stampsForScene(), colophons: colophonsForScene() });
    blob = await toBlob(sc.draw());
    sc.destroy();
    suffix = kind === 'wall' ? '-壁纸' : '-横幅';
  } else if (kind === 'scroll') {
    blob = await exportScroll(meta);
    suffix = '-长卷';
  }
  if (!blob) return notify('存画失败');
  download(blob, `${fileStem()}${suffix}.png`);
  notify('画已存好');
}

// 长卷全图：逐段作画、逐段释放，拼成一幅横幅
async function exportScroll(meta) {
  const segs = scrollSegments(state.text, state);
  const n = segs.length;
  const H0 = 900;
  const W0 = 1600;
  const step = Math.round(W0 * SCROLL_STEP);
  const pano = document.createElement('canvas');
  pano.width = step * (n - 1) + W0;
  pano.height = H0;
  const pc = pano.getContext('2d');
  const mask = seamMask(W0, H0, W0 - step);
  const tmp = document.createElement('canvas');
  tmp.width = W0;
  tmp.height = H0;
  const tc = tmp.getContext('2d');
  const horizon = horizonOf(withOverrides(parsePoem(state.text), state));
  for (let i = n - 1; i >= 0; i--) {
    notify(`正在作长卷 · ${n - i} / ${n}`, 8000);
    await breathe();
    const last = i === n - 1;
    const sc = new Scene(segs[i], last ? meta : {}, { width: W0, height: H0, dpr: 1, instant: true, seal: last, vignette: false, horizon, watermark: last, inset: W0 - step });
    const frame = sc.draw();
    const x = (n - 1 - i) * step;
    if (last) pc.drawImage(frame, x, 0);
    else {
      tc.globalCompositeOperation = 'copy';
      tc.drawImage(frame, 0, 0);
      tc.globalCompositeOperation = 'destination-in';
      tc.drawImage(mask, 0, 0);
      pc.drawImage(tmp, x, 0);
    }
    sc.destroy();
  }
  const blob = await toBlob(pano);
  pano.width = 0;
  return blob;
}

function save() {
  const menu = $('#exportMenu');
  if (!menu.hidden) return (menu.hidden = true);
  menu.querySelector('[data-kind="scroll"]').disabled = splitLines(state.text).length < 2;
  menu.hidden = false;
  const b = $('#save').getBoundingClientRect();
  const w = menu.offsetWidth;
  menu.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, b.left + b.width / 2 - w / 2))}px`;
  menu.style.bottom = `${innerHeight - b.top + 8}px`;
}

const canRecord = typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function';
if (!canRecord) recordBtn.hidden = true;
let recorder = null;

async function record() {
  if (recorder) return recorder.stop();
  notify('重新落笔，录下 8 秒');
  const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!type) return notify('此浏览器不支持录制');
  const stream = canvas.captureStream(30);
  if (ambience.enabled) ambience.stream().getAudioTracks().forEach((tr) => stream.addTrack(tr));
  const chunks = [];
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    clearInterval(recorder.tick);
    recorder = null;
    saveBtn.classList.remove('recording');
    saveBtn.innerHTML = '<span aria-hidden="true">🖼</span> 存画';
    download(new Blob(chunks, { type }), `${fileStem()}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
    notify('动态画卷已录好');
  };
  // 从头录：重新落笔（长卷则从卷首展开），让视频包含完整的作画过程
  $('#exportMenu').hidden = true;
  await render({ push: false, transition: false });
  recorder.start(500);
  let left = 8;
  // 录制中，「存画」键变成倒计时，点它可提前结束
  saveBtn.classList.add('recording');
  saveBtn.innerHTML = `<span aria-hidden="true">■</span> ${left}s`;
  recorder.tick = setInterval(() => {
    left -= 1;
    if (left <= 0) recorder?.stop();
    else saveBtn.innerHTML = `<span aria-hidden="true">■</span> ${left}s`;
  }, 1000);
}

async function share() {
  // 不带链接打开时地址栏是空的（今日节气），分享的链接按当前的画重新拼出
  const url = location.href.split('#')[0] + '#' + encodeURIComponent(stateKey());
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: '诗境', text: state.text, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    notify('链接已复制 · 打开它，看到的就是这一幅画');
  } catch {
    notify(url, 5000);
  }
}

// ---------- 画面交互：拂云、点水、落墨 ----------
const local = (e) => {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
let downAt = null;
let lastX = 0;
canvas.addEventListener('pointermove', (e) => {
  moveGhost(e);
  const [x, y] = local(e);
  // 长卷里按住拖动是展卷，其余时候是拂云
  if (downAt && stage.mode === 'scroll') {
    stage.pan(e.clientX - lastX);
    lastX = e.clientX;
    return;
  }
  stage.setPointer(x, y, true);
});
canvas.addEventListener('pointerleave', () => {
  stage.setPointer(-1e4, -1e4, false);
  sealGhost.hidden = true;
});
canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = local(e);
  downAt = { x, y, t: performance.now() };
  lastX = e.clientX;
  if (stage.mode !== 'scroll') stage.setPointer(x, y, true);
});
canvas.addEventListener('pointerup', (e) => {
  const [x, y] = local(e);
  // 只把「轻点」当作落墨；拖动是拂云或展卷
  if (downAt && Math.hypot(x - downAt.x, y - downAt.y) < 10 && performance.now() - downAt.t < 500) {
    if (sealMode && stage.mode === 'single') stampAt(x, y);
    else ambience.touch(stage.poke(x, y));
  }
  downAt = null;
  if (e.pointerType !== 'mouse') setTimeout(() => stage.setPointer(-1e4, -1e4, false), 900);
});
canvas.addEventListener('wheel', (e) => {
  if (stage.mode !== 'scroll') return;
  e.preventDefault();
  stage.pan((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? -e.deltaX : e.deltaY) * 1.2, { smooth: true });
}, { passive: false });

// ---------- 事件 ----------
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  paint(input.value);
  input.blur();
});
$('#random').addEventListener('click', randomPoem);
variantBtn.addEventListener('click', reroll);
soundBtn.addEventListener('click', toggleSound);
saveBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (recorder) return recorder.stop();
  save();
});
for (const b of document.querySelectorAll('#exportMenu button')) b.addEventListener('click', () => (b.dataset.kind === 'video' ? record() : exportImage(b.dataset.kind)));
document.addEventListener('click', (e) => {
  const menu = $('#exportMenu');
  if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true;
});
scrollBtn.addEventListener('click', toggleScroll);
cycleBtn.addEventListener('click', toggleCycle);
$('#share').addEventListener('click', share);
$('#openLib').addEventListener('click', () => (library.hidden ? openLibrary() : closeLibrary()));
$('#closeLib').addEventListener('click', closeLibrary);
$('#libSearch').addEventListener('input', (e) => buildLibrary(e.target.value));
// 收起 / 展开面板：右上角 ◐、面板顶上的折角、收起后底部的「展开」小签、H 键
function setUiHidden(hide = !document.body.classList.contains('hide-ui')) {
  document.body.classList.toggle('hide-ui', hide);
  const label = hide ? '显示界面（H）' : '隐藏界面，静赏画面（H）';
  $('#toggleUi').title = label;
  $('#toggleUi').setAttribute('aria-label', hide ? '显示界面' : '隐藏界面');
  if (hide && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
$('#toggleUi').addEventListener('click', () => setUiHidden());
$('#panelFold').addEventListener('click', () => setUiHidden(true));
$('#panelShow').addEventListener('click', () => setUiHidden(false));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (pad.open) return sketchGuide.hidden ? pad.hide() : toggleSketchGuide(false);
    hideLexicon();
    if (sealMode) closeSeal();
    closeColophon();
    $('#exportMenu').hidden = true;
    if (!library.hidden) closeLibrary();
    return;
  }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey || pad.open) return;
  const actions = {
    h: () => setUiHidden(),
    r: randomPoem,
    s: toggleSound,
    v: reroll,
    l: () => (library.hidden ? openLibrary() : closeLibrary()),
    j: toggleScroll,
    t: toggleCycle,
    p: () => (sealMode ? closeSeal() : openSeal()),
    d: openSketch,
    b: () => (coloCard.hidden ? openColophon() : closeColophon()),
    ' ': () => {
      holdBlow = true;
    },
    arrowleft: () => stage.pan(stage.W * 0.4, { smooth: true }),
    arrowright: () => stage.pan(-stage.W * 0.4, { smooth: true }),
    '/': () => {
      setUiHidden(false);
      input.focus();
    },
  };
  const act = actions[e.key.toLowerCase()];
  if (!act) return;
  // 阻止默认输入：否则按 L 打开诗库时，这个字母会被打进刚获得焦点的搜索框
  e.preventDefault();
  act();
});

// 静赏模式：8 秒无操作，界面自动隐去（诗库打开或录制时除外）
let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && library.hidden) document.body.classList.add('idle');
  }, 8000);
}
['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
wake();

// 可视区底部被遮住时（多数是软键盘：布局视口不变、只缩可视区），把面板托到可视区之内
function fitVisual() {
  const vv = window.visualViewport;
  if (!vv) return;
  // 双指放大时可视区本来就小，不跟着动
  const kb = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
  document.documentElement.style.setProperty('--kb', `${kb}px`);
}
window.visualViewport?.addEventListener('resize', fitVisual);
window.visualViewport?.addEventListener('scroll', fitVisual);
fitVisual();

// 尺寸变化：只在真正改变画幅时重画，且直接呈现成画（手机地址栏伸缩不会触发重播）
let resizeTimer;
let lastSize = [innerWidth, innerHeight];
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const [w, h] = [innerWidth, innerHeight];
    if (pad.open) pad.resize();
    if (w === lastSize[0] && Math.abs(h - lastSize[1]) < 120) return;
    lastSize = [w, h];
    render({ push: false, instant: true });
  }, 250);
});

function fromHash() {
  const full = decodeURIComponent(location.hash.slice(1));
  if (!full) return null;
  let { main: raw, colophons } = splitColophons(full);
  let stamps = [];
  const bar = raw.lastIndexOf('|');
  if (bar >= 0) {
    const seal = decodeSeal(raw.slice(bar + 1));
    raw = raw.slice(0, bar);
    // 链接里带着别人的印：用它的印文与样式
    if (seal) {
      Object.assign(sealPrefs, { name: seal.text, style: seal.style, shape: seal.shape, suffix: false });
      sealImg = null;
      stamps = seal.stamps;
    }
  }
  const s = decodeState(raw);
  s.opts.stamps = stamps;
  s.opts.colophons = colophons;
  return s;
}

window.addEventListener('hashchange', () => {
  if (decodeURIComponent(location.hash.slice(1)) === stateKey()) return;
  const s = fromHash();
  // 链接完整描述一幅画：没写「卷」就是单幅
  if (s) paint(s.text, { push: false, state: { scroll: false, ...s.opts } });
});

// ---------- 今日节气 ----------
const CN = '〇一二三四五六七八九十';
const cnNum = (n) => (n <= 10 ? CN[n] : n < 20 ? '十' + (n % 10 ? CN[n % 10] : '') : CN[Math.floor(n / 10)] + '十' + (n % 10 ? CN[n % 10] : ''));
const term = currentTerm();
const termPoem = POEMS.find((p) => p.title === term.poem);
const jieqiBtn = $('#jieqi');
jieqiBtn.querySelector('.name').textContent = term.name;
jieqiBtn.querySelector('.sub').textContent = term.hint;
jieqiBtn.querySelector('.next').textContent = term.nextIn === 1 ? `明日${term.next}` : `${cnNum(term.nextIn)}日后${term.next}`;
jieqiBtn.hidden = !termPoem;
jieqiBtn.addEventListener('click', () => {
  paint(termPoem.text, { state: { scroll: false } });
  notify(`${term.name} · ${term.hint} —— ${termPoem.author}《${termPoem.title}》`, 3600);
});
// 诗库里标出节气诗
const termOf = Object.fromEntries(Object.entries(JIEQI).map(([name, v]) => [v.poem, name]));

// ---------- 启动：等书法字体就绪（最多 1.5 秒）----------
const fontReady = Promise.race([
  document.fonts?.load(`40px ${FONT}`).catch(() => {}),
  new Promise((r) => setTimeout(r, 1500)),
]);
fontReady.then(() => {
  const s = fromHash();
  if (s) {
    paint(s.text, { push: false, state: s.opts });
    // 传阅到手的画：告诉读者已经过几人之手
    const n = s.opts.colophons.length;
    if (n) {
      const who = [...new Set(s.opts.colophons.map((c) => c.name || '过客'))].join('、');
      setTimeout(() => notify(`此画经 ${who} 题跋${n < MAX_COLOPHONS ? ' · 点「题跋」，你也写一句' : ''}`, 4200), 3400 + n * 1400);
      return;
    }
  } else if (termPoem) {
    // 没带链接：画今天这个节气
    paint(termPoem.text, { push: false });
    setTimeout(() => notify(`今日${term.name} · ${term.hint} —— ${termPoem.author}《${termPoem.title}》`, 3600), 600);
  } else paint(POEMS[0].text);
  setTimeout(() => notify('轻点水面泛起涟漪 · 点别处落一滴墨 · 拂过云雾可拨开', 4200), 4800);
});
