import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, ArrowLeft, Ban, Check, CheckCircle2, Database, Eye, FileText, Info, Link2, Maximize2, Send, Share2, X } from 'lucide-react';
import { useAuth } from '../auth';
import { FhirSheet } from '../fhir';
import { api, ApiError, dicomName, fmtDate, fmtDateTime, rel, type Page } from '../api';
import { Badge, Chips, Dialog, Empty, ErrorState, Field, ListView, PageHead, REASON, ReasonBadge, Skeleton, Spinner, StudyBadge, useApi, useToast } from '../ui';

/* ================================================================ worklists */
const VIEWS: Record<string, { key: string; label: string }[]> = {
  RADIOLOGIST: [{ key: 'ready', label: 'Ready to report' }, { key: 'drafts', label: 'Drafts' }, { key: 'reported', label: 'Reported' }, { key: 'available', label: 'All available' }],
  TECHNICIAN: [{ key: 'attention', label: 'Needs attention' }, { key: 'receiving', label: 'Receiving' }, { key: 'awaiting', label: 'Awaiting verification' }, { key: 'incomplete', label: 'Incomplete' }, { key: 'all', label: 'All studies' }],
  ADMIN: [{ key: 'attention', label: 'Needs attention' }, { key: 'incomplete', label: 'Incomplete' }, { key: 'all', label: 'All studies' }],
  REFERRING_DOCTOR: [{ key: 'mine', label: 'My studies' }]
};

export function Worklist() {
  const { me } = useAuth();
  const role = me!.role;
  const views = VIEWS[role];
  const [view, setView] = useState(views[0].key);
  const [page, setPage] = useState(0);
  const list = useApi<Page<any>>(`/api/v1/studies?view=${view}&page=${page}&size=25`);
  const nav = useNavigate();
  const rad = role === 'RADIOLOGIST';
  return (
    <>
      <PageHead title={rad ? 'Radiology worklist' : 'Studies'}
        sub={rad ? 'Only matched studies whose completeness is verified appear here' : role === 'ADMIN' ? 'Received studies (metadata only — administrators do not view images)' : 'Received studies, completeness and identity'} />
      <Chips label="Views" active={view} onPick={(k) => { setView(k); setPage(0); }} items={views} />
      {list.loading && !list.data ? <Skeleton /> : list.error ? <div className="card"><ErrorState error={list.error} retry={list.reload} /></div> :
        <ListView rows={list.data!.items} total={list.data!.totalItems} page={page} pages={list.data!.totalPages} onPage={setPage} onRow={(s) => nav(`/studies/${s.id}`)}
          empty={<Empty icon={<CheckCircle2 className="i i-20" />} title={rad ? 'Worklist is clear' : 'Nothing here'} text={rad ? 'New studies appear when they are verified complete and linked to an order.' : 'No studies match this view.'} />}
          cols={[
            { h: 'Patient', cell: (s) => s.patient ? <div className="pc"><Link to={`/studies/${s.id}`}>{s.patient.familyName.toUpperCase()}, {s.patient.givenName}</Link><span className="mono">{s.patient.identifier}</span></div>
              : <div className="pc"><Link to={`/studies/${s.id}`}>{dicomName(s.dicomPatientName)}</Link><span className="mono">{s.dicomPatientId ?? '—'} (as received)</span></div> },
            { h: 'Accession', cell: (s) => <span className="mono">{s.accessionNumber ?? '—'}</span> },
            { h: 'Exam', cell: (s) => <>{s.description} <span className="muted">· {s.modalities}</span></> },
            { h: 'Images', cls: 'p2 r', cell: (s) => <span className="num">{s.receivedCount}{s.expectedCount != null ? ` / ${s.expectedCount}` : ''}</span> },
            { h: 'Status', cell: (s) => <span className="row gap4"><StudyBadge s={s} />{s.identityState !== 'MATCHED' && <ReasonBadge reason={s.identityReason} />}</span> },
            { h: 'Report', cls: 'p3', cell: (s) => <Badge status={s.reportStatus ?? 'NONE'} /> },
            { h: <span className="sr-only">Actions</span>, cls: 'actions', cell: (s) => <span className="row" style={{ justifyContent: 'flex-end' }}>
              {s.canViewImages && <Link className="btn btn-sm" to={`/viewer/${s.id}`}><Eye className="i" />View</Link>}
              {(s.canReport || s.reportStatus === 'FINAL') && rad && <Link className="btn btn-sm btn-primary" to={`/reports/${s.id}`}><FileText className="i" />{s.reportStatus ? 'Open' : 'Report'}</Link>}</span> }]}
          card={(s) => <div className="lcard"><Link to={`/studies/${s.id}`} style={{ color: 'inherit', textDecoration: 'none' }}><div className="row1"><div>
            <div className="ttl">{s.patient ? `${s.patient.familyName.toUpperCase()}, ${s.patient.givenName}` : dicomName(s.dicomPatientName)}</div>
            <div className="meta"><span>{s.description}</span><span className="mono">{s.accessionNumber}</span><span className="num">{s.receivedCount}{s.expectedCount != null ? `/${s.expectedCount}` : ''} images</span></div></div>
            <StudyBadge s={s} /></div></Link>
            {(s.canViewImages || (s.canReport && rad)) && <div className="acts">{s.canViewImages && <Link className="btn btn-sm" to={`/viewer/${s.id}`}><Eye className="i" />View</Link>}
              {s.canReport && rad && <Link className="btn btn-sm btn-primary" to={`/reports/${s.id}`}><FileText className="i" />Report</Link>}</div>}</div>} />}
    </>
  );
}

export function Reconciliation() {
  const [page, setPage] = useState(0);
  const list = useApi<Page<any>>(`/api/v1/studies?view=reconciliation&page=${page}&size=25`);
  const nav = useNavigate();
  return (
    <>
      <PageHead title="Reconciliation" sub="Studies that could not be linked by exact identifier rules. They stay hidden from clinical users until resolved." />
      {list.loading && !list.data ? <Skeleton /> : list.error ? <div className="card"><ErrorState error={list.error} retry={list.reload} /></div> :
        <ListView rows={list.data!.items} total={list.data!.totalItems} page={page} pages={list.data!.totalPages} onPage={setPage} onRow={(s) => nav(`/studies/${s.id}`)}
          empty={<Empty icon={<CheckCircle2 className="i i-20" />} title="Queue is clear" text="All received studies are linked to a patient and order." />}
          cols={[
            { h: 'Detected', cls: 'p3', cell: (s) => <time title={fmtDateTime(s.firstReceivedAt)}>{rel(s.firstReceivedAt)}</time> },
            { h: 'Reason', cell: (s) => <ReasonBadge reason={s.identityReason} /> },
            { h: 'Patient ID · issuer (as received)', cell: (s) => <span className="mono">{s.dicomPatientId ?? '—'} · {s.dicomIssuer ?? <em style={{ color: 'var(--bad-fg)' }}>missing</em>}</span> },
            { h: 'Accession', cell: (s) => <span className="mono">{s.accessionNumber ?? '—'}</span> },
            { h: 'Name (as received)', cls: 'p2', cell: (s) => dicomName(s.dicomPatientName) },
            { h: <span className="sr-only">Actions</span>, cls: 'actions', cell: (s) => <Link className="btn btn-sm" to={`/studies/${s.id}`}>Review</Link> }]}
          card={(s) => <Link className="lcard" to={`/studies/${s.id}`}><div className="row1"><div><div className="ttl">{dicomName(s.dicomPatientName)}</div>
            <div className="meta"><span className="mono">{s.dicomPatientId} · {s.dicomIssuer ?? 'missing'}</span><span className="mono">{s.accessionNumber}</span><span>{rel(s.firstReceivedAt)}</span></div></div>
            <ReasonBadge reason={s.identityReason} /></div></Link>} />}
    </>
  );
}

/* ================================================================ study detail */
const EXPLAIN: Record<string, string> = {
  VERIFIED_COMPLETE: 'Every expected SOP Instance UID is present in the PACS in the expected series. Completeness is based on what Orthanc holds, not on the simulator’s own report.',
  RECEIVING: 'Instances are still arriving or not all expected instances are present yet. ImageFlow waits for the grace period before marking the study incomplete.',
  AWAITING_VERIFICATION: 'Orthanc reports the study as stable, but stability is not proof of completeness. Without a manifest a technician must verify the images.',
  INCOMPLETE: 'Expected instances never arrived within the grace period. Resend the job from the simulator to recover; the study completes automatically when they arrive.',
  CONFLICT: 'UIDs conflict with another study or series. The study is quarantined from clinical use.',
  MISSING_IN_PACS: 'The study is no longer present in Orthanc.'
};

export function StudyDetail() {
  const { id } = useParams();
  const { me } = useAuth();
  const d = useApi<any>(`/api/v1/studies/${id}`);
  const nav = useNavigate();
  useEffect(() => {
    if (d.data && d.data.completenessState === 'RECEIVING') { const t = setTimeout(d.reload, 5000); return () => clearTimeout(t); }
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState('summary');
  const [fhir, setFhir] = useState<string | null>(null);
  if (d.loading && !d.data) return <Skeleton rows={5} />;
  if (d.error) return <div className="card"><ErrorState error={d.error} retry={d.reload} /></div>;
  const s = d.data;
  const linked = s.identityState === 'MATCHED';
  const reg = linked ? s.patient : s.candidate ? { familyName: s.candidate.family_name, givenName: s.candidate.given_name, identifier: s.candidate.value,
    issuer: s.candidate.issuer, birthDate: s.candidate.birth_date, sex: s.candidate.sex } : null;
  const pct = s.expectedCount ? Math.round((100 * (s.verifiedCount ?? 0)) / s.expectedCount) : null;
  return (
    <>
      <div className="page-head"><div style={{ minWidth: 0 }}>
        <div className="row"><h1 tabIndex={-1} id="page-title">{s.description ?? 'Study'}</h1><Badge status={s.identityState} /><Badge status={s.completenessState} />{s.reportStatus && <Badge status={s.reportStatus} />}</div>
        <p className="sub row" style={{ gap: '4px 12px' }}><span className="mono">{s.accessionNumber ?? 'no accession'}</span>
          {linked ? <Link to={`/patients/${s.patient.id}`}>{s.patient.familyName.toUpperCase()}, {s.patient.givenName}</Link> : <span>Not linked to a patient</span>}
          <span>{fmtDate(s.firstReceivedAt)}</span></p></div>
        <div className="actions">
          {linked && s.completenessState === 'VERIFIED_COMPLETE' && <button className="btn" onClick={() => setFhir(`ImagingStudy/${s.id}`)}><Share2 className="i" />FHIR</button>}
          {s.canViewImages && <Link className="btn" to={`/viewer/${s.id}`}><Eye className="i" />View images</Link>}
          {(s.canReport || s.reportStatus === 'FINAL') && me!.role !== 'TECHNICIAN' && me!.role !== 'ADMIN' && <Link className="btn btn-primary" to={`/reports/${s.id}`}><FileText className="i" />{s.reportStatus ? 'Open report' : 'Create report'}</Link>}
        </div></div>
      {s.identityState === 'UNMATCHED' && <div className="alert a-att"><AlertTriangle className="i" /><div className="grow"><div className="at">Not linked to a patient · {REASON[s.identityReason] ?? s.identityReason}</div>
        <div className="small mt4">Hidden from worklists and the viewer until it is linked. Identity is never matched by name.</div></div></div>}
      {s.identityState === 'CONFLICT' && <div className="alert a-bad"><AlertCircle className="i" /><div className="grow"><div className="at">Identity conflict · {REASON[s.identityReason] ?? s.identityReason}</div>
        <div className="small mt4">Received values disagree with registered records or other studies. The study stays unavailable until resolved.</div></div></div>}
      {s.identityMethod === 'MANUAL' && linked && <div className="alert a-info"><Info className="i" /><div className="grow"><div className="at">Linked manually</div>
        <div className="small mt4">The DICOM headers in the PACS still contain the values received from the modality; the link exists in ImageFlow only.</div></div></div>}
      <div className="tabs mob-only" role="tablist" data-scroll-x>{[['summary', 'Summary'], ['identity', 'Identity'], ['series', 'Series'], ['timeline', 'Timeline']].map(([k, l]) =>
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      <div className="grid-main-side" data-tabset data-tab={tab}>
        <div className="stack">
          {s.canReconcile && <IdentityCard s={s} reg={reg} linked={linked} />}
          <section className="card" data-sec="summary"><div className="card-h"><h2>Completeness</h2><Badge status={s.completenessState} /></div><div className="card-b stack" style={{ gap: 12 }}>
            <div className="counters">
              <div className="counter"><div className="k"><Database className="i" />Expected</div><div className="v">{s.expectedCount ?? '—'}</div><div className="s">{s.expectedCount != null ? 'From manifest' : 'No manifest'}</div></div>
              <div className="counter"><div className="k"><Send className="i" />Transmitted</div><div className="v">{s.transmittedCount ?? '—'}</div><div className="s">{s.transmittedCount != null ? 'Simulator claim' : 'Not reported'}</div></div>
              <div className="counter"><div className="k"><CheckCircle2 className="i" />Verified</div><div className="v">{s.expectedCount != null ? s.verifiedCount ?? 0 : s.receivedCount}</div><div className="s">{s.expectedCount != null ? 'Expected UIDs found in PACS' : 'Received in PACS'}</div></div>
            </div>
            {pct != null && <div><div className="between small muted"><span>Expected instances verified</span><span className="num">{pct}%</span></div>
              <div className={`bar mt4 ${s.completenessState === 'INCOMPLETE' ? 'bad' : s.completenessState === 'AWAITING_VERIFICATION' ? 'warn' : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Expected instances verified"><span style={{ width: `${pct}%` }} /></div></div>}
            <div className="explain"><Info className="i" /><span>{EXPLAIN[s.completenessState] ?? ''}{s.completenessReason && s.completenessReason !== 'null' ? ` (${REASON[s.completenessReason] ?? s.completenessReason})` : ''}</span></div>
            {s.flags && <div className="small muted">Flags: <span className="mono">{s.flags}</span></div>}
          </div></section>
          <section className="card" data-sec="series"><div className="card-h"><h2>Series</h2><span className="muted small">{s.series.length}</span></div><div className="card-b flush">
            <div className="table-wrap" data-scroll-x><table className="tbl"><thead><tr><th>Series Instance UID</th><th className="r">Received</th><th className="r">Expected</th></tr></thead>
              <tbody>{s.series.map((x: any) => <tr key={x.seriesInstanceUid} style={{ cursor: 'default' }}><td className="mono wrap-any" style={{ whiteSpace: 'normal' }}>{x.seriesInstanceUid}</td>
                <td className="r num">{x.received}</td><td className="r num">{x.expected ?? '—'}</td></tr>)}</tbody></table></div>
            <div className="card-b"><dl className="kv small"><dt>Study Instance UID</dt><dd className="mono wrap-any">{s.studyInstanceUid}</dd><dt>Modality</dt><dd>{s.modalities}</dd>
              {s.transmission && <><dt>Transmission</dt><dd className="mono">{s.transmission.jobId} · {s.transmission.status}</dd></>}</dl></div></div></section>
          <section className="card" data-sec="timeline"><div className="card-h"><h2>Timeline</h2></div><div className="card-b"><ul className="timeline">
            {s.timeline.map((e: any, i: number) => <li key={i}><span className={`tdot ${String(e.detail).includes('CONFLICT') || String(e.detail).startsWith('UNMATCHED') || String(e.detail).startsWith('INCOMPLETE') ? 'bad' : String(e.detail).startsWith('VERIFIED') || String(e.detail).startsWith('MATCHED') ? 'ok' : 'acc'}`} />
              <div><div className="tt small">{e.event_type.replace(/_/g, ' ').toLowerCase()}{e.detail ? ` · ${e.detail.replace(/_/g, ' ').toLowerCase()}` : ''}</div><div className="tm">{fmtDateTime(e.created_at)}</div></div></li>)}
            {(s.reconciliationHistory ?? []).map((a: any, i: number) => <li key={`r${i}`}><span className="tdot acc" /><div><div className="tt small">{a.action === 'LINK' ? `Linked to ${a.order_number}` : 'Rejected'} · “{a.reason}”</div><div className="tm">{a.actor} · {fmtDateTime(a.created_at)}</div></div></li>)}
          </ul></div></section>
        </div>
        <div className="stack">
          {s.canReconcile && <ResolvePanel s={s} onDone={() => d.reload()} />}
          {!s.canReconcile && <IdentityCard s={s} reg={reg} linked={linked} />}
          {s.order && <section className="card" data-sec="summary"><div className="card-h"><h2>Order</h2><Badge status={s.order.status} /></div><div className="card-b"><dl className="kv small">
            <dt>Order</dt><dd className="mono">{s.order.orderNumber}</dd><dt>Exam</dt><dd>{s.order.exam}</dd><dt>Patient</dt><dd className="mono">{s.patient.identifier} · {s.patient.issuer}</dd></dl></div></section>}
          {!linked && !s.canReconcile && <button className="btn" onClick={() => nav(-1)}><ArrowLeft className="i" />Back</button>}
        </div>
      </div>
      <FhirSheet path={fhir} onClose={() => setFhir(null)} />
    </>
  );
}

function IdentityCard({ s, reg, linked }: { s: any; reg: any; linked: boolean }) {
  const d = s.dicom;
  const norm = (x?: string | null) => (x ?? '').trim().toUpperCase();
  const dob = d.birthDate && d.birthDate.length === 8 ? `${d.birthDate.slice(0, 4)}-${d.birthDate.slice(4, 6)}-${d.birthDate.slice(6)}` : d.birthDate;
  const rows: [string, string | null, string | null, boolean, boolean][] = [
    ['Patient ID', d.patientId, reg?.identifier ?? null, d.patientId === reg?.identifier, true],
    ['Issuer', d.issuer, reg?.issuer ?? null, d.issuer === reg?.issuer, true],
    ['Accession', d.accession, linked ? s.accessionNumber : null, true, true],
    ['Name', dicomName(d.patientName), reg ? `${reg.familyName.toUpperCase()}, ${reg.givenName}` : null, norm(d.patientName) === `${norm(reg?.familyName)}^${norm(reg?.givenName)}`, false],
    ['Birth date', dob, reg?.birthDate ?? null, dob === reg?.birthDate, true],
    ['Sex', d.sex, reg?.sex ?? null, d.sex === reg?.sex, true]];
  return (
    <section className="card" data-sec="identity"><div className="card-h"><h2>Identity</h2>{linked ? <span className="small muted">{s.identityMethod === 'MANUAL' ? 'Linked manually' : 'Exact identifier match'}</span> : <ReasonBadge reason={s.identityReason} />}</div>
      <div className="card-b flush"><div className="table-wrap" data-scroll-x><table className="compare"><thead><tr><th scope="col">Field</th><th scope="col">DICOM (as received)</th>
        <th scope="col">{linked ? 'Registered' : reg ? 'Candidate (exact ID)' : 'Registered'}</th><th scope="col" className="res"><span className="sr-only">Result</span></th></tr></thead>
        <tbody>{rows.map(([f, dv, rv, same, mono]) => {
          const bad = !!reg && (!dv || !same);
          return <tr key={f} className={bad ? 'mismatch' : ''}><td className="muted">{f}</td><td className={mono ? 'mono' : ''}>{dv || <em className="muted">(absent)</em>}</td>
            <td className={mono ? 'mono' : ''}>{rv ?? <span className="muted">—</span>}</td>
            <td className="res">{!reg ? <span className="muted">—</span> : !dv ? <span className="badge b-att"><AlertTriangle className="i" />Missing</span> : same ? <span className="badge b-ok"><Check className="i" />Match</span> : <span className="badge b-bad"><X className="i" />Differs</span>}</td></tr>;
        })}</tbody></table></div>
        {!reg && <div className="card-b"><p className="muted small">No registered patient has identifier {d.patientId ?? '(none)'}{d.issuer ? ` at issuer ${d.issuer}` : ''}. Candidates are found by exact identifier only — never by name.</p></div>}
        {s.candidate?.basis && !linked && <div className="card-b"><p className="small muted">Candidate basis: {s.candidate.basis}.</p></div>}
      </div></section>
  );
}

function ResolvePanel({ s, onDone }: { s: any; onDone: () => void }) {
  const toast = useToast();
  const [patientId, setPatientId] = useState<string>(s.candidate?.id ?? '');
  const [orderNumber, setOrderNumber] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reject, setReject] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [q, setQ] = useState('');
  const search = useApi<Page<any>>(q.trim().length >= 2 ? `/api/v1/patients?size=6&q=${encodeURIComponent(q.trim())}` : null);
  const [other, setOther] = useState<any>(null);
  const orders = useApi<Page<any>>(patientId ? `/api/v1/orders?patientId=${patientId}&size=20` : null);
  const collision = !!s.collisionReason || s.identityReason === 'INTRA_STUDY_INCONSISTENCY';
  const ok = patientId && orderNumber && reason.trim().length >= 10;
  async function link() {
    setBusy(true); setErr(null);
    try { await api(`/api/v1/studies/${s.id}/reconciliation/link`, { method: 'POST', body: { patientId, orderNumber, reason } }); toast({ title: 'Study linked', sub: 'Validated by the server and recorded in the audit log.' }); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Link failed'); } finally { setBusy(false); }
  }
  async function doReject() {
    setBusy(true); setErr(null);
    try { await api(`/api/v1/studies/${s.id}/reconciliation/reject`, { method: 'POST', body: { reason: rejectReason } }); setReject(false); toast({ title: 'Study rejected', sub: 'Hidden from all worklists; recorded in the audit log.' }); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Reject failed'); } finally { setBusy(false); }
  }
  const modalities = String(s.modalities).split(',');
  return (
    <section className="card" data-sec="summary" aria-labelledby="res-h"><div className="card-h"><h2 id="res-h">Resolve</h2><span className="small muted">Audited</span></div>
      <div className="card-b stack">
        {err && <div className="alert a-bad small" role="alert"><AlertCircle className="i" /><div className="grow">{err}</div></div>}
        {collision ? <div className="alert a-bad small"><AlertCircle className="i" /><div className="grow">UID collision / inconsistent instances: linking is not allowed. Reject the study and resend correct data.</div></div> : <>
          <ol className="steps">
            <li className={patientId ? 'done' : ''}><div className="stack" style={{ gap: 8 }}><div className="label">Patient</div>
              {s.candidate && <label className="radio-card"><input type="radio" name="rp" checked={patientId === s.candidate.id} onChange={() => { setPatientId(s.candidate.id); setOrderNumber(''); }} />
                <div><div style={{ fontWeight: 500, color: 'var(--n-900)' }}>{s.candidate.family_name.toUpperCase()}, {s.candidate.given_name}</div><div className="mono muted" style={{ fontSize: 12 }}>{s.candidate.value} · {s.candidate.issuer}</div>
                  <div className="check-line ok"><Check className="i" />Exact identifier match</div></div></label>}
              {other && <label className="radio-card"><input type="radio" name="rp" checked={patientId === other.id} onChange={() => { setPatientId(other.id); setOrderNumber(''); }} />
                <div><div style={{ fontWeight: 500, color: 'var(--n-900)' }}>{other.familyName.toUpperCase()}, {other.givenName}</div><div className="mono muted" style={{ fontSize: 12 }}>{other.identifier} · {other.issuer}</div>
                  <div className="check-line bad"><AlertTriangle className="i" />Chosen manually — verify carefully</div></div></label>}
              <Field label="Other patient" help="Search by name or identifier"><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search registered patients" /></Field>
              {search.data?.items.filter((p) => p.id !== s.candidate?.id).map((p) => <button key={p.id} type="button" className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { setOther(p); setPatientId(p.id); setOrderNumber(''); setQ(''); }}>
                {p.familyName.toUpperCase()}, {p.givenName} <span className="mono muted">{p.identifier}</span></button>)}
            </div></li>
            <li className={orderNumber ? 'done' : ''}><div className="stack" style={{ gap: 8 }}><div className="label">Order</div>
              {!patientId ? <p className="small muted">Choose a patient first.</p> : orders.loading ? <Spinner /> : !(orders.data?.items.length) ? <p className="small muted">This patient has no orders.</p> :
                orders.data!.items.map((o) => {
                  const checks: [boolean, string][] = [[modalities.includes(o.modality), `Modality ${o.modality}${modalities.includes(o.modality) ? ' matches' : ` ≠ ${s.modalities}`}`],
                    [o.status !== 'CANCELLED', o.status === 'CANCELLED' ? 'Order cancelled' : 'Order active'], [!o.studyId, o.studyId ? 'Already linked to another study' : 'Not linked yet']];
                  const valid = checks.every((c) => c[0]);
                  return <label key={o.orderNumber} className="radio-card" style={valid ? undefined : { opacity: .75, cursor: 'not-allowed' }}>
                    <input type="radio" name="ro" disabled={!valid} checked={orderNumber === o.orderNumber} onChange={() => setOrderNumber(o.orderNumber)} />
                    <div><div style={{ fontWeight: 500, color: 'var(--n-900)' }}>{o.exam} <span className="mono muted" style={{ fontSize: 12 }}>{o.orderNumber} · {o.accessionNumber}</span></div>
                      {checks.map(([good, t]) => <div key={t} className={`check-line ${good ? 'ok' : 'bad'}`}>{good ? <Check className="i" /> : <X className="i" />}{t}</div>)}</div></label>;
                })}
            </div></li>
            <li className={reason.trim().length >= 10 ? 'done' : ''}><Field label="Reason" req="Required · min 10 characters" help={`${reason.trim().length} / 10 minimum`}>
              <textarea className="textarea" style={{ minHeight: 80 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Issuer missing at modality; identifier and accession verified against the order." /></Field></li>
          </ol>
          <div className="row"><button className="btn btn-primary" disabled={!ok || busy} onClick={link}>{busy ? <Spinner /> : <Link2 className="i" />}Link study</button>
            <button className="btn" onClick={() => setReject(true)}><Ban className="i" />Reject…</button></div>
          <p className="help">The server re-checks every rule before linking. DICOM headers in the PACS are not changed.</p></>}
        {collision && <button className="btn" onClick={() => setReject(true)}><Ban className="i" />Reject…</button>}
      </div>
      <Dialog open={reject} title="Reject this study?" onClose={() => setReject(false)}
        footer={<><button className="btn" onClick={() => setReject(false)}>Cancel</button><button className="btn btn-danger" disabled={rejectReason.trim().length < 10 || busy} onClick={doReject}>Reject study</button></>}>
        <p>The study stays in the PACS but is hidden from all worklists. This is recorded in the audit log.</p>
        <Field label="Reason" req="Required · min 10 characters"><textarea className="textarea" style={{ minHeight: 90 }} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></Field>
      </Dialog>
    </section>
  );
}

/* ================================================================ integrated viewer */
export function Viewer() {
  const { studyId } = useParams();
  const [state, setState] = useState<{ url?: string; warning?: string | null; error?: string }>({});
  const study = useApi<any>(`/api/v1/studies/${studyId}`);
  const [mobileOk, setMobileOk] = useState(() => window.innerWidth >= 768);
  useEffect(() => {
    if (!mobileOk) return;
    api<{ viewerUrl: string; warning: string | null }>(`/api/v1/studies/${studyId}/viewer-launch`, { method: 'POST' })
      .then((r) => setState({ url: r.viewerUrl, warning: r.warning })).catch((e) => setState({ error: (e as Error).message }));
  }, [studyId, mobileOk]);
  const s = study.data;
  return (
    <div className="viewer-page" role="region" aria-label="Image viewer">
      <div className="vbar">
        <Link className="btn btn-sm" to={`/studies/${studyId}`}><ArrowLeft className="i" /><span className="hide-sm">Back to ImageFlow</span></Link>
        <div className="vt"><strong className="ellipsis">{s?.patient ? `${s.patient.familyName.toUpperCase()}, ${s.patient.givenName}` : 'Study'}</strong>
          <span className="s">{s ? `${s.description ?? ''} · ${s.accessionNumber ?? ''} · ${s.modalities}` : 'Loading…'}</span></div>
        <div className="vtools">{state.url && <a className="btn btn-sm hide-sm" href={state.url} target="_blank" rel="noopener"><Maximize2 className="i" />Full screen</a>}</div>
      </div>
      <div className="vnotice"><AlertTriangle className="i" aria-hidden /> Demonstration viewer (OHIF) · synthetic data · NOT for diagnostic use. Images are served through ImageFlow’s authorized gateway.</div>
      {state.warning && <div className="vwarn" role="alert"><AlertCircle className="i" aria-hidden /> {state.warning}</div>}
      {!mobileOk ? (
        <div className="empty" style={{ color: 'var(--v-muted)' }}><h3 style={{ color: 'var(--v-text)' }}>Open the viewer on a small screen?</h3>
          <p>The viewer works best on a tablet or computer. On phones, scrolling, zoom and window/level are expected to work; advanced tools and multi-viewport layouts may not be practical. Landscape is recommended.</p>
          <div className="row" style={{ justifyContent: 'center' }}><Link className="btn" to={`/studies/${studyId}`}>Cancel</Link><button className="btn btn-primary" onClick={() => setMobileOk(true)}>Continue</button></div></div>
      ) : state.error ? (
        <div className="empty" style={{ color: 'var(--v-muted)' }}><div className="ei"><AlertCircle className="i i-20" /></div><h3 style={{ color: 'var(--v-text)' }}>Images not available</h3>
          <p>{state.error}. You may not have access to this study, or it is not available yet.</p><Link className="btn" to="/dashboard">Go home</Link></div>
      ) : state.url ? <iframe title="OHIF medical image viewer (demonstration)" src={state.url} allow="fullscreen" /> :
        <div className="empty" style={{ color: 'var(--v-muted)' }}><Spinner /><p>Opening viewer…</p></div>}
    </div>
  );
}
