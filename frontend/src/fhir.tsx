import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { Sheet, Spinner } from './ui';

export interface FhirResult { status: number; json: any; text: string }

/** GET a FHIR path (same-origin session). Returns status + pretty JSON text; never throws on HTTP errors. */
export async function fhirGet(path: string, signal?: AbortSignal): Promise<FhirResult> {
  const res = await fetch(`/fhir/${path.replace(/^\/+/, '')}`, { credentials: 'same-origin', headers: { Accept: 'application/fhir+json' }, signal });
  const raw = await res.text();
  let json: any = null;
  try { json = JSON.parse(raw); } catch { /* keep raw */ }
  return { status: res.status, json, text: json ? JSON.stringify(json, null, 2) : raw };
}

export function CopyButton({ text, label = 'Copy JSON' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1800);
  }
  return <button type="button" className="btn btn-sm" onClick={copy} aria-live="polite">{done ? <Check className="i" /> : <Copy className="i" />}{done ? 'Copied' : label}</button>;
}

export function JsonView({ text, label }: { text: string; label: string }) {
  return <pre className="json-view" data-scroll-x tabIndex={0} aria-label={label}>{text}</pre>;
}

/** Side sheet showing the FHIR R4 JSON of one resource (e.g. "Patient/<id>"). */
export function FhirSheet({ path, onClose }: { path: string | null; onClose: () => void }) {
  const [r, setR] = useState<FhirResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    const ctl = new AbortController();
    setR(null); setErr(null);
    fhirGet(path, ctl.signal).then(setR).catch((e) => { if (e.name !== 'AbortError') setErr('Cannot reach ImageFlow.'); });
    return () => ctl.abort();
  }, [path]);
  const type = path?.split('/')[0] ?? '';
  return (
    <Sheet open={!!path} title={`FHIR R4 ${type}`} onClose={onClose}
      footer={<>{r && <CopyButton text={r.text} />}<a className="btn" href={`/fhir/${path}?_pretty=true`} target="_blank" rel="noopener"><ExternalLink className="i" />Open raw</a>
        <button className="btn btn-primary" onClick={onClose}>Close</button></>}>
      <div className="stack" style={{ gap: 10 }}>
        <p className="small muted">Read-only HL7 FHIR R4 representation served by ImageFlow at <span className="mono">/fhir/{path}</span>. The same access rules as the application apply.</p>
        {err && <div className="alert a-bad small" role="alert"><div className="grow">{err}</div></div>}
        {!r && !err ? <Spinner /> : r && <>
          {r.status !== 200 && <div className="alert a-att small" role="alert"><div className="grow">HTTP {r.status}: {r.json?.issue?.[0]?.diagnostics ?? 'request failed'}</div></div>}
          <JsonView text={r.text} label={`FHIR ${type} JSON`} />
        </>}
      </div>
    </Sheet>
  );
}
