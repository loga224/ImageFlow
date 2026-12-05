// Browser-driven end-to-end workflow through the REAL ImageFlow UI (headless Chrome via DevTools Protocol, no dependencies).
// Forms are filled and buttons clicked in the rendered React app; the modality step uses the real simulator (C-STORE to Orthanc).
// Usage: node ui-e2e.mjs <chrome.exe> <profileDir> <outDir>
// Passwords and the simulator API key are read from the project .env, never from the command line. Fictional data only.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [chromePath, profileDir, outDir] = process.argv.slice(2);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ENV = Object.fromEntries(readFileSync(join(ROOT, '.env'), 'utf8').split(String.fromCharCode(10)).map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#') && l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const PASS = ENV.IMAGEFLOW_DEMO_PASSWORD;
const shotDir = join(outDir, 'screenshots'); mkdirSync(shotDir, { recursive: true });
const PORT = 9344, BASE = 'http://127.0.0.1:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { startedAt: new Date().toISOString(), steps: [] };

const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(250); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const jsErrors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || { error: m.error }); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') jsErrors.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
// helpers available inside the page
const HELPERS = `
  const $t = (sel, txt) => [...document.querySelectorAll(sel)].find(e => e.textContent.trim() === txt || e.textContent.trim().startsWith(txt));
  const field = (label) => { const f = [...document.querySelectorAll('label.field')].find(l => (l.querySelector('.label')?.firstChild?.textContent || '').trim() === label);
    return f && f.querySelector('input,select,textarea'); };
  const setVal = (el, v) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const click = (el) => { if (!el) throw new Error('element not found'); el.click(); return true; };
  const xsrf = () => decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || '');
  const j = async (u) => (await fetch(u)).json();`;
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${HELPERS}\n${expr}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(expr, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await ev(expr); if (v) return v; } catch {} await sleep(250); } throw new Error('timeout waiting for: ' + expr.slice(0, 100)); }
async function go(path) { await send('Page.navigate', { url: BASE + path }); await sleep(600); }
async function shot(name) { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shotDir, `ui-e2e-${name}.png`), Buffer.from(s.data, 'base64')); }
async function step(name, fn) {
  const t0 = Date.now();
  try { const detail = await fn(); report.steps.push({ step: name, ok: true, seconds: (Date.now() - t0) / 1000, detail }); console.log(`OK    ${name} ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 140)}`); return detail; }
  catch (e) { report.steps.push({ step: name, ok: false, error: String(e.message || e) }); console.log(`FAIL  ${name}: ${e.message || e}`); await shot('FAILED').catch(() => {}); finish(false); }
}
function finish(ok) {
  report.result = ok ? 'SUCCESS' : 'FAILED'; report.jsErrors = jsErrors.slice(0, 10);
  writeFileSync(join(outDir, `ui-e2e-${new Date().toISOString().replace(/[:.]/g, '-')}${ok ? '' : '-FAILED'}.json`), JSON.stringify(report, null, 1));
  ws.close(); chrome.kill(); process.exit(ok ? 0 : 1);
}
async function uiLogin(user) {
  await go('/login');
  await ev(`if (document.querySelector('#page-title')) { await fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'X-XSRF-TOKEN': xsrf() } }); location.reload(); }`).catch(() => {});
  await waitFor(`return !!document.querySelector('input[name=username]')`);
  await ev(`setVal(document.querySelector('input[name=username]'), ${JSON.stringify(user)}); setVal(document.querySelector('input[name=password]'), ${JSON.stringify(PASS)});
    click(document.querySelector('form button[type=submit]'));`);
  return waitFor(`return location.pathname === '/dashboard' && (document.querySelector('#page-title')?.textContent || '').startsWith('Hello') && document.querySelector('#page-title').textContent`);
}
async function uiLogout() {
  await ev(`click(document.querySelector('button[title="Sign out"]'))`);
  await waitFor(`return location.pathname === '/login'`);
}

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const tag = Math.random().toString(36).slice(2, 7).toUpperCase();
const pid = `UI${tag}`;

await step('1 technician signs in through the login form', () => uiLogin('tech'));
await step('2 wrong password is rejected with a message', async () => {
  await uiLogout(); await waitFor(`return !!document.querySelector('input[name=username]')`);
  await ev(`setVal(document.querySelector('input[name=username]'), 'tech'); setVal(document.querySelector('input[name=password]'), 'wrong-password-x'); click(document.querySelector('form button[type=submit]'));`);
  return waitFor(`return document.querySelector('.alert.a-bad')?.textContent`);
});
await step('3 technician signs in again', () => uiLogin('tech'));
const patient = await step('4 technician registers a fictional patient via the form', async () => {
  await go('/patients'); await waitFor(`return !!$t('button', 'Register patient')`);
  await ev(`click($t('button', 'Register patient'))`); await waitFor(`return !!field('Identifier')`);
  await ev(`setVal(field('Identifier'), ${JSON.stringify(pid)}); setVal(field('Family name'), 'Menon'); setVal(field('Given name'), 'Asha');
    setVal(field('Birth date'), '1979-06-02'); setVal(field('Sex'), 'F');`);
  await shot('register-patient');
  await ev(`click([...document.querySelectorAll('.sheet-f button')].find(b => b.textContent.trim() === 'Register'))`);
  const title = await waitFor(`return location.pathname.startsWith('/patients/') && document.querySelector('#page-title')?.textContent`);
  return { title, id: await ev(`return location.pathname.split('/')[2]`) };
});
const order = await step('5 technician creates a CT order from the patient profile', async () => {
  await ev(`click($t('button', 'New order'))`); await waitFor(`return field('Requesting doctor')?.options.length > 1`);
  await ev(`const s = field('Requesting doctor'); setVal(s, [...s.options].find(o => o.textContent === 'Dr. Arjun Shah').value); setVal(field('Examination'), 'CT_CHEST');
    setVal(field('Clinical note'), 'Fictional: persistent cough (UI end-to-end test).');`);
  await shot('create-order');
  await ev(`click([...document.querySelectorAll('.sheet-f button')].find(b => b.textContent.trim() === 'Create order'))`);
  const toast = await waitFor(`return [...document.querySelectorAll('.toast')].map(t => t.textContent).find(t => t.includes('created'))`);
  const o = await ev(`return (await j('/api/v1/orders?patientId=${patient.id}')).items[0]`);
  return { toast, orderNumber: o.orderNumber, accession: o.accessionNumber, id: o.id, status: o.status };
});
await step('6 simulator sends the CT study by real C-STORE (job file from the order)', async () => {
  const job = await ev(`return j('/api/v1/orders/${order.id}/simulator-job')`);
  const jobFile = join(ROOT, 'simulator', 'runs', `job-ui-${order.orderNumber}.json`); mkdirSync(join(ROOT, 'simulator', 'runs'), { recursive: true });
  writeFileSync(jobFile, JSON.stringify(job));
  const py = join(ROOT, 'simulator', '.venv', 'Scripts', 'python.exe');
  const env = { ...process.env, IMAGEFLOW_API_URL: BASE, IMAGEFLOW_API_KEY: ENV.IMAGEFLOW_SIMULATOR_API_KEY };
  const prep = spawnSync(py, ['-m', 'imageflow_sim', 'prepare', '--source', join(ROOT, 'sample-data', 'synthetic', 'SYN-CT-01'), '--job', jobFile], { cwd: join(ROOT, 'simulator'), env, encoding: 'utf8' });
  if (prep.status !== 0) throw new Error('prepare failed: ' + prep.stdout.slice(-300) + prep.stderr.slice(-300));
  const run = prep.stdout.split('Prepared run: ')[1].split(/\r?\n/)[0].trim();
  const snd = spawnSync(py, ['-m', 'imageflow_sim', 'send', '--run', run, '--quiet'], { cwd: join(ROOT, 'simulator'), env, encoding: 'utf8' });
  if (snd.status !== 0) throw new Error('send failed: ' + snd.stdout.slice(-300) + snd.stderr.slice(-300));
  return snd.stdout.trim().split(/\r?\n/).slice(-2);
});
const study = await step('7 study appears, linked and verified complete (polled through the API the UI uses)', async () => {
  const t0 = Date.now();
  const s = await waitFor(`const i = (await j('/api/v1/studies?view=all&q=${order.accession}')).items[0];
    return i && i.identityState === 'MATCHED' && i.completenessState === 'VERIFIED_COMPLETE' && i`, 120000);
  return { id: s.id, seconds: (Date.now() - t0) / 1000, counts: `${s.verifiedCount}/${s.expectedCount}` };
});
await step('8 technician sees the study detail: Linked + Verified complete, 64/64/64', async () => {
  await go(`/studies/${study.id}`);
  const r = await waitFor(`const t = document.body.innerText; return t.includes('Linked') && t.includes('Verified complete') &&
    [...document.querySelectorAll('.counter .v')].map(v => v.textContent).join('/')`);
  await shot('study-detail-verified');
  if (r !== '64/64/64') throw new Error('counters ' + r);
  return r;
});
await step('9 radiologist signs in; study is on the worklist', async () => {
  await uiLogout(); await uiLogin('rad');
  await go('/worklist');
  await waitFor(`return document.body.innerText.includes(${JSON.stringify(order.accession)})`);
  await shot('worklist');
  return order.accession;
});
await step('10 radiologist opens the integrated viewer; OHIF renders the CT via the gateway', async () => {
  await go(`/viewer/${study.id}`);
  const r = await waitFor(`const f = document.querySelector('.viewer-page iframe'); const d = f && f.contentDocument; if (!d) return false;
    for (const c of d.querySelectorAll('canvas')) { if (c.width < 100) continue; const t = document.createElement('canvas'); t.width = 64; t.height = 64;
      const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); const p = g.getImageData(0, 0, 64, 64).data; const v = new Set();
      for (let k = 0; k < p.length; k += 4) v.add(p[k] + ',' + p[k+1] + ',' + p[k+2]); if (v.size > 8) return { distinctColours: v.size }; } return false;`, 90000);
  await sleep(1000); await shot('viewer');
  return r;
});
await step('11 radiologist creates, writes and saves a draft report', async () => {
  await go(`/reports/${study.id}`);
  await ev(`click(await (async () => { for (let i = 0; i < 40; i++) { const b = $t('button', 'Create report'); if (b) return b; await new Promise(r => setTimeout(r, 250)); } })())`);
  await waitFor(`return !!field('Findings')`);
  await ev(`setVal(field('Findings'), 'Synthetic phantom: two symmetric low-density regions, no other findings (fictional).'); setVal(field('Impression'), 'Demonstration only. No acute abnormality (fictional).');`);
  await ev(`click($t('button', 'Save draft'))`);
  return waitFor(`return document.body.innerText.match(/Saved [^\\n]+/)?.[0]`);
});
await step('12 radiologist finalizes the report (confirmation dialog); it becomes read-only', async () => {
  await ev(`click($t('button', 'Finalize…'))`); await waitFor(`return !!document.querySelector('.dialog')`);
  await shot('finalize-dialog');
  await ev(`click([...document.querySelectorAll('.dialog .df button')].find(b => b.textContent.trim() === 'Finalize report'))`);
  const r = await waitFor(`return document.body.innerText.includes('Final · read-only') && 'final'`);
  await shot('report-final');
  return r;
});
await step('13 requesting doctor signs in and reads the final report', async () => {
  await uiLogout(); await uiLogin('refdoc');
  await go(`/reports/${study.id}`);
  const r = await waitFor(`const t = document.body.innerText; return t.includes('Final · read-only') && t.includes('Synthetic phantom') && t.includes('Demonstration report')`);
  await shot('referring-report');
  return r;
});
await step('14 order shows REPORTED for the requesting doctor', async () => {
  await go('/orders'); return waitFor(`const row = [...document.querySelectorAll('tr')].find(r => r.textContent.includes(${JSON.stringify(order.orderNumber)})); return row && row.textContent.includes('Reported') && 'Reported'`);
});
await step('15 requesting doctor opens the FHIR DiagnosticReport in the UI and copies the JSON', async () => {
  await go(`/reports/${study.id}`);
  await waitFor(`return !!$t('button', 'FHIR')`);
  await ev(`click($t('button', 'FHIR'))`);
  const t = await waitFor(`const p = document.querySelector('.sheet .json-view'); return p && p.textContent.includes('"resourceType": "DiagnosticReport"') && p.textContent`);
  if (!t.includes('"status": "final"') || !t.includes(`"reference": "ImagingStudy/${study.id}"`)) throw new Error('unexpected FHIR content');
  await shot('fhir-diagnosticreport');
  await ev(`click($t('.sheet button', 'Copy JSON'))`);
  await waitFor(`return !!$t('.sheet button', 'Copied')`);
  return 'DiagnosticReport final, references ImagingStudy';
});
const fhirIds = await step('16 FHIR Patient + ImagingStudy + DiagnosticReport retrieved by the requesting doctor', async () => {
  return ev(`const g = async (p) => { const r = await fetch('/fhir/' + p); return { s: r.status, ct: r.headers.get('content-type'), j: await r.json() }; };
    const pat = await g('Patient/${patient.id}'); const st = await g('ImagingStudy/${study.id}'); const dr = await g('DiagnosticReport?patient=${patient.id}');
    if (pat.s !== 200 || st.s !== 200 || dr.s !== 200) throw new Error('status ' + [pat.s, st.s, dr.s]);
    if (!pat.ct.startsWith('application/fhir+json')) throw new Error(pat.ct);
    if (pat.j.identifier[0].value !== ${JSON.stringify(pid)}) throw new Error('patient identifier');
    if (st.j.numberOfInstances !== 64 || st.j.subject.reference !== 'Patient/${patient.id}') throw new Error('imaging study');
    if (dr.j.total !== 1 || dr.j.entry[0].resource.status !== 'final') throw new Error('report');
    return { patient: pat.j.id, study: st.j.id, instances: st.j.numberOfInstances, report: dr.j.entry[0].resource.id };`);
});
await step('17 a different referring doctor cannot open the study or its FHIR records (not found, no data shown)', async () => {
  await uiLogout(); await uiLogin('refdoc2');
  await go(`/studies/${study.id}`);
  const r = await waitFor(`return document.querySelector('.empty.err h3')?.textContent`);
  if (r !== 'Not found') throw new Error('expected Not found, got ' + r);
  const leaked = await ev(`return document.body.innerText.includes('Menon')`);
  if (leaked) throw new Error('patient name visible to unauthorized doctor');
  await shot('denied');
  const f = await ev(`const s = async (p) => (await fetch('/fhir/' + p)).status; const t = async (p) => (await (await fetch('/fhir/' + p)).json()).total;
    return { patient: await s('Patient/${patient.id}'), study: await s('ImagingStudy/${study.id}'), report: await s('DiagnosticReport/${fhirIds.report}'),
      search: await t('DiagnosticReport?patient=${patient.id}') };`);
  if (f.patient !== 404 || f.study !== 404 || f.report !== 404 || f.search !== 0) throw new Error('FHIR leak ' + JSON.stringify(f));
  return { ui: r, fhir: f };
});

// ---------------------------------------------------------------- reconciliation through the real interface
function sendStudy(orderNumber, missingIssuer) {
  const py = join(ROOT, 'simulator', '.venv', 'Scripts', 'python.exe');
  const args = [join(ROOT, 'scripts', 'send_study.py'), orderNumber, '--no-wait'];
  if (missingIssuer) args.push('--missing-issuer');
  const r = spawnSync(py, args, { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('send_study failed: ' + r.stdout.slice(-300) + r.stderr.slice(-300));
  return JSON.parse(r.stdout).studyInstanceUid;
}
const order2 = await step('18 technician creates a second order; the modality sends it WITHOUT the issuer (mismatch)', async () => {
  await uiLogout(); await uiLogin('tech');
  const o = await ev(`const docs = await j('/api/v1/referring-doctors');
    const r = await fetch('/api/v1/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf() },
      body: JSON.stringify({ patientId: '${patient.id}', examCode: 'CT_CHEST', requestingUserId: docs.find(d => d.display_name === 'Dr. Arjun Shah').id }) });
    if (r.status !== 201) throw new Error('order ' + r.status); return r.json();`);
  const uid = sendStudy(o.orderNumber, true);
  return { orderNumber: o.orderNumber, accession: o.accessionNumber, uid };
});
await step('19 mismatched study appears in the reconciliation queue as "Missing issuer"', async () => {
  const sid = await waitFor(`const i = (await j('/api/v1/studies?view=reconciliation&size=100')).items.find(s => s.studyInstanceUid === ${JSON.stringify(order2.uid)}); return i && i.identityReason === 'MISSING_ISSUER' && i.id`, 120000);
  order2.studyId = sid;
  await go('/reconciliation');
  await waitFor(`return document.body.innerText.includes(${JSON.stringify(order2.accession)})`);
  await shot('reconciliation-queue');
  return sid;
});
await step('20 technician links it in the Resolve panel (candidate by exact ID, valid order, reason) -> Linked manually', async () => {
  await go(`/studies/${order2.studyId}`);
  await waitFor(`return !!$t('button', 'Link study')`);
  await ev(`const lab = [...document.querySelectorAll('label.radio-card')].find(l => l.textContent.includes(${JSON.stringify(order2.orderNumber)}));
    if (!lab) throw new Error('order option missing'); click(lab.querySelector('input'));`);
  await ev(`setVal(document.querySelector('textarea[placeholder^="e.g. Issuer"]'), 'Issuer missing at the simulated modality; identifier and accession verified against the order.');`);
  await shot('reconciliation-resolve');
  await ev(`click($t('button', 'Link study'))`);
  await waitFor(`return [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Study linked'))`);
  const r = await waitFor(`const t = document.body.innerText; return t.includes('Linked manually') && t.includes('Linked') && 'Linked manually'`);
  await shot('reconciliation-linked');
  const s = await ev(`return j('/api/v1/studies/${order2.studyId}')`);
  if (s.identityState !== 'MATCHED' || s.identityMethod !== 'MANUAL') throw new Error(JSON.stringify([s.identityState, s.identityMethod]));
  return r;
});
await step('21 a second mismatched study for the same accession is rejected through the dialog (hidden, audited)', async () => {
  const uid = sendStudy(order2.orderNumber, true);
  const sid = await waitFor(`const i = (await j('/api/v1/studies?view=reconciliation&size=100')).items.find(s => s.studyInstanceUid === ${JSON.stringify(uid)}); return i && i.id`, 120000);
  await go(`/studies/${sid}`);
  await waitFor(`return !!$t('button', 'Reject…')`);
  await ev(`click($t('button', 'Reject…'))`); await waitFor(`return !!document.querySelector('.dialog textarea')`);
  await ev(`setVal(document.querySelector('.dialog textarea'), 'Duplicate transmission without issuer; correct study already linked.');`);
  await ev(`click([...document.querySelectorAll('.dialog .df button')].find(b => b.textContent.trim() === 'Reject study'))`);
  await waitFor(`return [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Study rejected'))`);
  const st = await ev(`return (await j('/api/v1/studies/${sid}')).identityState`);
  const queued = await ev(`return (await j('/api/v1/studies?view=reconciliation&size=100')).items.some(s => s.id === '${sid}')`);
  if (st !== 'REJECTED' || queued) throw new Error(JSON.stringify({ st, queued }));
  return 'REJECTED';
});
await step('22 the manually linked study reaches the radiology worklist (images verified complete)', async () => {
  await uiLogout(); await uiLogin('rad');
  await go('/worklist');
  return waitFor(`const t = document.body.innerText; return t.includes(${JSON.stringify(order2.accession)}) && ${JSON.stringify(order2.accession)}`, 30000);
});
report.patient = pid; report.order = order; report.study = study;
finish(true);
