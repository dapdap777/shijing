import { parsePoem, withOverrides, encodeState, decodeState, TIMES, SEASONS } from './parser.js';
import { Scene, FONT } from './painter.js';
import { Ambience } from './sound.js';
import { POEMS, findPoem } from './poems.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scroll');
const input = $('#poem');
const chips = $('#chips');
const soundBtn = $('#sound');
const recordBtn = $('#record');
const variantBtn = $('#variant');
const toast = $('#toast');
const library = $('#library');

const ambience = new Ambience();
let scene = null;
let base = null; // 诗句本身解析出的结果（未经变奏）
// 当前状态：诗句 + 变奏（时辰 / 时令 / 构图序号）
const state = { text: '', time: null, season: null, variant: 0 };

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
    const el = document.createElement('span');
    el.className = 'chip' + (item.meta ? ' meta' : '');
    el.style.animationDelay = `${i * 60}ms`;
    const b = document.createElement('b');
    b.textContent = item.label;
    el.append(b, item.note);
    chips.append(el);
  });
}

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
async function render({ push = true, instant = false } = {}) {
  if (!state.text) return;
  const token = ++renderToken;
  const meta = findPoem(state.text) || {};
  await ensureGlyphs(state.text + (meta.title || '') + (meta.author || '') + '诗境・');
  if (token !== renderToken) return; // 期间又换了诗，放弃这一幅
  base = parsePoem(state.text);
  const parsed = withOverrides(base, state);
  scene?.destroy();
  scene = new Scene(canvas, parsed, meta, { instant });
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
  Object.assign(state, { text, time: null, season: null, variant: 0 }, opts.state || {});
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

function save() {
  canvas.toBlob((blob) => {
    if (!blob) return notify('存画失败');
    download(blob, `${fileStem()}.png`);
    notify('画已存好');
  });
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
  // 从头录：重新落笔，让视频包含完整的作画过程
  recordBtn.disabled = true;
  await render({ push: false });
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
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = local(e);
  scene?.setPointer(x, y, true);
});
canvas.addEventListener('pointerleave', () => scene?.setPointer(-1e4, -1e4, false));
canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = local(e);
  downAt = { x, y, t: performance.now() };
  scene?.setPointer(x, y, true);
});
canvas.addEventListener('pointerup', (e) => {
  const [x, y] = local(e);
  // 只把「轻点」当作落墨；拖动是拂云
  if (downAt && Math.hypot(x - downAt.x, y - downAt.y) < 10 && performance.now() - downAt.t < 500) {
    const kind = scene?.poke(x, y);
    ambience.touch(kind);
  }
  downAt = null;
  if (e.pointerType !== 'mouse') setTimeout(() => scene?.setPointer(-1e4, -1e4, false), 900);
});

// ---------- 事件 ----------
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  paint(input.value);
  input.blur();
});
$('#random').addEventListener('click', randomPoem);
variantBtn.addEventListener('click', reroll);
soundBtn.addEventListener('click', toggleSound);
$('#save').addEventListener('click', save);
recordBtn.addEventListener('click', record);
$('#share').addEventListener('click', share);
$('#openLib').addEventListener('click', () => (library.hidden ? openLibrary() : closeLibrary()));
$('#closeLib').addEventListener('click', closeLibrary);
$('#libSearch').addEventListener('input', (e) => buildLibrary(e.target.value));
$('#toggleUi').addEventListener('click', () => document.body.classList.toggle('hide-ui'));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !library.hidden) return closeLibrary();
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const actions = {
    h: () => document.body.classList.toggle('hide-ui'),
    r: randomPoem,
    s: toggleSound,
    v: reroll,
    l: () => (library.hidden ? openLibrary() : closeLibrary()),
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
  if (s && encodeState(s.text, s.opts) !== encodeState(state.text, state)) paint(s.text, { push: false, state: s.opts });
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
