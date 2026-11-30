import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken, setOrgView } from './api.js';
import { clearLookups } from './lookups.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null); // { user, org, role, perms, menu }
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try { setMe(await api('/auth/me')); } catch { setMe(null); }
  }, []);

  useEffect(() => {
    const out = () => setMe(null);
    window.addEventListener('pdca-logout', out);
    (getToken() ? refresh() : Promise.resolve()).finally(() => setReady(true));
    return () => window.removeEventListener('pdca-logout', out);
  }, [refresh]);

  const login = async (email, password) => {
    const r = await api('/auth/login', { method: 'POST', body: { email, password } });
    setToken(r.token);
    setOrgView(null);
    clearLookups();
    await refresh();
  };
  const logout = () => { setToken(null); setOrgView(null); clearLookups(); setMe(null); };
  const openOrg = async (id) => { setOrgView(id); clearLookups(); await refresh(); };
  const can = (screen, perm = 'view') => !!me?.perms?.[screen]?.includes(perm);

  return <AuthCtx.Provider value={{ me, ready, login, logout, refresh, openOrg, can }}>{children}</AuthCtx.Provider>;
}
