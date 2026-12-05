// Real OHIF rendering check through the ImageFlow gateway (headless Chrome via DevTools Protocol, no dependencies).
// Usage: node ohif-render-check.mjs <chrome.exe> <profileDir> <outDir> <username> <StudyInstanceUID> [label] [width] [height]
// The demo password is read from the project .env (never passed on the command line).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [chromePath, profileDir, outDir, user, studyUid, label = 'ct', w = '1440', h = '900'] = process.argv.slice(2);
const envFile = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const pass = (envFile.split(String.fromCharCode(10)).map((l) => l.trim()).find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
mkdirSync(outDir, { recursive: true });
const PORT = 9341, BASE = 'http://127.0.0.1:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const errors = []; const requests = { gateway: 0, failed: [], orthancDirect: 0 };
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || { error: m.error }); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200));
  if (m.method === 'Network.requestWillBeSent') { const u = m.params.request.url; if (u.includes('/dicom-web/')) requests.gateway++; if (u.includes(':8042')) requests.orthancDirect++; }
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && !m.params.response.url.includes('favicon')) requests.failed.push(`${m.params.response.status} ${m.params.response.url.slice(0, 120)}`);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 768 });
await send('Page.navigate', { url: BASE + '/actuator/health' }); await sleep(800);
const login = await ev(`await fetch('/api/v1/auth/csrf'); const r = await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:${JSON.stringify(user)}, password:${JSON.stringify(pass)}})}); return r.status;`);
const t0 = Date.now();
await send('Page.navigate', { url: `${BASE}/ohif/viewer?StudyInstanceUIDs=${encodeURIComponent(studyUid)}` });
// wait until a viewport canvas has non-uniform pixel content (= real image rendered), max 90 s
let render = null;
for (let i = 0; i < 90; i++) {
  await sleep(1000);
  render = await ev(`
    const cs = [...document.querySelectorAll('canvas')].filter(c => c.width > 100 && c.height > 100);
    for (const c of cs) {
      try {
        const tmp = document.createElement('canvas'); tmp.width = 64; tmp.height = 64;
        const g = tmp.getContext('2d'); g.drawImage(c, 0, 0, 64, 64);
        const d = g.getImageData(0, 0, 64, 64).data; const vals = new Set();
        for (let k = 0; k < d.length; k += 4) vals.add(d[k] + ',' + d[k+1] + ',' + d[k+2]);
        if (vals.size > 8) return { canvases: cs.length, distinctColours: vals.size, w: c.width, h: c.height };
      } catch (e) { return { error: String(e) }; }
    }
    return { canvases: cs.length, distinctColours: 0, notice: !!document.getElementById('imageflow-notice') };`);
  if (render && render.distinctColours > 8) break;
}
const renderSeconds = (Date.now() - t0) / 1000;
await sleep(1500);
const ui = await ev(`return { notice: (document.getElementById('imageflow-notice')||{}).textContent || null, title: document.title,
  studyListHidden: !location.pathname.endsWith('/ohif/'), text: document.body.innerText.slice(0, 300) };`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
const file = join(outDir, `ohif-${label}-${w}x${h}.png`);
writeFileSync(file, Buffer.from(shot.data, 'base64'));
const mem = await send('Performance.getMetrics').catch(() => null);
await send('Performance.enable'); const perf = await send('Performance.getMetrics');
const heap = (perf.metrics || []).find((m) => m.name === 'JSHeapUsedSize');
const result = { label, viewport: `${w}x${h}`, loginStatus: login, rendered: !!(render && render.distinctColours > 8), render, renderSeconds,
  gatewayRequests: requests.gateway, directOrthancRequests: requests.orthancDirect, failedRequests: requests.failed.slice(0, 8), jsErrors: errors.slice(0, 5),
  jsHeapUsedMB: heap ? Math.round(heap.value / 1048576) : null, notice: ui.notice, screenshot: file };
console.log(JSON.stringify(result, null, 1));
ws.close(); chrome.kill(); process.exit(result.rendered ? 0 : 1);
