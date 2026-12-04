import { parsePoem } from './parser.js';
import { Scene, FONT } from './painter.js';
import { Ambience } from './sound.js';
import { POEMS, findPoem } from './poems.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scroll');
const input = $('#poem');
const chips = $('#chips');
const soundBtn = $('#sound');
const toast = $('#toast');

const ambience = new Ambience();
let scene = null;
let current = '';
let poemIndex = -1;

function notify(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(notify.t);
  notify.t = setTimeout(() => toast.classList.remove('show'), 2200);
}

function renderChips(parsed) {
  chips.innerHTML = '';
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = parsed.found.length ? '识得意象' : '未识得意象 · 以留白作画';
  chips.append(hint);
  const all = [...parsed.found.map((f) => ({ ...f, meta: false })), ...parsed.extra.map((e) => ({ ...e, meta: true }))];
  all.forEach((item, i) => {
    const el = document.createElement('span');
    el.className = 'chip' + (item.meta ? ' meta' : '');
    el.style.animationDelay = `${i * 60}ms`;
    el.innerHTML = `<b>${item.label}</b>${item.note}`;
    chips.append(el);
  });
}

function paint(text, { push = true } = {}) {
  text = (text || '').trim();
  if (!text) return;
  current = text;
  const parsed = parsePoem(text);
  const meta = findPoem(text) || {};
  scene?.destroy();
  scene = new Scene(canvas, parsed, meta);
  renderChips(parsed);
  ambience.setScene(parsed);
  input.value = text;
  if (push) history.replaceState(null, '', '#' + encodeURIComponent(text));
  document.title = `${text.slice(0, 12)} · 诗境`;
}

function randomPoem() {
  let i;
  do i = Math.floor(Math.random() * POEMS.length);
  while (i === poemIndex && POEMS.length > 1);
  poemIndex = i;
  paint(POEMS[i].text);
}

async function toggleSound() {
  if (ambience.enabled) {
    ambience.disable();
    soundBtn.textContent = '🔇 声景';
    soundBtn.setAttribute('aria-pressed', 'false');
  } else {
    await ambience.enable();
    soundBtn.textContent = '🔊 声景';
    soundBtn.setAttribute('aria-pressed', 'true');
    notify('声随境生 · 古筝与天籁皆为实时合成');
  }
}

function save() {
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `诗境-${current.replace(/[，。！？；、,.!?;\s]/g, '').slice(0, 8)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    notify('画已存好');
  });
}

async function share() {
  const url = location.href;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: '诗境', text: current, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    notify('链接已复制 · 同一句诗，永远是同一幅画');
  } catch {
    notify(url);
  }
}

// ---------- 事件 ----------
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  paint(input.value);
  input.blur();
});
$('#random').addEventListener('click', randomPoem);
soundBtn.addEventListener('click', toggleSound);
$('#save').addEventListener('click', save);
$('#share').addEventListener('click', share);
$('#toggleUi').addEventListener('click', () => document.body.classList.toggle('hide-ui'));

document.addEventListener('keydown', (e) => {
  if (e.target === input || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'h') document.body.classList.toggle('hide-ui');
  else if (k === 'r') randomPoem();
  else if (k === 's') toggleSound();
  else if (k === '/') {
    e.preventDefault();
    document.body.classList.remove('hide-ui');
    input.focus();
  }
});

// 静赏模式：8 秒无操作，界面自动隐去
let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (document.activeElement !== input) document.body.classList.add('idle');
  }, 8000);
}
['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
wake();

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => current && paint(current, { push: false }), 250);
});

window.addEventListener('hashchange', () => {
  const t = decodeURIComponent(location.hash.slice(1));
  if (t && t !== current) paint(t, { push: false });
});

// ---------- 启动：等书法字体就绪（最多 1.5 秒）----------
const fontReady = Promise.race([
  document.fonts?.load(`40px ${FONT}`).catch(() => {}),
  new Promise((r) => setTimeout(r, 1500)),
]);
fontReady.then(() => {
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) paint(fromHash, { push: false });
  else paint(POEMS[0].text);
});
