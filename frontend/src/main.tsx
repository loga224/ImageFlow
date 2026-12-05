import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './styles/index.css';
import { AuthProvider, useAuth } from './auth';
import { ToastProvider } from './ui';
import { Shell } from './layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { PatientProfile, Patients } from './pages/Patients';
import { Orders } from './pages/Orders';
import { Reconciliation, StudyDetail, Viewer, Worklist } from './pages/Studies';
import { ReportPage } from './pages/Report';
import { AuditPage, Settings, UsersPage } from './pages/Admin';
import { Interop } from './pages/Interop';

function Protected({ children }: { children: ReactNode }) {
  const { me, loading, signedOut } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="page"><div className="skel" style={{ height: 28, width: 240 }} /></div>;
  // remember the page only when the session ended on its own (expiry), never after an explicit sign-out
  if (!me) return <Navigate to="/login" replace state={signedOut ? null : { from: loc.pathname + loc.search }} />;
  return <Shell>{children}</Shell>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
      <Route path="/patients" element={<Protected><Patients /></Protected>} />
      <Route path="/patients/:id" element={<Protected><PatientProfile /></Protected>} />
      <Route path="/orders" element={<Protected><Orders /></Protected>} />
      <Route path="/worklist" element={<Protected><Worklist /></Protected>} />
      <Route path="/studies/:id" element={<Protected><StudyDetail /></Protected>} />
      <Route path="/reconciliation" element={<Protected><Reconciliation /></Protected>} />
      <Route path="/reports/:studyId" element={<Protected><ReportPage /></Protected>} />
      <Route path="/viewer/:studyId" element={<Protected><Viewer /></Protected>} />
      <Route path="/users" element={<Protected><UsersPage /></Protected>} />
      <Route path="/settings" element={<Protected><Settings /></Protected>} />
      <Route path="/audit" element={<Protected><AuditPage /></Protected>} />
      <Route path="/interop" element={<Protected><Interop /></Protected>} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
