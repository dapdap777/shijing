import { parsePoem, withOverrides, encodeState, decodeState, scrollSegments, splitLines, TIMES, SEASONS } from './parser.js';
import { Scene, FONT } from './painter.js';
import { Stage, SCROLL_STEP, seamMask } from './stage.js';
import { Ambience } from './sound.js';
import { POEMS, findPoem } from './poems.js';
import { LEXICON } from './lexicon.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scroll');
const input = $('#poem');
const chips = $('#chips');
const soundBtn = $('#sound');
const recordBtn = $('#record');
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
const state = { text: '', time: null, season: null, variant: 0, scroll: false };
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
  await ensureGlyphs(state.text + (meta.title || '') + (meta.author || '') + '诗境・');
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
    stage.show((W, H, dpr) => new Scene(parsed, meta, { width: W, height: H, dpr, instant }), { transition });
  }
  renderChips(parsed);
  syncControls(parsed);
  ambience.setScene(parsed);
  input.value = state.text;
  canvas.setAttribute('aria-label', `水墨画：${state.text}。意象：${parsed.found.map((f) => f.note).join('、') || '留白'}`);
  if (push) history.replaceState(null, '', '#' + encodeURIComponent(encodeState(state.text, state)));
  document.title = `${state.text.slice(0, 12)} · 诗境`;
  markLibrary();
}

function paint(text, opts = {}) {
  text = (text || '').trim();
  if (!text) return;
  Object.assign(state, { text, time: null, season: null, variant: 0, scroll: state.scroll }, opts.state || {});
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
function buildLibrary(filter = '') {
  const list = $('#libList');
  list.replaceChildren();
  const q = filter.trim();
  const hits = POEMS.filter((p) => !q || p.text.includes(q) || p.title.includes(q) || p.author.includes(q));
  if (!hits.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '诗库里没有找到。也可以直接把它写进输入框作画。';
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
  buildLibrary($('#libSearch').value);
  $('#libSearch').focus({ preventScroll: true });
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
    const sc = new Scene(withOverrides(parsePoem(state.text), state), meta, { width: w, height: h, dpr: 1, instant: true, watermark: true });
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
    recordBtn.classList.remove('recording');
    recordBtn.innerHTML = '<span aria-hidden="true">⏺</span> 录制';
    download(new Blob(chunks, { type }), `${fileStem()}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
    notify('动态画卷已录好');
  };
  // 从头录：重新落笔（长卷则从卷首展开），让视频包含完整的作画过程
  recordBtn.disabled = true;
  await render({ push: false, transition: false });
  recordBtn.disabled = false;
  recorder.start(500);
  let left = 8;
  recordBtn.classList.add('recording');
  recordBtn.innerHTML = `<span aria-hidden="true">■</span> ${left}s`;
  recorder.tick = setInterval(() => {
    left -= 1;
    if (left <= 0) recorder?.stop();
    else recordBtn.innerHTML = `<span aria-hidden="true">■</span> ${left}s`;
  }, 1000);
}

async function share() {
  const url = location.href;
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
  const [x, y] = local(e);
  // 长卷里按住拖动是展卷，其余时候是拂云
  if (downAt && stage.mode === 'scroll') {
    stage.pan(e.clientX - lastX);
    lastX = e.clientX;
    return;
  }
  stage.setPointer(x, y, true);
});
canvas.addEventListener('pointerleave', () => stage.setPointer(-1e4, -1e4, false));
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
    ambience.touch(stage.poke(x, y));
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
$('#save').addEventListener('click', (e) => {
  e.stopPropagation();
  save();
});
for (const b of document.querySelectorAll('#exportMenu button')) b.addEventListener('click', () => exportImage(b.dataset.kind));
document.addEventListener('click', (e) => {
  const menu = $('#exportMenu');
  if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true;
});
scrollBtn.addEventListener('click', toggleScroll);
cycleBtn.addEventListener('click', toggleCycle);
recordBtn.addEventListener('click', record);
$('#share').addEventListener('click', share);
$('#openLib').addEventListener('click', () => (library.hidden ? openLibrary() : closeLibrary()));
$('#closeLib').addEventListener('click', closeLibrary);
$('#libSearch').addEventListener('input', (e) => buildLibrary(e.target.value));
$('#toggleUi').addEventListener('click', () => document.body.classList.toggle('hide-ui'));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideLexicon();
    $('#exportMenu').hidden = true;
    if (!library.hidden) closeLibrary();
    return;
  }
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const actions = {
    h: () => document.body.classList.toggle('hide-ui'),
    r: randomPoem,
    s: toggleSound,
    v: reroll,
    l: () => (library.hidden ? openLibrary() : closeLibrary()),
    j: toggleScroll,
    t: toggleCycle,
    arrowleft: () => stage.pan(stage.W * 0.4, { smooth: true }),
    arrowright: () => stage.pan(-stage.W * 0.4, { smooth: true }),
    '/': () => {
      document.body.classList.remove('hide-ui');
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
    if (document.activeElement?.tagName !== 'INPUT' && library.hidden) document.body.classList.add('idle');
  }, 8000);
}
['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
wake();

// 尺寸变化：只在真正改变画幅时重画，且直接呈现成画（手机地址栏伸缩不会触发重播）
let resizeTimer;
let lastSize = [innerWidth, innerHeight];
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const [w, h] = [innerWidth, innerHeight];
    if (w === lastSize[0] && Math.abs(h - lastSize[1]) < 120) return;
    lastSize = [w, h];
    render({ push: false, instant: true });
  }, 250);
});

function fromHash() {
  const raw = decodeURIComponent(location.hash.slice(1));
  if (!raw) return null;
  return decodeState(raw);
}

window.addEventListener('hashchange', () => {
  const s = fromHash();
  // 链接完整描述一幅画：没写「卷」就是单幅
  if (s && encodeState(s.text, s.opts) !== encodeState(state.text, state)) paint(s.text, { push: false, state: { scroll: false, ...s.opts } });
});

// ---------- 启动：等书法字体就绪（最多 1.5 秒）----------
const fontReady = Promise.race([
  document.fonts?.load(`40px ${FONT}`).catch(() => {}),
  new Promise((r) => setTimeout(r, 1500)),
]);
fontReady.then(() => {
  const s = fromHash();
  if (s) paint(s.text, { push: false, state: s.opts });
  else paint(POEMS[0].text);
  setTimeout(() => notify('轻点水面泛起涟漪 · 点别处落一滴墨 · 拂过云雾可拨开', 4200), 4800);
});
