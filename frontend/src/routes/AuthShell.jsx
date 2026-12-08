import { Outlet } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';

/**
 * Mounts the session check only for pages that need it. The public invitation
 * page lives outside this shell, so family heads never trigger a login lookup.
 */
export default function AuthShell() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}
