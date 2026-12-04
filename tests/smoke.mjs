// 冒烟测试：在真实浏览器里把每首内置诗和一批边界输入都画一遍，
// 检查：无脚本错误、主线程不卡死、画面确实画出了东西、帧率可接受。
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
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
const cases = [...POEMS.map((p) => ({ name: p.title, text: p.text })), ...EDGE.map((t, i) => ({ name: `edge-${i}`, text: t }))];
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

await browser.close();
server.close();
console.log(failures ? `\n${failures} case(s) failed` : '\nall cases passed');
process.exit(failures ? 1 : 0);
