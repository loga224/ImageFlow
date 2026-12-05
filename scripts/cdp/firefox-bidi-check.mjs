// Cross-engine check in Firefox (Gecko) through the W3C WebDriver BiDi protocol built into Firefox: no extra installs, a
// throw-away profile (the user's Firefox profile is never used). Checks core screens per role at representative widths
// (page overflow, page title, error states) and whether OHIF renders real pixels in the integrated viewer.
// Usage: node firefox-bidi-check.mjs <firefox.exe> <profileDir> <outDir>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [ffPath, profileDir, outDir] = process.argv.slice(2);
const pass = (readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(String.fromCharCode(10)).map((l) => l.trim())
  .find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
mkdirSync(profileDir, { recursive: true }); mkdirSync(join(outDir, 'screenshots'), { recursive: true });
const PORT = 9351, BASE = 'http://127.0.0.1:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ff = spawn(ffPath, ['--headless', '--no-remote', '-profile', profileDir, '--remote-debugging-port', String(PORT), 'about:blank'], { stdio: 'ignore' });
let ws;
for (let i = 0; i < 80 && !ws; i++) {
  await sleep(250);
  try { const s = new WebSocket(`ws://127.0.0.1:${PORT}/session`); await new Promise((ok, bad) => { s.onopen = ok; s.onerror = bad; }); ws = s; } catch { }
}
if (!ws) { console.error('Firefox BiDi endpoint not reachable'); ff.kill(); process.exit(2); }
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const sess = await send('session.new', { capabilities: {} });
const version = sess.result?.capabilities?.browserVersion;
const ctx = (await send('browsingContext.getTree', {})).result.contexts[0].context;
// evaluate: the page code returns JSON text so BiDi's remote-value serialization stays trivial
const ev = async (expr) => {
  const r = await send('script.evaluate', { expression: `(async()=>JSON.stringify(await (async()=>{${expr}})()))()`, target: { context: ctx }, awaitPromise: true });
  if (r.result?.type !== 'success') throw new Error(JSON.stringify(r.result?.exceptionDetails?.text ?? r.error ?? r));
  return r.result.result.value === undefined ? null : JSON.parse(r.result.result.value);
};
const go = async (path) => { await send('browsingContext.navigate', { context: ctx, url: BASE + path, wait: 'complete' });
  for (let i = 0; i < 40; i++) { await sleep(200); if (await ev(`return !!document.querySelector('#page-title, .viewer-page, .login') && !document.querySelector('[aria-busy="true"]')`)) break; } await sleep(250); };
const viewport = (w, h) => send('browsingContext.setViewport', { context: ctx, viewport: { width: w, height: h } });
const shot = async (name) => { const r = await send('browsingContext.captureScreenshot', { context: ctx }); writeFileSync(join(outDir, 'screenshots', `firefox-${name}.png`), Buffer.from(r.result.data, 'base64')); };
async function login(user) {
  await go('/login');
  return ev(`await fetch('/api/v1/auth/logout', {method:'POST', headers:{'X-XSRF-TOKEN': decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'')}}).catch(()=>{});
    await fetch('/api/v1/auth/csrf'); const t = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'');
    return (await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-XSRF-TOKEN':t}, body: JSON.stringify({username:${JSON.stringify(user)}, password:${JSON.stringify(pass)}})})).status;`);
}
const inspect = () => ev(`const W = document.documentElement.clientWidth;
  return { overflow: document.documentElement.scrollWidth > W + 1, title: (document.querySelector('#page-title')||{}).textContent || null, errorState: !!document.querySelector('.empty.err') };`);

await viewport(1280, 800);
await login('tech');
const ids = await ev(`const j = async (u) => (await fetch(u)).json(); const s = (await j('/api/v1/studies?view=all&size=50')).items;
  return { patient: (await j('/api/v1/patients?size=1')).items[0]?.id, study: s.find(x => x.identityState === 'MATCHED' && x.completenessState === 'VERIFIED_COMPLETE' && x.modalities === 'CT')?.id };`);
const ROUTES = { tech: ['/dashboard', '/patients', `/patients/${ids.patient}`, '/orders', '/worklist', '/reconciliation', '/interop'], rad: ['/dashboard', '/worklist', `/reports/${ids.study}`],
  refdoc: ['/dashboard', '/orders'], admin: ['/users', '/audit', '/settings'] };
const WIDTHS = [[320, 640], [390, 844], [768, 1024], [1280, 800], [1920, 1080]];
const results = [];
for (const [user, routes] of Object.entries(ROUTES)) {
  await viewport(1280, 800);
  const st = await login(user);
  for (const [w, h] of WIDTHS) {
    await viewport(w, h);
    for (const r of routes) { await go(r); results.push({ user, route: r.replace(/[0-9a-f-]{36}|[0-9a-f]{8}(-[0-9a-f]{8}){4}/g, ':id'), viewport: `${w}x${h}`, login: st, ...(await inspect()) }); }
  }
}
await viewport(1440, 900); await login('tech'); await go('/dashboard'); await shot('desktop-dashboard');
await viewport(390, 844); await go('/worklist'); await shot('mobile-worklist');
// viewer: real pixel content in OHIF (Firefox WebGL)
await viewport(1440, 900); await login('rad'); await go(`/viewer/${ids.study}`);
let viewer = null;
for (let i = 0; i < 60 && !viewer; i++) {
  await sleep(1000);
  viewer = await ev(`const f = document.querySelector('.viewer-page iframe'); const d = f && f.contentDocument; if (!d) return null;
    for (const c of d.querySelectorAll('canvas')) { if (c.width < 100) continue; const t = document.createElement('canvas'); t.width = 64; t.height = 64;
      const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); const p = g.getImageData(0, 0, 64, 64).data; const v = new Set();
      for (let k = 0; k < p.length; k += 4) v.add(p[k] + ',' + p[k+1] + ',' + p[k+2]); if (v.size > 8) return { distinctColours: v.size }; } return null;`);
}
await sleep(1000); await shot('viewer-ct');
const failures = results.filter((r) => r.login !== 200 || r.overflow || r.errorState || !r.title);
const summary = { engine: 'Gecko (Firefox) via WebDriver BiDi, headless', firefoxVersion: version, checked: results.length, failures: failures.length,
  failureDetail: failures.slice(0, 20), viewerRendered: !!viewer, viewer };
writeFileSync(join(outDir, 'firefox-check.json'), JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary, null, 1));
await send('session.end', {}).catch(() => {}); ws.close(); ff.kill();
process.exit(failures.length || !viewer ? 1 : 0);
