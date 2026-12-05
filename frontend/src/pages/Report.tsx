import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, ArrowLeft, Eye, FileText, Lock, Save, Share2 } from 'lucide-react';
import { FhirSheet } from '../fhir';
import { useAuth } from '../auth';
import { api, ApiError, fmtDateTime } from '../api';
import { Badge, Dialog, Empty, ErrorState, Field, Skeleton, Spinner, useApi, useToast } from '../ui';

interface Report { id: string; studyId: string; orderNumber: string; status: 'DRAFT' | 'FINAL'; findings: string; impression: string; authorId: string;
  authorName: string; finalizedBy: string | null; finalizedAt: string | null; updatedAt: string; version: number; studyVerified: boolean; disclaimer: string }

export function ReportPage() {
  const { studyId } = useParams();
  const { me } = useAuth();
  const toast = useToast();
  const study = useApi<any>(`/api/v1/studies/${studyId}`);
  const [rep, setRep] = useState<Report | null>(null);
  const [state, setState] = useState<'loading' | 'none' | 'ready' | 'error'>('loading');
  const [loadErr, setLoadErr] = useState<Error | null>(null);
  const [findings, setFindings] = useState('');
  const [impression, setImpression] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [fhir, setFhir] = useState<string | null>(null);
  const dirty = !!rep && rep.status === 'DRAFT' && (findings !== (rep.findings ?? '') || impression !== (rep.impression ?? ''));
  const rad = me!.role === 'RADIOLOGIST';

  function apply(r: Report) { setRep(r); setFindings(r.findings ?? ''); setImpression(r.impression ?? ''); setState('ready'); }
  function load() {
    setState('loading');
    api<Report>(`/api/v1/studies/${studyId}/report`).then(apply)
      .catch((e) => { if (e instanceof ApiError && e.status === 404) setState('none'); else { setLoadErr(e); setState('error'); } });
  }
  useEffect(load, [studyId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    setErr(null);
    try { apply(await api<Report>(`/api/v1/studies/${studyId}/report`, { method: 'POST' })); }
    catch (e) { setErr((e as Error).message); }
  }
  async function save(quiet = false): Promise<Report | null> {
    if (!rep) return null;
    setSaving(true); setErr(null);
    try {
      const r = await api<Report>(`/api/v1/reports/${rep.id}`, { method: 'PUT', body: { findings, impression, version: rep.version } });
      setRep(r); setSaved(new Date().toISOString());
      if (!quiet) toast({ title: 'Draft saved' });
      return r;
    } catch (e) { setErr((e as Error).message); return null; } finally { setSaving(false); }
  }
  // autosave a dirty draft after 4 s of inactivity
  const latest = useRef(save); latest.current = save;
  useEffect(() => { if (!dirty) return; const t = setTimeout(() => latest.current(true), 4000); return () => clearTimeout(t); }, [findings, impression, dirty]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  async function finalize() {
    let r = rep!;
    if (dirty) { const s = await save(true); if (!s) { setConfirm(false); return; } r = s; }
    setSaving(true); setErr(null);
    try { apply(await api<Report>(`/api/v1/reports/${r.id}/finalize`, { method: 'POST', body: { version: r.version } })); setConfirm(false); toast({ title: 'Report finalized', sub: 'It can no longer be edited.' }); }
    catch (e) { setErr((e as Error).message); setConfirm(false); } finally { setSaving(false); }
  }

  const s = study.data;
  if (study.error) return <div className="card"><ErrorState error={study.error} retry={study.reload} /></div>;
  const head = (
    <div className="page-head"><div style={{ minWidth: 0 }}>
      <div className="row"><h1 tabIndex={-1} id="page-title">{s?.description ?? 'Report'}</h1>{rep && <Badge status={rep.status} />}</div>
      <p className="sub row" style={{ gap: '4px 12px' }}>{s?.patient && <span>{s.patient.familyName.toUpperCase()}, {s.patient.givenName} <span className="mono muted">{s.patient.identifier}</span></span>}
        <span className="mono">{s?.accessionNumber}</span>{rep && <span className="mono">{rep.orderNumber}</span>}</p></div>
      <div className="actions"><Link className="btn" to={`/studies/${studyId}`}><ArrowLeft className="i" />Study</Link>
        {s?.canViewImages && <Link className="btn" to={`/viewer/${studyId}`}><Eye className="i" />Images</Link>}</div></div>
  );
  const disclaimer = <div className="alert a-warn small"><AlertTriangle className="i" /><div className="grow">Demonstration report — not a clinical diagnosis. Fictional data.</div></div>;

  if (state === 'loading' || !s) return <>{head}<Skeleton rows={4} /></>;
  if (state === 'error') return <>{head}<div className="card"><ErrorState error={loadErr!} retry={load} /></div></>;
  if (state === 'none') return <>{head}{disclaimer}<div className="card">
    {rad && s.canReport ? <Empty icon={<FileText className="i i-20" />} title="No report yet" text="Create a draft report for this verified study." action={<button className="btn btn-primary" onClick={create}><FileText className="i" />Create report</button>} />
      : <Empty icon={<FileText className="i i-20" />} title="No final report yet" text={rad ? 'Reports can only be written for matched studies whose completeness is verified.' : 'The report will appear here once a radiologist finalizes it.'} />}
    {err && <div className="card-b"><div className="alert a-bad small" role="alert"><AlertCircle className="i" /><div className="grow">{err}</div></div></div>}</div></>;

  const r = rep!;
  if (r.status === 'FINAL' || !rad || r.authorId !== me!.id) return (
    <>{head}{disclaimer}
      <article className="card report-final"><div className="card-h"><h2>Radiology report</h2><span className="row" style={{ gap: 10 }}>
        {r.status === 'FINAL' && <button className="btn btn-sm" onClick={() => setFhir(`DiagnosticReport/${r.id}`)}><Share2 className="i" />FHIR</button>}
        <span className="small muted row gap4"><Lock className="i" />{r.status === 'FINAL' ? 'Final · read-only' : 'Draft (another radiologist)'}</span></span></div>
        <div className="card-b stack">
          <section><h3 className="label">Findings</h3><p style={{ whiteSpace: 'pre-wrap' }}>{r.findings || <em className="muted">(empty)</em>}</p></section>
          <section><h3 className="label">Impression</h3><p style={{ whiteSpace: 'pre-wrap' }}>{r.impression || <em className="muted">(empty)</em>}</p></section>
          <div className="hr" />
          <dl className="kv small"><dt>Author</dt><dd>{r.authorName}</dd>{r.finalizedAt && <><dt>Finalized</dt><dd>{r.finalizedBy} · {fmtDateTime(r.finalizedAt)}</dd></>}<dt>Order</dt><dd className="mono">{r.orderNumber}</dd></dl>
        </div></article>
      <FhirSheet path={fhir} onClose={() => setFhir(null)} /></>
  );

  return (
    <>{head}{disclaimer}
      {!r.studyVerified && <div className="alert a-bad small"><AlertCircle className="i" /><div className="grow">This study is no longer verified/matched. The report cannot be finalized.</div></div>}
      {err && <div className="alert a-bad small" role="alert"><AlertCircle className="i" /><div className="grow">{err}{err.includes('elsewhere') && <> <button className="link-btn" onClick={load}>Reload</button></>}</div></div>}
      <div className="card"><div className="card-b stack">
        <Field label="Findings" req="Required to finalize"><textarea className="textarea" style={{ minHeight: 200 }} maxLength={20000} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="Describe the findings (fictional)." /></Field>
        <Field label="Impression" req="Required to finalize"><textarea className="textarea" style={{ minHeight: 110 }} maxLength={20000} value={impression} onChange={(e) => setImpression(e.target.value)} /></Field>
        <div className="between"><span className="small muted" aria-live="polite">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : saved ? `Saved ${fmtDateTime(saved)}` : `Draft · version ${r.version}`}</span>
          <div className="row"><button className="btn" onClick={() => save()} disabled={!dirty || saving}>{saving ? <Spinner /> : <Save className="i" />}Save draft</button>
            <button className="btn btn-primary" disabled={!r.studyVerified || !findings.trim() || !impression.trim() || saving} onClick={() => setConfirm(true)}><Lock className="i" />Finalize…</button></div></div>
      </div></div>
      <Dialog open={confirm} title="Finalize this report?" onClose={() => setConfirm(false)}
        footer={<><button className="btn" onClick={() => setConfirm(false)}>Cancel</button><button className="btn btn-primary" onClick={finalize} disabled={saving}>{saving && <Spinner />}Finalize report</button></>}>
        <p>A final report is signed with your name and cannot be edited afterwards. The referring doctor will be able to read it.</p>
      </Dialog>
    </>
  );
}
