const API = import.meta.env.VITE_API_URL || '/v3/api';

export const getToken = () => localStorage.getItem('pdca_v3_token');
export const setToken = (t) => (t ? localStorage.setItem('pdca_v3_token', t) : localStorage.removeItem('pdca_v3_token'));
// Super admin: the organisation currently opened from the console.
export const getOrgView = () => sessionStorage.getItem('pdca_v3_org');
export const setOrgView = (id) => (id ? sessionStorage.setItem('pdca_v3_org', String(id)) : sessionStorage.removeItem('pdca_v3_org'));

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const org = getOrgView();
  const res = await fetch(API + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(org ? { 'x-org-id': org } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path !== '/auth/login') {
    setToken(null);
    window.dispatchEvent(new Event('pdca-logout'));
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
