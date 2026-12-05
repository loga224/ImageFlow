// Dependency-free Chrome DevTools Protocol driver for the ImageFlow prototype responsive checks.
// Usage: node cdp-check.mjs <chromePath> <profileDir> <prototypeDir> <outDir>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [chromePath, profileDir, protoDir, outDir] = process.argv.slice(2);
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
const PORT = 9333;
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); const j = await r.json(); const p = j.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}
const wsUrl = await getTarget();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const waiters = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  else if (m.method) { for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].method === m.method) { waiters[i].res(m.params); waiters.splice(i, 1); } }
};
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const waitFor = (method, timeout = 10000) => Promise.race([new Promise((res) => waiters.push({ method, res })), sleep(timeout).then(() => null)]);

await send('Page.enable'); await send('Runtime.enable');
const base = pathToFileURL(join(protoDir, 'index.html')).href;
async function go(url, w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Emulation.setTouchEmulationEnabled', w < 1024 ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: w < 1024 ? 'coarse' : 'fine' }] }).catch(() => {});
  const load = waitFor('Page.loadEventFired');
  await send('Page.navigate', { url: 'about:blank' }); await sleep(50);
  await send('Page.navigate', { url }); await load; await sleep(700);
}
const evalStr = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;

const widths = [320, 360, 375, 390, 414, 768, 820, 1024, 1280, 1366, 1440, 1920, 2560];
const report = [];
for (const w of widths) {
  await go(base + '?audit=1', w, 900);
  const raw = await evalStr("(document.getElementById('audit-out')||{}).textContent || null");
  const o = raw ? JSON.parse(raw) : { error: 'no output' };
  report.push({ width: w, ...o });
}
// landscape spot checks
for (const [w, h] of [[667, 375], [844, 390], [1024, 768]]) {
  await go(base + '?audit=1', w, h);
  const raw = await evalStr("(document.getElementById('audit-out')||{}).textContent || null");
  report.push({ width: w, height: h, landscape: true, ...(raw ? JSON.parse(raw) : { error: 'no output' }) });
}
writeFileSync(join(outDir, 'responsive-audit.json'), JSON.stringify(report, null, 1));

// screenshots (full page, capped height)
const shots = [
  ['login', 'RADIOLOGIST', 'login'], ['home-radiologist', 'RADIOLOGIST', 'home'], ['home-admin', 'ADMIN', 'home'], ['worklist', 'RADIOLOGIST', 'worklist'],
  ['patients', 'ADMIN', 'patients'], ['patient-profile', 'ADMIN', 'patient/p1'], ['orders-technician', 'TECHNICIAN', 'orders'], ['study-receiving', 'TECHNICIAN', 'study/s3'],
  ['reconciliation-queue', 'ADMIN', 'reconciliation'], ['reconciliation-detail', 'ADMIN', 'reconciliation/s4'], ['report-editor', 'RADIOLOGIST', 'report/s1'],
  ['report-final', 'REFERRING_DOCTOR', 'report/s2'], ['viewer-placeholder', 'RADIOLOGIST', 'viewer/s1'], ['register-sheet', 'ADMIN', 'patients?sheet=register']
];
const shotWidths = [[375, 812], [820, 1180], [1440, 900]];
const files = [];
for (const [w, h] of shotWidths) {
  for (const [name, role, hash] of shots) {
    if (w === 820 && !['home-radiologist', 'worklist', 'reconciliation-detail', 'report-editor', 'study-receiving'].includes(name)) continue;
    await go(`${base}?role=${role}#/${hash}`, w, h);
    if (name === 'viewer-placeholder' && w < 768) { await evalStr("(document.querySelector('[data-action=viewer-continue]')||{click(){}}).click(), true"); await sleep(300); }
    const fixed = ['viewer-placeholder', 'register-sheet'].includes(name);
    const metrics = await send('Page.getLayoutMetrics');
    const fullH = fixed ? h : Math.min(Math.ceil(metrics.cssContentSize.height), 3200);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !fixed, clip: { x: 0, y: 0, width: w, height: fullH, scale: 1 } });
    const fn = `${w}-${name}.png`; writeFileSync(join(outDir, 'screenshots', fn), Buffer.from(shot.data, 'base64')); files.push(fn);
  }
}
writeFileSync(join(outDir, 'screenshots.json'), JSON.stringify(files, null, 1));
ws.close(); chrome.kill();
const bad = report.filter((r) => r.error || (r.results || []).some((x) => x.pageOverflowPx || x.offenders.length || x.clippedControls));
console.log(JSON.stringify(report.map((r) => ({ w: r.width, h: r.height || 900, innerWidth: r.viewport && r.viewport.innerWidth, routes: (r.results || []).length,
  issues: (r.results || []).filter((x) => x.pageOverflowPx || x.offenders.length || x.clippedControls).map((x) => `${x.route}[${x.role}] ov=${x.pageOverflowPx} clip=${x.clippedControls} ${x.offenders.slice(0, 3).join(' | ')}`), error: r.error })), null, 1));
console.log('screenshots:', files.length, 'widths with issues:', bad.length);
process.exit(0);
