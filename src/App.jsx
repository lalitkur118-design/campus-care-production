import { LanguageProvider } from '@/lib/i18n';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Navbar, SiteFooter } from '@/components/Navbar';
import { AuthModal } from '@/components/AuthModal';
import { AppShell, navFor } from '@/components/AppShell';
import { Home } from '@/components/Home';
import { About } from '@/components/About';
import { ServicePage } from '@/components/ServicePage';
import { PrivacyPolicy, Terms, Contact } from '@/components/LegalPages';
import { Button, ToastProvider, ErrorNote } from '@/components/ui';
import { PasswordInput } from '@/components/AuthModal';
import { passwordProblem } from '@/lib/utils';
import { Check, KeyRound } from 'lucide-react';

// Signed-in pages are split into separate chunks so the public landing page stays small.
const Dashboard = lazy(() => import('@/components/Dashboard').then(m => ({ default: m.Dashboard })));
const MyComplaints = lazy(() => import('@/components/Dashboard').then(m => ({ default: m.MyComplaints })));
const AdminOverview = lazy(() => import('@/components/Admin').then(m => ({ default: m.AdminOverview })));
const AdminComplaints = lazy(() => import('@/components/Admin').then(m => ({ default: m.AdminComplaints })));
const StaffDashboard = lazy(() => import('@/components/StaffDashboard').then(m => ({ default: m.StaffDashboard })));
const ComplaintDetail = lazy(() => import('@/components/ComplaintDetail').then(m => ({ default: m.ComplaintDetail })));
const ComplaintForm = lazy(() => import('@/components/ComplaintForm').then(m => ({ default: m.ComplaintForm })));
const Notifications = lazy(() => import('@/components/Notifications').then(m => ({ default: m.Notifications })));
const Profile = lazy(() => import('@/components/Profile').then(m => ({ default: m.Profile })));
const Registrations = lazy(() => import('@/components/admin/Registrations').then(m => ({ default: m.Registrations })));
const Users = lazy(() => import('@/components/admin/Users').then(m => ({ default: m.Users })));
const StaffAdmin = lazy(() => import('@/components/admin/StaffAdmin').then(m => ({ default: m.StaffAdmin })));
const Departments = lazy(() => import('@/components/admin/Departments').then(m => ({ default: m.Departments })));
const Analytics = lazy(() => import('@/components/admin/Analytics').then(m => ({ default: m.Analytics })));
const AuditLogs = lazy(() => import('@/components/admin/AuditLogs').then(m => ({ default: m.AuditLogs })));
const Reports = lazy(() => import('@/components/admin/Reports').then(m => ({ default: m.Reports })));
const Announcements = lazy(() => import('@/components/admin/Announcements').then(m => ({ default: m.Announcements })));
const Deliveries = lazy(() => import('@/components/admin/Deliveries').then(m => ({ default: m.Deliveries })));
const PageSpinner = () => <div className="flex justify-center py-16"><div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-primary-600" role="status" aria-label="Loading page" /></div>;

function FirstLoginScreen() {
  const { updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setError('');
    const problem = passwordProblem(password); if (problem) return setError(problem); if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true); const result = await updatePassword(password); setBusy(false); if (result.error) setError(result.error);
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl bg-surface p-8 shadow-sm">
        <KeyRound className="mx-auto h-12 w-12 text-primary-600" /><h1 className="text-center text-xl font-bold text-ink-900">Create your new password</h1>
        <p className="text-center text-sm text-ink-500">Your administrator gave you a temporary password. Set a private one to continue.</p>
        <PasswordInput label="New password" autoComplete="new-password" value={password} onChange={setPassword} /><PasswordInput label="Confirm new password" autoComplete="new-password" value={confirm} onChange={setConfirm} />
        <ErrorNote>{error}</ErrorNote><Button type="submit" className="w-full" disabled={busy}><Check className="h-4 w-4" /> {busy ? 'Updating…' : 'Set new password'}</Button>
        <button type="button" onClick={signOut} className="w-full text-sm text-ink-500 hover:text-ink-700">Logout</button>
      </form>
    </div>
  );
}

function SignedIn({ pendingComplaint, clearPending, onLeaveToHome }) {
  const { profile } = useAuth();
  const [page, setPage] = useState('dashboard'); const [viewing, setViewing] = useState(pendingComplaint); const [reloadKey, setReloadKey] = useState(0);
  const allowed = useMemo(() => navFor(profile.role).map(([id]) => id), [profile.role]);
  useEffect(() => { if (pendingComplaint) clearPending(); }, [pendingComplaint, clearPending]);
  const navigate = id => { setPage(allowed.includes(id) ? id : 'dashboard'); window.scrollTo(0, 0); };
  // Back button: closes an open complaint, then returns to the dashboard, and from the dashboard shows the public home page (still signed in).
  const backState = useRef({}); useEffect(() => { backState.current = { viewing, page }; });
  useEffect(() => {
    window.history.pushState({ ccApp: true }, '');
    const onPop = () => {
      const { viewing: v, page: pg } = backState.current;
      if (v || pg !== 'dashboard') { window.history.pushState({ ccApp: true }, ''); if (v) setViewing(null); else setPage('dashboard'); } else onLeaveToHome();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => setReloadKey(k => k + 1);
  const { role } = profile;
  const view = {
    dashboard: role === 'admin' ? <AdminOverview onNavigate={navigate} /> : role === 'staff' ? <StaffDashboard onOpenComplaint={setViewing} reloadKey={reloadKey} /> : <Dashboard onNavigate={navigate} onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    new: <ComplaintForm onCreated={c => { changed(); setPage('complaints'); setViewing(c._id); }} />,
    complaints: role === 'admin' ? <AdminComplaints onOpenComplaint={setViewing} reloadKey={reloadKey} /> : <MyComplaints onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    assignments: <StaffDashboard mode="assignments" onOpenComplaint={setViewing} reloadKey={reloadKey} />,
    notifications: <Notifications onOpenComplaint={setViewing} onNavigate={navigate} />,
    profile: <Profile />, registrations: <Registrations />, users: <Users />, staff: <StaffAdmin />, departments: <Departments />, announcements: <Announcements />, analytics: <Analytics />, reports: <Reports />, audit: <AuditLogs />, deliveries: <Deliveries />
  }[page];
  return (
    <AppShell page={page} onNavigate={navigate} onOpenComplaint={setViewing}>
      <Suspense fallback={<PageSpinner />}>
        {view}
        {viewing && <ComplaintDetail complaintId={viewing} onClose={() => setViewing(null)} onChanged={changed} />}
      </Suspense>
    </AppShell>
  );
}

function AppContent() {
  const { loading, profile, mustChangePassword } = useAuth();
  const [page, setPage] = useState('home'); const [authMode, setAuthMode] = useState(null); const [publicView, setPublicView] = useState(false);
  const [pendingComplaint, setPendingComplaint] = useState(() => new URLSearchParams(window.location.search).get('complaint'));
  const clearPending = () => { setPendingComplaint(null); window.history.replaceState({}, '', window.location.pathname); };

  useEffect(() => { if (pendingComplaint && !loading && !profile) setAuthMode('login'); }, [pendingComplaint, loading, profile]);
  // A page restored from the browser's back/forward cache can show a stale signed-in or signed-out screen; reload it so it matches the real session.
  useEffect(() => { const onShow = e => { if (e.persisted) window.location.reload(); }; window.addEventListener('pageshow', onShow); return () => window.removeEventListener('pageshow', onShow); }, []);
  if (loading) return <div className="flex h-screen items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-2 border-ink-200 border-t-primary-600" role="status" aria-label="Loading" /></div>;
  if (profile && mustChangePassword) return <FirstLoginScreen />;
  if (profile && !publicView) return <SignedIn pendingComplaint={pendingComplaint} clearPending={clearPending} onLeaveToHome={() => { setPage('home'); setPublicView(true); window.scrollTo(0, 0); }} />;

  const navigate = next => { setPage(next); window.scrollTo(0, 0); };
  const signedIn = Boolean(profile); const toDashboard = () => setPublicView(false);
  return (
    <div className="min-h-screen bg-ink-50">
      <Navbar current={page} onNavigate={navigate} signedIn={signedIn} onLogin={signedIn ? toDashboard : () => setAuthMode('login')} onRegister={() => setAuthMode('register')} />
      <main>
        {page === 'home' && <Home onNavigate={navigate} signedIn={signedIn} onLogin={signedIn ? toDashboard : () => setAuthMode('login')} onRegister={() => setAuthMode('register')} />}
        {page === 'about' && <About onNavigate={navigate} />}
        {page === 'privacy' && <PrivacyPolicy />}
        {page === 'terms' && <Terms />}
        {page === 'contact' && <Contact onNavigate={navigate} />}
        {['water', 'food', 'electricity', 'maintenance'].includes(page) && <ServicePage type={page} onLogin={() => setAuthMode('login')} />}
      </main>
      <SiteFooter onNavigate={navigate} />
      <AuthModal open={Boolean(authMode)} initialMode={authMode || 'login'} onClose={() => setAuthMode(null)} onNavigate={navigate} />
    </div>
  );
}

export default function App() { return <LanguageProvider><AuthProvider><ToastProvider><AppContent /></ToastProvider></AuthProvider></LanguageProvider>; }
