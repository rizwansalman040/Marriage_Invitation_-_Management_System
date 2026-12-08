import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { homePathFor, useAuth } from '../context/AuthContext';
import { FullPageLoader } from '../components/ui/Skeleton';

/**
 * Guards pages that need a login. Optionally limited to certain roles.
 * Usage: <Route element={<ProtectedRoute roles={['host']} />}> ...child routes... </Route>
 */
export default function ProtectedRoute({ roles, children }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageLoader />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user)} replace />;
  return children || <Outlet />;
}
