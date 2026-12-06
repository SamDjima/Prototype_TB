import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, tokenStore } from '../api/client';
import type { AuthenticatedUser, Permission } from './types';

interface AuthContextValue {
  user: AuthenticatedUser | null;
  loading: boolean;
  login: (email: string, motDePasse: string) => Promise<void>;
  logout: () => void;
  can: (permission: Permission) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  // Chargement initial seulement si un jeton est présent (session à restaurer).
  const [loading, setLoading] = useState(() => Boolean(tokenStore.get()));

  // Restaure la session au chargement si un jeton est présent.
  useEffect(() => {
    if (!tokenStore.get()) return;
    api
      .get<{ user: AuthenticatedUser }>('/auth/me')
      .then((res) => setUser(res.data.user))
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, []);

  async function login(email: string, motDePasse: string) {
    const res = await api.post<{ token: string; user: AuthenticatedUser }>('/auth/login', {
      email,
      motDePasse,
    });
    tokenStore.set(res.data.token);
    setUser(res.data.user);
  }

  function logout() {
    tokenStore.clear();
    setUser(null);
  }

  const can = (permission: Permission) => user?.permissions.includes(permission) ?? false;

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, can }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans un AuthProvider.');
  return ctx;
}
