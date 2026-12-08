import { Link, NavLink, useNavigate } from 'react-router-dom';
import { env } from '../../config/env';
import { useAuth } from '../../context/AuthContext';

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" fill="none" stroke="#d4af37" strokeWidth="5" />
      <path d="M32 18l9 14-9 14-9-14z" fill="#d4af37" />
    </svg>
  );
}

const navLink = ({ isActive }) =>
  `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-maroon-800 text-white' : 'text-ivory-100 hover:bg-maroon-800'}`;

/** Top bar. Never links to the admin area. */
export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <header className="border-b-4 border-gold-500 bg-maroon-700 text-ivory-50">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="flex items-center gap-2 font-display text-lg font-semibold">
          <Logo />
          <span>{env.APP_NAME}</span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center justify-end gap-1">
          {!user && (
            <>
              <NavLink to="/login" className={navLink}>Log in</NavLink>
              <Link to="/register" className="btn btn-gold btn-sm">Host sign up</Link>
            </>
          )}
          {user && user.role === 'host' && <NavLink to="/dashboard" className={navLink}>Dashboard</NavLink>}
          {user && (
            <>
              <span className="hidden px-2 text-sm text-ivory-200 sm:inline">{user.name}</span>
              <button type="button" onClick={handleLogout} className="btn btn-sm border border-ivory-200/50 text-ivory-50 hover:bg-maroon-800">
                Log out
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
