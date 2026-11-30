import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import ResourcePage from './components/ResourcePage.jsx';
import { Login, ChangePassword } from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Activities from './pages/Activities.jsx';
import Tickets from './pages/Tickets.jsx';
import { Users, Roles, Menus, Templates, Audit } from './pages/Admin.jsx';
import { Console, Orgs, Team } from './pages/Platform.jsx';
import { collections } from '@shared/modules.js';

function Collection() {
  const { collection } = useParams();
  const { can } = useAuth();
  const def = collections[collection];
  if (!def) return <p>Unknown screen.</p>;
  if (!can(collection, 'view')) return <p className="note">Your role does not include this screen. Ask your admin for access.</p>;
  return <ResourcePage def={def} />;
}

function Guard({ screen, children }) {
  const { can } = useAuth();
  return can(screen, 'view') ? children : <p className="note">Your role does not include this screen.</p>;
}

function PasswordPage() {
  const nav = useNavigate();
  return <ChangePassword onDone={() => nav('/')} />;
}

function Home() {
  const { me } = useAuth();
  if (!me.org) return me.user.user_type === 'super_admin' ? <Navigate to="/platform" replace /> : <Navigate to="/tickets" replace />;
  return <Dashboard />;
}

function Gate() {
  const { me, ready, refresh } = useAuth();
  if (!ready) return <p className="muted center">Loading…</p>;
  if (!me) return <Login />;
  if (me.user.must_change) return <ChangePassword forced onDone={refresh} />;
  const superAdmin = me.user.user_type === 'super_admin';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="m/:collection" element={<Collection />} />
        <Route path="activities" element={<Guard screen="activities"><Activities /></Guard>} />
        <Route path="tickets" element={<Guard screen="tickets"><Tickets /></Guard>} />
        <Route path="admin/users" element={<Guard screen="users"><Users /></Guard>} />
        <Route path="admin/roles" element={<Guard screen="roles"><Roles /></Guard>} />
        <Route path="admin/menus" element={<Guard screen="menus"><Menus /></Guard>} />
        <Route path="admin/templates" element={<Guard screen="templates"><Templates /></Guard>} />
        <Route path="admin/audit" element={<Guard screen="audit"><Audit /></Guard>} />
        <Route path="password" element={<PasswordPage />} />
        {superAdmin && <Route path="platform" element={<Console />} />}
        {superAdmin && <Route path="platform/orgs" element={<Orgs />} />}
        {superAdmin && <Route path="platform/team" element={<Team />} />}
        {superAdmin && <Route path="platform/templates" element={<Templates platform />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <AuthProvider><Gate /></AuthProvider>
    </BrowserRouter>
  );
}
