import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Loader2, RefreshCw, X } from 'lucide-react';
import { api, ApiError } from './api';

/* ---------------------------------------------------------------- data loading */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) { setLoading(false); return; }
    const ctl = new AbortController();
    setLoading(true); setError(null);
    api<T>(path, { signal: ctl.signal }).then((d) => setData(d)).catch((e) => { if (e.name !== 'AbortError') setError(e); }).finally(() => setLoading(false));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

/* ---------------------------------------------------------------- status language (UI_UX_DESIGN Â§5) */
const STATUS: Record<string, [string, string]> = {
  RECEIVING: ['Receiving', 'info'], AWAITING_VERIFICATION: ['Awaiting verification', 'warn'], VERIFIED_COMPLETE: ['Verified complete', 'ok'],
  INCOMPLETE: ['Incomplete', 'bad'], CONFLICT: ['Conflict', 'bad'], MISSING_IN_PACS: ['Missing in PACS', 'bad'],
  PENDING: ['Matchingâ€¦', 'neu'], MATCHED: ['Linked', 'ok'], UNMATCHED: ['Unmatched', 'att'], REJECTED: ['Rejected', 'neu'],
  AVAILABLE: ['Available', 'ok'], SCHEDULED: ['Scheduled', 'info'], IN_PROGRESS: ['In progress', 'info'], IMAGES_AVAILABLE: ['Images available', 'ok'],
  REPORTED: ['Reported', 'ok'], CANCELLED: ['Cancelled', 'neu'], DRAFT: ['Draft', 'warn'], FINAL: ['Final', 'ok'], NONE: ['Not started', 'neu'],
  UP: ['Operational', 'ok'], DEGRADED: ['Degraded', 'warn'], DOWN: ['Down', 'bad'], ACTIVE: ['Active', 'ok'], DISABLED: ['Disabled', 'neu'], LOCKED: ['Locked', 'bad']
};
export const REASON: Record<string, string> = {
  MISSING_ISSUER: 'Missing issuer', UNKNOWN_PATIENT: 'Unknown patient', DEMOGRAPHIC_MISMATCH: 'Demographic conflict', ACCESSION_PATIENT_MISMATCH: 'Accession of another patient',
  MODALITY_MISMATCH: 'Modality mismatch', ORDER_ALREADY_LINKED: 'Order already linked', ORDER_CANCELLED: 'Order cancelled', STUDY_UID_COLLISION: 'Study UID collision',
  SOP_UID_COLLISION: 'SOP UID collision', MISSING_ACCESSION: 'Missing accession', UNKNOWN_ACCESSION: 'Unknown accession', MISSING_PATIENT_ID: 'Missing patient ID',
  INTRA_STUDY_INCONSISTENCY: 'Inconsistent instances', DUPLICATE_PATIENT_IDENTIFIER: 'Duplicate identifier', TRANSMISSION_FAILED: 'Transmission failed',
  TRANSMISSION_ABANDONED: 'No transmission result', MISSING_INSTANCES: 'Missing instances', MISSING_SERIES: 'Missing series', NO_MANIFEST: 'No manifest',
  NO_MANIFEST_STABLE: 'No manifest (stable)', WAITING_FOR_INSTANCES: 'Waiting for instances', UNEXPECTED_INSTANCE: 'Unexpected instance', SERIES_MISMATCH: 'Series mismatch',
  UID_COLLISION: 'UID collision', RECONCILED: 'Linked manually', REJECTED_BY_USER: 'Rejected'
};
export function Badge({ status, label }: { status: string; label?: string }) {
  const [text, fam] = STATUS[status] ?? [status, 'neu'];
  const Icon = fam === 'bad' ? AlertCircle : fam === 'warn' ? Clock : fam === 'att' ? AlertTriangle : null;
  return <span className={`badge b-${fam} ${status === 'RECEIVING' ? 'live' : ''}`}>{Icon ? <Icon className="i" aria-hidden /> : <span className="d" />}{label ?? text}</span>;
}
export function ReasonBadge({ reason }: { reason?: string | null }) {
  if (!reason) return null;
  const att = ['MISSING_ISSUER', 'UNKNOWN_PATIENT', 'MISSING_ACCESSION', 'UNKNOWN_ACCESSION', 'MISSING_PATIENT_ID'].includes(reason);
  return <span className={`badge ${att ? 'b-att' : 'b-bad'}`}>{att ? <AlertTriangle className="i" aria-hidden /> : <AlertCircle className="i" aria-hidden />}{REASON[reason] ?? reason}</span>;
}
export function StudyBadge({ s }: { s: { identityState?: string; completenessState?: string } }) {
  if (s.identityState && s.identityState !== 'MATCHED') return <Badge status={s.identityState} />;
  if (s.completenessState === 'VERIFIED_COMPLETE') return <Badge status="AVAILABLE" />;
  return <Badge status={s.completenessState ?? 'PENDING'} />;
}

/* ---------------------------------------------------------------- page scaffolding */
export function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1 tabIndex={-1} id="page-title">{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return <div className="empty">{icon && <div className="ei">{icon}</div>}<h3>{title}</h3>{text && <p>{text}</p>}{action}</div>;
}
export function ErrorState({ error, retry }: { error: ApiError | Error; retry?: () => void }) {
  return (
    <div className="empty err" role="alert">
      <div className="ei"><AlertCircle className="i i-20" aria-hidden /></div>
      <h3>{(error as ApiError).status === 404 ? 'Not found' : 'Couldnâ€™t load this'}</h3>
      <p>{error.message}</p>
      {retry && <button className="btn" onClick={retry}><RefreshCw className="i" aria-hidden />Retry</button>}
    </div>
  );
}
export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card" aria-busy="true">
      <span className="sr-only" role="status">Loadingâ€¦</span>
      {Array.from({ length: rows }).map((_, i) => <div className="skel-row" key={i}><div className="skel" /><div className="skel" /><div className="skel" /><div className="skel" /></div>)}
    </div>
  );
}
export function Spinner() { return <Loader2 className="i spin" aria-hidden />; }

export interface Col<T> { h: ReactNode; cls?: string; cell: (r: T) => ReactNode }
/** Table on â‰¥768 px, cards below (same data and actions) â€” RESPONSIVE_DESIGN_PLAN Â§2. */
export function ListView<T>({ rows, cols, card, onRow, empty, total, page, pages, onPage }: {
  rows: T[]; cols: Col<T>[]; card: (r: T) => ReactNode; onRow?: (r: T) => void; empty: ReactNode;
  total?: number; page?: number; pages?: number; onPage?: (p: number) => void;
}) {
  if (!rows.length) return <div className="card">{empty}</div>;
  return (
    <>
      <div className="card desk-only">
        <div className="table-wrap" data-scroll-x>
          <table className="tbl">
            <thead><tr>{cols.map((c, i) => <th key={i} scope="col" className={c.cls}>{c.h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} onClick={(e) => { if (onRow && !(e.target as HTMLElement).closest('a,button')) onRow(r); }}>
                  {cols.map((c, j) => <td key={j} className={c.cls}>{c.cell(r)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {onPage && <Pager total={total ?? rows.length} page={page ?? 0} pages={pages ?? 1} onPage={onPage} />}
      </div>
      <div className="list-cards mob-only">
        {rows.map((r, i) => <div key={i}>{card(r)}</div>)}
        {onPage && <Pager total={total ?? rows.length} page={page ?? 0} pages={pages ?? 1} onPage={onPage} />}
      </div>
    </>
  );
}
function Pager({ total, page, pages, onPage }: { total: number; page: number; pages: number; onPage: (p: number) => void }) {
  return (
    <div className="pager">
      <span>{total} result{total === 1 ? '' : 's'} Â· page {page + 1} of {Math.max(pages, 1)}</span>
      <span className="row">
        <button className="btn btn-sm" disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</button>
        <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}
export function Chips({ items, active, onPick, label }: { items: { key: string; label: string; count?: number }[]; active: string; onPick: (k: string) => void; label: string }) {
  return (
    <div className="chips" data-scroll-x role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.key} className="chip" aria-pressed={it.key === active} onClick={() => onPick(it.key)}>
          {it.label}{it.count != null && <span className="c">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- overlays */
function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLElement | null>(null);
  // callers usually pass an inline onClose; keep it in a ref so parent re-renders do not re-run the trap (which would
  // restore focus to the opener while the overlay is still open)
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const t = setTimeout(() => (el?.querySelector<HTMLElement>('input:not([type=hidden]),select,textarea,button.btn-primary') ?? el)?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab' && el) {
        const f = el.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])');
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open]);
  return ref;
}
export function Sheet({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return (
    <>
      <div className="backdrop show" onClick={onClose} />
      <section className="sheet show" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabIndex={-1} ref={ref as never}>
        <div className="sheet-h"><h2 id="sheet-title">{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X className="i i-18" /></button></div>
        <div className="sheet-b">{children}</div>
        <div className="sheet-f">{footer}</div>
      </section>
    </>
  );
}
export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return (
    <>
      <div className="backdrop show" onClick={onClose} />
      <section className="dialog show" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1} ref={ref as never}>
        <div className="dh"><h2 id="dialog-title">{title}</h2></div>
        <div className="db">{children}</div>
        <div className="df">{footer}</div>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- toasts */
type Toast = { id: number; title: string; sub?: string; error?: boolean };
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    if (!t.error) setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast" role={t.error ? 'alert' : 'status'}>
            {t.error ? <AlertCircle className="i i-18" /> : <CheckCircle2 className="i i-18" />}
            <div className="grow"><div>{t.title}</div>{t.sub && <div className="tsub">{t.sub}</div>}</div>
            <button className="icon-btn" style={{ color: '#fff', width: 28, height: 28 }} aria-label="Dismiss" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))}><X className="i" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------------------------------------------------------------- forms */
export function Field({ label, req, error, help, children }: { label: string; req?: string; error?: string; help?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}{req && <span className="req">{req}</span>}</span>
      {children}
      {help && !error && <span className="help">{help}</span>}
      {error && <span className="err" role="alert"><AlertCircle className="i" aria-hidden />{error}</span>}
    </label>
  );
}
export function fieldErrors(e: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (e instanceof ApiError) for (const f of e.fieldErrors) out[f.field] = f.message;
  return out;
}
