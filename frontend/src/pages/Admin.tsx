import { useState } from 'react';
import { Database, Plus, RefreshCw, Server, ShieldCheck, UserCog } from 'lucide-react';
import { useAuth } from '../auth';
import { api, fmtDateTime, rel, ROLE_LABEL, type Role } from '../api';
import { Badge, Empty, ErrorState, Field, fieldErrors, ListView, PageHead, Sheet, Skeleton, Spinner, useApi, useToast } from '../ui';

const ROLES = Object.keys(ROLE_LABEL) as Role[];
interface User { id: string; username: string; display_name: string; role: Role; enabled: boolean; last_login_at: string | null; locked_until: string | null }

export function UsersPage() {
  const { me } = useAuth();
  const users = useApi<User[]>('/api/v1/users');
  const [edit, setEdit] = useState<User | null>(null);
  const [add, setAdd] = useState(false);
  return (
    <>
      <PageHead title="Users" sub="Demonstration accounts and roles. Every change is audited."
        actions={<button className="btn btn-primary" onClick={() => setAdd(true)}><Plus className="i" />Add user</button>} />
      {users.loading && !users.data ? <Skeleton /> : users.error ? <div className="card"><ErrorState error={users.error} retry={users.reload} /></div> :
        <ListView rows={users.data!} onRow={setEdit} empty={<Empty icon={<UserCog className="i i-20" />} title="No users" />}
          cols={[
            { h: 'Name', cell: (u) => <div className="pc"><button className="link-btn" onClick={(e) => { e.stopPropagation(); setEdit(u); }}>{u.display_name}</button><span className="mono">{u.username}</span></div> },
            { h: 'Role', cell: (u) => ROLE_LABEL[u.role] },
            { h: 'Status', cell: (u) => <Badge status={!u.enabled ? 'DISABLED' : u.locked_until && new Date(u.locked_until) > new Date() ? 'LOCKED' : 'ACTIVE'} /> },
            { h: 'Last sign-in', cls: 'p2', cell: (u) => u.last_login_at ? <time title={fmtDateTime(u.last_login_at)}>{rel(u.last_login_at)}</time> : <span className="muted">Never</span> }]}
          card={(u) => <button className="lcard" style={{ textAlign: 'left', width: '100%', font: 'inherit' }} onClick={() => setEdit(u)}><div className="row1"><div>
            <div className="ttl">{u.display_name}{u.id === me!.id && ' (you)'}</div><div className="meta"><span className="mono">{u.username}</span><span>{ROLE_LABEL[u.role]}</span></div></div>
            <Badge status={u.enabled ? 'ACTIVE' : 'DISABLED'} /></div></button>} />}
      <AddUser open={add} onClose={() => setAdd(false)} onDone={users.reload} />
      <EditUser user={edit} self={edit?.id === me!.id} onClose={() => setEdit(null)} onDone={users.reload} />
    </>
  );
}

function AddUser({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const blank = { username: '', displayName: '', role: 'TECHNICIAN', temporaryPassword: '' };
  const [f, setF] = useState(blank);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErrs({});
    try { await api('/api/v1/users', { method: 'POST', body: f }); toast({ title: `User ${f.username} created` }); setF(blank); onClose(); onDone(); }
    catch (e) { const fe = fieldErrors(e); setErrs(Object.keys(fe).length ? fe : { _: (e as Error).message }); } finally { setBusy(false); }
  }
  return (
    <Sheet open={open} title="Add user" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy && <Spinner />}Create user</button></>}>
      {errs._ && <div className="alert a-bad small" role="alert"><div className="grow">{errs._}</div></div>}
      <div className="stack">
        <Field label="Username" req="Required" error={errs.username} help="3–64 lowercase letters, digits, . _ -"><input className="input mono" value={f.username} autoCapitalize="none" onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label="Display name" req="Required" error={errs.displayName}><input className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Role" req="Required" error={errs.role}><select className="select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
        <Field label="Temporary password" req="Required · min 12 characters" error={errs.temporaryPassword}><input className="input" type="password" autoComplete="new-password" value={f.temporaryPassword} onChange={(e) => setF({ ...f, temporaryPassword: e.target.value })} /></Field>
      </div>
    </Sheet>
  );
}

function EditUser({ user, self, onClose, onDone }: { user: User | null; self: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [role, setRole] = useState<string>('');
  const [enabled, setEnabled] = useState(true);
  const [pw, setPw] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if (user && user.id !== lastId) { setLastId(user.id); setRole(user.role); setEnabled(user.enabled); setPw(''); setErrs({}); }
  async function submit() {
    if (!user) return;
    const body: Record<string, unknown> = {};
    if (!self && role !== user.role) body.role = role;
    if (!self && enabled !== user.enabled) body.enabled = enabled;
    if (pw) body.newPassword = pw;
    if (!Object.keys(body).length) { onClose(); return; }
    setBusy(true); setErrs({});
    try { await api(`/api/v1/users/${user.id}`, { method: 'PATCH', body }); toast({ title: `${user.display_name} updated` }); setLastId(null); onClose(); onDone(); }
    catch (e) { const fe = fieldErrors(e); setErrs(Object.keys(fe).length ? fe : { _: (e as Error).message }); } finally { setBusy(false); }
  }
  return (
    <Sheet open={!!user} title={user ? user.display_name : ''} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy && <Spinner />}Save changes</button></>}>
      {user && <div className="stack">
        {errs._ && <div className="alert a-bad small" role="alert"><div className="grow">{errs._}</div></div>}
        <dl className="kv small"><dt>Username</dt><dd className="mono">{user.username}</dd><dt>Last sign-in</dt><dd>{user.last_login_at ? fmtDateTime(user.last_login_at) : 'Never'}</dd>
          {user.locked_until && new Date(user.locked_until) > new Date() && <><dt>Locked until</dt><dd>{fmtDateTime(user.locked_until)} (a password reset unlocks)</dd></>}</dl>
        {self && <div className="alert a-neu small"><div className="grow">You can't change your own role or disable your own account.</div></div>}
        <Field label="Role" error={errs.role}><select className="select" value={role} disabled={self} onChange={(e) => setRole(e.target.value)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={enabled} disabled={self} onChange={(e) => setEnabled(e.target.checked)} /> Account enabled</label>
        <Field label="Reset password" req="Optional · min 12 characters" error={errs.newPassword}><input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      </div>}
    </Sheet>
  );
}

interface AuditRow { id: number; occurred_at: string; actor: string | null; actor_role?: string | null; action: string; object_type: string | null; object_id: string | null; outcome: string; detail: string | null }

export function AuditPage() {
  const log = useApi<AuditRow[]>('/api/v1/audit?limit=500');
  const [outcome, setOutcome] = useState('ALL');
  const [q, setQ] = useState('');
  const rows = (log.data ?? []).filter((r) => (outcome === 'ALL' || r.outcome === outcome)
    && (!q.trim() || `${r.actor} ${r.action} ${r.object_type} ${r.object_id} ${r.detail}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <>
      <PageHead title="Audit log" sub="Append-only record of sign-ins, access decisions and changes (latest 500). The application role cannot update or delete it."
        actions={<button className="btn" onClick={log.reload} disabled={log.loading}>{log.loading ? <Spinner /> : <RefreshCw className="i" />}Refresh</button>} />
      <div className="toolbar">
        <label className="search"><span className="sr-only">Filter audit events</span><input type="search" placeholder="Actor, action, object or detail" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <select className="select" style={{ width: 'auto' }} aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          {['ALL', 'SUCCESS', 'FAILURE', 'DENIED'].map((o) => <option key={o} value={o}>{o === 'ALL' ? 'All outcomes' : o.charAt(0) + o.slice(1).toLowerCase()}</option>)}</select>
        <span className="muted small" aria-live="polite">{log.data ? `${rows.length} of ${log.data.length}` : ''}</span>
      </div>
      {log.loading && !log.data ? <Skeleton /> : log.error ? <div className="card"><ErrorState error={log.error} retry={log.reload} /></div> :
        <ListView rows={rows} empty={<Empty icon={<ShieldCheck className="i i-20" />} title="No matching events" />}
          cols={[
            { h: 'Time', cell: (r) => <time title={r.occurred_at}>{fmtDateTime(r.occurred_at)}</time> },
            { h: 'Actor', cell: (r) => <span className="mono">{r.actor ?? '—'}</span> },
            { h: 'Action', cell: (r) => r.action.replace(/_/g, ' ').toLowerCase() },
            { h: 'Object', cls: 'p2', cell: (r) => <span className="mono">{r.object_type ? `${r.object_type.toLowerCase()} ${String(r.object_id ?? '').slice(0, 13)}` : '—'}</span> },
            { h: 'Outcome', cell: (r) => <Badge status={r.outcome === 'SUCCESS' ? 'ACTIVE' : r.outcome === 'DENIED' ? 'LOCKED' : 'DEGRADED'} label={r.outcome.charAt(0) + r.outcome.slice(1).toLowerCase()} /> },
            { h: 'Detail', cls: 'p3', cell: (r) => <span className="small muted">{r.detail ?? ''}</span> }]}
          card={(r) => <div className="lcard"><div className="row1"><div><div className="ttl">{r.action.replace(/_/g, ' ').toLowerCase()}</div>
            <div className="meta"><span className="mono">{r.actor ?? '—'}</span><span>{fmtDateTime(r.occurred_at)}</span>{r.detail && <span>{r.detail}</span>}</div></div>
            <Badge status={r.outcome === 'SUCCESS' ? 'ACTIVE' : r.outcome === 'DENIED' ? 'LOCKED' : 'DEGRADED'} label={r.outcome.charAt(0) + r.outcome.slice(1).toLowerCase()} /></div></div>} />}
    </>
  );
}

export function Settings() {
  const { me } = useAuth();
  const ops = me!.role === 'ADMIN' || me!.role === 'TECHNICIAN';
  const st = useApi<any>(ops ? '/api/v1/system/status' : null);
  const s = st.data;
  return (
    <>
      <PageHead title="Settings" sub="Your account and, for operators, the integration status" />
      <div className="grid-2-1">
        <div className="stack">
          {ops && <section className="card"><div className="card-h"><h2>Integration status</h2>
            <button className="btn btn-sm" onClick={st.reload} disabled={st.loading}>{st.loading ? <Spinner /> : <RefreshCw className="i" />}Refresh</button></div>
            <div className="card-b">{st.error ? <ErrorState error={st.error} retry={st.reload} /> : !s ? <div className="skel" style={{ height: 140 }} /> : <div className="stack">
              <div className="between"><span className="row gap4"><ShieldCheck className="i" />Overall</span><Badge status={s.overall} /></div>
              <div className="hr" />
              <div className="between"><span className="row gap4"><Server className="i" /><strong>PACS</strong> (Orthanc {s.pacs.version})</span><Badge status={s.pacs.status} /></div>
              {s.pacs.status === 'UP' ? <dl className="kv small"><dt>AE title</dt><dd className="mono">{s.pacs.aet}</dd><dt>DICOM port</dt><dd className="mono">{s.pacs.dicomPort}</dd>
                <dt>Latency</dt><dd>{s.pacs.latencyMs} ms</dd><dt>Contents</dt><dd>{s.pacs.studies} studies · {s.pacs.instances} instances · {s.pacs.diskMB} MB</dd>
                <dt>Last change</dt><dd className="mono">#{s.pacs.lastChangeSeq}</dd></dl> : <p className="small" style={{ color: 'var(--bad-fg)' }}>{s.pacs.error}</p>}
              <div className="hr" />
              <div className="between"><span className="row gap4"><RefreshCw className="i" /><strong>Ingestion</strong></span><span className="small muted">checkpoint #{s.ingestion.checkpoint}</span></div>
              <dl className="kv small"><dt>Last poll</dt><dd>{rel(s.ingestion.lastPollAt)}</dd><dt>Last success</dt><dd>{rel(s.ingestion.lastSuccessAt)}</dd>
                <dt>Last sweep</dt><dd>{rel(s.ingestion.lastSweepAt)}</dd><dt>Open errors</dt><dd>{s.ingestion.openErrors}</dd>
                {s.ingestion.lastError && <><dt>Last error</dt><dd style={{ color: 'var(--bad-fg)' }}>{s.ingestion.lastError}</dd></>}</dl>
              <div className="hr" />
              <div className="between"><span className="row gap4"><Database className="i" /><strong>Database</strong></span><Badge status={s.database.status} /></div>
            </div>}</div></section>}
          <section className="card"><div className="card-h"><h2>About this system</h2></div><div className="card-b small stack" style={{ gap: 8 }}>
            <p>ImageFlow is a non-clinical demonstration of an imaging workflow: simulated modality → Orthanc PACS → deterministic identity matching → worklist → OHIF viewer → report.</p>
            <p className="muted">All data is fictional. Not for diagnosis or patient care.</p></div></section>
        </div>
        <section className="card"><div className="card-h"><h2>Your account</h2></div><div className="card-b">
          <div className="row" style={{ gap: 12 }}><span className="avatar" style={{ width: 44, height: 44 }}>{me!.displayName.replace(/^Dr\.\s*/, '').split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
            <div><div style={{ fontWeight: 500, color: 'var(--n-900)' }}>{me!.displayName}</div><div className="small muted">{ROLE_LABEL[me!.role]}</div></div></div>
          <dl className="kv small mt4"><dt>Username</dt><dd className="mono">{me!.username}</dd></dl>
          <p className="help mt4">Password changes are made by an administrator in this demonstration.</p>
        </div></section>
      </div>
    </>
  );
}
