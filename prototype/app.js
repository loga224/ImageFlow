/* ImageFlow — interactive design prototype (Phase 2).
   PROTOTYPE ONLY: mock data, no network calls, no backend, no PACS, no OHIF, no DICOM.
   Every "save" changes in-memory mock data only. */
(function () {
  'use strict';
  const M = window.MOCK, ic = window.ic;
  const NOW = new Date('2026-12-02T10:15:00Z');
  const TZ = 'Asia/Kolkata';
  const ROLES = {
    ADMIN: { label: 'Administrator', user: 'u1' },
    TECHNICIAN: { label: 'Radiology technician', user: 'u2' },
    RADIOLOGIST: { label: 'Radiologist', user: 'u3' },
    REFERRING_DOCTOR: { label: 'Referring doctor', user: 'u4' }
  };
  const qs = new URLSearchParams(location.search);
  const AUDIT = qs.get('audit') === '1';
  const store = {
    get(k, d) { try { const v = localStorage.getItem('ifproto.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('ifproto.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  const S = {
    role: ROLES[qs.get('role')] ? qs.get('role') : store.get('role', 'RADIOLOGIST'),
    collapsed: store.get('collapsed', false),
    preview: ['normal', 'loading', 'empty', 'error'].includes(qs.get('state')) ? qs.get('state') : 'normal',
    navOpen: false, recon: {}, viewerOk: false, loadToken: 0
  };
  if (!ROLES[S.role]) S.role = 'RADIOLOGIST';
  const app = document.getElementById('app');

  /* ---------------- helpers ---------------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (o) => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: TZ }, o));
  const fDate = (s) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(s));
  const fDT = (s) => fmt({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s));
  const fTime = (s) => fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s));
  const rel = (s) => { const m = Math.round((NOW - new Date(s)) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; return Math.round(h / 24) + ' d ago'; };
  const age = (dob) => { const d = new Date(dob); let a = NOW.getUTCFullYear() - d.getUTCFullYear(); const mm = NOW.getUTCMonth() - d.getUTCMonth(); if (mm < 0 || (mm === 0 && NOW.getUTCDate() < d.getUTCDate())) a--; return a; };
  const P = (id) => M.patients.find((x) => x.id === id);
  const O = (id) => M.orders.find((x) => x.id === id);
  const U = (id) => M.users.find((x) => x.id === id);
  const ST = (id) => M.studies.find((x) => x.id === id);
  const studyForOrder = (oid) => M.studies.find((s) => s.oid === oid && s.identity === 'MATCHED');
  const pName = (p) => p ? p.family + ', ' + p.given : '—';
  const initials = (n) => n.replace(/^Dr\.\s*/, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const me = () => U(ROLES[S.role].user);
  const avail = (s) => s.identity === 'MATCHED' && s.completeness === 'COMPLETE';
  const dicomName = (n) => n ? n.replace('^', ', ') : '';

  const STATUS = {
    RECEIVING: ['Receiving', 'info', 'live'], AWAITING_VERIFICATION: ['Awaiting verification', 'warn'], COMPLETE: ['Complete', 'ok'],
    INCOMPLETE: ['Incomplete', 'bad'], MISSING_IN_PACS: ['Missing in PACS', 'bad'],
    PENDING: ['Matching…', 'neu'], MATCHED: ['Linked', 'ok'], UNMATCHED: ['Unmatched', 'att'], CONFLICT: ['Conflict', 'bad'], REJECTED: ['Rejected', 'neu'],
    AVAILABLE: ['Available', 'ok'], SCHEDULED: ['Scheduled', 'info'], IN_PROGRESS: ['In progress', 'info'], IMAGES_AVAILABLE: ['Images available', 'ok'],
    REPORTED: ['Reported', 'ok'], CANCELLED: ['Cancelled', 'neu'], DRAFT: ['Draft', 'warn'], FINAL: ['Final', 'ok'], NONE: ['Not started', 'neu'],
    UP: ['Operational', 'ok'], DEGRADED: ['Degraded', 'warn'], DOWN: ['Down', 'bad'], DISABLED: ['Disabled', 'neu'], ENABLED: ['Active', 'ok']
  };
  const REASON = {
    MISSING_ISSUER: 'Missing issuer', UNKNOWN_PATIENT: 'Unknown patient', DEMOGRAPHIC_MISMATCH: 'Demographic conflict',
    ACCESSION_PATIENT_MISMATCH: 'Accession of another patient', MODALITY_MISMATCH: 'Modality mismatch', ORDER_ALREADY_LINKED: 'Order already linked',
    STUDY_UID_COLLISION: 'Study UID collision', SOP_UID_COLLISION: 'SOP UID collision', MISSING_ACCESSION: 'Missing accession',
    UNKNOWN_ACCESSION: 'Unknown accession', TRANSMISSION_FAILED: 'Transmission failed', MISSING_INSTANCES: 'Missing instances'
  };
  function badge(key, extraLabel) {
    const s = STATUS[key] || [key, 'neu'];
    const icn = { bad: 'alert', warn: 'clock', att: 'warn' }[s[1]];
    return '<span class="badge b-' + s[1] + ' ' + (s[2] || '') + '">' + (icn ? ic(icn) : '<span class="d"></span>') + esc(extraLabel || s[0]) + '</span>';
  }
  const reasonBadge = (r) => '<span class="badge ' + (r === 'MISSING_ISSUER' || r === 'UNKNOWN_PATIENT' || r === 'MISSING_ACCESSION' || r === 'UNKNOWN_ACCESSION' ? 'b-att' : 'b-bad') + '">' + ic(r === 'MISSING_ISSUER' || r === 'UNKNOWN_PATIENT' ? 'warn' : 'alert') + esc(REASON[r] || r) + '</span>';
  function studyStateBadge(s) {
    if (s.identity !== 'MATCHED') return badge(s.identity);
    if (s.completeness === 'COMPLETE') return badge('AVAILABLE');
    return badge(s.completeness);
  }
  const reportStatus = (s) => (M.reports[s.id] || {}).status || null;

  /* ---------------- access (mirrors docs/security role matrix; server enforces in the product) ---------------- */
  const CAN = {
    home: () => true, patients: () => true, patient: () => true,
    orders: (r) => r !== 'RADIOLOGIST',
    worklist: (r) => r !== 'REFERRING_DOCTOR',
    reconciliation: (r) => r === 'ADMIN' || r === 'TECHNICIAN',
    study: () => true,
    report: (r) => r === 'RADIOLOGIST' || r === 'REFERRING_DOCTOR',
    users: (r) => r === 'ADMIN', audit: (r) => r === 'ADMIN', system: (r) => r === 'ADMIN' || r === 'TECHNICIAN', settings: () => true,
    viewer: (r) => r !== 'ADMIN'
  };
  function canSeeStudy(s) {
    const r = S.role;
    if (r === 'ADMIN' || r === 'TECHNICIAN') return true;
    if (r === 'RADIOLOGIST') return avail(s);
    return s.identity === 'MATCHED' && !!s.oid && O(s.oid).req === me().id;
  }
  function canViewImages(s) {
    const r = S.role;
    if (r === 'ADMIN') return false;
    if (r === 'RADIOLOGIST') return avail(s);
    if (r === 'REFERRING_DOCTOR') return avail(s) && !!s.oid && O(s.oid).req === me().id;
    return s.identity === 'MATCHED' && ['RECEIVING', 'AWAITING_VERIFICATION', 'COMPLETE'].includes(s.completeness);
  }
  const visiblePatients = () => S.role === 'REFERRING_DOCTOR' ? M.patients.filter((p) => M.orders.some((o) => o.pid === p.id && o.req === me().id)) : M.patients;
  const visibleOrders = () => S.role === 'REFERRING_DOCTOR' ? M.orders.filter((o) => o.req === me().id) : M.orders;

  /* ---------------- routing ---------------- */
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, q] = h.split('?');
    const parts = path.split('/').filter(Boolean);
    return { name: parts[0] || 'home', id: parts[1], q: new URLSearchParams(q || '') };
  }
  const TITLES = { home: 'Home', patients: 'Patients', patient: 'Patient', orders: 'Orders', worklist: 'Worklist', study: 'Study', reconciliation: 'Reconciliation',
    report: 'Report', users: 'Users', audit: 'Audit log', system: 'System status', settings: 'Settings', viewer: 'Viewer' };

  /* ---------------- shell ---------------- */
  function banner() {
    return '<div class="proto-banner" role="note"><div class="pb-left"><strong>PROTOTYPE</strong><span>Mock data · not connected to any backend, PACS or viewer</span>' +
      '<span class="noncl">· Fictional data · Non-clinical demonstration</span></div><div class="pb-left">' +
      '<label>Role <select data-change="role" aria-label="Prototype role">' + Object.keys(ROLES).map((k) => '<option value="' + k + '"' + (k === S.role ? ' selected' : '') + '>' + ROLES[k].label + '</option>').join('') + '</select></label>' +
      '<label class="hide-sm">State <select data-change="preview" aria-label="Preview UI state">' + [['normal', 'Mock data'], ['loading', 'Loading'], ['empty', 'Empty'], ['error', 'Error']].map((x) => '<option value="' + x[0] + '"' + (x[0] === S.preview ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div></div>';
  }
  const NAV = [
    { g: 'Workspace' },
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'worklist', label: 'Worklist', icon: 'worklist' },
    { id: 'orders', label: 'Orders', icon: 'orders' },
    { id: 'patients', label: 'Patients', icon: 'patients' },
    { g: 'Imaging integrity' },
    { id: 'reconciliation', label: 'Reconciliation', icon: 'reconcile', count: () => M.studies.filter((s) => s.identity === 'UNMATCHED' || s.identity === 'CONFLICT').length },
    { g: 'Administration' },
    { id: 'users', label: 'Users', icon: 'users' },
    { id: 'audit', label: 'Audit log', icon: 'audit' },
    { id: 'system', label: 'System status', icon: 'system' },
    { id: 'settings', label: 'Settings', icon: 'settings' }
  ];
  const ACTIVE = { patient: 'patients', study: null, report: 'worklist', viewer: 'worklist' };
  function sidebar(r) {
    const act = ACTIVE[r.name] !== undefined ? (ACTIVE[r.name] || (r.q.get('from') || (S.role === 'REFERRING_DOCTOR' ? 'orders' : 'worklist'))) : r.name;
    let html = '', pendingGroup = null;
    NAV.forEach((n) => {
      if (n.g) { pendingGroup = n.g; return; }
      if (!CAN[n.id](S.role)) return;
      if (pendingGroup) { html += '<div class="nav-group">' + pendingGroup + '</div>'; pendingGroup = null; }
      const c = n.count ? n.count() : 0;
      html += '<a href="#/' + n.id + '" title="' + n.label + '"' + (act === n.id ? ' aria-current="page"' : '') + '>' + ic(n.icon, 'i-18') + '<span class="nav-label">' + n.label + '</span>' + (c ? '<span class="count" aria-label="' + c + ' items">' + c + '</span>' : '') + '</a>';
    });
    return '<aside class="sidebar" id="sidebar" aria-label="Primary">' +
      '<div class="brand"><span class="brand-mark">' + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8.5 4.5L12 12 3.5 7.5z"/><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/></svg>' + '</span><span class="brand-name">ImageFlow</span><span class="brand-tag">v0.1 design</span></div>' +
      '<nav class="nav">' + html + '</nav>' +
      '<div class="sidebar-foot"><button class="btn btn-ghost foot-btn collapse-btn" data-action="collapse" aria-label="Collapse or expand navigation" title="Collapse navigation">' + ic(S.collapsed ? 'chevR' : 'chevL', 'i-18') + '<span class="nav-label">Collapse</span></button>' +
      '<a class="btn btn-ghost foot-btn" href="#/login" title="Sign out">' + ic('logout', 'i-18') + '<span class="nav-label">Sign out</span></a></div></aside>';
  }
  const TABS = {
    ADMIN: [['home', 'Home', 'home'], ['patients', 'Patients', 'patients'], ['reconciliation', 'Reconcile', 'reconcile']],
    TECHNICIAN: [['home', 'Home', 'home'], ['orders', 'Orders', 'orders'], ['worklist', 'Studies', 'worklist']],
    RADIOLOGIST: [['home', 'Home', 'home'], ['worklist', 'Worklist', 'worklist'], ['patients', 'Patients', 'patients']],
    REFERRING_DOCTOR: [['home', 'Home', 'home'], ['orders', 'My orders', 'orders'], ['patients', 'Patients', 'patients']]
  };
  function tabbar(r) {
    const recon = M.studies.some((s) => s.identity === 'UNMATCHED' || s.identity === 'CONFLICT');
    return '<nav class="tabbar" aria-label="Quick navigation">' + TABS[S.role].map((t) => '<a href="#/' + t[0] + '"' + (r.name === t[0] ? ' aria-current="page"' : '') + '>' + ic(t[2], 'i-20') + t[1] + (t[0] === 'reconciliation' && recon ? '<span class="dot" aria-hidden="true"></span>' : '') + '</a>').join('') +
      '<button type="button" data-action="toggle-nav" aria-controls="sidebar" aria-expanded="' + S.navOpen + '">' + ic('more', 'i-20') + 'More</button></nav>';
  }
  function topbar(r) {
    const u = me();
    const crumbs = { patient: ['patients', 'Patients'], study: [r.q.get('from') || 'worklist', 'Studies'], report: ['worklist', 'Worklist'] }[r.name];
    return '<header class="topbar"><button class="icon-btn menu-btn" data-action="toggle-nav" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="' + S.navOpen + '">' + ic('menu', 'i-20') + '</button>' +
      '<div class="crumbs">' + (crumbs ? '<a href="#/' + crumbs[0] + '" class="hide-sm">' + crumbs[1] + '</a><span class="hide-sm" aria-hidden="true">' + ic('chevR') + '</span>' : '') + '<span class="cur">' + esc(TITLES[r.name] || '') + '</span></div>' +
      '<div class="spacer"></div>' +
      '<label class="global-search">' + ic('search') + '<span class="sr-only">Search patients</span><input type="search" placeholder="Search patients by name or ID" data-global-search><span class="kbd" aria-hidden="true">/</span></label>' +
      '<a class="user-chip" href="#/settings" aria-label="Account: ' + esc(u.name) + ', ' + ROLES[S.role].label + '"><span class="avatar">' + initials(u.name) + '</span><span class="uc-text"><span style="display:block;font-weight:500;color:var(--n-900);font-size:13px;line-height:16px">' + esc(u.name) + '</span><span class="muted" style="display:block;font-size:12px;line-height:14px">' + ROLES[S.role].label + '</span></span></a></header>';
  }

  /* ---------------- generic UI pieces ---------------- */
  function pageHead(title, sub, actions) {
    return '<div class="page-head"><div><h1 tabindex="-1" id="page-title">' + title + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
  }
  function emptyState(icon, title, text, action) {
    return '<div class="empty">' + '<div class="ei">' + ic(icon, 'i-20') + '</div><h3>' + title + '</h3><p>' + text + '</p>' + (action || '') + '</div>';
  }
  function errorState() {
    return '<div class="empty err"><div class="ei">' + ic('alert', 'i-20') + '</div><h3>Couldn’t load this list</h3><p>The server did not respond. Your data is safe — try again in a moment.</p>' +
      '<button class="btn" data-action="retry">' + ic('refresh') + 'Retry</button><p class="mono muted" style="font-size:12px;margin-top:8px">Correlation ID 4f0c2a91-mock</p></div>';
  }
  function skeletonList(n) { let h = ''; for (let i = 0; i < (n || 6); i++) h += '<div class="skel-row"><div class="skel"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>'; return '<div aria-hidden="true">' + h + '</div><span class="sr-only" role="status">Loading…</span>'; }
  function skeletonPage() {
    return '<div class="page-head"><div style="width:min(320px,70%)"><div class="skel" style="height:26px"></div><div class="skel mt8" style="height:14px;width:60%"></div></div></div>' +
      '<div class="tiles">' + '<div class="tile"><div class="skel" style="height:12px;width:50%"></div><div class="skel" style="height:28px;width:40%"></div></div>'.repeat(4) + '</div>' +
      '<div class="card">' + skeletonList(6) + '</div>';
  }
  /* table on ≥768, cards on <768: same data, same actions */
  function listView(cfg) {
    if (S.preview === 'loading') return '<div class="card">' + skeletonList(6) + '</div>';
    if (S.preview === 'error') return '<div class="card">' + errorState() + '</div>';
    if (S.preview === 'empty' || !cfg.rows.length) return '<div class="card">' + cfg.empty + '</div>';
    const head = cfg.cols.map((c) => '<th scope="col" class="' + (c.cls || '') + '">' + c.h + '</th>').join('');
    const rows = cfg.rows.map((r) => '<tr data-href="' + r.href + '" data-text="' + esc(r.text || '') + '">' + r.cells.map((c, i) => '<td class="' + (cfg.cols[i].cls || '') + '">' + c + '</td>').join('') + '</tr>').join('');
    const cards = cfg.rows.map((r) => '<div data-text="' + esc(r.text || '') + '">' + r.card + '</div>').join('');
    return '<div class="card desk-only"><div class="table-wrap" data-scroll-x><table class="tbl"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="pager"><span>' + cfg.rows.length + ' of ' + cfg.rows.length + ' · mock data</span><span class="row"><button class="btn btn-sm" disabled>Previous</button><button class="btn btn-sm" disabled>Next</button></span></div></div>' +
      '<div class="list-cards mob-only">' + cards + '</div>' +
      '<div class="card search-empty" hidden>' + emptyState('search', 'No matches', 'Try a different name or identifier.') + '</div>';
  }
  function chips(items, active) {
    return '<div class="chips" data-scroll-x role="group" aria-label="Filters">' + items.map((it) => '<a class="chip" href="' + it.href + '" aria-pressed="' + (it.key === active) + '">' + it.label + (it.count != null ? ' <span class="c">' + it.count + '</span>' : '') + '</a>').join('') + '</div>';
  }
  function noAccess(what) {
    return pageHead('No access', '') + '<div class="card">' + emptyState('lock', 'You don’t have access to ' + (what || 'this page'), 'In ImageFlow this is enforced by the server for the role “' + ROLES[S.role].label + '”. The prototype only mirrors the rule — switch role in the banner to explore.') + '</div>';
  }
  const idLine = (p) => '<span class="mono">' + esc(p.idv) + ' · ' + esc(p.issuer) + '</span>';

  /* ---------------- pages ---------------- */
  function pageHome() {
    const r = S.role, st = M.studies, cnt = (f) => st.filter(f).length;
    const recon = cnt((s) => s.identity === 'UNMATCHED' || s.identity === 'CONFLICT');
    const awaiting = cnt((s) => s.completeness === 'AWAITING_VERIFICATION');
    const incomplete = cnt((s) => s.completeness === 'INCOMPLETE');
    const receiving = cnt((s) => s.completeness === 'RECEIVING');
    const sched = M.orders.filter((o) => o.status === 'SCHEDULED').length;
    const ready = cnt((s) => avail(s) && reportStatus(s) !== 'FINAL');
    const drafts = Object.values(M.reports).filter((x) => x.status === 'DRAFT' && x.author === me().id).length;
    const finals = Object.values(M.reports).filter((x) => x.status === 'FINAL').length;
    const mine = visibleOrders();
    const T = (label, val, ctx, href, icon, fam) => '<a class="tile" href="' + href + '"><span class="t-label"><span class="t-ic b-' + fam + '">' + ic(icon) + '</span>' + label + '</span><span class="t-val">' + (S.preview === 'error' ? '—' : val) + '</span><span class="t-ctx">' + ctx + '</span></a>';
    const tiles = {
      ADMIN: [T('Needs reconciliation', recon, 'Unmatched or conflicting studies', '#/reconciliation', 'reconcile', 'att'), T('Awaiting verification', awaiting, 'No manifest proof of completeness', '#/worklist?view=awaiting', 'clock', 'warn'),
        T('Incomplete transmissions', incomplete, 'Last 7 days · resend needed', '#/worklist?view=incomplete', 'alert', 'bad'), T('Registered patients', M.patients.length, 'Fictional records', '#/patients', 'patients', 'neu')],
      TECHNICIAN: [T('Scheduled orders', sched, 'Ready for the simulator', '#/orders?view=tech', 'orders', 'info'), T('Receiving now', receiving, 'Instances still arriving', '#/worklist?view=receiving', 'send', 'info'),
        T('Awaiting verification', awaiting, 'Check images, then confirm', '#/worklist?view=awaiting', 'clock', 'warn'), T('Incomplete transmissions', incomplete, 'Resend the job to recover', '#/worklist?view=incomplete', 'alert', 'bad')],
      RADIOLOGIST: [T('Ready to report', ready, 'Complete and linked studies', '#/worklist', 'worklist', 'info'), T('My drafts', drafts, 'Unfinished reports', '#/worklist?view=drafts', 'edit', 'warn'),
        T('Finalized today', 0, 'Reports you signed today', '#/worklist?view=reported', 'checkCircle', 'ok'), T('Finalized (7 days)', finals, 'All radiologists', '#/worklist?view=reported', 'report', 'neu')],
      REFERRING_DOCTOR: [T('Scheduled', mine.filter((o) => o.status === 'SCHEDULED').length, 'Waiting for imaging', '#/orders?status=SCHEDULED', 'clock', 'info'), T('In progress', mine.filter((o) => o.status === 'IN_PROGRESS' || o.status === 'IMAGES_AVAILABLE').length, 'Imaging done or under way', '#/orders?status=IMAGES_AVAILABLE', 'image', 'info'),
        T('Reported', mine.filter((o) => o.status === 'REPORTED').length, 'Final report available', '#/orders?status=REPORTED', 'checkCircle', 'ok'), T('All my orders', mine.length, 'Including cancelled', '#/orders', 'orders', 'neu')]
    }[r];
    const strip = (r === 'ADMIN' || r === 'TECHNICIAN') ? '<div class="status-strip" aria-label="System status (mock)"><span class="tag">Mock status</span>' +
      '<span class="si">' + ic('server') + 'PACS (Orthanc) ' + badge('UP') + '</span><span class="si">' + ic('refresh') + 'Ingestion lag <strong class="num">0</strong> changes</span>' +
      '<span class="si">' + ic('clock') + 'Last poll 4 s ago</span><span class="si">' + ic('db') + 'Storage 212 MB of 2 GB</span>' + (r === 'ADMIN' ? '<a href="#/system" class="si" style="margin-left:auto">Details ' + ic('chevR') + '</a>' : '') + '</div>' : '';
    let queueTitle, queueRows;
    if (r === 'ADMIN') { queueTitle = 'Reconciliation queue'; queueRows = st.filter((s) => s.identity === 'UNMATCHED' || s.identity === 'CONFLICT').map(studyRowRecon); }
    else if (r === 'TECHNICIAN') { queueTitle = 'Needs attention'; queueRows = st.filter((s) => ['RECEIVING', 'AWAITING_VERIFICATION', 'INCOMPLETE'].includes(s.completeness)).map(studyRowTech); }
    else if (r === 'RADIOLOGIST') { queueTitle = 'Ready to report'; queueRows = st.filter((s) => avail(s) && reportStatus(s) !== 'FINAL').map(studyRowRad); }
    else { queueTitle = 'My recent orders'; queueRows = mine.slice().sort((a, b) => b.created.localeCompare(a.created)).slice(0, 5).map(orderRow); }
    const queue = listView({ cols: queueCols(r), rows: queueRows.slice(0, 5), empty: emptyState('checkCircle', 'Nothing waiting', 'New work appears here automatically.') });
    const acts = M.activity.map((a) => '<li><span class="tdot ' + a.kind + '"></span><div><div class="tt small">' + esc(a.text) + '</div><div class="tm">' + esc(a.who) + ' · <time datetime="' + a.t + '" title="' + fDT(a.t) + '">' + rel(a.t) + '</time></div></div></li>').join('');
    const greet = me().name.replace(/^Dr\.\s*/, '').split(' ')[0];
    return pageHead('Good morning, ' + esc(greet), fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(NOW) + ' · <span class="tag">Sample data</span>') +
      strip + '<section aria-label="Key figures"><div class="tiles">' + tiles.join('') + '</div></section>' +
      '<div class="grid-2-1"><section class="stack"><div class="between"><h2>' + queueTitle + '</h2><a href="' + (r === 'ADMIN' ? '#/reconciliation' : r === 'REFERRING_DOCTOR' ? '#/orders' : '#/worklist') + '" class="small">View all ' + ic('chevR') + '</a></div>' + queue + '</section>' +
      '<section class="card" aria-labelledby="act-h"><div class="card-h"><h2 id="act-h">Recent activity</h2><span class="tag">Mock</span></div><div class="card-b"><ul class="timeline">' + acts + '</ul></div></section></div>';
  }
  function queueCols(r) {
    if (r === 'ADMIN') return reconCols();
    if (r === 'TECHNICIAN') return techCols();
    if (r === 'RADIOLOGIST') return radCols();
    return orderCols();
  }

  /* --- study rows --- */
  const radCols = () => [{ h: 'Patient' }, { h: 'Accession' }, { h: 'Exam' }, { h: 'Study date', cls: 'p2' }, { h: 'Images', cls: 'p3 r' }, { h: 'Report' }, { h: '<span class="sr-only">Actions</span>', cls: 'actions' }];
  function studyRowRad(s) {
    const p = P(s.pid), o = O(s.oid), rs = reportStatus(s);
    const actions = '<a class="btn btn-sm" href="#/viewer/' + s.id + '">' + ic('eye') + 'View</a> <a class="btn btn-sm btn-primary" href="#/report/' + s.id + '">' + ic('report') + (rs === 'FINAL' ? 'Open' : 'Report') + '</a>';
    return { href: '#/study/' + s.id, text: pName(p) + ' ' + p.idv + ' ' + (o ? o.acc : ''),
      cells: ['<div class="pc"><a href="#/study/' + s.id + '">' + esc(pName(p)) + '</a><span class="mono">' + esc(p.idv) + '</span></div>', '<span class="mono">' + esc(o.acc) + '</span>', esc(s.desc) + ' <span class="muted">· ' + s.mod + '</span>', fDate(s.date), '<span class="num">' + s.received + '</span>', badge(rs || 'NONE'), actions],
      card: '<div class="lcard"><div class="row1"><div><div class="ttl">' + esc(pName(p)) + '</div><div class="meta"><span>' + esc(s.desc) + '</span><span class="mono">' + esc(o.acc) + '</span><span class="mono">' + esc(p.idv) + '</span></div></div>' + badge(rs || 'NONE') + '</div><div class="acts">' + actions + '</div></div>' };
  }
  const techCols = () => [{ h: 'Study' }, { h: 'Patient (as received)' }, { h: 'Images', cls: 'p2' }, { h: 'Status' }, { h: 'Last received', cls: 'p3' }, { h: '<span class="sr-only">Actions</span>', cls: 'actions' }];
  function studyRowTech(s) {
    const pct = s.expected ? Math.round(100 * s.received / s.expected) : null;
    const imgs = s.expected ? '<span class="num">' + s.received + ' / ' + s.expected + '</span><div class="bar ' + (s.completeness === 'INCOMPLETE' ? 'bad' : '') + '" style="width:96px;margin-top:4px"><span style="width:' + pct + '%"></span></div>' : '<span class="num">' + s.received + '</span> <span class="muted small">no manifest</span>';
    return { href: '#/study/' + s.id, text: s.dicom.pidv + ' ' + s.dicom.acc + ' ' + s.desc,
      cells: ['<div class="pc"><a href="#/study/' + s.id + '">' + esc(s.desc) + '</a><span class="mono">' + esc(s.dicom.acc || '—') + '</span></div>', '<div class="pc"><span>' + esc(dicomName(s.dicom.name)) + '</span><span class="mono">' + esc(s.dicom.pidv) + '</span></div>', imgs, studyStateBadge(s), '<time title="' + fDT(s.lastRx) + '">' + rel(s.lastRx) + '</time>', '<a class="btn btn-sm" href="#/study/' + s.id + '">Details</a>'],
      card: '<a class="lcard" href="#/study/' + s.id + '"><div class="row1"><div><div class="ttl">' + esc(s.desc) + ' <span class="mono muted">' + esc(s.dicom.acc) + '</span></div><div class="meta"><span>' + esc(dicomName(s.dicom.name)) + '</span><span class="num">' + s.received + (s.expected ? ' / ' + s.expected : '') + ' images</span><span>' + rel(s.lastRx) + '</span></div></div>' + studyStateBadge(s) + '</div></a>' };
  }
  const reconCols = () => [{ h: 'Detected', cls: 'p3' }, { h: 'Reason' }, { h: 'Patient ID · issuer (as received)' }, { h: 'Accession' }, { h: 'Name (as received)', cls: 'p2' }, { h: 'Modality', cls: 'p3' }, { h: '<span class="sr-only">Actions</span>', cls: 'actions' }];
  function studyRowRecon(s) {
    const iss = s.dicom.issuer ? esc(s.dicom.issuer) : '<em style="color:var(--bad-fg)">missing</em>';
    return { href: '#/reconciliation/' + s.id, text: s.dicom.pidv + ' ' + s.dicom.acc + ' ' + s.dicom.name,
      cells: ['<time title="' + fDT(s.lastRx) + '">' + rel(s.lastRx) + '</time>', reasonBadge(s.identityReason), '<span class="mono">' + esc(s.dicom.pidv) + ' · ' + iss + '</span>', '<span class="mono">' + esc(s.dicom.acc || '—') + '</span>', esc(dicomName(s.dicom.name)), s.mod, '<a class="btn btn-sm" href="#/reconciliation/' + s.id + '">Review</a>'],
      card: '<a class="lcard" href="#/reconciliation/' + s.id + '"><div class="row1"><div><div class="ttl">' + esc(dicomName(s.dicom.name)) + '</div><div class="meta"><span class="mono">' + esc(s.dicom.pidv) + ' · ' + iss + '</span><span class="mono">' + esc(s.dicom.acc) + '</span><span>' + s.mod + ' · ' + rel(s.lastRx) + '</span></div></div>' + reasonBadge(s.identityReason) + '</div></a>' };
  }
  const orderCols = () => [{ h: 'Order' }, { h: 'Patient' }, { h: 'Exam' }, { h: 'Requested by', cls: 'p2' }, { h: 'Status' }, { h: 'Created', cls: 'p3' }, { h: '<span class="sr-only">Actions</span>', cls: 'actions' }];
  function orderRow(o) {
    const p = P(o.pid), s = studyForOrder(o.id);
    const act = s ? '<a class="btn btn-sm" href="#/study/' + s.id + '?from=orders">Study</a>' : (S.role === 'TECHNICIAN' || S.role === 'ADMIN') && o.status === 'SCHEDULED' ? '<button class="btn btn-sm" data-action="job" data-id="' + o.id + '">' + ic('download') + 'Job file</button>' : '';
    return { href: s ? '#/study/' + s.id + '?from=orders' : '#/patient/' + p.id, text: o.no + ' ' + o.acc + ' ' + pName(p) + ' ' + p.idv,
      cells: ['<div class="pc"><span style="font-weight:500;color:var(--n-900)">' + o.no + '</span><span class="mono">' + o.acc + '</span></div>', '<div class="pc"><a href="#/patient/' + p.id + '">' + esc(pName(p)) + '</a><span class="mono">' + esc(p.idv) + '</span></div>', esc(o.exam), esc(U(o.req).name), badge(o.status), '<time title="' + fDT(o.created) + '">' + fDT(o.created) + '</time>', act],
      card: '<div class="lcard"><div class="row1"><div><div class="ttl">' + esc(pName(p)) + '</div><div class="meta"><span>' + esc(o.exam) + '</span><span class="mono">' + o.no + '</span><span class="mono">' + o.acc + '</span></div></div>' + badge(o.status) + '</div>' + (act ? '<div class="acts">' + act + '</div>' : '') + '</div>' };
  }

  function pagePatients(r) {
    const canReg = S.role === 'ADMIN' || S.role === 'TECHNICIAN';
    const ps = visiblePatients();
    const rows = ps.map((p) => {
      const os = M.orders.filter((o) => o.pid === p.id);
      const last = M.studies.filter((s) => s.pid === p.id && s.identity === 'MATCHED').sort((a, b) => b.lastRx.localeCompare(a.lastRx))[0];
      const lastHtml = last ? studyStateBadge(last) + ' <span class="muted small">' + esc(last.desc) + '</span>' : '<span class="muted">No studies</span>';
      return { href: '#/patient/' + p.id, text: pName(p) + ' ' + p.idv,
        cells: ['<div class="pc"><a href="#/patient/' + p.id + '">' + esc(pName(p)) + '</a><span class="mono">' + esc(p.idv) + '</span></div>', '<span class="mono">' + esc(p.issuer) + '</span>', fDate(p.dob) + ' <span class="muted">· ' + age(p.dob) + ' y</span>', p.sex, '<span class="num">' + os.length + '</span>', lastHtml],
        card: '<a class="lcard" href="#/patient/' + p.id + '"><div class="row1"><div><div class="ttl">' + esc(pName(p)) + '</div><div class="meta">' + idLine(p) + '<span>' + age(p.dob) + ' y · ' + p.sex + '</span><span>' + os.length + ' order' + (os.length === 1 ? '' : 's') + '</span></div></div>' + ic('chevR') + '</div></a>' };
    });
    return pageHead('Patients', S.role === 'REFERRING_DOCTOR' ? 'Patients with orders you requested' : 'Fictional patient registry', canReg ? '<button class="btn btn-primary" data-action="register">' + ic('plus') + 'Register patient</button>' : '') +
      '<div class="toolbar"><label class="search">' + ic('search') + '<span class="sr-only">Search patients</span><input type="search" data-search placeholder="Name or identifier" value="' + esc(r.q.get('q') || '') + '"></label><span class="muted small" aria-live="polite" data-count>' + rows.length + ' patients</span></div>' +
      listView({ cols: [{ h: 'Patient' }, { h: 'Issuer', cls: 'p3' }, { h: 'Birth date', cls: 'p2' }, { h: 'Sex', cls: 'p3' }, { h: 'Orders', cls: 'p3 r' }, { h: 'Latest study', cls: 'p2' }], rows,
        empty: emptyState('patients', 'No patients registered', 'Register a fictional patient to start the workflow.', canReg ? '<button class="btn btn-primary" data-action="register">' + ic('plus') + 'Register patient</button>' : '') });
  }

  function pagePatient(r) {
    const p = P(r.id);
    if (!p || !visiblePatients().includes(p)) return pageHead('Patient not found') + '<div class="card">' + emptyState('patients', 'Patient not found', 'It may not exist, or you may not have access to it.', '<a class="btn" href="#/patients">Back to patients</a>') + '</div>';
    const os = M.orders.filter((o) => o.pid === p.id && (S.role !== 'REFERRING_DOCTOR' || o.req === me().id));
    const ss = M.studies.filter((s) => s.pid === p.id && s.identity === 'MATCHED' && canSeeStudy(s));
    const tab = r.q.get('tab') || 'overview';
    const tabs = [['overview', 'Overview'], ['orders', 'Orders (' + os.length + ')'], ['studies', 'Studies (' + ss.length + ')'], ['history', 'History']];
    const actions = (S.role === 'REFERRING_DOCTOR' || S.role === 'ADMIN' ? '<button class="btn btn-primary" data-action="new-order" data-pid="' + p.id + '">' + ic('plus') + 'New order</button>' : '') + (S.role === 'ADMIN' ? '<button class="btn" data-action="edit-patient">' + ic('edit') + 'Edit</button>' : '');
    const header = '<div class="card"><div class="card-b"><div class="between"><div class="row" style="gap:14px;flex-wrap:nowrap;min-width:0"><span class="avatar" style="width:48px;height:48px;font-size:16px">' + p.given[0] + p.family[0] + '</span><div style="min-width:0"><div class="row"><h1 tabindex="-1" id="page-title">' + esc(pName(p)) + '</h1><span class="tag">Fictional</span></div><div class="row muted small mt4">' + idLine(p) + '<span>' + fDate(p.dob) + ' · ' + age(p.dob) + ' y</span><span>Sex ' + p.sex + '</span></div></div></div><div class="row">' + actions + '</div></div></div>' +
      '<div class="tabs" role="tablist" style="padding:0 12px" data-scroll-x>' + tabs.map((t) => '<a role="tab" href="#/patient/' + p.id + '?tab=' + t[0] + '" aria-selected="' + (t[0] === tab) + '" style="font-weight:500;color:' + (t[0] === tab ? 'var(--n-900)' : 'var(--n-500)') + ';border-bottom:2px solid ' + (t[0] === tab ? 'var(--accent-600)' : 'transparent') + ';padding:10px 12px;white-space:nowrap;text-decoration:none">' + t[1] + '</a>').join('') + '</div></div>';
    const studyList = ss.length ? ss.map((s) => { const o = O(s.oid); return '<div class="lcard"><div class="row1"><div><div class="ttl">' + esc(s.desc) + '</div><div class="meta"><span class="mono">' + esc(o.acc) + '</span><span>' + fDate(s.date) + '</span><span class="num">' + s.received + ' images</span></div></div><div class="row">' + studyStateBadge(s) + (reportStatus(s) ? badge(reportStatus(s)) : '') + '</div></div><div class="acts">' + (canViewImages(s) ? '<a class="btn btn-sm" href="#/viewer/' + s.id + '">' + ic('eye') + 'View images</a>' : '') + '<a class="btn btn-sm" href="#/study/' + s.id + '?from=patients">Details</a>' + (reportStatus(s) && CAN.report(S.role) ? '<a class="btn btn-sm" href="#/report/' + s.id + '">' + ic('report') + 'Report</a>' : '') + '</div></div>'; }).join('') : emptyState('image', 'No studies yet', 'Studies appear here once they are received and linked to this patient.');
    let body;
    if (tab === 'orders') body = listView({ cols: orderCols(), rows: os.map(orderRow), empty: emptyState('orders', 'No orders', 'Create an imaging order for this patient.') });
    else if (tab === 'studies') body = '<div class="list-cards">' + studyList + '</div>';
    else if (tab === 'history') body = '<div class="card"><div class="card-b"><ul class="timeline"><li><span class="tdot acc"></span><div><div class="tt small">Patient registered</div><div class="tm">Asha Menon · 1 Dec 2026, 15:02 · mock</div></div></li>' + os.map((o) => '<li><span class="tdot"></span><div><div class="tt small">Order ' + o.no + ' created · ' + esc(o.exam) + '</div><div class="tm">' + esc(U(o.req).name) + ' · ' + fDT(o.created) + '</div></div></li>').join('') + '</ul></div></div>';
    else body = '<div class="grid-2-1"><div class="stack"><h2>Imaging history</h2><div class="list-cards">' + studyList + '</div></div><div class="card"><div class="card-h"><h2>Open orders</h2></div><div class="card-b">' + (os.filter((o) => !['REPORTED', 'CANCELLED'].includes(o.status)).map((o) => '<div class="between" style="padding:6px 0"><div><div style="font-weight:500;color:var(--n-900)">' + esc(o.exam) + '</div><div class="mono muted" style="font-size:12px">' + o.no + ' · ' + o.acc + '</div></div>' + badge(o.status) + '</div>').join('<div class="hr"></div>') || '<p class="muted">No open orders.</p>') + '</div></div></div>';
    return header + body;
  }

  function pageOrders(r) {
    const tech = S.role === 'TECHNICIAN' && r.q.get('view') !== 'all';
    let os = visibleOrders();
    const status = r.q.get('status') || (tech ? 'SCHEDULED' : 'ALL');
    const mod = r.q.get('mod') || 'ALL';
    const base = tech ? '#/orders?view=tech' : '#/orders?view=all';
    const counts = (k) => os.filter((o) => k === 'ALL' || o.status === k).length;
    const statusChips = ['ALL', 'SCHEDULED', 'IN_PROGRESS', 'IMAGES_AVAILABLE', 'REPORTED', 'CANCELLED'].map((k) => ({ key: k, label: k === 'ALL' ? 'All' : STATUS[k][0], count: counts(k), href: base + '&status=' + k + '&mod=' + mod }));
    if (status !== 'ALL') os = os.filter((o) => o.status === status);
    if (mod !== 'ALL') os = os.filter((o) => o.mod === mod);
    const modChips = ['ALL', 'CT', 'MR', 'DX'].map((k) => ({ key: k, label: k === 'ALL' ? 'All modalities' : k, href: base + '&status=' + status + '&mod=' + k }));
    const canCreate = S.role === 'REFERRING_DOCTOR' || S.role === 'ADMIN';
    const viewSwitch = S.role === 'TECHNICIAN' ? '<div class="chips" data-scroll-x role="group" aria-label="View"><a class="chip" href="#/orders?view=tech" aria-pressed="' + tech + '">Technician worklist</a><a class="chip" href="#/orders?view=all" aria-pressed="' + !tech + '">All orders</a></div>' : '';
    const cli = tech ? '<div class="alert a-neu">' + ic('terminal') + '<div class="grow"><div class="at">Send a study with the simulator</div><div class="small mt4">Download the job file for an order, then run: <span class="mono wrap-any">imageflow-sim send --profile CT --dataset SYN-CT-01 --job ORD-5005.json</span></div><div class="small muted mt4">Results appear here only after Orthanc actually receives the images — the prototype does not simulate this.</div></div></div>' : '';
    return pageHead(S.role === 'REFERRING_DOCTOR' ? 'My orders' : 'Orders', tech ? 'Scheduled and in-progress orders by modality' : 'Imaging orders and their workflow status', canCreate ? '<button class="btn btn-primary" data-action="new-order">' + ic('plus') + 'New order</button>' : '') +
      viewSwitch + cli + '<div class="stack" style="gap:8px">' + chips(statusChips, status) + chips(modChips, mod) + '</div>' +
      listView({ cols: orderCols(), rows: os.map(orderRow), empty: emptyState('orders', 'No ' + (status === 'ALL' ? '' : STATUS[status][0].toLowerCase() + ' ') + 'orders' + (mod !== 'ALL' ? ' for ' + mod : ''), 'Change the filters or create a new order.', canCreate ? '<button class="btn btn-primary" data-action="new-order">' + ic('plus') + 'New order</button>' : '') });
  }

  function pageWorklist(r) {
    const role = S.role;
    const view = r.q.get('view') || (role === 'RADIOLOGIST' ? 'ready' : 'attention');
    let ss = M.studies.filter(canSeeStudy), cols, rowFn, views;
    if (role === 'RADIOLOGIST') {
      views = [{ key: 'ready', label: 'Ready to report', f: (s) => avail(s) && reportStatus(s) !== 'FINAL' }, { key: 'drafts', label: 'My drafts', f: (s) => reportStatus(s) === 'DRAFT' }, { key: 'reported', label: 'Reported', f: (s) => reportStatus(s) === 'FINAL' }, { key: 'all', label: 'All available', f: avail }];
      cols = radCols(); rowFn = studyRowRad;
    } else {
      views = [{ key: 'attention', label: 'Needs attention', f: (s) => ['RECEIVING', 'AWAITING_VERIFICATION', 'INCOMPLETE'].includes(s.completeness) || s.identity !== 'MATCHED' }, { key: 'receiving', label: 'Receiving', f: (s) => s.completeness === 'RECEIVING' }, { key: 'awaiting', label: 'Awaiting verification', f: (s) => s.completeness === 'AWAITING_VERIFICATION' }, { key: 'incomplete', label: 'Incomplete', f: (s) => s.completeness === 'INCOMPLETE' }, { key: 'all', label: 'All studies', f: () => true }];
      cols = techCols(); rowFn = studyRowTech;
    }
    const v = views.find((x) => x.key === view) || views[0];
    const items = views.map((x) => ({ key: x.key, label: x.label, count: ss.filter(x.f).length, href: '#/worklist?view=' + x.key }));
    ss = ss.filter(v.f);
    const sub = role === 'RADIOLOGIST' ? 'Complete, linked studies only — unmatched or incomplete studies never appear here' : role === 'ADMIN' ? 'All received studies (metadata only — administrators do not view images)' : 'Received studies, completeness and identity status';
    return pageHead(role === 'RADIOLOGIST' ? 'Radiology worklist' : 'Studies', sub, role === 'RADIOLOGIST' ? '<span class="muted small desk-only">Shortcuts: <span class="kbd">j</span> <span class="kbd">k</span> move · <span class="kbd">Enter</span> open</span>' : '') +
      chips(items, v.key) + listView({ cols, rows: ss.map(rowFn), empty: role === 'RADIOLOGIST' ? emptyState('checkCircle', 'Worklist is clear', 'New studies appear when they are complete and linked to an order.') : emptyState('checkCircle', 'Nothing here', 'No studies match this view.') });
  }

  /* --- study details (+ reconciliation mode) --- */
  function compareRows(s, p) {
    const d = s.dicom;
    const norm = (x) => (x || '').trim().toUpperCase();
    const regName = p ? p.family + '^' + p.given.toUpperCase() : '';
    const rows = [
      ['Patient ID', d.pidv, p && p.idv], ['Issuer', d.issuer, p && p.issuer], ['Accession', d.acc, s.oid ? O(s.oid).acc : (s.candidates && s.candidates.orders[0] ? O(s.candidates.orders[0]).acc : '')],
      ['Name', dicomName(d.name), p && pName(p), norm(d.name) === norm(regName)], ['Birth date', d.dob ? d.dob.slice(0, 4) + '-' + d.dob.slice(4, 6) + '-' + d.dob.slice(6) : '', p && p.dob], ['Sex', d.sex, p && p.sex]
    ];
    return rows.map((x) => {
      const dv = x[1], rv = x[2];
      const same = x[3] !== undefined ? x[3] : (dv && rv && String(dv) === String(rv));
      const res = !p ? '<span class="muted">—</span>' : !dv ? '<span class="badge b-att">' + ic('warn') + 'Missing</span>' : same ? '<span class="badge b-ok">' + ic('check') + 'Match</span>' : '<span class="badge b-bad">' + ic('x') + 'Differs</span>';
      return '<tr class="' + (p && (!dv || !same) ? 'mismatch' : '') + '"><td class="muted">' + x[0] + '</td><td class="' + (x[0] === 'Name' ? '' : 'mono') + '">' + (dv ? esc(dv) : '<em class="muted">(absent)</em>') + '</td><td class="' + (x[0] === 'Name' ? '' : 'mono') + '">' + (rv ? esc(rv) : '<span class="muted">—</span>') + '</td><td class="res">' + res + '</td></tr>';
    }).join('');
  }
  function completenessCard(s) {
    const pct = s.expected ? Math.round(100 * s.received / s.expected) : 0;
    const explain = {
      COMPLETE: 'All expected instances are present in the PACS. Completeness is based on what Orthanc actually holds, not on the simulator’s own report.',
      RECEIVING: 'Received ' + s.received + ' of ' + s.expected + ' expected. If instances stop arriving, ImageFlow waits 10 minutes before marking the study incomplete.',
      AWAITING_VERIFICATION: 'No transmission manifest was found. Orthanc reported the study as stable, but inactivity is not proof of completeness — a technician must check the images and confirm.',
      INCOMPLETE: 'The simulator reported a failed transmission and ' + ((s.expected || 0) - s.received) + ' expected instances never arrived. Resend the job to recover; the study completes automatically when they arrive.'
    }[s.completeness] || '';
    const cnt = (k, v, sub, icn) => '<div class="counter"><div class="k">' + ic(icn) + k + '</div><div class="v">' + (v == null ? '—' : v) + '</div><div class="s">' + sub + '</div></div>';
    return '<section class="card" data-sec="summary"><div class="card-h"><h2>Completeness</h2>' + badge(s.completeness) + '</div><div class="card-b stack" style="gap:12px">' +
      '<div class="counters">' + cnt('Expected', s.expected, s.noManifest ? 'No manifest' : 'From manifest', 'orders') + cnt('Transmitted', s.transmitted, s.transmitted == null ? (s.noManifest ? 'Not reported' : 'Result pending') : 'Simulator claim', 'send') + cnt('Received', s.received, 'Verified in PACS', 'db') + '</div>' +
      (s.expected ? '<div><div class="between small muted"><span>Received</span><span class="num">' + pct + '%</span></div><div class="bar ' + (s.completeness === 'INCOMPLETE' ? 'bad' : s.completeness === 'AWAITING_VERIFICATION' ? 'warn' : '') + ' mt4" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100" aria-label="Instances received"><span style="width:' + pct + '%"></span></div></div>' : '') +
      '<div class="explain">' + ic('info') + '<span>' + explain + '</span></div>' +
      (s.completeness === 'AWAITING_VERIFICATION' && S.role === 'TECHNICIAN' ? '<div class="alert a-neu small">' + ic('info') + '<div class="grow">Manual confirmation is available through the API in Release A-minimal; the button below is shown for design review only.</div></div><div><button class="btn" data-action="confirm-complete">' + ic('checkCircle') + 'Confirm complete…</button></div>' : '') +
      '</div></section>';
  }
  function pageStudy(r, reconMode) {
    const s = ST(r.id);
    if (!s || !canSeeStudy(s) || (reconMode && !CAN.reconciliation(S.role))) return pageHead('Study not found') + '<div class="card">' + emptyState('image', 'Study not found', 'It may not exist, or you may not have access to it. ImageFlow returns the same response in both cases.', '<a class="btn" href="#/home">Go home</a>') + '</div>';
    const p = P(s.pid) || (s.candidates && P(s.candidates.patient));
    const linked = s.identity === 'MATCHED';
    const o = s.oid ? O(s.oid) : null;
    const tab = r.q.get('tab') || 'summary';
    const banners = [];
    if (s.identity === 'UNMATCHED') banners.push('<div class="alert a-att">' + ic('warn') + '<div class="grow"><div class="at">Not linked to a patient · ' + esc(REASON[s.identityReason]) + '</div><div class="small mt4">This study is hidden from worklists and the viewer until an administrator links it. Identity is never matched by name.</div></div></div>');
    if (s.identity === 'CONFLICT') banners.push('<div class="alert a-bad">' + ic('alert') + '<div class="grow"><div class="at">Identity conflict · ' + esc(REASON[s.identityReason]) + '</div><div class="small mt4">Received values disagree with the registered record. The study stays unavailable until resolved.</div></div></div>');
    if ((s.flags || []).includes('RECONCILED_HEADER_MISMATCH')) banners.push('<div class="alert a-info">' + ic('info') + '<div class="grow"><div class="at">Linked manually</div><div class="small mt4">The DICOM headers still contain the values received from the modality; the link exists in ImageFlow only.</div></div></div>');
    const actions = (canViewImages(s) ? '<a class="btn" href="#/viewer/' + s.id + '">' + ic('eye') + 'View images</a>' : '') + (S.role === 'RADIOLOGIST' && avail(s) ? '<a class="btn btn-primary" href="#/report/' + s.id + '">' + ic('report') + (reportStatus(s) ? 'Open report' : 'Create report') + '</a>' : '') + (S.role === 'REFERRING_DOCTOR' && reportStatus(s) === 'FINAL' ? '<a class="btn btn-primary" href="#/report/' + s.id + '">' + ic('report') + 'Final report</a>' : '');
    const head = '<div class="page-head"><div style="min-width:0"><div class="row"><h1 tabindex="-1" id="page-title">' + esc(s.desc) + '</h1>' + badge(s.identity) + badge(s.completeness) + (linked && reportStatus(s) ? badge(reportStatus(s)) : '') + '</div>' +
      '<p class="sub row" style="gap:4px 12px"><span class="mono">' + esc(s.dicom.acc || 'no accession') + '</span>' + (linked ? '<a href="#/patient/' + p.id + '">' + esc(pName(p)) + '</a> ' + idLine(p) : '<span>Not linked to a patient</span>') + '<span>' + fDate(s.date) + '</span></p></div><div class="actions">' + actions + '</div></div>';
    const tabsM = '<div class="tabs mob-only" role="tablist" data-scroll-x>' + [['summary', 'Summary'], ['identity', 'Identity'], ['series', 'Series'], ['timeline', 'Timeline']].map((t) => '<button role="tab" data-action="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '">' + t[1] + '</button>').join('') + '</div>';
    const identity = '<section class="card" data-sec="identity"><div class="card-h"><h2>Identity</h2>' + (linked ? '<span class="small muted">' + ((s.flags || []).includes('RECONCILED_HEADER_MISMATCH') ? 'Linked manually' : 'Linked automatically · exact match') + '</span>' : reasonBadge(s.identityReason)) + '</div><div class="card-b flush"><div class="table-wrap" data-scroll-x><table class="compare"><thead><tr><th scope="col">Field</th><th scope="col">DICOM (as received)</th><th scope="col">' + (linked ? 'Registered' : p ? 'Candidate (exact ID)' : 'Registered') + '</th><th scope="col" class="res"><span class="sr-only">Result</span></th></tr></thead><tbody>' + compareRows(s, p) + '</tbody></table></div>' +
      (!p ? '<div class="card-b"><p class="muted small">No registered patient has identifier ' + esc(s.dicom.pidv) + ' at issuer ' + esc(s.dicom.issuer || '(missing)') + '. Candidates are found by exact identifier only.</p></div>' : '') + '</div></section>';
    const series = '<section class="card" data-sec="series"><div class="card-h"><h2>Series</h2><span class="muted small">' + s.series.length + '</span></div><div class="card-b flush"><div class="table-wrap" data-scroll-x><table class="tbl"><thead><tr><th>#</th><th>Modality</th><th>Description</th><th class="r">Received</th></tr></thead><tbody>' + s.series.map((x) => '<tr style="cursor:default"><td class="num">' + x.n + '</td><td>' + x.mod + '</td><td>' + esc(x.desc) + '</td><td class="r num">' + x.rec + (x.exp ? ' / ' + x.exp : '') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<div class="card-b"><dl class="kv small"><dt>Study Instance UID</dt><dd class="mono wrap-any">' + s.uid + '</dd><dt>Source</dt><dd>Synthetic dataset (mock reference)</dd></dl></div></div></section>';
    const tl = [['acc', 'Study detected', 'System', '−12 min'], [s.identity === 'MATCHED' ? 'ok' : 'bad', s.identity === 'MATCHED' ? 'Linked to ' + (o ? o.no : 'order') : 'Sent to reconciliation · ' + (REASON[s.identityReason] || ''), 'System · rule engine', '−11 min'], [s.completeness === 'COMPLETE' ? 'ok' : s.completeness === 'INCOMPLETE' ? 'bad' : 'warn', 'Completeness: ' + STATUS[s.completeness][0], 'System', '−9 min']];
    if (reportStatus(s)) tl.push(['acc', 'Report ' + STATUS[reportStatus(s)][0].toLowerCase(), 'Dr. Meera Iyer', '−2 min']);
    const timeline = '<section class="card" data-sec="timeline"><div class="card-h"><h2>Timeline</h2><span class="tag">Mock</span></div><div class="card-b"><ul class="timeline">' + tl.map((t) => '<li><span class="tdot ' + t[0] + '"></span><div><div class="tt small">' + esc(t[1]) + '</div><div class="tm">' + esc(t[2]) + ' · ' + t[3] + '</div></div></li>').join('') + '</ul></div></section>';
    const trans = '<section class="card" data-sec="summary"><div class="card-h"><h2>Transmission</h2><span class="tag">Simulator</span></div><div class="card-b">' + (s.noManifest ? '<p class="muted small">No manifest was received for this study (sent with <span class="mono">--no-manifest</span> or by another sender).</p>' : '<dl class="kv small"><dt>Job</dt><dd class="mono">0193f5c2-…-' + s.id + '</dd><dt>Route</dt><dd class="mono">IFSIM_' + s.mod + ' → IMAGEFLOW_PACS</dd><dt>Association</dt><dd>' + (s.completeness === 'INCOMPLETE' ? 'Aborted after ' + s.transmitted + ' instances' : s.transmitted == null ? 'In progress' : 'Released') + '</dd></dl>') + '</div></section>';
    // Reconciliation mode: the identity comparison is the main task, so it moves to the main column.
    const main = reconMode ? identity + completenessCard(s) + series + timeline : completenessCard(s) + series + timeline;
    const side = reconMode ? resolvePanel(s) + trans : identity + trans;
    return head + banners.join('') + tabsM + '<div class="grid-main-side" data-tabset data-tab="' + tab + '"><div class="stack">' + main + '</div><div class="stack">' + side + '</div></div>';
  }
  function resolvePanel(s) {
    if (S.role !== 'ADMIN') return '<section class="card" data-sec="summary"><div class="card-b"><div class="alert a-neu">' + ic('lock') + '<div class="grow small">Read-only. Only administrators can link or reject studies.</div></div></div></section>';
    if (s.identity !== 'UNMATCHED' && s.identity !== 'CONFLICT') return '<section class="card" data-sec="summary"><div class="card-b"><div class="alert a-info">' + ic('info') + '<div class="grow small">This study is ' + STATUS[s.identity][0].toLowerCase() + '; nothing to resolve.</div></div></div></section>';
    const R = S.recon[s.id] || (S.recon[s.id] = { patient: s.candidates && s.candidates.patient, order: null, reason: '' });
    const cand = s.candidates && s.candidates.patient ? P(s.candidates.patient) : null;
    const patientOpts = (cand ? '<label class="radio-card"><input type="radio" name="rp" value="' + cand.id + '" data-change="recon-patient"' + (R.patient === cand.id ? ' checked' : '') + '><div><div style="font-weight:500;color:var(--n-900)">' + esc(pName(cand)) + '</div><div class="mono muted" style="font-size:12px">' + esc(cand.idv) + ' · ' + esc(cand.issuer) + '</div><div class="check-line ok">' + ic('check') + 'Exact identifier match</div></div></label>' : '<p class="small muted">No exact-ID candidate. Choose a patient deliberately:</p>') +
      '<label class="field"><span class="label">Other patient</span><select class="select" data-change="recon-patient"><option value="">Search registered patients…</option>' + M.patients.filter((x) => !cand || x.id !== cand.id).map((x) => '<option value="' + x.id + '"' + (R.patient === x.id ? ' selected' : '') + '>' + esc(pName(x)) + ' — ' + x.idv + '</option>').join('') + '</select></label>';
    let orderOpts = '<p class="small muted">Choose a patient first.</p>';
    if (R.patient) {
      const os = M.orders.filter((o) => o.pid === R.patient);
      orderOpts = os.length ? os.map((o) => {
        const linkedTo = studyForOrder(o.id);
        const checks = [[o.mod === s.mod, 'Modality ' + o.mod + (o.mod === s.mod ? ' matches' : ' ≠ ' + s.mod)], [o.status !== 'CANCELLED', o.status === 'CANCELLED' ? 'Order cancelled' : 'Order active'], [!linkedTo || linkedTo.id === s.id, linkedTo && linkedTo.id !== s.id ? 'Already linked to another study' : 'Not linked yet']];
        const ok = checks.every((c) => c[0]);
        return '<label class="radio-card" style="' + (ok ? '' : 'opacity:.75;cursor:not-allowed') + '"><input type="radio" name="ro" value="' + o.id + '" data-change="recon-order"' + (ok ? '' : ' disabled') + (R.order === o.id ? ' checked' : '') + '><div><div style="font-weight:500;color:var(--n-900)">' + esc(o.exam) + ' <span class="mono muted" style="font-size:12px">' + o.no + ' · ' + o.acc + '</span></div>' + checks.map((c) => '<div class="check-line ' + (c[0] ? 'ok' : 'bad') + '">' + ic(c[0] ? 'check' : 'x') + c[1] + '</div>').join('') + '</div></label>';
      }).join('') : '<p class="small muted">This patient has no orders. Create one first.</p>';
    }
    const valid = R.patient && R.order && R.reason.trim().length >= 10;
    return '<section class="card" id="resolve" data-sec="summary" aria-labelledby="res-h"><div class="card-h"><h2 id="res-h">Resolve</h2><span class="small muted">Audited</span></div><div class="card-b stack">' +
      '<ol class="steps"><li class="' + (R.patient ? 'done' : '') + '"><div class="stack" style="gap:8px"><div class="label">Patient</div>' + patientOpts + '</div></li>' +
      '<li class="' + (R.order ? 'done' : '') + '"><div class="stack" style="gap:8px"><div class="label">Order</div>' + orderOpts + '</div></li>' +
      '<li class="' + (R.reason.trim().length >= 10 ? 'done' : '') + '"><div class="field"><label class="label" for="rr">Reason <span class="req">Required · min 10 characters</span></label><textarea id="rr" class="textarea" style="min-height:80px" data-input="recon-reason" placeholder="e.g. Issuer missing from modality; identifiers and accession verified against the order.">' + esc(R.reason) + '</textarea><span class="help" data-reason-count>' + R.reason.trim().length + ' / 10 minimum</span></div></li></ol>' +
      '<div class="row"><button class="btn btn-primary" data-action="link"' + (valid ? '' : ' disabled aria-disabled="true"') + '>' + ic('link') + 'Link study</button><button class="btn" data-action="reject">' + ic('ban') + 'Reject…</button></div>' +
      '<p class="help">The server re-checks every rule before linking. DICOM headers in the PACS are not changed. Unlinking is blocked once a final report exists.</p></div></section>';
  }

  function pageReconciliation(r) {
    const all = M.studies.filter((s) => s.identity === 'UNMATCHED' || s.identity === 'CONFLICT');
    const reason = r.q.get('reason') || 'ALL';
    const reasons = Array.from(new Set(all.map((s) => s.identityReason)));
    const items = [{ key: 'ALL', label: 'All', count: all.length, href: '#/reconciliation' }].concat(reasons.map((k) => ({ key: k, label: REASON[k], count: all.filter((s) => s.identityReason === k).length, href: '#/reconciliation?reason=' + k })));
    const list = reason === 'ALL' ? all : all.filter((s) => s.identityReason === reason);
    return pageHead('Reconciliation', 'Studies that could not be linked by exact identifier rules. They stay hidden from clinical users until resolved.') +
      (S.role === 'TECHNICIAN' ? '<div class="alert a-neu">' + ic('lock') + '<div class="grow small">You can review the queue. Linking and rejecting are administrator actions.</div></div>' : '') +
      chips(items, reason) + listView({ cols: reconCols(), rows: list.map(studyRowRecon), empty: emptyState('checkCircle', 'Queue is clear', 'All received studies are linked to a patient and order.') });
  }

  function pageReport(r) {
    const s = ST(r.id);
    if (!s || !canSeeStudy(s)) return pageHead('Report not found') + '<div class="card">' + emptyState('report', 'Report not found', 'It may not exist, or you may not have access to it.') + '</div>';
    const p = P(s.pid), o = O(s.oid), rep = M.reports[s.id];
    const ctx = '<aside class="card"><div class="card-h"><h2>Study</h2>' + studyStateBadge(s) + '</div><div class="card-b stack" style="gap:12px"><dl class="kv small"><dt>Patient</dt><dd><a href="#/patient/' + p.id + '">' + esc(pName(p)) + '</a></dd><dt>Identifier</dt><dd class="mono">' + esc(p.idv) + '</dd><dt>Age · sex</dt><dd>' + age(p.dob) + ' y · ' + p.sex + '</dd><dt>Exam</dt><dd>' + esc(s.desc) + '</dd><dt>Accession</dt><dd class="mono">' + o.acc + '</dd><dt>Requested by</dt><dd>' + esc(U(o.req).name) + '</dd><dt>Images</dt><dd class="num">' + s.received + '</dd></dl>' +
      (canViewImages(s) ? '<a class="btn" href="#/viewer/' + s.id + '">' + ic('eye') + 'Open images</a>' : '') + '<div class="disclaimer">Demonstration report — not a clinical diagnosis. Fictional data.</div></div></aside>';
    if (rep && rep.status === 'FINAL') {
      return pageHead('Report', 'Final · read-only') + '<article class="doc" aria-labelledby="doc-h"><div class="between"><div><div class="caption muted">ImageFlow · Radiology report (demonstration)</div><h2 id="doc-h" style="margin-top:4px">' + esc(s.desc) + '</h2></div>' + badge('FINAL') + '</div>' +
        '<dl class="kv small" style="margin-top:16px"><dt>Patient</dt><dd>' + esc(pName(p)) + ' · <span class="mono">' + esc(p.idv) + '</span></dd><dt>Accession</dt><dd class="mono">' + o.acc + '</dd><dt>Finalized</dt><dd>' + fDT(rep.finalizedAt) + ' by ' + esc(U(rep.author).name) + '</dd></dl>' +
        '<h4>Findings</h4><div class="rt">' + esc(rep.findings) + '</div><h4>Impression</h4><div class="rt">' + esc(rep.impression) + '</div><div class="disclaimer" style="margin-top:24px">Demonstration report — not a clinical diagnosis. Generated in a non-clinical portfolio system using fictional data.</div>' +
        '<div class="row" style="margin-top:20px">' + (canViewImages(s) ? '<a class="btn" href="#/viewer/' + s.id + '">' + ic('eye') + 'View images</a>' : '') + '<button class="btn" data-action="print">Print</button></div></article>';
    }
    if (S.role !== 'RADIOLOGIST') return pageHead('Report') + '<div class="card">' + emptyState('clock', 'Report pending', 'The radiologist has not finalized this report yet. Draft reports are not visible to referring doctors.') + '</div>';
    if (!rep) return pageHead('Report', esc(s.desc) + ' · <span class="mono">' + o.acc + '</span>') + '<div class="report-layout">' + ctx + '<div class="card">' + emptyState('report', 'No report yet', 'Start a draft. It stays private to you until you finalize it.', '<button class="btn btn-primary" data-action="create-draft">' + ic('plus') + 'Create draft</button>') + '</div></div>';
    const fld = (id, label, val, help) => '<div class="field"><label class="label" for="' + id + '">' + label + ' <span class="req">Required to finalize</span></label><textarea id="' + id + '" class="textarea" data-input="report" data-field="' + id + '" rows="8">' + esc(val) + '</textarea><div class="between"><span class="help">' + help + '</span><span class="help num" data-count-for="' + id + '">' + val.length + ' / 20,000</span></div><span class="err" id="' + id + '-err" hidden>' + ic('alert') + 'This field is required before finalizing.</span></div>';
    return pageHead('Report', esc(s.desc) + ' · <span class="mono">' + o.acc + '</span>', '<span class="save-ind" data-save role="status">' + ic('check') + 'Saved ' + fTime(rep.updated) + ' (prototype memory)</span>') +
      '<div class="report-layout">' + ctx + '<section class="card"><div class="card-h"><h2>Draft</h2>' + badge('DRAFT') + '</div><div class="card-b stack">' + fld('findings', 'Findings', rep.findings, 'Plain text. Autosaves while you type.') + fld('impression', 'Impression', rep.impression, 'Summary for the referring doctor.') +
      '<div class="row desk-only" style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" data-action="save-draft">Save draft</button><button class="btn btn-primary" data-action="finalize">' + ic('checkCircle') + 'Finalize…</button></div></div></section></div>' +
      '<div class="sticky-actions"><button class="btn" data-action="save-draft">Save</button><button class="btn btn-primary" data-action="finalize">Finalize…</button></div>';
  }

  function pageUsers() {
    const rows = M.users.map((u) => ({ href: '#/users', text: u.name + ' ' + u.username,
      cells: ['<div class="row" style="flex-wrap:nowrap"><span class="avatar">' + initials(u.name) + '</span><div class="pc"><span style="font-weight:500;color:var(--n-900)">' + esc(u.name) + '</span><span class="mono">' + u.username + '</span></div></div>', ROLES[u.role].label, badge(u.enabled ? 'ENABLED' : 'DISABLED'), '<time title="' + fDT(u.lastLogin) + '">' + rel(u.lastLogin) + '</time>', '<button class="btn btn-sm" data-action="edit-user" data-id="' + u.id + '">Edit</button>'],
      card: '<div class="lcard"><div class="row1"><div class="row" style="flex-wrap:nowrap"><span class="avatar">' + initials(u.name) + '</span><div><div class="ttl">' + esc(u.name) + '</div><div class="meta"><span>' + ROLES[u.role].label + '</span><span class="mono">' + u.username + '</span></div></div></div>' + badge(u.enabled ? 'ENABLED' : 'DISABLED') + '</div><div class="acts"><button class="btn btn-sm" data-action="edit-user" data-id="' + u.id + '">Edit</button></div></div>' }));
    return pageHead('Users', 'Accounts and roles. One role per user in the MVP.', '<button class="btn btn-primary" data-action="add-user">' + ic('plus') + 'Add user</button>') +
      listView({ cols: [{ h: 'User' }, { h: 'Role', cls: 'p2' }, { h: 'Status' }, { h: 'Last sign-in', cls: 'p3' }, { h: '<span class="sr-only">Actions</span>', cls: 'actions' }], rows, empty: emptyState('users', 'No users', 'Add the first user.') });
  }
  function pageAudit() {
    const rows = M.audit.map((a) => ({ href: '#/audit', text: a.actor + ' ' + a.action,
      cells: ['<span class="mono">' + fDT(a.t) + '</span>', '<div class="pc"><span>' + esc(a.actor) + '</span><span class="mono">' + esc(a.role) + '</span></div>', '<span class="mono">' + a.action + '</span>', esc(a.obj), a.outcome === 'DENIED' ? '<span class="badge b-bad">' + ic('ban') + 'Denied</span>' : '<span class="badge b-ok"><span class="d"></span>Success</span>', '<span class="mono muted">' + (a.reason || '') + '</span>'],
      card: '<div class="lcard"><div class="row1"><div><div class="ttl mono" style="font-size:13px">' + a.action + '</div><div class="meta"><span>' + esc(a.actor) + '</span><span>' + esc(a.obj) + '</span><span class="mono">' + fDT(a.t) + '</span></div></div>' + (a.outcome === 'DENIED' ? '<span class="badge b-bad">Denied</span>' : '<span class="badge b-ok">Success</span>') + '</div></div>' }));
    return pageHead('Audit log', 'Append-only record of access and workflow events', '<span class="tag">Release B screen · API in Release A</span>') +
      '<div class="card"><div class="card-b"><div class="form-grid" style="grid-template-columns:repeat(auto-fit, minmax(160px, 1fr))"><label class="field"><span class="label">From</span><input class="input" type="date" value="2026-11-25"></label><label class="field"><span class="label">To</span><input class="input" type="date" value="2026-12-02"></label><label class="field"><span class="label">Action</span><select class="select"><option>All actions</option><option>STUDY_VIEWED</option><option>ACCESS_DENIED</option><option>IDENTITY_DECISION</option></select></label><label class="field"><span class="label">Actor</span><input class="input" placeholder="username"></label></div><p class="help mt8">Range is required (max 31 days). Events cannot be edited or deleted.</p></div></div>' +
      listView({ cols: [{ h: 'Time (IST)' }, { h: 'Actor' }, { h: 'Action' }, { h: 'Object', cls: 'p2' }, { h: 'Outcome' }, { h: 'Reason', cls: 'p3' }], rows, empty: emptyState('audit', 'No events in this range', 'Widen the date range or clear filters.') });
  }
  function pageSystem() {
    const comp = [['server', 'PACS (Orthanc)', 'UP', 'DICOM 127.0.0.1:4242 · HTTP internal only'], ['db', 'Database (PostgreSQL)', 'UP', 'Internal only'], ['refresh', 'Ingestion', 'UP', 'Last change 1842 · lag 0 · poll every 5 s'], ['layers', 'Storage', 'UP', '212 MB of 2 GB cap · reject when full']];
    return pageHead('System status', 'Integration health. Detail is visible to administrators only.', '<span class="tag">Release B screen · mock values</span>') +
      '<div class="tiles">' + comp.map((c) => '<div class="tile"><span class="t-label"><span class="t-ic b-neu">' + ic(c[0]) + '</span>' + c[1] + '</span><span>' + badge(c[2]) + '</span><span class="t-ctx">' + c[3] + '</span></div>').join('') + '</div>' +
      '<section class="card"><div class="card-h"><h2>Open ingestion errors</h2></div>' + emptyState('checkCircle', 'No open errors', 'Changes that fail 5 times are listed here with a retry action.') + '</section>' +
      '<div class="alert a-neu">' + ic('info') + '<div class="grow small">In Release A-minimal these values appear in the dashboard status strip; this full page is built in Release B. None of the values above are real measurements.</div></div>';
  }
  function pageSettings() {
    const u = me();
    return pageHead('Settings') + '<div class="grid-2-1"><section class="card"><div class="card-h"><h2>Account</h2></div><div class="card-b stack"><div class="form-grid"><label class="field"><span class="label">Display name</span><input class="input" value="' + esc(u.name) + '"></label><label class="field"><span class="label">Username</span><input class="input mono" value="' + u.username + '" disabled></label></div>' +
      '<div class="hr"></div><h3>Change password</h3><form class="form-grid" data-form="password" novalidate><label class="field full"><span class="label">Current password</span><input class="input" type="password" autocomplete="current-password" name="cur"></label><label class="field"><span class="label">New password <span class="req">Min 12 characters</span></span><input class="input" type="password" autocomplete="new-password" name="np" aria-describedby="np-err"><span class="err" id="np-err" hidden>' + ic('alert') + 'Use at least 12 characters.</span></label><label class="field"><span class="label">Confirm new password</span><input class="input" type="password" autocomplete="new-password" name="np2" aria-describedby="np2-err"><span class="err" id="np2-err" hidden>' + ic('alert') + 'Passwords don’t match.</span></label><div class="full"><button class="btn btn-primary" type="submit">Update password</button></div></form></div></section>' +
      '<section class="card"><div class="card-h"><h2>System configuration</h2><span class="tag">Release B · read-only</span></div><div class="card-b"><dl class="kv small"><dt>PACS AE title</dt><dd class="mono">IMAGEFLOW_PACS</dd><dt>Allowed senders</dt><dd class="mono">IFSIM_CT, IFSIM_MR, IFSIM_DX</dd><dt>Poll interval</dt><dd>5 s</dd><dt>Completeness grace</dt><dd>10 min</dd><dt>Session timeout</dt><dd>30 min idle</dd><dt>Storage cap</dt><dd>2 GB · reject when full</dd></dl><p class="help mt8">Proposed defaults from the design documents — not read from a running system.</p></div></section></div>';
  }

  /* ---------------- login ---------------- */
  function pageLogin() {
    return '<main class="login" id="main"><section class="login-form" aria-labelledby="login-h"><div class="row" style="gap:10px"><span class="brand-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8.5 4.5L12 12 3.5 7.5z"/><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/></svg></span><span class="brand-name">ImageFlow</span></div>' +
      '<div><h1 id="login-h" style="font-size:26px;line-height:34px">Sign in</h1><p class="muted mt4">Imaging workflow workspace</p></div>' +
      '<form class="stack" data-form="login" novalidate><div class="alert a-bad" data-login-err hidden>' + ic('alert') + '<div class="grow">Username or password is incorrect.</div></div>' +
      '<label class="field"><span class="label">Username</span><input class="input" name="u" autocomplete="username" autocapitalize="none" aria-describedby="u-err"><span class="err" id="u-err" hidden>' + ic('alert') + 'Enter your username.</span></label>' +
      '<label class="field"><span class="label">Password</span><input class="input" name="p" type="password" autocomplete="current-password" aria-describedby="p-err"><span class="err" id="p-err" hidden>' + ic('alert') + 'Enter your password.</span></label>' +
      '<label class="field"><span class="label">Sign in as <span class="req">Prototype only</span></span><select class="select" name="role">' + Object.keys(ROLES).map((k) => '<option value="' + k + '"' + (k === S.role ? ' selected' : '') + '>' + ROLES[k].label + '</option>').join('') + '</select></label>' +
      '<button class="btn btn-primary" type="submit" style="height:44px">Sign in</button><p class="help">Prototype: any non-empty username and password are accepted; nothing is sent anywhere.</p></form>' +
      '<div class="alert a-warn small">' + ic('warn') + '<div class="grow">Non-clinical demonstration system. Fictional data only. Not for diagnosis or patient care.</div></div></section>' +
      '<section class="login-art" aria-hidden="true"><canvas width="900" height="900" id="login-canvas"></canvas><div class="la-text"><span class="caption" style="color:#5FE0D4">DICOM C-STORE · DICOMweb · deterministic identity</span><h2>From virtual modality to signed report — with every study accounted for.</h2>' +
      '<div class="flow"><span class="node">Modality (simulated)</span><span class="arrow">→</span><span class="node">Orthanc PACS</span><span class="arrow">→</span><span class="node">Identity rules</span><span class="arrow">→</span><span class="node">Worklist</span><span class="arrow">→</span><span class="node">Report</span></div></div></section></main>';
  }

  /* ---------------- viewer placeholder ---------------- */
  function drawPhantom(cv, mod, z) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    const ell = (x, y, rx, ry, col) => { c.beginPath(); c.ellipse(x, y, Math.max(rx, .5), Math.max(ry, .5), 0, 0, Math.PI * 2); c.fillStyle = col; c.fill(); };
    if (mod === 'DX') {
      const g = c.createRadialGradient(cx, cy * .95, W * .05, cx, cy, W * .6); g.addColorStop(0, '#b9b9b9'); g.addColorStop(1, '#151515'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      ell(cx - W * .17, cy, W * .13, H * .27, '#2a2a2a'); ell(cx + W * .17, cy, W * .13, H * .27, '#2a2a2a'); ell(cx + W * .04, cy + H * .08, W * .11, H * .13, '#9a9a9a');
      c.fillStyle = '#d6d6d6'; c.fillRect(cx - W * .015, H * .1, W * .03, H * .8); return;
    }
    if (mod === 'MR') {
      const s = Math.sin(Math.PI * (.15 + .7 * z));
      ell(cx, cy, W * .34 * s + W * .05, H * .42 * s + H * .05, '#777'); ell(cx, cy, W * .3 * s + W * .03, H * .38 * s + H * .03, '#b3b3b3'); ell(cx, cy, W * .27 * s, H * .34 * s, '#8c8c8c');
      ell(cx - W * .05, cy - H * .02, W * .03 * s + 1, H * .09 * s + 1, '#eee'); ell(cx + W * .05, cy - H * .02, W * .03 * s + 1, H * .09 * s + 1, '#eee'); return;
    }
    const t = Math.sin(Math.PI * (.1 + .8 * z)), hz = Math.max(0, 1 - Math.abs(z - .55) * 2.2);
    ell(cx, cy, W * .42, H * .3, '#707070'); ell(cx, cy, W * .4, H * .28, '#5d5d5d');
    ell(cx - W * .17, cy - H * .01, W * .13 * t + 2, H * .19 * t + 2, '#0f0f0f'); ell(cx + W * .17, cy - H * .01, W * .13 * t + 2, H * .19 * t + 2, '#0f0f0f');
    ell(cx + W * .03, cy + H * .03, W * .1 * hz + 1, H * .09 * hz + 1, '#7e7e7e'); ell(cx, cy + H * .21, W * .035, H * .035, '#e4e4e4'); ell(cx, cy - H * .17, W * .025, H * .012, '#cfcfcf'); ell(cx - W * .012, cy + H * .12, W * .022, H * .022, '#8b8b8b');
  }
  function viewerHTML(s) {
    const p = P(s.pid), o = O(s.oid), n = s.series[0].rec;
    return '<div class="viewer" role="dialog" aria-modal="true" aria-label="Image viewer placeholder"><div class="vbar"><a class="btn btn-sm" href="#/study/' + s.id + '">' + ic('back') + '<span class="hide-sm">Back to ImageFlow</span></a><div class="vt"><strong class="ellipsis">' + esc(pName(p)) + '</strong><span class="s">' + esc(s.desc) + ' · ' + o.acc + ' · ' + s.mod + '</span></div>' +
      '<div class="vtools" role="toolbar" aria-label="Viewer tools (placeholder)"><button class="icon-btn" title="Window / level" aria-label="Window level" data-action="vt-wl">' + ic('contrast', 'i-18') + '</button><button class="icon-btn hide-m" title="Zoom" aria-label="Zoom" data-action="vt-zoom">' + ic('zoom', 'i-18') + '</button><button class="icon-btn hide-m" title="Pan" aria-label="Pan">' + ic('move', 'i-18') + '</button></div></div>' +
      '<div class="vnotice">' + ic('warn') + ' PROTOTYPE PLACEHOLDER — a synthetic canvas drawing, not DICOM and not OHIF. In ImageFlow, OHIF loads real images through the authorized DICOMweb gateway. Non-diagnostic.</div>' +
      '<div class="vbody"><div class="vthumbs" data-scroll-x>' + s.series.map((x, i) => '<button class="vthumb" aria-pressed="' + (i === 0) + '"><canvas width="96" height="96" data-thumb="' + s.mod + '"></canvas>S' + x.n + ' · ' + x.mod + ' · ' + x.rec + ' img</button>').join('') + '</div>' +
      '<div class="vport"><canvas width="512" height="512" id="vcanvas" aria-label="Placeholder image"></canvas><div class="ov tl">' + esc(pName(p)) + '<br>' + esc(p.idv) + '<br>FICTIONAL</div><div class="ov tr">' + esc(s.desc) + '<br>' + s.series[0].desc + '</div><div class="ov bl" id="vslice">Image 1 / ' + n + '</div><div class="ov br" id="vwl">W 400 · L 40 (mock)</div>' +
      (n > 1 ? '<div class="vslider"><input type="range" min="1" max="' + n + '" value="' + Math.ceil(n / 2) + '" aria-label="Slice" id="vrange"></div>' : '') + '</div></div></div>';
  }
  function mountViewer(s) {
    const root = document.getElementById('viewer-root');
    root.innerHTML = viewerHTML(s);
    const cv = document.getElementById('vcanvas'), n = s.series[0].rec, rng = document.getElementById('vrange');
    const show = (i) => { drawPhantom(cv, s.mod, n > 1 ? (i - 1) / (n - 1) : .5); document.getElementById('vslice').textContent = 'Image ' + i + ' / ' + n; };
    show(rng ? +rng.value : 1);
    root.querySelectorAll('[data-thumb]').forEach((t) => drawPhantom(t, t.dataset.thumb, .5));
    if (rng) { rng.addEventListener('input', () => show(+rng.value)); cv.addEventListener('wheel', (e) => { e.preventDefault(); rng.value = Math.min(n, Math.max(1, +rng.value + (e.deltaY > 0 ? 1 : -1))); show(+rng.value); }, { passive: false }); }
  }

  /* ---------------- overlays ---------------- */
  let lastFocus = null;
  function openOverlay(html) {
    lastFocus = document.activeElement;
    const ov = document.getElementById('overlays');
    ov.innerHTML = '<div class="backdrop" data-action="close-overlay"></div>' + html;
    const reveal = () => { ov.querySelectorAll('.backdrop,.sheet,.dialog').forEach((el) => el.classList.add('show')); const f = ov.querySelector('input:not([type=radio]),select,textarea,button.btn-primary'); if (f && !AUDIT) f.focus(); };
    if (AUDIT) reveal(); else requestAnimationFrame(reveal);
  }
  function closeOverlay() { const ov = document.getElementById('overlays'); if (ov) ov.innerHTML = ''; if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }
  function sheet(title, body, foot) { openOverlay('<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-t"><div class="sheet-h"><h2 id="sh-t">' + title + '</h2><button class="icon-btn" data-action="close-overlay" aria-label="Close">' + ic('x', 'i-18') + '</button></div><div class="sheet-b">' + body + '</div><div class="sheet-f">' + foot + '</div></section>'); }
  function dialog(title, body, foot, icon) { openOverlay('<section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dl-t"><div class="dh">' + (icon || '') + '<div><h2 id="dl-t">' + title + '</h2></div></div><div class="db">' + body + '</div><div class="df">' + foot + '</div></section>'); }
  function toast(title, sub) {
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status');
    t.innerHTML = ic('checkCircle', 'i-18') + '<div><div>' + esc(title) + '</div>' + (sub ? '<div class="tsub">' + esc(sub) + '</div>' : '') + '</div>';
    const box = document.getElementById('toasts'); if (!box) return; box.appendChild(t); setTimeout(() => t.remove(), 5000);
  }
  function fieldErr(form, name, show) { const el = form.querySelector('[name="' + name + '"]'); const er = document.getElementById(name + '-err'); if (el) el.setAttribute('aria-invalid', show ? 'true' : 'false'); if (er) er.hidden = !show; }

  function registerSheet() {
    sheet('Register patient', '<div class="alert a-neu small">' + ic('info') + '<div class="grow">Use fictional details only. Identity matching uses identifier + issuer exactly.</div></div>' +
      '<form class="form-grid" data-form="register" novalidate id="reg-form">' +
      '<label class="field"><span class="label">Identifier <span class="req">Required</span></span><input class="input mono" name="idv" placeholder="NH10101" aria-describedby="idv-err"><span class="err" id="idv-err" hidden>' + ic('alert') + '<span data-msg>Letters, digits, . _ - only (max 64).</span></span></label>' +
      '<label class="field"><span class="label">Issuer <span class="req">Required</span></span><input class="input mono" name="issuer" value="IMAGEFLOW-DEMO"></label>' +
      '<label class="field"><span class="label">Family name <span class="req">Required</span></span><input class="input" name="family" autocomplete="off" aria-describedby="family-err"><span class="err" id="family-err" hidden>' + ic('alert') + 'Enter a family name.</span></label>' +
      '<label class="field"><span class="label">Given name <span class="req">Required</span></span><input class="input" name="given" autocomplete="off" aria-describedby="given-err"><span class="err" id="given-err" hidden>' + ic('alert') + 'Enter a given name.</span></label>' +
      '<label class="field"><span class="label">Birth date <span class="req">Required</span></span><input class="input" type="date" name="dob" max="2026-12-01" aria-describedby="dob-err"><span class="err" id="dob-err" hidden>' + ic('alert') + 'Enter a past date.</span></label>' +
      '<label class="field"><span class="label">Sex <span class="req">Required</span></span><select class="select" name="sex"><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option><option value="U">Unknown</option></select></label></form>',
      '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="submit-register">Register</button>');
  }
  function orderSheet(pid) {
    const ps = visiblePatients().length && S.role === 'ADMIN' ? M.patients : M.patients;
    sheet('New imaging order', '<form class="stack" data-form="order" novalidate id="ord-form">' +
      '<label class="field"><span class="label">Patient <span class="req">Required</span></span><select class="select" name="pid" aria-describedby="pid-err"><option value="">Select patient…</option>' + ps.map((p) => '<option value="' + p.id + '"' + (p.id === pid ? ' selected' : '') + '>' + esc(pName(p)) + ' — ' + p.idv + '</option>').join('') + '</select><span class="err" id="pid-err" hidden>' + ic('alert') + 'Select a patient.</span></label>' +
      '<label class="field"><span class="label">Examination <span class="req">Required</span></span><select class="select" name="exam"><option value="CT Chest|CT">CT Chest</option><option value="MR Brain|MR">MR Brain</option><option value="DX Chest|DX">DX Chest</option></select><span class="help">Modality is derived from the examination.</span></label>' +
      (S.role === 'ADMIN' ? '<label class="field"><span class="label">Requesting doctor <span class="req">Required</span></span><select class="select" name="req">' + M.users.filter((u) => u.role === 'REFERRING_DOCTOR').map((u) => '<option value="' + u.id + '">' + esc(u.name) + '</option>').join('') + '</select></label>' : '<div class="field"><span class="label">Requesting doctor</span><div class="row"><span class="avatar">' + initials(me().name) + '</span>' + esc(me().name) + ' (you)</div></div>') +
      '<label class="field"><span class="label">Clinical note <span class="req">Optional · fictional</span></span><textarea class="textarea" name="note" style="min-height:80px" maxlength="500"></textarea></label>' +
      '<div class="explain small">' + ic('info') + '<span>Order and accession numbers are generated by the server (preview: <span class="mono">ORD-' + (5000 + M.orders.length + 1) + ' · ACC-' + (5000 + M.orders.length + 1) + '</span>).</span></div></form>',
      '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="submit-order">Create order</button>');
  }

  /* ---------------- render ---------------- */
  function shell(r, inner) {
    return '<div class="shell' + (S.collapsed ? ' collapsed' : '') + (S.navOpen ? ' nav-open' : '') + '" id="shell">' + sidebar(r) +
      '<div class="main-col">' + topbar(r) + '<main class="page" id="main" tabindex="-1">' + inner + '</main></div>' + tabbar(r) +
      '<div class="backdrop' + (S.navOpen ? ' show' : '') + '" data-action="toggle-nav" id="nav-backdrop"></div></div>';
  }
  function pageFor(r) {
    const n = r.name;
    if (!CAN[n] && n !== 'reconciliation') return pageHead('Page not found') + '<div class="card">' + emptyState('search', 'Page not found', 'Check the address or go back home.', '<a class="btn" href="#/home">Go home</a>') + '</div>';
    if (n === 'reconciliation' && r.id) return pageStudy(r, true);
    if (!CAN[n](S.role)) return noAccess();
    switch (n) {
      case 'home': return pageHome(); case 'patients': return pagePatients(r); case 'patient': return pagePatient(r); case 'orders': return pageOrders(r);
      case 'worklist': return pageWorklist(r); case 'study': return pageStudy(r, false); case 'reconciliation': return pageReconciliation(r); case 'report': return pageReport(r);
      case 'users': return pageUsers(); case 'audit': return pageAudit(); case 'system': return pageSystem(); case 'settings': return pageSettings();
      case 'viewer': return pageStudy(r, false);
      default: return '';
    }
  }
  function render(opts) {
    opts = opts || {};
    const r = route();
    document.body.classList.toggle('has-sticky', r.name === 'report');
    document.getElementById('viewer-root').innerHTML = '';
    document.getElementById('overlays').innerHTML = '';
    if (r.name === 'login') { app.innerHTML = banner() + pageLogin(); const cv = document.getElementById('login-canvas'); if (cv) drawPhantom(cv, 'CT', .5); document.title = 'Sign in · ImageFlow prototype'; return; }
    const content = pageFor(r);
    const showSkel = !AUDIT && !opts.noSkeleton && S.preview === 'normal';
    app.innerHTML = banner() + shell(r, showSkel || S.preview === 'loading' ? skeletonPage() : content);
    document.title = (TITLES[r.name] || 'ImageFlow') + ' · ImageFlow prototype';
    const tok = ++S.loadToken;
    const finish = () => {
      if (tok !== S.loadToken) return;
      if (showSkel) document.getElementById('main').innerHTML = content;
      applySearch();
      if (r.name === 'viewer') {
        const s = ST(r.id);
        if (s && canViewImages(s)) {
          if (window.innerWidth < 768 && !S.viewerOk && !AUDIT) {
            dialog('Open the viewer on a small screen?', '<p>The image viewer works best on a tablet or computer. On phones, only basic scrolling, zoom and window/level are expected to be practical. Landscape is recommended.</p><p class="small muted">Non-diagnostic, fictional data.</p>', '<a class="btn" href="#/study/' + s.id + '">Cancel</a><button class="btn btn-primary" data-action="viewer-continue">Continue</button>', '<span class="t-ic b-warn" style="width:32px;height:32px;border-radius:8px;display:grid;place-items:center">' + ic('info', 'i-18') + '</span>');
          } else mountViewer(s);
        } else if (s) {
          document.getElementById('main').innerHTML = pageHead('Study not found') + '<div class="card">' + emptyState('lock', 'Images not available', 'You don’t have access to this study’s images, or it isn’t available yet. The gateway returns 404 in both cases.', '<a class="btn" href="#/home">Go home</a>') + '</div>';
        }
      }
      if (!AUDIT && !opts.keepFocus) { const h = document.getElementById('page-title'); if (h) h.focus({ preventScroll: true }); window.scrollTo(0, 0); }
      if (r.q.get('sheet') === 'register') registerSheet();
      if (r.q.get('sheet') === 'order') orderSheet();
    };
    if (showSkel) setTimeout(finish, 280); else finish();
  }
  function applySearch() {
    const inp = document.querySelector('[data-search]'); if (!inp) return;
    const q = inp.value.trim().toLowerCase(); let n = 0;
    document.querySelectorAll('#main [data-text]').forEach((el) => { const ok = !q || el.getAttribute('data-text').toLowerCase().includes(q); el.hidden = !ok; if (ok && el.tagName === 'TR') n++; });
    const cards = document.querySelectorAll('#main .list-cards [data-text]:not([hidden])').length;
    const cnt = document.querySelector('[data-count]'); if (cnt) cnt.textContent = Math.max(n, cards) + ' patients';
    const se = document.querySelector('.search-empty'); if (se) se.hidden = (n || cards) > 0;
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) {
      const tr = e.target.closest('tr[data-href]');
      if (tr && !e.target.closest('a,button,input,select,textarea,label')) location.hash = tr.dataset.href.replace(/^#/, '');
      return;
    }
    const act = a.dataset.action, r = route();
    switch (act) {
      case 'toggle-nav': S.navOpen = !S.navOpen; document.getElementById('shell').classList.toggle('nav-open', S.navOpen); const b = document.getElementById('nav-backdrop'); if (b) b.classList.toggle('show', S.navOpen); document.querySelectorAll('[aria-controls="sidebar"]').forEach((x) => x.setAttribute('aria-expanded', S.navOpen)); if (S.navOpen) { const f = document.querySelector('#sidebar a'); if (f) f.focus(); } break;
      case 'collapse': if (window.innerWidth >= 1280) { S.collapsed = !S.collapsed; store.set('collapsed', S.collapsed); render({ noSkeleton: true, keepFocus: true }); } else { a.dataset.action = 'toggle-nav'; a.click(); a.dataset.action = 'collapse'; } break;
      case 'close-overlay': closeOverlay(); break;
      case 'retry': S.preview = 'normal'; render(); break;
      case 'register': registerSheet(); break;
      case 'new-order': orderSheet(a.dataset.pid); break;
      case 'submit-register': submitRegister(); break;
      case 'submit-order': submitOrder(); break;
      case 'job': downloadJob(O(a.dataset.id)); break;
      case 'tab': { const set = document.querySelector('[data-tabset]'); if (set) set.dataset.tab = a.dataset.tab; document.querySelectorAll('[data-action="tab"]').forEach((x) => x.setAttribute('aria-selected', x === a)); break; }
      case 'link': doLink(r.id); break;
      case 'reject': dialog('Reject this study?', '<p>The study stays in the PACS but is hidden from all worklists. This is recorded in the audit log.</p><label class="field"><span class="label">Reason <span class="req">Required · min 10 characters</span></span><textarea class="textarea" id="rej-reason" style="min-height:90px"></textarea></label>', '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-danger" data-action="confirm-reject">Reject study</button>', '<span class="t-ic b-bad" style="width:32px;height:32px;border-radius:8px;display:grid;place-items:center">' + ic('ban', 'i-18') + '</span>'); break;
      case 'confirm-reject': { const v = (document.getElementById('rej-reason').value || '').trim(); if (v.length < 10) { document.getElementById('rej-reason').setAttribute('aria-invalid', 'true'); return; } const s = ST(r.id); s.identity = 'REJECTED'; closeOverlay(); toast('Study rejected (prototype memory only)', 'In ImageFlow the server records this in the audit log.'); location.hash = '/reconciliation'; break; }
      case 'create-draft': M.reports[r.id] = { status: 'DRAFT', author: me().id, findings: '', impression: '', updated: NOW.toISOString() }; render({ noSkeleton: true }); break;
      case 'save-draft': markSaved(); toast('Draft saved (prototype memory only)'); break;
      case 'finalize': finalizeFlow(r.id); break;
      case 'confirm-finalize': { const rep = M.reports[r.id]; rep.status = 'FINAL'; rep.finalizedAt = NOW.toISOString(); const s = ST(r.id); if (s.oid) O(s.oid).status = 'REPORTED'; closeOverlay(); toast('Report finalized (prototype memory only)', 'It is now read-only.'); render({ noSkeleton: true }); break; }
      case 'viewer-continue': S.viewerOk = true; closeOverlay(); mountViewer(ST(r.id)); break;
      case 'confirm-complete': dialog('Confirm this study is complete?', '<p>Only confirm after checking every series in the viewer. This is recorded with your name and reason.</p><label class="field"><span class="label">Reason <span class="req">Required</span></span><textarea class="textarea" style="min-height:80px"></textarea></label>', '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="close-overlay">Confirm (design only)</button>'); break;
      case 'add-user': sheet('Add user', '<form class="stack" novalidate><label class="field"><span class="label">Display name</span><input class="input"></label><label class="field"><span class="label">Username</span><input class="input mono" autocapitalize="none"></label><label class="field"><span class="label">Role</span><select class="select">' + Object.keys(ROLES).map((k) => '<option>' + ROLES[k].label + '</option>').join('') + '</select></label><label class="field"><span class="label">Temporary password <span class="req">Min 12 characters</span></span><input class="input" type="password" autocomplete="new-password"></label><p class="help">The user must change it at first sign-in.</p></form>', '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="close-overlay">Create user (design only)</button>'); break;
      case 'edit-user': { const u = U(a.dataset.id); const self = u.id === me().id; sheet('Edit ' + esc(u.name), '<label class="field"><span class="label">Role</span><select class="select"' + (self ? ' disabled' : '') + '>' + Object.keys(ROLES).map((k) => '<option' + (k === u.role ? ' selected' : '') + '>' + ROLES[k].label + '</option>').join('') + '</select>' + (self ? '<span class="help">You can’t change your own role.</span>' : '') + '</label><label class="row"><input type="checkbox"' + (u.enabled ? ' checked' : '') + (self ? ' disabled' : '') + '> Account active</label><button class="btn" style="align-self:flex-start">Reset password…</button>', '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="close-overlay">Save (design only)</button>'); break; }
      case 'edit-patient': sheet('Edit demographics', '<div class="alert a-warn small">' + ic('warn') + '<div class="grow">Edits never re-link or unlink studies automatically. A reason is required and audited.</div></div><label class="field"><span class="label">Family name</span><input class="input" value="KUMAR"></label><label class="field"><span class="label">Reason <span class="req">Required</span></span><textarea class="textarea" style="min-height:80px"></textarea></label>', '<button class="btn" data-action="close-overlay">Cancel</button><button class="btn btn-primary" data-action="close-overlay">Save (design only)</button>'); break;
      case 'print': window.print(); break;
      case 'vt-wl': case 'vt-zoom': toast('Placeholder tool', 'Real tools come from OHIF.'); break;
      default: break;
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target, k = t.dataset && t.dataset.change; if (!k) return;
    const r = route();
    if (k === 'role') { S.role = t.value; store.set('role', S.role); S.navOpen = false; render({ noSkeleton: true }); }
    if (k === 'preview') { S.preview = t.value; render({ noSkeleton: true }); }
    if (k === 'recon-patient' && t.value) { S.recon[r.id].patient = t.value; S.recon[r.id].order = null; rerenderResolve(r.id); }
    if (k === 'recon-order') { S.recon[r.id].order = t.value; rerenderResolve(r.id); }
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-search]')) applySearch();
    if (t.dataset.input === 'recon-reason') { const r = route(); S.recon[r.id].reason = t.value; const c = document.querySelector('[data-reason-count]'); if (c) c.textContent = t.value.trim().length + ' / 10 minimum'; const btn = document.querySelector('[data-action="link"]'); const R = S.recon[r.id]; const ok = R.patient && R.order && R.reason.trim().length >= 10; if (btn) { btn.disabled = !ok; btn.setAttribute('aria-disabled', String(!ok)); } }
    if (t.dataset.input === 'report') { const r = route(); M.reports[r.id][t.dataset.field] = t.value; const c = document.querySelector('[data-count-for="' + t.id + '"]'); if (c) c.textContent = t.value.length + ' / 20,000'; const er = document.getElementById(t.id + '-err'); if (er && t.value.trim()) { er.hidden = true; t.removeAttribute('aria-invalid'); } const s = document.querySelector('[data-save]'); if (s) s.innerHTML = ic('refresh') + 'Saving…'; clearTimeout(window.__saveT); window.__saveT = setTimeout(markSaved, 700); }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target; e.preventDefault();
    if (f.dataset.form === 'login') {
      const u = f.u.value.trim(), p = f.p.value; fieldErr(f, 'u', !u); fieldErr(f, 'p', !p);
      if (u && p) { S.role = f.role.value; store.set('role', S.role); location.hash = '/home'; } else (f.querySelector('[aria-invalid="true"]') || f.u).focus();
    }
    if (f.dataset.form === 'password') {
      const short = f.np.value.length < 12, diff = f.np.value !== f.np2.value; fieldErr(f, 'np', short); fieldErr(f, 'np2', !short && diff);
      if (!short && !diff) { f.reset(); toast('Password updated (prototype — nothing was sent)'); }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (document.querySelector('#overlays .sheet, #overlays .dialog')) closeOverlay(); else if (S.navOpen) document.querySelector('[data-action="toggle-nav"]').click(); }
    if (e.key === '/' && !e.target.closest('input,textarea,select')) { const s = document.querySelector('[data-search]') || document.querySelector('[data-global-search]'); if (s && s.offsetParent) { e.preventDefault(); s.focus(); } }
    if (e.key === 'Enter' && e.target.matches('[data-global-search]')) { location.hash = '/patients?q=' + encodeURIComponent(e.target.value); }
    if (e.key === 'Tab') { const box = document.querySelector('#overlays .sheet, #overlays .dialog'); if (box) { const f = box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'); if (!f.length) return; const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } } }
    if ((e.key === 'j' || e.key === 'k') && route().name === 'worklist' && !e.target.closest('input,textarea,select')) { const rows = Array.from(document.querySelectorAll('#main tbody tr[data-href]')); if (!rows.length) return; let i = rows.indexOf(document.activeElement); i = e.key === 'j' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1); rows.forEach((x) => x.tabIndex = -1); rows[i].tabIndex = 0; rows[i].focus(); }
    if (e.key === 'Enter' && e.target.matches('tr[data-href]')) location.hash = e.target.dataset.href.replace(/^#/, '');
  });
  window.addEventListener('hashchange', () => { S.navOpen = false; render(); });

  function rerenderResolve(id) { const el = document.getElementById('resolve'); if (!el) return; const tmp = document.createElement('div'); tmp.innerHTML = resolvePanel(ST(id)); el.replaceWith(tmp.firstElementChild); }
  function doLink(id) {
    const s = ST(id), R = S.recon[id]; if (!(R.patient && R.order && R.reason.trim().length >= 10)) return;
    const o = O(R.order), other = studyForOrder(o.id);
    if (o.pid !== R.patient || o.mod !== s.mod || o.status === 'CANCELLED' || (other && other.id !== s.id)) { toast('Link blocked by validation'); return; }
    s.identity = 'MATCHED'; s.identityReason = null; s.pid = R.patient; s.oid = o.id; s.flags = (s.flags || []).concat('RECONCILED_HEADER_MISMATCH');
    if (s.completeness === 'COMPLETE') o.status = 'IMAGES_AVAILABLE';
    toast('Linked in prototype memory only', 'In ImageFlow the server re-validates and audits this.'); location.hash = '/study/' + id + '?from=reconciliation';
  }
  function markSaved() { const s = document.querySelector('[data-save]'); if (s) s.innerHTML = ic('check') + 'All changes saved (prototype memory)'; }
  function finalizeFlow(id) {
    const rep = M.reports[id]; let bad = false;
    ['findings', 'impression'].forEach((f) => { const el = document.getElementById(f), er = document.getElementById(f + '-err'); const empty = !rep[f].trim(); if (el) el.setAttribute('aria-invalid', String(empty)); if (er) er.hidden = !empty; if (empty) bad = true; });
    if (bad) { const first = document.querySelector('.textarea[aria-invalid="true"]'); if (first) first.focus(); return; }
    dialog('Finalize report?', '<p>After finalizing:</p><ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px"><li>The report becomes read-only.</li><li>The referring doctor can see it.</li><li>The order moves to “Reported”.</li><li>Corrections require an amendment (Release B).</li></ul>', '<button class="btn" data-action="close-overlay">Keep editing</button><button class="btn btn-primary" data-action="confirm-finalize">Finalize</button>', '<span class="t-ic b-ok" style="width:32px;height:32px;border-radius:8px;display:grid;place-items:center">' + ic('checkCircle', 'i-18') + '</span>');
  }
  function submitRegister() {
    const f = document.getElementById('reg-form'); if (!f) return;
    const v = (n) => f.querySelector('[name="' + n + '"]').value.trim();
    const idv = v('idv'), issuer = v('issuer') || 'IMAGEFLOW-DEMO';
    const idBad = !/^[A-Za-z0-9._-]{1,64}$/.test(idv); const dup = !idBad && M.patients.some((p) => p.idv === idv && p.issuer === issuer);
    const msg = document.querySelector('#idv-err [data-msg]'); if (msg) msg.innerHTML = dup ? esc(idv) + ' is already registered at ' + esc(issuer) + '.' : 'Letters, digits, . _ - only (max 64).';
    fieldErr(f, 'idv', idBad || dup); fieldErr(f, 'family', !v('family')); fieldErr(f, 'given', !v('given')); fieldErr(f, 'dob', !v('dob') || v('dob') > '2026-12-01');
    if (idBad || dup || !v('family') || !v('given') || !v('dob') || v('dob') > '2026-12-01') { const first = f.querySelector('[aria-invalid="true"]'); if (first) first.focus(); return; }
    const p = { id: 'p' + (M.patients.length + 1) + 'x', family: v('family').toUpperCase(), given: v('given'), idv, issuer, dob: v('dob'), sex: v('sex') };
    M.patients.push(p); closeOverlay(); toast('Patient registered (prototype memory only)', 'Nothing was sent to a server.'); location.hash = '/patient/' + p.id;
  }
  function submitOrder() {
    const f = document.getElementById('ord-form'); if (!f) return;
    const pid = f.pid.value; fieldErr(f, 'pid', !pid); if (!pid) { f.pid.focus(); return; }
    const [exam, mod] = f.exam.value.split('|'); const n = 5000 + M.orders.length + 1;
    M.orders.push({ id: 'o' + n, no: 'ORD-' + n, acc: 'ACC-' + n, pid, exam, mod, req: S.role === 'ADMIN' ? f.req.value : me().id, status: 'SCHEDULED', created: NOW.toISOString() });
    closeOverlay(); toast('Order ORD-' + n + ' created (prototype memory only)'); location.hash = '/orders?view=all&status=SCHEDULED';
  }
  function downloadJob(o) {
    const p = P(o.pid);
    const job = { _note: 'PROTOTYPE SAMPLE — fictional data, format per docs/design/API_DESIGN.md §5', orderNumber: o.no, accessionNumber: o.acc, patientId: p.idv, issuer: p.issuer, familyName: p.family, givenName: p.given.toUpperCase(), birthDate: p.dob, sex: p.sex, modality: o.mod, studyDescription: o.exam };
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(job, null, 2)], { type: 'application/json' })); a.download = o.no + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('Job file downloaded', 'Sample format only — nothing was transmitted.'); } catch (err) { toast('Download not available here'); }
  }

  /* ---------------- responsive self-check (used with ?audit=1 by headless browser) ---------------- */
  function audit() {
    const checks = [['login', 'RADIOLOGIST'], ['home', 'ADMIN'], ['home', 'TECHNICIAN'], ['home', 'RADIOLOGIST'], ['home', 'REFERRING_DOCTOR'], ['patients', 'ADMIN'], ['patients?sheet=register', 'ADMIN'], ['patient/p1', 'ADMIN'],
      ['orders', 'TECHNICIAN'], ['orders?view=all', 'REFERRING_DOCTOR'], ['orders?sheet=order', 'REFERRING_DOCTOR'], ['worklist', 'RADIOLOGIST'], ['worklist', 'TECHNICIAN'], ['study/s1', 'RADIOLOGIST'], ['study/s3', 'TECHNICIAN'],
      ['reconciliation', 'ADMIN'], ['reconciliation/s4', 'ADMIN'], ['reconciliation/s5', 'ADMIN'], ['report/s1', 'RADIOLOGIST'], ['report/s2', 'REFERRING_DOCTOR'], ['users', 'ADMIN'], ['audit', 'ADMIN'], ['system', 'ADMIN'], ['settings', 'RADIOLOGIST'], ['viewer/s1', 'RADIOLOGIST']];
    const out = { viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio }, results: [] };
    checks.forEach(([h, role]) => {
      S.role = role; S.preview = 'normal'; history.replaceState(null, '', '#/' + h); render();
      const vw = document.documentElement.clientWidth;
      const pageOverflow = Math.max(0, document.documentElement.scrollWidth - vw);
      const offenders = [];
      document.querySelectorAll('body *').forEach((el) => {
        if (offenders.length >= 6) return;
        const rc = el.getBoundingClientRect(); if (!rc.width || !rc.height) return;
        if (el.closest('[data-scroll-x]') && !el.matches('[data-scroll-x]')) return;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.position === 'fixed' && el.closest('.sheet:not(.show),.sidebar')) return;
        if (rc.right > vw + 1 || rc.left < -1) { if (el.closest('.sidebar') && !S.navOpen && vw < 768) return; offenders.push((el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + ' [' + Math.round(rc.left) + '→' + Math.round(rc.right) + ']'); }
      });
      // clipped text in buttons: content wider than box
      let clipped = 0; document.querySelectorAll('.btn, .chip, .badge').forEach((b) => { if (b.offsetParent && b.scrollWidth > b.clientWidth + 1) clipped++; });
      out.results.push({ route: h, role, pageOverflowPx: pageOverflow, offenders, clippedControls: clipped });
    });
    const pre = document.createElement('pre'); pre.id = 'audit-out'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
    document.title = 'AUDIT_DONE';
  }

  if (AUDIT) { try { audit(); } catch (err) { const pre = document.createElement('pre'); pre.id = 'audit-out'; pre.textContent = JSON.stringify({ error: String(err && err.stack || err) }); document.body.appendChild(pre); } }
  else { if (!location.hash) location.hash = '/login'; else render(); }
})();
