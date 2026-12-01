'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, setToken, tryRefresh } from './api';
import type { User } from './types';

type Status = 'loading' | 'anon' | 'authed' | 'error';
type RegisterInput = { username: string; email: string; password: string; birthDate: string; displayName?: string; termsAccepted: true; privacyAccepted: true };
type Ctx = {
  user: User | null; status: Status; authError: string | null;
  retrySession: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (u: User) => void;
};
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const restoreAttempt = useRef(0);

  const retrySession = useCallback(async () => {
    const attempt = ++restoreAttempt.current;
    setStatus('loading');
    setAuthError(null);
    try {
      let restored = await tryRefresh();
      if (restoreAttempt.current !== attempt) return;
      if (!restored) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        restored = await tryRefresh();
      }
      if (restoreAttempt.current !== attempt) return;
      setUser(restored);
      setStatus(restored ? 'authed' : 'anon');
    } catch (error) {
      if (restoreAttempt.current !== attempt) return;
      setAuthError(error instanceof ApiError ? error.message : 'Could not restore your session. Check your connection and try again.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    const handleAuthLost = () => {
      restoreAttempt.current += 1;
      setToken(null);
      setUser(null);
      setAuthError(null);
      setStatus('anon');
    };
    window.addEventListener('couples-auth-lost', handleAuthLost);
    void retrySession();
    return () => { restoreAttempt.current += 1; window.removeEventListener('couples-auth-lost', handleAuthLost); };
  }, [retrySession]);

  const finish = useCallback((r: { user: User; accessToken: string }) => {
    restoreAttempt.current += 1;
    setToken(r.accessToken); setUser(r.user); setAuthError(null); setStatus('authed');
  }, []);
  const value = useMemo<Ctx>(() => ({
    user, status, authError, retrySession,
    login: async (identifier, password) => finish(await api<{ user: User; accessToken: string }>('/auth/login', { method: 'POST', body: { identifier, password } })),
    register: async (input) => finish(await api<{ user: User; accessToken: string }>('/auth/register', { method: 'POST', body: input })),
    updateUser: (u) => setUser(u),
    logout: async () => {
      try { await api('/auth/logout', { method: 'POST' }); }
      catch (error) { console.error('Could not revoke the server session during logout:', error); }
      restoreAttempt.current += 1;
      setToken(null); setUser(null); setAuthError(null); setStatus('anon');
    },
  }), [user, status, authError, retrySession, finish]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export function useAuth(): Ctx {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
