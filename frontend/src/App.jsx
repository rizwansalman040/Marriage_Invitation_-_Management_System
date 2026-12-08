import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import AuthShell from './routes/AuthShell';
import AppLayout from './components/layout/AppLayout';
import InviteLayout from './components/layout/InviteLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import AdminRoute from './routes/AdminRoute';
import GuestRoute from './routes/GuestRoute';

// Every page is its own chunk, so the invitation page stays tiny.
const Landing = lazy(() => import('./pages/Landing'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const HostDashboard = lazy(() => import('./pages/HostDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const PublicInvite = lazy(() => import('./pages/PublicInvite'));
const NotFound = lazy(() => import('./pages/NotFound'));

export default function App() {
  return (
    <Routes>
      {/* 100% public, no login lookup */}
      <Route element={<InviteLayout />}>
        <Route path="/invite/:inviteToken" element={<PublicInvite />} />
      </Route>

      <Route element={<AuthShell />}>
        <Route element={<AppLayout />}>
          <Route index element={<Landing />} />
          <Route element={<GuestRoute />}>
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
          </Route>
          <Route element={<ProtectedRoute roles={['host']} />}>
            <Route path="dashboard" element={<HostDashboard />} />
          </Route>
          <Route element={<AdminRoute />}>
            <Route path="admin" element={<AdminDashboard />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
