import axios from 'axios';
import { t } from '../i18n';

const TOKEN_KEY = 'and_token';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api',
});

// Injecte le jeton JWT dans chaque requête.
api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

// Déconnecte automatiquement sur 401.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
    }
    // Messages du serveur (en français) : traduits ici, en un seul point, s'ils figurent
    // au dictionnaire ; sinon affichés tels quels.
    const data = err.response?.data as { error?: unknown } | undefined;
    if (data && typeof data.error === 'string') data.error = t(data.error);
    return Promise.reject(err);
  },
);

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};
