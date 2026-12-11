import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/endpoints';
import { getErrorMessage, normalizeError, setSessionEndedHandler } from '../api/axios';
import { clearStoredToken, storeToken } from '../api/tokenStorage';

const AuthContext = createContext(null);

/** Where each role lands after logging in. */
export function homePathFor(user) {
  return user && user.role === 'admin' ? '/admin' : '/dashboard';
}

/**
 * Keeps the logged-in user for the whole app. Checks the session once on load
 * (GET /auth/me) and exposes login, register and logout.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready'
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    let active = true;
    authApi
      .me()
      .then((res) => active && setUser(res.user))
      .catch((error) => {
        if (!active) return;
        setUser(null);
        const problem = normalizeError(error);
        if (problem.status !== 401) setSessionNotice(problem.message);
      })
      .finally(() => active && setStatus('ready'));
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      setSessionEndedHandler((error) => {
        setUser(null);
        setSessionNotice(error.message || 'Your session has ended. Please log in again.');
      }),
    []
  );

  const login = useCallback(async (email, password) => {
    const res = await authApi.login({ email, password });
    storeToken(res.token);
    setSessionNotice('');
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (values) => {
    const res = await authApi.register(values);
    if (res.pendingApproval) return { pendingApproval: true, message: res.message };
    storeToken(res.token);
    setUser(res.user);
    return { pendingApproval: false, user: res.user, message: res.message };
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (err) {
      setSessionNotice(`Couldn’t complete sign-out on the server. ${getErrorMessage(err)}`);
    }
    clearStoredToken();
    setUser(null);
  }, []);

  const clearNotice = useCallback(() => setSessionNotice(''), []);

  const value = useMemo(
    () => ({ user, status, sessionNotice, clearNotice, login, register, logout }),
    [user, status, sessionNotice, clearNotice, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Access the auth state: { user, status, login, register, logout, ... }. */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
