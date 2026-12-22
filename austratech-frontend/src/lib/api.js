const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const TOKEN_KEY = 'austratech_access_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (token) => token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);
let refreshing;
const refresh = () => refreshing ||= (async () => {
  const run = async () => { const r = await fetch(`${API_URL}/auth/refresh`, { method:'POST', credentials:'include' }); if (!r.ok) return false; setToken((await r.json()).data.accessToken); return true; };
  const stale = getToken();
  return navigator.locks ? navigator.locks.request('at-refresh', () => getToken() !== stale ? true : run()) : run();
})().finally(() => { refreshing = null; });
async function request(path, options = {}, retried = false) {
  const headers = { Accept:'application/json', ...(options.body && !(options.body instanceof FormData) ? {'Content-Type':'application/json'} : {}), ...(getToken() ? {Authorization:`Bearer ${getToken()}`} : {}), ...options.headers };
  const response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials:'include' });
  if (response.status === 401 && getToken() && (!path.startsWith('/auth/') || path === '/auth/change-password')) {
    if (!retried && await refresh()) return request(path, options, true);
    if (path !== '/auth/change-password') { setToken(''); window.location.assign('/login?expired=1'); }
  }
  let payload; try { payload = response.status === 204 ? { data: null } : await response.json(); } catch { throw new Error(`API response could not be read (${response.status}).`); }
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `Request failed (${response.status}).`;
    const details = (payload?.error?.details || []).map(d => `${d.path}: ${d.message}`).join('; ');
    throw new Error(details ? `${message} (${details})` : message);
  }
  return payload;
}
const queryString = (params={}) => { const q=new URLSearchParams(); Object.entries(params).forEach(([k,v])=>v!==undefined&&v!==null&&v!==''&&q.set(k,String(v))); return q.toString(); };
export async function getContent(type,params={}) {const r=await request(`/public/content/${encodeURIComponent(type)}?${queryString(params)}`);return {items:r?.data||[],meta:r?.meta||null};}
export async function getEntry(type,slug){const r=await request(`/public/content/${encodeURIComponent(type)}/${encodeURIComponent(slug)}`);return r?.data??null;}
export async function getPage(slug){const r=await request(`/public/pages/${encodeURIComponent(slug)}`);return r?.data??null;}
export async function getSettings(){const r=await request('/public/settings');return r?.data||{};}
export async function getMenu(location='header'){const r=await request(`/public/menus/${location}`);return r?.data?.items||[];}
export async function submitEnquiry(values){const r=await request('/public/enquiries',{method:'POST',body:JSON.stringify({...values,consent:true,website:''})});return r?.data;}
export const mediaUrl=(media)=>typeof media==='string'?media:media?.url||media?.file?.url||'';
export async function adminRequest(path,options={}){return request(path,options);}
export async function uploadMedia(file,alt){const body=new FormData();body.append('alt',alt);body.append('file',file);const r=await request('/admin/media',{method:'POST',body});return r.data;}
export async function getMedia(id){const r=await request(`/admin/media/${id}`);return r.data;}
export async function updateMedia(id,values){const r=await request(`/admin/media/${id}`,{method:'PATCH',body:JSON.stringify(values)});return r.data;}
export async function adminLogin(email,password){const r=await request('/auth/login',{method:'POST',body:JSON.stringify({email,password})});if(r?.data?.accessToken)setToken(r.data.accessToken);return r?.data;}
export async function adminLogout(){try{await request('/auth/logout',{method:'POST'});}finally{setToken('');}}
export { API_URL };
