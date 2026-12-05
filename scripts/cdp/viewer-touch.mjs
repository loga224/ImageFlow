// EMULATED touch check of the OHIF viewer inside ImageFlow (Chrome DevTools touch emulation, phone viewport). This is NOT a
// physical-device test. Gestures: one-finger drag (primary tool = window/level), two-finger pinch (zoom), one-finger
// vertical swipe over the stack scrollbar area is not attempted (OHIF has no default touch stack-scroll binding).
// Usage: node viewer-touch.mjs <chrome.exe> <profileDir> <outDir> <studyId> [width] [height]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [chromePath, profileDir, outDir, studyId, w = '844', h = '390'] = process.argv.slice(2);
const pass = (readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(String.fromCharCode(10)).map((l) => l.trim())
  .find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
const PORT = 9348, BASE = 'http://127.0.0.1:8080'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--touch-events=enabled',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || { error: m.error }); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Page.navigate', { url: BASE + '/login' }); await sleep(1500);
const login = await ev(`await fetch('/api/v1/auth/csrf'); const t = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'');
  return (await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-XSRF-TOKEN':t}, body: JSON.stringify({username:'rad', password:${JSON.stringify(pass)}})})).status;`);
await send('Page.navigate', { url: `${BASE}/viewer/${studyId}` }); await sleep(1500);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Continue')?.click();`);
const state = () => ev(`const f = document.querySelector('.viewer-page iframe'); const d = f && f.contentDocument; if (!d) return null;
  const c = [...d.querySelectorAll('canvas')].filter(x => x.width > 100).sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (!c) return null;
  const fr = f.getBoundingClientRect(), r = c.getBoundingClientRect(); const txt = d.body.innerText;
  const t = document.createElement('canvas'); t.width = 48; t.height = 48; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 48, 48);
  const px = Array.from(g.getImageData(0, 0, 48, 48).data.filter((_, i) => i % 4 === 0)).join(',');
  return { wl: ((txt.match(/W:\\s*-?[\\d.]+\\s*L:\\s*-?[\\d.]+/) || [null])[0] || '').replace(/\\s+/g, ' '), slice: (txt.match(/I:\\s*\\d+\\s*\\(\\d+\\/\\d+\\)/) || [null])[0],
    tour: !!d.querySelector('.shepherd-element'), x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2, w: r.width, h: r.height, px };`);
let s0 = null; for (let i = 0; i < 60 && !(s0 && s0.wl); i++) { await sleep(1000); s0 = await state(); }
const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
const result = { mode: 'EMULATED touch (Chrome DevTools), not a physical device', viewport: `${w}x${h}`, login, before: s0 && { wl: s0.wl, slice: s0.slice, tour: s0.tour, viewport: `${Math.round(s0.w)}x${Math.round(s0.h)}` } };
if (s0 && s0.wl) {
  // one-finger drag
  await touch('touchStart', [[s0.x, s0.y]]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [[s0.x + k * 6, s0.y + k * 4]]); await sleep(30); }
  await touch('touchEnd', []); await sleep(800);
  const s1 = await state();
  result.oneFingerDrag = { wlBefore: s0.wl, wlAfter: s1.wl, windowLevelChanged: s1.wl !== s0.wl };
  // two-finger pinch out
  const d0 = 20;
  await touch('touchStart', [[s0.x - d0, s0.y], [s0.x + d0, s0.y]]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [[s0.x - d0 - k * 6, s0.y], [s0.x + d0 + k * 6, s0.y]]); await sleep(30); }
  await touch('touchEnd', []); await sleep(800);
  const s2 = await state();
  result.pinch = { pixelsChanged: s2.px !== s1.px, wlUnchanged: s2.wl === s1.wl };
  result.pass = result.oneFingerDrag.windowLevelChanged && result.pinch.pixelsChanged && !s0.tour;
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'screenshots', `viewer-touch-emulated-${w}x${h}.png`), Buffer.from(shot.data, 'base64'));
writeFileSync(join(outDir, `viewer-touch-emulated-${w}x${h}.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
ws.close(); chrome.kill(); process.exit(result.pass ? 0 : 1);
