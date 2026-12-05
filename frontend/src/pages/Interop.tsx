import { useEffect, useState, type FormEvent } from 'react';
import { Play, Share2 } from 'lucide-react';
import { CopyButton, fhirGet, JsonView, type FhirResult } from '../fhir';
import { ErrorState, Field, PageHead, Skeleton, Spinner } from '../ui';

const TYPES = ['Patient', 'ImagingStudy', 'DiagnosticReport'];

/** Lightweight FHIR R4 explorer: capability summary + read/search against ImageFlow's own /fhir endpoint. */
export function Interop() {
  const [cap, setCap] = useState<FhirResult | null>(null);
  const [capErr, setCapErr] = useState<Error | null>(null);
  const [type, setType] = useState('Patient');
  const [query, setQuery] = useState('_count=5');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ path: string; r: FhirResult } | null>(null);
  useEffect(() => { fhirGet('metadata').then(setCap).catch((e) => setCapErr(e)); }, []);

  async function run(path: string) {
    setBusy(true);
    try { setRes({ path, r: await fhirGet(path) }); } finally { setBusy(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim().replace(/^\?/, '');
    run(q.startsWith('/') || /^[A-Za-z0-9\-.]{1,64}$/.test(q) && !q.includes('=') ? `${type}/${q.replace(/^\//, '')}` : `${type}${q ? `?${q}` : ''}`);
  }
  const resources: any[] = cap?.json?.rest?.[0]?.resource ?? [];
  const total = res?.r.json?.resourceType === 'Bundle' ? res.r.json.total : null;
  return (
    <>
      <PageHead title="Interoperability" sub="Read-only HL7 FHIR R4 API at /fhir — Patient, ImagingStudy and DiagnosticReport generated from ImageFlow data. Same access rules as the application." />
      <div className="grid-2-1">
        <section className="card" aria-labelledby="q-h"><div className="card-h"><h2 id="q-h">Query the FHIR API</h2></div><div className="card-b stack">
          <form className="stack" onSubmit={submit}>
            <div className="form-grid">
              <Field label="Resource type"><select className="select" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Search parameters or id" help="e.g. family=kum · identifier=NH10025 · patient=<id> · status=final · or a resource id">
                <input className="input mono" value={query} onChange={(e) => setQuery(e.target.value)} autoCapitalize="none" spellCheck={false} /></Field>
            </div>
            <div className="row"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : <Play className="i" />}Run</button>
              {['Patient?_count=5', 'ImagingStudy?_count=5', 'DiagnosticReport?status=final', 'metadata'].map((p) =>
                <button key={p} type="button" className="chip" onClick={() => run(p)}>{p}</button>)}</div>
          </form>
          {res && <div className="stack" style={{ gap: 8 }}>
            <div className="between"><span className="small"><span className="mono">GET /fhir/{res.path}</span> · HTTP {res.r.status}{total != null ? ` · ${total} match${total === 1 ? '' : 'es'}` : ''}</span>
              <CopyButton text={res.r.text} /></div>
            <JsonView text={res.r.text} label="FHIR response JSON" />
          </div>}
        </div></section>
        <section className="card" aria-labelledby="cap-h"><div className="card-h"><h2 id="cap-h">Capability</h2><Share2 className="i muted" aria-hidden /></div><div className="card-b">
          {capErr ? <ErrorState error={capErr} /> : !cap ? <Skeleton rows={3} /> : <div className="stack" style={{ gap: 12 }}>
            <dl className="kv small"><dt>FHIR version</dt><dd>{cap.json?.fhirVersion}</dd><dt>Format</dt><dd>{(cap.json?.format ?? []).join(', ')}</dd>
              <dt>Interactions</dt><dd>read, search-type</dd></dl>
            {resources.map((r) => <div key={r.type}><div style={{ fontWeight: 600, color: 'var(--n-900)' }}>{r.type}</div>
              <div className="small muted">{(r.searchParam ?? []).map((p: any) => p.name).join(' · ')}</div></div>)}
            <p className="help">Not a complete FHIR server and not a conformance claim. Drafts, incomplete and unmatched studies are never exposed.</p>
          </div>}
        </div></section>
      </div>
    </>
  );
}
