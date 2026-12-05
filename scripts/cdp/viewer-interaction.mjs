// OHIF interaction check inside the integrated ImageFlow viewer page: stack scroll (mouse wheel), window/level (left-drag with the
// default W/L tool) and zoom (right-drag), using real CDP mouse input. Reads OHIF's own viewport overlay text before/after.
// Usage: node viewer-interaction.mjs <chrome.exe> <profileDir> <outDir> <studyId> [width] [height]
// The demo password is read from the project .env. Fictional data only.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [chromePath, profileDir, outDir, studyId, w = '1440', h = '900'] = process.argv.slice(2);
const pass = (readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(String.fromCharCode(10)).map((l) => l.trim())
  .find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
const shotDir = join(outDir, 'screenshots'); mkdirSync(shotDir, { recursive: true });
const PORT = 9345, BASE = 'http://127.0.0.1:8080'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || { error: m.error }); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 768 });
await send('Page.navigate', { url: BASE + '/login' }); await sleep(1500);
const login = await ev(`await fetch('/api/v1/auth/csrf'); const t = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'');
  return (await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-XSRF-TOKEN':t}, body: JSON.stringify({username:'rad', password:${JSON.stringify(pass)}})})).status;`);
await send('Page.navigate', { url: `${BASE}/viewer/${studyId}` }); await sleep(1500);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Continue')?.click();`);
// overlay text + viewport canvas rectangle (in top-page coordinates)
const state = () => ev(`const f = document.querySelector('.viewer-page iframe'); const d = f && f.contentDocument; if (!d) return null;
  const c = [...d.querySelectorAll('canvas')].filter(x => x.width > 100).sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (!c) return null;
  const fr = f.getBoundingClientRect(), r = c.getBoundingClientRect(); const txt = d.body.innerText;
  return { wl: (txt.match(/W:\\s*-?[\\d.]+\\s*L:\\s*-?[\\d.]+/) || [null])[0], slice: (txt.match(/I:\\s*\\d+\\s*\\(\\d+\\/\\d+\\)/) || [null])[0],
    zoom: (txt.match(/Zoom:\\s*[\\d.]+x?/i) || [null])[0], x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 };`);
let s0 = null; for (let i = 0; i < 60 && !(s0 && s0.wl); i++) { await sleep(1000); s0 = await state(); }
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
const results = { login, viewport: `${w}x${h}`, before: s0 };
if (s0 && s0.wl) {
  // 1) stack scroll: 5 wheel ticks
  for (let k = 0; k < 5; k++) { await mouse('mouseWheel', s0.x, s0.y, { deltaX: 0, deltaY: 120 }); await sleep(200); }
  await sleep(800); const s1 = await state(); results.afterScroll = s1;
  // 2) window/level: left-drag (default primary tool in OHIF basic viewer is W/L)
  await mouse('mouseMoved', s0.x, s0.y); await mouse('mousePressed', s0.x, s0.y, { button: 'left', buttons: 1, clickCount: 1 });
  for (let k = 1; k <= 10; k++) { await mouse('mouseMoved', s0.x + k * 12, s0.y + k * 8, { button: 'left', buttons: 1 }); await sleep(30); }
  await mouse('mouseReleased', s0.x + 120, s0.y + 80, { button: 'left', buttons: 0, clickCount: 1 });
  await sleep(800); const s2 = await state(); results.afterWindowLevel = s2;
  // 3) zoom: right-drag (OHIF default secondary binding = Zoom); verified by screenshot comparison of the canvas size of the image
  const before = await ev(`const d = document.querySelector('.viewer-page iframe').contentDocument; const c = [...d.querySelectorAll('canvas')].filter(x => x.width > 100)[0];
    const t = document.createElement('canvas'); t.width = 64; t.height = 64; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); return Array.from(g.getImageData(0,0,64,64).data.filter((_, i) => i % 4 === 0)).join(',');`);
  await mouse('mousePressed', s0.x, s0.y, { button: 'right', buttons: 2, clickCount: 1 });
  for (let k = 1; k <= 10; k++) { await mouse('mouseMoved', s0.x, s0.y - k * 15, { button: 'right', buttons: 2 }); await sleep(30); }
  await mouse('mouseReleased', s0.x, s0.y - 150, { button: 'right', buttons: 0, clickCount: 1 });
  await sleep(800);
  const after = await ev(`const d = document.querySelector('.viewer-page iframe').contentDocument; const c = [...d.querySelectorAll('canvas')].filter(x => x.width > 100)[0];
    const t = document.createElement('canvas'); t.width = 64; t.height = 64; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); return Array.from(g.getImageData(0,0,64,64).data.filter((_, i) => i % 4 === 0)).join(',');`);
  results.afterZoom = await state();
  results.scrollChangedSlice = !!(s1 && s1.slice && s1.slice !== s0.slice);
  results.windowLevelChanged = !!(s2 && s2.wl && s2.wl !== s1.wl);
  results.zoomChangedPixels = before !== after;
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(shotDir, `viewer-interaction-${w}x${h}.png`), Buffer.from(shot.data, 'base64'));
results.pass = !!(results.scrollChangedSlice && results.windowLevelChanged && results.zoomChangedPixels);
writeFileSync(join(outDir, `viewer-interaction-${w}x${h}.json`), JSON.stringify(results, null, 1));
console.log(JSON.stringify(results, null, 1));
ws.close(); chrome.kill(); process.exit(results.pass ? 0 : 1);
