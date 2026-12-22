import { API } from './config.js';
const KEY = 'aksjeanalyser.token';
const m = /[#&]token=([^&]+)/.exec(location.hash);
if (m && !API) {
  localStorage.setItem(KEY, m[1]);
  history.replaceState(null, '', location.pathname + '#/');
}
const token = () => (API ? null : localStorage.getItem(KEY));
export const logout = () => localStorage.removeItem(KEY);
export const loginUrl = () => (['localhost', '127.0.0.1'].includes(location.hostname) && !API ? '/auth/dev' : `${API}/auth/login`);
export async function call(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(API + path, { method, headers: { ...(token() ? { Authorization: `Bearer ${token()}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Får ikke kontakt med serveren. Sjekk nettforbindelsen og prøv igjen.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Serveren svarte med feil ${r.status}.`); e.status = r.status; throw e; }
  return j;
}
export const get = (path, params) => call(path + (params ? '?' + new URLSearchParams(params) : ''));
