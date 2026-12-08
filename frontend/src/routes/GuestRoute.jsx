import { Navigate, Outlet } from 'react-router-dom';
import { homePathFor, useAuth } from '../context/AuthContext';
import { FullPageLoader } from '../components/ui/Skeleton';

/** For login/register: already-logged-in users go straight to their home page. */
export default function GuestRoute({ children }) {
  const { user, status } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (user) return <Navigate to={homePathFor(user)} replace />;
  return children || <Outlet />;
}
