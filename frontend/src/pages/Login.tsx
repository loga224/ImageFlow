import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { useAuth } from '../auth';
import { ApiError } from '../api';
import { Spinner } from '../ui';

export function Login() {
  const { me, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ u?: boolean; p?: boolean }>({});
  const [busy, setBusy] = useState(false);
  if (me) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? '/dashboard'} replace />;
  async function submit(e: FormEvent) {
    e.preventDefault();
    const m = { u: !u.trim(), p: !p };
    setMissing(m); setErr(null);
    if (m.u || m.p) return;
    setBusy(true);
    try { await login(u.trim(), p); nav((loc.state as { from?: string } | null)?.from ?? '/dashboard', { replace: true }); }
    catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'Sign-in failed.'); }
    finally { setBusy(false); }
  }
  return (
    <>
      <div className="app-banner" role="note"><strong>IMAGEFLOW</strong><span>Non-clinical demonstration · fictional data only</span></div>
      <main className="login" id="main">
        <section className="login-form" aria-labelledby="login-h">
          <div className="row" style={{ gap: 10 }}>
            <span className="brand-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8.5 4.5L12 12 3.5 7.5z" /><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" /></svg></span>
            <span className="brand-name">ImageFlow</span>
          </div>
          <div><h1 id="login-h" style={{ fontSize: 26, lineHeight: '34px' }}>Sign in</h1><p className="muted mt4">Imaging workflow workspace</p></div>
          <form className="stack" onSubmit={submit} noValidate>
            {err && <div className="alert a-bad" role="alert"><AlertCircle className="i" /><div className="grow">{err}</div></div>}
            <label className="field"><span className="label">Username</span>
              <input className="input" name="username" autoComplete="username" autoCapitalize="none" value={u} onChange={(e) => setU(e.target.value)} aria-invalid={missing.u} />
              {missing.u && <span className="err"><AlertCircle className="i" />Enter your username.</span>}</label>
            <label className="field"><span className="label">Password</span>
              <input className="input" name="password" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} aria-invalid={missing.p} />
              {missing.p && <span className="err"><AlertCircle className="i" />Enter your password.</span>}</label>
            <button className="btn btn-primary" type="submit" style={{ height: 44 }} disabled={busy}>{busy && <Spinner />}Sign in</button>
          </form>
          <div className="alert a-warn small"><AlertTriangle className="i" /><div className="grow">Non-clinical demonstration system. Fictional data only. Not for diagnosis or patient care.</div></div>
        </section>
        <section className="login-art" aria-hidden="true">
          <div className="la-text">
            <span className="caption" style={{ color: '#5FE0D4' }}>DICOM C-STORE · DICOMweb · deterministic identity</span>
            <h2>From virtual modality to signed report — with every study accounted for.</h2>
            <div className="flow"><span className="node">Modality (simulated)</span><span className="arrow">→</span><span className="node">Orthanc PACS</span><span className="arrow">→</span>
              <span className="node">Identity rules</span><span className="arrow">→</span><span className="node">Worklist</span><span className="arrow">→</span><span className="node">Report</span></div>
          </div>
        </section>
      </main>
    </>
  );
}
