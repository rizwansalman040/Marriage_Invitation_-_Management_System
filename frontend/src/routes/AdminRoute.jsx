import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { FullPageLoader } from '../components/ui/Skeleton';

/**
 * Guards the hidden admin area. Nothing in the UI links here; the admin types
 * the address (or is redirected after logging in). Non-admins are sent home.
 */
export default function AdminRoute({ children }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.role !== 'admin') return <Navigate to="/" replace />;
  return children || <Outlet />;
}
