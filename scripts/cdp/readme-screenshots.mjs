// Captures the curated README screenshots from the RUNNING stack (best after scripts\reset-demo.ps1 -Yes: clean demo data).
// Usage: node readme-screenshots.mjs <chrome.exe> <profileDir> <outDir>     (password from .env; fictional data only)
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [chromePath, profileDir, outDir] = process.argv.slice(2);
const pass = (readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(String.fromCharCode(10)).map((l) => l.trim())
  .find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
mkdirSync(outDir, { recursive: true });
const PORT = 9352, BASE = 'http://127.0.0.1:8080'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || {}); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable');
const viewport = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
async function go(path) { await send('Page.navigate', { url: BASE + path }); for (let i = 0; i < 40; i++) { await sleep(200); if (await ev(`return !!document.querySelector('#page-title, .viewer-page') && !document.querySelector('[aria-busy="true"]')`)) break; } await sleep(500); }
async function login(user) {
  await go('/login');
  await ev(`await fetch('/api/v1/auth/logout', {method:'POST', headers:{'X-XSRF-TOKEN': decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'')}}).catch(()=>{});
    await fetch('/api/v1/auth/csrf'); const t = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'');
    return (await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-XSRF-TOKEN':t}, body: JSON.stringify({username:${JSON.stringify(user)}, password:${JSON.stringify(pass)}})})).status;`);
}
async function shot(name) { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(outDir, name + '.png'), Buffer.from(s.data, 'base64')); console.log(name); }
async function viewerReady() {
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const ok = await ev(`const d = document.querySelector('.viewer-page iframe')?.contentDocument; if (!d) return false;
      for (const c of d.querySelectorAll('canvas')) { if (c.width < 100) continue; const t = document.createElement('canvas'); t.width = 32; t.height = 32; const g = t.getContext('2d');
        g.drawImage(c, 0, 0, 32, 32); const p = g.getImageData(0, 0, 32, 32).data; const v = new Set(); for (let k = 0; k < p.length; k += 4) v.add(p[k]); if (v.size > 3) return true; } return false;`);
    if (ok) { await sleep(2500); return true; }
  }
  return false;
}
await viewport(1440, 900); await login('tech');
const ids = await ev(`const s = (await (await fetch('/api/v1/studies?view=all&size=20')).json()).items; const p = (await (await fetch('/api/v1/patients?q=NH10001')).json()).items[0];
  const by = (acc) => s.find(x => x.accessionNumber === acc)?.id; return { ct: by('ACC-5001'), mr: by('ACC-5002'), dx: by('ACC-5003'), recon: by('ACC-5005'), patient: p.id };`);
await go('/dashboard'); await shot('01-dashboard-desktop');
await go('/patients'); await shot('03-patients');
await go('/orders'); await shot('04-orders');
await go(`/studies/${ids.recon}`); await shot('09-reconciliation');
await viewport(390, 844); await go('/dashboard'); await shot('02-dashboard-mobile');
await viewport(1440, 900); await login('rad');
await go('/worklist'); await shot('05-worklist');
for (const [k, n] of [['ct', '06-viewer-ct'], ['mr', '07-viewer-mr'], ['dx', '08-viewer-dx']]) { await go(`/viewer/${ids[k]}`); await viewerReady(); await shot(n); }
await viewport(820, 1180); await go('/worklist'); await shot('12-worklist-tablet');
await viewport(1440, 900);
await login('refdoc'); await go(`/reports/${ids.ct}`); await shot('10-report-final');
await go('/interop'); await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'ImagingStudy?_count=5')?.click()`);
for (let i = 0; i < 60 && !(await ev(`return !!document.querySelector('.json-view')`)); i++) await sleep(250);
await sleep(400); await shot('13-fhir-interoperability');
await go(`/studies/${ids.ct}`); await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'FHIR')?.click()`);
for (let i = 0; i < 60 && !(await ev(`return !!document.querySelector('.sheet .json-view')`)); i++) await sleep(250);
await sleep(400); await shot('11-fhir-imagingstudy');
ws.close(); chrome.kill(); process.exit(0);
