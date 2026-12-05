// Interaction checks for the ImageFlow prototype via Chrome DevTools Protocol (no dependencies).
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [chromePath, profileDir, protoDir] = process.argv.slice(2);
const PORT = 9334, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl; for (let i = 0; i < 50 && !wsUrl; i++) { try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = (j.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} await sleep(200); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const errors = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(JSON.stringify(m.params.args.map((a) => a.value))); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'EXC: ' + JSON.stringify(r.exceptionDetails.exception?.description) : r.result.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const base = pathToFileURL(join(protoDir, 'index.html')).href;
const open = async (q) => { await send('Page.navigate', { url: base + q }); await sleep(900); };
const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });
const H = `const $=(s)=>document.querySelector(s); const $$=(s)=>[...document.querySelectorAll(s)]; const w=(ms)=>new Promise(r=>setTimeout(r,ms)); const fire=(el,t)=>el.dispatchEvent(new Event(t,{bubbles:true}));`;

// 1. Reconciliation link (missing issuer, s4)
await open('?role=ADMIN#/reconciliation/s4');
let r = await ev(H + `
 const btn=()=>$('[data-action=link]'); const before=btn().disabled;
 const ord=$('input[name=ro]'); ord.checked=true; fire(ord,'change'); await w(50);
 const ta=$('#rr'); ta.value='Issuer missing at modality; ID and accession verified.'; fire(ta,'input'); await w(50);
 const enabled=!btn().disabled; btn().click(); await w(1200);
 return {before, enabled, hash:location.hash, linkedBadge: !!$$('.badge').find(b=>b.textContent.includes('Linked')), manualBanner: document.body.textContent.includes('Linked manually')};`);
check('Reconcile: Link disabled until patient+order+reason', r.before === true && r.enabled === true, r);
check('Reconcile: link navigates to study and shows Linked + manual banner', /study\/s4/.test(r.hash) && r.linkedBadge && r.manualBanner, r);

// 2. Conflict s5: order blocked (already linked)
await open('?role=ADMIN#/reconciliation/s5');
r = await ev(H + `const o=$('input[name=ro]'); return {disabled:o&&o.disabled, text: document.body.textContent.includes('Already linked to another study')};`);
check('Reconcile: order already linked is disabled for conflict study', r.disabled && r.text, r);

// 3. Technician cannot reconcile
await open('?role=TECHNICIAN#/reconciliation/s4');
r = await ev(H + `return {linkBtn: !!$('[data-action=link]'), readOnly: document.body.textContent.includes('Read-only')};`);
check('Reconcile: technician sees read-only, no Link button', !r.linkBtn && r.readOnly, r);

// 4. Report finalize validation then success
await open('?role=RADIOLOGIST#/report/s1');
r = await ev(H + `
 const errHiddenInitially = $('#impression-err').hidden;
 $$('[data-action=finalize]').find(b=>b.offsetParent).click(); await w(200);
 const errShown = !$('#impression-err').hidden; const noDialog = !$('#overlays .dialog');
 const ta=$('#impression'); ta.value='Demonstration impression.'; fire(ta,'input'); await w(50);
 $$('[data-action=finalize]').find(b=>b.offsetParent).click(); await w(300);
 const dialog = !!$('#overlays .dialog.show'); $('[data-action=confirm-finalize]').click(); await w(500);
 return {errHiddenInitially, errShown, noDialog, dialog, final: document.body.textContent.includes('Final · read-only'), editable: !!$('#findings')};`);
check('Report: errors hidden initially; empty impression blocks finalize', r.errHiddenInitially && r.errShown && r.noDialog, r);
check('Report: confirm dialog then read-only final view', r.dialog && r.final && !r.editable, r);

// 5. Register patient: duplicate rejected, valid accepted
await open('?role=ADMIN#/patients');
r = await ev(H + `
 $('[data-action=register]').click(); await w(300);
 const f=$('#reg-form'); const set=(n,v)=>{f.querySelector('[name='+n+']').value=v;};
 set('idv','NH10025'); set('family','Test'); set('given','Dup'); set('dob','1990-01-01');
 $('[data-action=submit-register]').click(); await w(100);
 const dupMsg = $('#idv-err').textContent; const dupShown = !$('#idv-err').hidden;
 set('idv','NH20001'); $('[data-action=submit-register]').click(); await w(1200);
 return {dupShown, dupMsg, hash: location.hash, name: ($('#page-title')||{}).textContent};`);
check('Register: duplicate identifier rejected with message', r.dupShown && /already registered/.test(r.dupMsg), r);
check('Register: valid patient created and profile opened', /patient\//.test(r.hash) && /TEST/.test(r.name || ''), r);

// 6. Role enforcement: referring doctor blocked from another doctor's study & users page; viewer denied for admin
await open('?role=REFERRING_DOCTOR#/study/s5');
r = await ev(H + `return document.body.textContent.includes('Study not found');`);
check('Access: referring doctor gets not-found for unrelated study', r === true, r);
await open('?role=REFERRING_DOCTOR#/users');
r = await ev(H + `return document.body.textContent.includes('don’t have access');`);
check('Access: referring doctor sees no-access on Users', r === true, r);
await open('?role=ADMIN#/viewer/s1');
r = await ev(H + `return {viewer: !!$('.viewer'), msg: document.body.textContent.includes('Images not available')};`);
check('Access: administrator cannot open images', !r.viewer && r.msg, r);
await open('?role=RADIOLOGIST#/worklist');
r = await ev(H + `return $$('#main tbody tr').length;`);
check('Worklist: radiologist sees only available studies (2 ready)', r === 2, r);

// 7. Mobile drawer + keyboard escape
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await open('?role=RADIOLOGIST#/home');
r = await ev(H + `
 const sb=$('#sidebar'); const hiddenBefore=getComputedStyle(sb).visibility;
 $('.tabbar [data-action=toggle-nav]').click(); await w(300); const open=getComputedStyle(sb).visibility;
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await w(300);
 return {hiddenBefore, open, after:getComputedStyle(sb).visibility};`);
check('Mobile: drawer opens from tab bar and closes with Escape', r.hiddenBefore === 'hidden' && r.open === 'visible' && r.after === 'hidden', r);

ws.close(); chrome.kill();
console.log(JSON.stringify({ passed: results.filter((x) => x.ok).length, total: results.length, failed: results.filter((x) => !x.ok), jsErrors: errors }, null, 1));
process.exit(0);
