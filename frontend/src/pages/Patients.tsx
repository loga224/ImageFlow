import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, Eye, FileText, Image, Plus, Search, Share2, UsersRound } from 'lucide-react';
import { FhirSheet } from '../fhir';
import { useAuth } from '../auth';
import { age, api, ApiError, fmtDate, rel, type Page } from '../api';
import { Badge, Empty, ErrorState, Field, fieldErrors, ListView, PageHead, Sheet, Skeleton, Spinner, StudyBadge, useApi, useToast } from '../ui';
import { OrderSheet } from './Orders';

export interface Patient { id: string; identifier: string; issuer: string; familyName: string; givenName: string; birthDate: string; sex: string; orderCount?: number; lastStudyAt?: string | null }

export function Patients() {
  const { me } = useAuth();
  const canRegister = me!.role === 'ADMIN' || me!.role === 'TECHNICIAN';
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setQuery(q.trim()); setPage(0); }, 250); return () => clearTimeout(t); }, [q]);
  const list = useApi<Page<Patient>>(`/api/v1/patients?page=${page}&size=25${query ? `&q=${encodeURIComponent(query)}` : ''}`);
  const nav = useNavigate();
  return (
    <>
      <PageHead title="Patients" sub={me!.role === 'REFERRING_DOCTOR' ? 'Patients with orders you requested' : 'Fictional patient registry'}
        actions={canRegister && <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus className="i" />Register patient</button>} />
      <div className="toolbar">
        <label className="search"><Search className="i" /><span className="sr-only">Search patients</span>
          <input type="search" placeholder="Name or exact identifier" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <span className="muted small" aria-live="polite">{list.data ? `${list.data.totalItems} patient${list.data.totalItems === 1 ? '' : 's'}` : ''}</span>
      </div>
      {list.loading && !list.data ? <Skeleton /> : list.error ? <div className="card"><ErrorState error={list.error} retry={list.reload} /></div> :
        <ListView rows={list.data!.items} total={list.data!.totalItems} page={page} pages={list.data!.totalPages} onPage={setPage} onRow={(p) => nav(`/patients/${p.id}`)}
          empty={query ? <Empty icon={<Search className="i i-20" />} title={`No match for “${query}”`} text="Search by family or given name, or the exact identifier." />
            : <Empty icon={<UsersRound className="i i-20" />} title="No patients registered" text="Register a fictional patient to start the workflow."
              action={canRegister && <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus className="i" />Register patient</button>} />}
          cols={[
            { h: 'Patient', cell: (p) => <div className="pc"><Link to={`/patients/${p.id}`}>{p.familyName.toUpperCase()}, {p.givenName}</Link><span className="mono">{p.identifier}</span></div> },
            { h: 'Issuer', cls: 'p3', cell: (p) => <span className="mono">{p.issuer}</span> },
            { h: 'Birth date', cls: 'p2', cell: (p) => <>{fmtDate(p.birthDate)} <span className="muted">· {age(p.birthDate)}</span></> },
            { h: 'Sex', cls: 'p3', cell: (p) => p.sex },
            { h: 'Orders', cls: 'p3 r', cell: (p) => <span className="num">{p.orderCount}</span> },
            { h: 'Latest study', cls: 'p2', cell: (p) => p.lastStudyAt ? rel(p.lastStudyAt) : <span className="muted">No studies</span> }]}
          card={(p) => <Link className="lcard" to={`/patients/${p.id}`}><div className="row1"><div><div className="ttl">{p.familyName.toUpperCase()}, {p.givenName}</div>
            <div className="meta"><span className="mono">{p.identifier} · {p.issuer}</span><span>{age(p.birthDate)} · {p.sex}</span><span>{p.orderCount} order{p.orderCount === 1 ? '' : 's'}</span></div></div>
            <ChevronRight className="i" /></div></Link>} />}
      <RegisterSheet open={open} onClose={() => setOpen(false)} onCreated={(p) => nav(`/patients/${p.id}`)} />
    </>
  );
}

function RegisterSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (p: Patient) => void }) {
  const toast = useToast();
  const empty = { identifier: '', issuer: 'IMAGEFLOW-DEMO', familyName: '', givenName: '', birthDate: '', sex: 'M' };
  const [f, setF] = useState(empty);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function submit() {
    const local: Record<string, string> = {};
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(f.identifier)) local.identifier = 'Letters, digits, . _ - only (max 64).';
    if (!f.familyName.trim()) local.familyName = 'Enter a family name.';
    if (!f.givenName.trim()) local.givenName = 'Enter a given name.';
    if (!f.birthDate) local.birthDate = 'Enter the birth date.';
    setErrs(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const p = await api<Patient>('/api/v1/patients', { method: 'POST', body: f });
      toast({ title: `Registered ${p.familyName.toUpperCase()}, ${p.givenName}`, sub: `${p.identifier} · ${p.issuer}` });
      setF(empty); onClose(); onCreated(p);
    } catch (e) {
      const fe = fieldErrors(e);
      if (e instanceof ApiError && e.code === 'duplicate-identifier') fe.identifier = e.message;
      setErrs(Object.keys(fe).length ? fe : { _: (e as Error).message });
    } finally { setBusy(false); }
  }
  return (
    <Sheet open={open} title="Register patient" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner />}Register</button></>}>
      <div className="alert a-neu small"><div className="grow">Use fictional details only. Studies are matched by identifier + issuer exactly — never by name.</div></div>
      {errs._ && <div className="alert a-bad small" role="alert"><div className="grow">{errs._}</div></div>}
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        <Field label="Identifier" req="Required" error={errs.identifier}><input className="input mono" value={f.identifier} onChange={set('identifier')} placeholder="NH10101" aria-invalid={!!errs.identifier} /></Field>
        <Field label="Issuer" req="Required" error={errs.issuer}><input className="input mono" value={f.issuer} onChange={set('issuer')} /></Field>
        <Field label="Family name" req="Required" error={errs.familyName}><input className="input" value={f.familyName} onChange={set('familyName')} autoComplete="off" aria-invalid={!!errs.familyName} /></Field>
        <Field label="Given name" req="Required" error={errs.givenName}><input className="input" value={f.givenName} onChange={set('givenName')} autoComplete="off" aria-invalid={!!errs.givenName} /></Field>
        <Field label="Birth date" req="Required" error={errs.birthDate}><input className="input" type="date" value={f.birthDate} onChange={set('birthDate')} max={new Date().toISOString().slice(0, 10)} aria-invalid={!!errs.birthDate} /></Field>
        <Field label="Sex" req="Required" error={errs.sex}><select className="select" value={f.sex} onChange={set('sex')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option><option value="U">Unknown</option></select></Field>
      </form>
    </Sheet>
  );
}

export function PatientProfile() {
  const { id } = useParams();
  const { me } = useAuth();
  const p = useApi<Patient>(`/api/v1/patients/${id}`);
  const orders = useApi<Page<any>>(me!.role === 'RADIOLOGIST' ? null : `/api/v1/orders?patientId=${id}&size=50`);
  const studies = useApi<Page<any>>(`/api/v1/studies?view=all&patientId=${id}&size=50`);
  const [orderOpen, setOrderOpen] = useState(false);
  const [fhir, setFhir] = useState<string | null>(null);
  if (p.loading && !p.data) return <Skeleton rows={4} />;
  if (p.error) return <div className="card"><ErrorState error={p.error} retry={p.reload} /></div>;
  const pt = p.data!;
  const canOrder = me!.role !== 'RADIOLOGIST';
  return (
    <>
      <div className="card"><div className="card-b"><div className="between">
        <div className="row" style={{ gap: 14, flexWrap: 'nowrap', minWidth: 0 }}>
          <span className="avatar" style={{ width: 48, height: 48, fontSize: 16 }}>{pt.givenName[0]}{pt.familyName[0]}</span>
          <div style={{ minWidth: 0 }}>
            <div className="row"><h1 tabIndex={-1} id="page-title">{pt.familyName.toUpperCase()}, {pt.givenName}</h1><span className="tag">Fictional</span></div>
            <div className="row muted small mt4"><span className="mono">{pt.identifier} · {pt.issuer}</span><span>{fmtDate(pt.birthDate)} · {age(pt.birthDate)}</span><span>Sex {pt.sex}</span></div>
          </div>
        </div>
        <div className="row"><button className="btn" onClick={() => setFhir(`Patient/${pt.id}`)}><Share2 className="i" />FHIR</button>
          {canOrder && <button className="btn btn-primary" onClick={() => setOrderOpen(true)}><Plus className="i" />New order</button>}</div>
      </div></div></div>
      <FhirSheet path={fhir} onClose={() => setFhir(null)} />
      <div className="grid-2-1">
        <section className="stack">
          <h2>Imaging history</h2>
          {studies.loading && !studies.data ? <Skeleton rows={3} /> : studies.error ? <div className="card"><ErrorState error={studies.error} /></div> :
            !studies.data!.items.length ? <div className="card"><Empty icon={<Image className="i i-20" />} title="No studies yet" text="Studies appear once they are received, verified and linked to this patient." /></div> :
            <div className="list-cards">{studies.data!.items.map((s) => (
              <div className="lcard" key={s.id}><div className="row1"><div><div className="ttl">{s.description}</div>
                <div className="meta"><span className="mono">{s.accessionNumber}</span><span>{rel(s.lastReceivedAt)}</span><span className="num">{s.receivedCount} images</span></div></div>
                <div className="row"><StudyBadge s={s} />{s.reportStatus && <Badge status={s.reportStatus} />}</div></div>
                <div className="acts">
                  {s.canViewImages && <Link className="btn btn-sm" to={`/viewer/${s.id}`}><Eye className="i" />View images</Link>}
                  <Link className="btn btn-sm" to={`/studies/${s.id}`}>Details</Link>
                  {(s.reportStatus === 'FINAL' || s.canReport) && <Link className="btn btn-sm" to={`/reports/${s.id}`}><FileText className="i" />Report</Link>}
                </div></div>))}</div>}
        </section>
        {canOrder && <section className="card"><div className="card-h"><h2>Orders</h2></div><div className="card-b">
          {orders.loading && !orders.data ? <div className="skel" style={{ height: 80 }} /> : orders.error ? <ErrorState error={orders.error} /> :
            !orders.data!.items.length ? <p className="muted small">No orders.</p> :
            orders.data!.items.map((o, i) => (
              <div key={o.id}>{i > 0 && <div className="hr" />}<div className="between" style={{ padding: '6px 0' }}>
                <div><div style={{ fontWeight: 500, color: 'var(--n-900)' }}>{o.exam}</div><div className="mono muted" style={{ fontSize: 12 }}>{o.orderNumber} · {o.accessionNumber}</div></div>
                <Badge status={o.status} /></div></div>))}
        </div></section>}
      </div>
      <OrderSheet open={orderOpen} onClose={() => setOrderOpen(false)} patient={pt} onCreated={() => { orders.reload(); }} />
    </>
  );
}
