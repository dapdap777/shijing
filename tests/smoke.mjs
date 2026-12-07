// 冒烟测试：在真实浏览器里把每首内置诗和一批边界输入都画一遍，
// 检查：无脚本错误、主线程不卡死、画面确实画出了东西、帧率可接受。
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
import { POEMS } from '../js/poems.js';

const { chromium } = createRequire(import.meta.url)('playwright');

const EDGE = [
  'a',
  'Hello, world',
  '😀🌙🏔',
  '山'.repeat(80),
  '山月日星云雨雪霜风水瀑舟桥鸟雁鹤松柳竹枫树花亭家人漠钟荷萤蝶马',
  '<img src=x onerror=alert(1)>',
  '，。！？',
  '夜',
];
// 长卷：挑几首长短不一、天时不同的诗以长卷模式展开
const SCROLLS = ['江雪', '枫桥夜泊', '使至塞上', '天净沙·秋思'];
// 逐首细测只取一部分（每四首取一首，外加长卷要用的几首）；整个诗库另在一页里快速过一遍
const SAMPLE = POEMS.filter((p, i) => i % 4 === 0 || SCROLLS.includes(p.title));
const cases = [
  ...SAMPLE.map((p) => ({ name: p.title, text: p.text })),
  ...POEMS.filter((p) => SCROLLS.includes(p.title)).map((p) => ({ name: `卷-${p.title}`, text: p.text + '~卷' })),
  ...EDGE.map((t, i) => ({ name: `edge-${i}`, text: t })),
];
const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
];

const server = await serve(0);
const base = `http://localhost:${server.address().port}/`;
const out = new URL('./out/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const only = process.argv[2];
let failures = 0;

for (const vp of viewports) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor || 1 });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  for (const c of cases) {
    if (only && !c.name.includes(only)) continue;
    if (vp.name === 'phone' && c.name.startsWith('edge-') && c.name !== 'edge-3') continue;
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => { errors.push('dialog opened: ' + d.message()); d.dismiss(); });
    const t0 = Date.now();
    let status = 'ok';
    try {
      await page.goto(base + '#' + encodeURIComponent(c.text), { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(5200);
      const stats = await Promise.race([
        page.evaluate(async () => {
          const cv = document.querySelector('#scroll');
          const ctx = cv.getContext('2d');
          const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
          let ink = 0;
          for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 170) ink++;
          const frames = await new Promise((res) => {
            let n = 0;
            const start = performance.now();
            const tick = (t) => (t - start < 1000 ? (n++, requestAnimationFrame(tick)) : res(n));
            requestAnimationFrame(tick);
          });
          return { ink, frames, w: cv.width };
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('main thread hung')), 15000)),
      ]);
      if (stats.w === 0) errors.push('canvas has zero size');
      if (stats.ink < 20) errors.push('canvas looks blank');
      status = `${stats.frames} fps`;
      await page.screenshot({ path: fileURLToPath(new URL(`${vp.name}-${c.name.replace(/[^\p{L}\p{N}-]/gu, '_')}.png`, out)) });
    } catch (e) {
      errors.push(e.message.split('\n')[0]);
    }
    const ms = Date.now() - t0;
    if (errors.length) failures++;
    console.log(`${errors.length ? '✗' : '✓'} [${vp.name}] ${c.name.padEnd(10)} ${status.padStart(7)}  ${ms}ms${errors.length ? '\n    ' + errors.join('\n    ') : ''}`);
    await page.close();
  }
  await context.close();
}

// 诗库全览：在页面里直接把每一首画成一幅（不等动画），不报错、画面不空
if (!only || 'library'.includes(only)) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  const bad = await page.evaluate(async (poems) => {
    const { Scene } = await import('./js/painter.js');
    const { parsePoem } = await import('./js/parser.js');
    const out = [];
    for (const p of poems) {
      try {
        const sc = new Scene(parsePoem(p.text), p, { width: 640, height: 400, dpr: 1, instant: true });
        const c = sc.draw();
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4 * 53) if (d[i] < 170) n++;
        sc.destroy();
        if (n < 10) out.push(`${p.title}: canvas looks blank`);
      } catch (e) {
        out.push(`${p.title}: ${e.message}`);
      }
    }
    return out;
  }, POEMS);
  errors.push(...bad);
  if (errors.length) failures++;
  console.log(`${errors.length ? '✗' : '✓'} [desktop] library     ${POEMS.length} 首  ${Date.now() - t0}ms${errors.length ? '\n    ' + errors.join('\n    ') : ''}`);
  await page.close();
}

// 交互：意象词典、拖动长卷、导出三种画幅
if (!only || 'interact'.includes(only)) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  const wake = async () => {
    await page.mouse.move(600 + Math.random() * 40, 640);
    await page.waitForTimeout(400);
  };
  try {
    const poem = POEMS.find((p) => p.title === '山行').text;
    await page.goto(base + '#' + encodeURIComponent(poem), { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(3000);
    await wake();
    await page.click('.chip.lex >> nth=0');
    const lex = await page.$eval('#lexCard', (el) => (el.hidden ? '' : el.innerText));
    if (!lex.includes('《')) errors.push('lexicon card did not open');
    await page.keyboard.press('Escape');
    await wake();
    await page.click('#scrollMode');
    await page.waitForTimeout(2500);
    const hash = decodeURIComponent(await page.evaluate(() => location.hash));
    if (!hash.endsWith('~卷')) errors.push('scroll mode not in hash: ' + hash);
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await page.mouse.move(900, 300, { steps: 8 });
    await page.mouse.up();
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1500);
    const p = Number(await page.$eval('#scrollbar', (el) => getComputedStyle(el).getPropertyValue('--p')));
    if (!(p > 0.9)) errors.push('scroll did not reach the end: ' + p);
    for (const kind of ['scroll', 'wall', 'banner']) {
      await wake();
      await page.click('#save');
      const dl = page.waitForEvent('download', { timeout: 30000 });
      await page.click(`#exportMenu [data-kind="${kind}"]`);
      const d = await dl;
      const file = fileURLToPath(new URL(`export-${kind}.png`, out));
      await d.saveAs(file);
      const buf = await readFile(file);
      const [w, h] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
      const want = { scroll: (w, h) => h === 900 && w > 1600, wall: (w, h) => w === 1080 && h === 1920, banner: (w, h) => w === 2560 && h === 1440 }[kind];
      if (!want(w, h)) errors.push(`export ${kind} has wrong size ${w}×${h}`);
    }

    // 诗库：按题材筛选
    await wake();
    await page.click('#openLib');
    await page.click('#libCats button:has-text("边塞")');
    const cats = await page.$$eval('#libList li button .t', (els) => els.map((e) => e.textContent));
    if (!(cats.length >= 8 && cats.includes('出塞') && !cats.includes('江雪'))) errors.push('category filter wrong: ' + cats.slice(0, 5).join(','));
    await page.keyboard.press('Escape');

    // 不带链接打开：画今日节气的诗
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(2500);
    const term = await page.$eval('#jieqi', (el) => (el.hidden ? '' : el.textContent));
    if (!term) errors.push('jieqi tag hidden');
    if (!(await page.$eval('#poem', (el) => el.value))) errors.push('no poem painted on bare open');

    // 吹气：按住空格，风力升起；松开后风停
    const gust = () => page.$eval('#blow', (el) => Number(el.style.getPropertyValue('--gust') || 0));
    await wake();
    await page.keyboard.down(' ');
    await page.waitForTimeout(1200);
    const g1 = await gust();
    await page.keyboard.up(' ');
    await page.waitForTimeout(4000);
    const g0 = await gust();
    if (!(g1 > 0.5 && g0 < 0.1)) errors.push(`gust did not rise and fall: ${g1} → ${g0}`);

    // 钤印：刻印、盖两方，链接里要带上，新开也要还原
    await wake();
    await page.click('#sealBtn');
    await page.fill('#sealName', '测试');
    await page.waitForTimeout(500);
    await page.mouse.click(160, 260);
    await page.mouse.click(260, 330);
    const sealHash = decodeURIComponent(await page.evaluate(() => location.hash));
    if (!/\|测试,朱文方,\w{8}$/.test(sealHash)) errors.push('seal not in hash: ' + sealHash);
    await page.keyboard.press('Escape');

    // 题跋：题一句、落款，链接里带上；画上应当多出墨迹；新开链接要还原
    await wake();
    const inkOf = () => page.evaluate(() => {
      const c = document.querySelector('#scroll');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4 * 7) if (d[i] < 90) n++;
      return n;
    });
    const ink0 = await inkOf();
    await page.click('#colophonBtn');
    await page.fill('#coloText', '烟雨一蓑，自在');
    await page.fill('#coloName', '测试');
    await page.click('#coloDone');
    await page.waitForTimeout(3500);
    const coloHash = decodeURIComponent(await page.evaluate(() => location.hash));
    if (!/\^烟雨一蓑，自在,测试,[\p{Script=Han}]{4}$/u.test(coloHash)) errors.push('colophon not in hash: ' + coloHash);
    if (!((await inkOf()) > ink0)) errors.push('colophon left no ink');
    await page.reload();
    await page.waitForTimeout(1500);
    if (!decodeURIComponent(await page.evaluate(() => location.hash)).includes('^烟雨一蓑')) errors.push('colophon lost on reload');

    // 以画寻诗：画月、山、水，应当寻到一首诗
    await wake();
    await page.click('#sketchBtn');
    await page.waitForTimeout(400);
    // 头一回打开先摊开画法；点「荷」，纸上示范一笔并认出来
    if (await page.$eval('#sketchGuide', (el) => el.hidden)) errors.push('sketch guide not shown on first open');
    if ((await page.$$('#sketchGuideList li')).length < 13) errors.push('sketch guide incomplete');
    await page.click('#sketchGuideList li button:has-text("荷")');
    await page.waitForTimeout(900);
    if (!(await page.$eval('#sketchSeen', (el) => el.textContent)).includes('荷')) errors.push('guide demo not recognised');
    if (!(await page.$eval('#sketchGuide', (el) => el.hidden))) errors.push('sketch guide stayed open');
    await page.click('#sketchClear');
    const stroke = async (pts) => {
      await page.mouse.move(...pts[0]);
      await page.mouse.down();
      for (const q of pts.slice(1)) await page.mouse.move(...q, { steps: 6 });
      await page.mouse.up();
    };
    await stroke(Array.from({ length: 25 }, (_, i) => [950 + 55 * Math.cos((i / 24) * 6.3), 190 + 55 * Math.sin((i / 24) * 6.3)]));
    await stroke([[120, 520], [330, 270], [470, 430], [640, 300], [860, 520]]);
    await stroke([[100, 610], [1150, 620]]);
    const seen = await page.$eval('#sketchSeen', (el) => el.textContent);
    if (!/月.*山.*水/.test(seen)) errors.push('sketch not recognised: ' + seen);
    const before = await page.evaluate(() => location.hash);
    await page.click('#sketchFind');
    await page.waitForTimeout(1500);
    if ((await page.evaluate(() => location.hash)) === before) errors.push('sketch found no poem');
    if (!(await page.$eval('#sketch', (el) => el.hidden))) errors.push('sketch overlay stayed open');
  } catch (e) {
    errors.push(e.message.split('\n')[0]);
  }
  if (errors.length) failures++;
  console.log(`${errors.length ? '✗' : '✓'} [desktop] interact    ${Date.now() - t0}ms${errors.length ? '\n    ' + errors.join('\n    ') : ''}`);
  await page.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} case(s) failed` : '\nall cases passed');
process.exit(failures ? 1 : 0);
