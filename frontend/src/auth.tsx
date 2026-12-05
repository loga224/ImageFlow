import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setUnauthenticatedHandler, type Me } from './api';

/** signedOut: the user explicitly signed out (the next sign-in starts at the dashboard, not at the previous user's page). */
interface AuthState { me: Me | null; loading: boolean; signedOut: boolean; login: (u: string, p: string) => Promise<void>; logout: () => Promise<void> }
const AuthContext = createContext<AuthState>({ me: null, loading: true, signedOut: false, login: async () => {}, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    setUnauthenticatedHandler(() => setMe(null));
    api<Me>('/api/v1/auth/me').then(setMe).catch(() => setMe(null)).finally(() => setLoading(false));
  }, []);
  const login = useCallback(async (username: string, password: string) => {
    await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
    setMe(await api<Me>('/api/v1/auth/login', { method: 'POST', body: { username, password } }));
    setSignedOut(false);
  }, []);
  const logout = useCallback(async () => {
    setSignedOut(true);
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } finally { setMe(null); }
  }, []);
  return <AuthContext.Provider value={{ me, loading, signedOut, login, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
