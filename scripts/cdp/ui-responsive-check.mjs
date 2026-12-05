// Responsive + screenshot check of the real ImageFlow frontend served by the backend (headless Chrome via DevTools Protocol, no dependencies).
// Usage: node ui-responsive-check.mjs <chrome.exe> <profileDir> <outDir>
// Logs in as each demo role (password read from the project .env, never from the command line), visits every core screen at every
// required viewport and records: horizontal page overflow, offending elements, error states, JS exceptions, missing page title.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [chromePath, profileDir, outDir] = process.argv.slice(2);
const envFile = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const pass = (envFile.split(String.fromCharCode(10)).map((l) => l.trim()).find((l) => l.startsWith('IMAGEFLOW_DEMO_PASSWORD=')) || '').split('=').slice(1).join('=');
const shotDir = join(outDir, 'screenshots'); mkdirSync(shotDir, { recursive: true });
const PORT = 9342, BASE = 'http://127.0.0.1:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PORTRAIT = [[320, 640], [360, 740], [375, 667], [390, 844], [414, 896], [768, 1024], [820, 1180], [1024, 1366], [1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]];
const LANDSCAPE = [[640, 320], [667, 375], [844, 390], [896, 414], [1024, 768], [1180, 820], [1366, 1024]];
// browser zoom 200% on 1280x800 / 1440x900 windows = 640x400 / 720x450 CSS px at device scale factor 2
const ZOOM200 = [[640, 400, 2], [720, 450, 2]];

const SHOTS_ONLY = process.argv.includes('--shots-only');
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',`--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); let errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || { error: m.error }); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable'); await send('Runtime.enable');

async function viewport(w, h, dsf = 1) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dsf, mobile: w < 768 }); await send('Emulation.setTouchEmulationEnabled', { enabled: w < 1024 }); }
async function go(path) {
  await send('Page.navigate', { url: BASE + path });
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    const ready = await ev(`return document.readyState === 'complete' && !!document.querySelector('#page-title, .viewer-page, .login') && !document.querySelector('[aria-busy="true"]');`);
    if (ready) break;
  }
  await sleep(250);
}
async function login(user) {
  await go('/login');
  return ev(`await fetch('/api/v1/auth/logout', {method:'POST', headers:{'X-XSRF-TOKEN': decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'')}}).catch(()=>{});
    await fetch('/api/v1/auth/csrf'); const t = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'');
    const r = await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-XSRF-TOKEN':t}, body: JSON.stringify({username:${JSON.stringify(user)}, password:${JSON.stringify(pass)}})}); return r.status;`);
}
const inspect = () => ev(`
  const W = window.innerWidth; const off = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[data-scroll-x], .sr-only, iframe, .sheet:not(.open), .drawer:not(.open)')) continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.position === 'fixed' && r.left >= W) continue;
    if (r.right > W + 1 || r.left < -1) off.push((el.tagName + '.' + [...el.classList].join('.')).slice(0, 60) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  return { pageOverflow: document.documentElement.scrollWidth > W + 1, scrollWidth: document.documentElement.scrollWidth, width: W,
    offenders: off.slice(0, 4), title: (document.querySelector('#page-title')||{}).textContent || null,
    errorState: !!document.querySelector('.empty.err'), tabbar: !!document.querySelector('.tabbar') && getComputedStyle(document.querySelector('.tabbar')).display !== 'none',
    sidebar: !!document.querySelector('.sidebar') && getComputedStyle(document.querySelector('.sidebar')).display !== 'none' };`);
async function shot(name) { const s = await send('Page.captureScreenshot', { format: 'png' }); const f = join(shotDir, name + '.png'); writeFileSync(f, Buffer.from(s.data, 'base64')); return f; }

// ---- discover ids (as technician)
await viewport(1440, 900);
await login('tech');
const ids = await ev(`const j = async (u) => (await fetch(u)).json();
  const pats = await j('/api/v1/patients?size=1'); const ok = await j('/api/v1/studies?view=all&size=50'); const rec = await j('/api/v1/studies?view=reconciliation&size=1');
  const verified = ok.items.find(s => s.identityState === 'MATCHED' && s.completenessState === 'VERIFIED_COMPLETE');
  return { patient: pats.items[0]?.id, study: verified?.id, recon: rec.items[0]?.id, ct: ok.items.find(s => s.modalities === 'CT' && s.identityState === 'MATCHED')?.id };`);

const ROUTES = {
  tech: ['/dashboard', '/patients', `/patients/${ids.patient}`, '/orders', '/worklist', `/studies/${ids.recon ?? ids.study}`, '/reconciliation', '/settings', '/interop'],
  rad: ['/dashboard', '/worklist', `/studies/${ids.study}`, `/reports/${ids.study}`, '/interop'],
  refdoc: ['/dashboard', '/orders', '/patients', '/interop'],
  admin: ['/dashboard', '/users', '/audit', '/settings', '/reconciliation', '/interop']
};
const results = [];
for (const [user, routes] of Object.entries(SHOTS_ONLY ? {} : ROUTES)) {
  const st = await login(user);
  if (st !== 200) { results.push({ user, loginStatus: st }); continue; }
  for (const [w, h, dsf] of [...PORTRAIT, ...LANDSCAPE, ...ZOOM200]) {
    await viewport(w, h, dsf ?? 1);
    for (const r of routes) {
      errors = [];
      await go(r);
      const i = await inspect();
      results.push({ user, route: r.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{8}(-[0-9a-f]{8}){4}/g, ':id'), viewport: `${w}x${h}${dsf ? ' @200% zoom' : ''}`, ...i, jsErrors: errors.slice(0, 2) });
    }
  }
}

// ---- keyboard: login form tab order + Enter, sheet focus and Escape
const keyboard = {};
if (!SHOTS_ONLY) {
  const key = async (k, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(k === 'Enter' ? { text: '\r' } : {}) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); await sleep(120); };
  const active = () => ev(`const a = document.activeElement; return a ? (a.getAttribute('name') || a.getAttribute('type') || a.tagName) + (a.closest('.sheet') ? '@sheet' : '') : null;`);
  await viewport(1280, 800);
  await go('/dashboard');
  await ev(`await fetch('/api/v1/auth/logout', {method:'POST', headers:{'X-XSRF-TOKEN': decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/)||[])[1]||'')}}).catch(()=>{});`);
  await go('/login');
  const order = [];
  for (let i = 0; i < 3; i++) { await key('Tab', 'Tab', 9); order.push(await active()); }
  keyboard.loginTabOrder = order;
  await ev(`document.querySelector('input[name=username]').focus()`);
  await send('Input.insertText', { text: 'tech' }); await key('Tab', 'Tab', 9); await send('Input.insertText', { text: pass }); await key('Enter', 'Enter', 13);
  for (let i = 0; i < 30 && !(await ev(`return location.pathname === '/dashboard' && !!document.querySelector('#page-title')`)); i++) await sleep(250);
  keyboard.enterSubmitsLogin = await ev(`return location.pathname === '/dashboard'`);
  keyboard.focusVisibleStyle = await ev(`const b = document.querySelector('a.nav-item, .sidebar a'); if (!b) return null; b.focus(); const s = getComputedStyle(b, ':focus-visible'); return getComputedStyle(b).outlineStyle !== 'none' || s.boxShadow !== 'none';`);
  await go(`/patients/${ids.patient}`);
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'FHIR')?.click()`); await sleep(1200);
  keyboard.sheetFocusInside = (await active())?.endsWith('@sheet') ?? false;
  await key('Escape', 'Escape', 27);
  keyboard.escapeClosesSheet = await ev(`return !document.querySelector('.sheet')`);
  keyboard.pass = order[0] === 'username' && order[1] === 'password' && order[2] === 'submit' && keyboard.enterSubmitsLogin && keyboard.sheetFocusInside && keyboard.escapeClosesSheet;
}

// ---- screenshots (named for the report)
const shots = [];
async function capture(user, w, h, path, name, act) {
  await login(user); await viewport(w, h); await go(path);
  if (act) { await ev(act); await sleep(900); }
  shots.push(await shot(name));
}
const openNewOrder = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'New order')?.click();`;
await capture('tech', 1440, 900, '/dashboard', 'desktop-dashboard-technician');
await capture('admin', 1440, 900, '/dashboard', 'desktop-dashboard-admin');
await capture('rad', 1440, 900, '/dashboard', 'desktop-dashboard-radiologist');
await capture('refdoc', 1440, 900, '/dashboard', 'desktop-dashboard-referring');
await capture('tech', 390, 844, '/dashboard', 'mobile-dashboard-technician');
await capture('tech', 1440, 900, '/patients', 'desktop-patients');
await capture('tech', 390, 844, '/patients', 'mobile-patients');
await capture('tech', 1440, 900, `/patients/${ids.patient}`, 'desktop-patient-profile');
await capture('tech', 1440, 900, '/orders', 'desktop-order-create', openNewOrder);
await capture('tech', 390, 844, '/orders', 'mobile-order-create', openNewOrder);
await capture('rad', 1440, 900, '/worklist', 'desktop-worklist-radiologist');
await capture('rad', 390, 844, '/worklist', 'mobile-worklist-radiologist');
await capture('tech', 820, 1180, '/worklist', 'tablet-worklist-technician');
if (ids.recon) { await capture('tech', 1440, 900, `/studies/${ids.recon}`, 'desktop-reconciliation-detail'); await capture('tech', 1440, 900, '/reconciliation', 'desktop-reconciliation-queue');
  await capture('tech', 390, 844, `/studies/${ids.recon}`, 'mobile-reconciliation-detail'); }
await capture('rad', 1440, 900, `/reports/${ids.study}`, 'desktop-report');
await capture('rad', 390, 844, `/reports/${ids.study}`, 'mobile-report');
await capture('admin', 1440, 900, '/users', 'desktop-users');
await capture('admin', 1440, 900, '/audit', 'desktop-audit');
await capture('admin', 1440, 900, '/settings', 'desktop-settings-status');
await capture('refdoc', 390, 844, '/orders', 'mobile-orders-referring');
const openFhir = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'FHIR')?.click();`;
await capture('tech', 1440, 900, `/patients/${ids.patient}`, 'desktop-fhir-patient', openFhir);
await capture('rad', 1440, 900, `/studies/${ids.study}`, 'desktop-fhir-imagingstudy', openFhir);
await capture('rad', 390, 844, `/studies/${ids.study}`, 'mobile-fhir-imagingstudy', openFhir);
await capture('tech', 1440, 900, '/interop', 'desktop-interop', `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'ImagingStudy?_count=5')?.click();`);
await capture('tech', 390, 844, '/interop', 'mobile-interop');
// rendered = a canvas inside the same-origin OHIF iframe has varied pixel content
async function viewerRendered() {
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const r = await ev(`const f = document.querySelector('.viewer-page iframe'); const d = f && f.contentDocument; if (!d) return null;
      for (const c of d.querySelectorAll('canvas')) { if (c.width < 100 || c.height < 100) continue;
        const t = document.createElement('canvas'); t.width = 64; t.height = 64; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64);
        const px = g.getImageData(0, 0, 64, 64).data; const v = new Set(); for (let k = 0; k < px.length; k += 4) v.add(px[k] + ',' + px[k+1] + ',' + px[k+2]);
        if (v.size > 8) return { distinctColours: v.size }; } return null;`);
    if (r) return { ...r, seconds: i + 1 };
  }
  return null;
}
const viewer = {};
await capture('rad', 1440, 900, `/viewer/${ids.ct ?? ids.study}`, 'desktop-viewer-integrated');
viewer.desktop = await viewerRendered(); await sleep(1500); shots.push(await shot('desktop-viewer-integrated-loaded'));
await capture('rad', 390, 844, `/viewer/${ids.ct ?? ids.study}`, 'mobile-viewer-notice');
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Continue')?.click();`);
viewer.mobilePortrait = await viewerRendered(); await sleep(1500); shots.push(await shot('mobile-viewer-loaded'));
await capture('rad', 844, 390, `/viewer/${ids.ct ?? ids.study}`, 'mobile-landscape-viewer');
viewer.mobileLandscape = await viewerRendered(); await sleep(1500); shots.push(await shot('mobile-landscape-viewer-loaded'));

const failures = results.filter((r) => r.loginStatus || r.pageOverflow || r.errorState || r.jsErrors?.length || !r.title);
const viewerOk = !!(viewer.desktop && viewer.mobilePortrait && viewer.mobileLandscape);
if (!viewerOk) failures.push({ viewer });
if (!SHOTS_ONLY && !keyboard.pass) failures.push({ keyboard });
const summary = { checked: results.length, viewports: PORTRAIT.length + LANDSCAPE.length + ZOOM200.length, failures: failures.length, viewer, keyboard, ids, failureDetail: failures.slice(0, 40), screenshots: shots };
writeFileSync(join(outDir, `responsive-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary, null, 1));
ws.close(); chrome.kill(); process.exit(failures.length ? 1 : 0);
