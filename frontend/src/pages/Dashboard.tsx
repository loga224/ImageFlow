import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronRight, ClipboardList, Clock, Database, FileText, GitMerge, Image, Inbox, List, Pencil, RefreshCw, Server, UsersRound } from 'lucide-react';
import { useAuth } from '../auth';
import { dicomName, fmtDateTime, rel, type Page } from '../api';
import { Badge, Empty, ErrorState, ListView, PageHead, ReasonBadge, Skeleton, StudyBadge, useApi } from '../ui';

type Dash = Record<string, number | string>;
function Tile({ label, value, ctx, to, icon, fam }: { label: string; value: number | string | undefined; ctx: string; to: string; icon: ReactNode; fam: string }) {
  return (
    <Link className="tile" to={to}>
      <span className="t-label"><span className={`t-ic b-${fam}`}>{icon}</span>{label}</span>
      <span className="t-val">{value ?? '—'}</span><span className="t-ctx">{ctx}</span>
    </Link>
  );
}

export function Dashboard() {
  const { me } = useAuth();
  const role = me!.role;
  const dash = useApi<Dash>('/api/v1/dashboard');
  const status = useApi<any>(role === 'ADMIN' || role === 'TECHNICIAN' ? '/api/v1/system/status' : null);
  const queuePath = role === 'RADIOLOGIST' ? '/api/v1/studies?view=ready&size=5' : role === 'REFERRING_DOCTOR' ? '/api/v1/orders?size=5'
    : role === 'ADMIN' ? '/api/v1/studies?view=reconciliation&size=5' : '/api/v1/studies?view=attention&size=5';
  const queue = useApi<Page<any>>(queuePath);
  const activity = useApi<any[]>('/api/v1/activity?limit=8');
  const d = dash.data ?? {};
  const tiles: Record<string, ReactNode[]> = {
    ADMIN: [
      <Tile key="1" label="Needs reconciliation" value={d.reconciliationQueue} ctx="Unmatched or conflicting studies" to="/reconciliation" icon={<GitMerge className="i" />} fam="att" />,
      <Tile key="2" label="Verified studies" value={d.studiesVerified} ctx={`${d.studiesReceived ?? '—'} received in total`} to="/worklist" icon={<CheckCircle2 className="i" />} fam="ok" />,
      <Tile key="3" label="Incomplete studies" value={d.studiesIncomplete} ctx={`${d.studiesAwaiting ?? 0} awaiting verification`} to="/worklist" icon={<AlertCircle className="i" />} fam="bad" />,
      <Tile key="4" label="Registered patients" value={d.patients} ctx={`${d.ordersOpen ?? '—'} open orders · ${d.reportsFinal ?? 0} final reports`} to="/patients" icon={<UsersRound className="i" />} fam="neu" />],
    TECHNICIAN: [
      <Tile key="1" label="Scheduled orders" value={d.ordersScheduled} ctx="Ready for the simulator" to="/orders" icon={<ClipboardList className="i" />} fam="info" />,
      <Tile key="2" label="Receiving now" value={d.studiesReceiving} ctx={`${d.studiesAwaiting ?? 0} awaiting verification`} to="/worklist" icon={<Inbox className="i" />} fam="info" />,
      <Tile key="3" label="Incomplete studies" value={d.studiesIncomplete} ctx="Resend the job to recover" to="/worklist" icon={<AlertCircle className="i" />} fam="bad" />,
      <Tile key="4" label="Needs reconciliation" value={d.reconciliationQueue} ctx="Identity could not be matched" to="/reconciliation" icon={<GitMerge className="i" />} fam="att" />],
    RADIOLOGIST: [
      <Tile key="1" label="Ready to report" value={d.readyToReport} ctx="Verified, linked studies" to="/worklist" icon={<List className="i" />} fam="info" />,
      <Tile key="2" label="My drafts" value={d.myDrafts} ctx="Unfinished reports" to="/worklist" icon={<Pencil className="i" />} fam="warn" />,
      <Tile key="3" label="Finalized today" value={d.finalizedToday} ctx="Reports you signed today" to="/worklist" icon={<CheckCircle2 className="i" />} fam="ok" />,
      <Tile key="4" label="Final reports" value={d.reportsFinal} ctx="All radiologists" to="/worklist" icon={<FileText className="i" />} fam="neu" />],
    REFERRING_DOCTOR: [
      <Tile key="1" label="Scheduled" value={d.ordersSCHEDULED} ctx="Waiting for imaging" to="/orders" icon={<Clock className="i" />} fam="info" />,
      <Tile key="2" label="Images available" value={(Number(d.ordersIN_PROGRESS ?? 0) + Number(d.ordersIMAGES_AVAILABLE ?? 0)) || 0} ctx="Imaging done or under way" to="/orders" icon={<Image className="i" />} fam="info" />,
      <Tile key="3" label="Reported" value={d.ordersREPORTED} ctx="Final report available" to="/orders" icon={<CheckCircle2 className="i" />} fam="ok" />,
      <Tile key="4" label="All my orders" value={d.ordersTotal} ctx="Including cancelled" to="/orders" icon={<ClipboardList className="i" />} fam="neu" />]
  };
  const first = me!.displayName.replace(/^Dr\.\s*/, '').split(' ')[0];
  const s = status.data;
  return (
    <>
      <PageHead title={`Hello, ${first}`} sub={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())} />
      {(role === 'ADMIN' || role === 'TECHNICIAN') && (
        <div className="status-strip" aria-label="Integration status" aria-busy={status.loading}>
          {status.error ? <span className="si"><AlertCircle className="i" />Status unavailable</span> : !s ? <span className="si muted">Checking PACS…</span> : <>
            <span className="si"><Server className="i" />PACS (Orthanc {s.pacs.version ?? ''}) <Badge status={s.pacs.status} /></span>
            <span className="si"><RefreshCw className="i" />Last poll {rel(s.ingestion.lastSuccessAt)}</span>
            <span className="si"><Database className="i" />{s.pacs.studies ?? '—'} studies · {s.pacs.instances ?? '—'} instances · {s.pacs.diskMB ?? '—'} MB</span>
            {s.ingestion.lastError && <span className="si" style={{ color: 'var(--bad-fg)' }}><AlertCircle className="i" />{s.ingestion.lastError}</span>}
            {role === 'ADMIN' && <Link to="/settings" className="si" style={{ marginLeft: 'auto' }}>Details <ChevronRight className="i" /></Link>}
          </>}
        </div>
      )}
      <section aria-label="Key figures">
        {dash.error ? <div className="card"><ErrorState error={dash.error} retry={dash.reload} /></div> : <div className="tiles">{tiles[role]}</div>}
      </section>
      <div className="grid-2-1">
        <section className="stack">
          <div className="between"><h2>{role === 'RADIOLOGIST' ? 'Ready to report' : role === 'REFERRING_DOCTOR' ? 'My recent orders' : role === 'ADMIN' ? 'Reconciliation queue' : 'Needs attention'}</h2>
            <Link to={role === 'REFERRING_DOCTOR' ? '/orders' : role === 'ADMIN' ? '/reconciliation' : '/worklist'} className="small">View all <ChevronRight className="i" /></Link></div>
          {queue.loading && !queue.data ? <Skeleton rows={4} /> : queue.error ? <div className="card"><ErrorState error={queue.error} retry={queue.reload} /></div> :
            role === 'REFERRING_DOCTOR' ? <OrderQueue rows={queue.data!.items} /> : <StudyQueue rows={queue.data!.items} />}
        </section>
        <section className="card" aria-labelledby="act-h">
          <div className="card-h"><h2 id="act-h">Recent activity</h2></div>
          <div className="card-b">
            {activity.loading && !activity.data ? <div className="skel" style={{ height: 120 }} /> : activity.error ? <ErrorState error={activity.error} /> :
              !activity.data!.length ? <p className="muted small">No activity yet.</p> :
              <ul className="timeline">{activity.data!.map((a, i) => (
                <li key={i}><span className={`tdot ${a.outcome === 'DENIED' || String(a.detail).includes('CONFLICT') || String(a.detail).startsWith('UNMATCHED') ? 'bad' : 'acc'}`} />
                  <div><div className="tt small">{humanAction(a)}</div><div className="tm">{a.actor ? `${a.actor} · ` : ''}<time title={fmtDateTime(a.at)}>{rel(a.at)}</time></div></div></li>))}</ul>}
          </div>
        </section>
      </div>
    </>
  );
}

function humanAction(a: any): string {
  const what = String(a.action).replace(/_/g, ' ').toLowerCase();
  const obj = a.accession ? ` · ${a.study_description ?? 'study'} ${a.accession}` : a.object_type ? ` · ${String(a.object_type).toLowerCase()}` : '';
  const det = a.detail && !String(a.detail).startsWith('fields') ? ` (${String(a.detail).replace(/_/g, ' ').toLowerCase()})` : '';
  return what.charAt(0).toUpperCase() + what.slice(1) + obj + det;
}

function StudyQueue({ rows }: { rows: any[] }) {
  return <ListView rows={rows} empty={<Empty icon={<CheckCircle2 className="i i-20" />} title="Nothing waiting" text="New work appears here automatically." />}
    cols={[
      { h: 'Study', cell: (s) => <div className="pc"><Link to={`/studies/${s.id}`}>{s.description ?? 'Study'}</Link><span className="mono">{s.accessionNumber ?? '—'}</span></div> },
      { h: 'Patient', cell: (s) => s.patient ? `${s.patient.familyName.toUpperCase()}, ${s.patient.givenName}` : <span className="muted">{dicomName(s.dicomPatientName)} (as received)</span> },
      { h: 'Status', cell: (s) => <span className="row gap4"><StudyBadge s={s} />{s.identityState !== 'MATCHED' && <ReasonBadge reason={s.identityReason} />}</span> },
      { h: 'Received', cls: 'p3', cell: (s) => rel(s.lastReceivedAt) }]}
    card={(s) => <Link className="lcard" to={`/studies/${s.id}`}><div className="row1"><div><div className="ttl">{s.description ?? 'Study'}</div>
      <div className="meta"><span className="mono">{s.accessionNumber}</span><span>{rel(s.lastReceivedAt)}</span></div></div><StudyBadge s={s} /></div></Link>} />;
}

function OrderQueue({ rows }: { rows: any[] }) {
  return <ListView rows={rows} empty={<Empty icon={<ClipboardList className="i i-20" />} title="No orders yet" text="Orders you request appear here." />}
    cols={[
      { h: 'Order', cell: (o) => <div className="pc"><span style={{ fontWeight: 500, color: 'var(--n-900)' }}>{o.orderNumber}</span><span className="mono">{o.accessionNumber}</span></div> },
      { h: 'Patient', cell: (o) => <Link to={`/patients/${o.patientId}`}>{o.familyName.toUpperCase()}, {o.givenName}</Link> },
      { h: 'Exam', cell: (o) => o.exam }, { h: 'Status', cell: (o) => <Badge status={o.status} /> }]}
    card={(o) => <Link className="lcard" to={o.studyId ? `/studies/${o.studyId}` : `/patients/${o.patientId}`}><div className="row1"><div><div className="ttl">{o.familyName.toUpperCase()}, {o.givenName}</div>
      <div className="meta"><span>{o.exam}</span><span className="mono">{o.accessionNumber}</span></div></div><Badge status={o.status} /></div></Link>} />;
}
