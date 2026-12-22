import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminRequest as api, getToken, setToken } from '../lib/api';

const send = (path, method, body) => api(path, { method, ...(body && { body: JSON.stringify(body) }) });

export function Password({ mode }) {
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const v = Object.fromEntries(new FormData(e.target));
    if (mode === 'reset') v.token = new URLSearchParams(location.search).get('token') || '';
    try {
      const r = await send(`/auth/${mode}-password`, 'POST', v);
      if (mode === 'change') { setToken(''); location.assign('/login'); }
      setMsg(r.data.message);
    } catch (x) { setMsg(x.message); }
    setBusy(false);
  }
  return <form onSubmit={submit} style={{ maxWidth: 360, margin: '2rem auto', display: 'grid', gap: 8 }}>
    <h2>{mode} password</h2>
    {mode === 'forgot' && <input name="email" type="email" placeholder="Email" required />}
    {mode === 'change' && <input name="currentPassword" type="password" placeholder="Current password" required />}
    {mode !== 'forgot' && <input name={mode === 'reset' ? 'password' : 'newPassword'} type="password" placeholder="New password" required />}
    <button disabled={busy}>{busy ? 'Saving…' : 'Submit'}</button>
    <p role="status">{msg}</p><Link to="/login">Sign in</Link>
  </form>;
}

const ask = (label, value = '') => window.prompt(label, value);
const sure = (path, method = 'DELETE', body) => window.confirm(`${method} ${path}?`) && send(path, method, body);
const term = (t = {}) => { const name = ask('Name', t.name); if (!name) return; return { name, slug: ask('Slug (blank = automatic)', t.slug) || undefined, description: ask('Description', t.description) || '' }; };

export function Manage() {
  const [tab, setTab] = useState('enquiries'), [tax, setTax] = useState(''), [taxes, setTaxes] = useState([]);
  const [rows, setRows] = useState([]), [page, setPage] = useState(1), [meta, setMeta] = useState(), [msg, setMsg] = useState('');
  const base = { enquiries: '/admin/enquiries', comments: '/admin/comments', users: '/admin/users', audit: '/admin/audit-logs', taxonomies: `/admin/taxonomies/${tax}` }[tab];

  async function load() {
    if (tab === 'taxonomies' && !tax) return;
    setMsg('Loading…');
    try {
      const r = await api(tab === 'taxonomies' ? base : `${base}?page=${page}&limit=20`);
      setRows(r.data); setMeta(r.meta);
      if (tab === 'comments') setMsg(`${(await api(`${base}/summary`)).data.pending} pending`);
      else setMsg(r.data.length ? '' : 'Nothing found');
    } catch (x) { setRows([]); setMsg(x.message); }
  }
  useEffect(() => { if (!getToken()) location.assign('/login'); api('/admin/taxonomies').then((r) => { setTaxes(r.data); setTax(r.data[0]?.key || ''); }).catch(() => {}); }, []);
  useEffect(() => { setRows([]); setMeta(); load(); }, [tab, tax, page]);

  const run = async (fn) => { try { if ((await fn()) === false) return; await load(); setMsg('Saved'); } catch (x) { setMsg(x.message); } };
  const btn = (label, fn) => <button key={label} onClick={() => run(async () => (await fn()) || false)}>{label}</button>;
  const patch = (path, body) => body && send(path, 'PATCH', body);

  function actions(x) {
    const p = `${base}/${x.id}`;
    if (tab === 'taxonomies') return [btn('Edit', () => patch(p, term(x))), btn('Delete', () => sure(p))];
    if (tab === 'comments') return [...['approved', 'rejected', 'spam'].map((s) => btn(s, () => patch(p, { status: s }))), btn('Delete', () => sure(p))];
    if (tab === 'enquiries') return [
      btn('View', async () => { window.alert(JSON.stringify((await api(p)).data, null, 2)); }),
      ...['new', 'in-progress', 'closed', 'spam'].map((s) => btn(s, () => patch(p, { status: s }))),
      btn('Assign', () => { const id = ask('User ID (blank = unassign)', x.assignee || ''); return id !== null && patch(p, { assignee: id || null }); }),
      btn('Delete', () => sure(p))];
    if (tab === 'users') return [
      btn('Rename', () => { const name = ask('Name', x.name); return name && patch(p, { name }); }),
      btn('Roles', () => { const ids = ask('Role IDs, comma separated', x.roles.map((r) => r.id).join()); return ids && patch(p, { roleIds: ids.split(',').map((s) => s.trim()) }); }),
      btn(x.status === 'active' ? 'Deactivate' : 'Reactivate', () => sure(`${p}/${x.status === 'active' ? 'deactivate' : 'reactivate'}`, 'POST')),
      btn('Reset MFA', () => sure(`${p}/reset-mfa`, 'POST')),
      btn('Set password', () => { const password = ask('New password (visible while typing)'); return password && send(`${p}/set-password`, 'POST', { password }); })];
    return [btn('View', () => { window.alert(JSON.stringify(x, null, 2)); })];
  }

  return <main style={{ padding: 24 }}>
    <Link to="/admin">← Dashboard</Link> <Link to="/admin/console">Roles, media and site settings</Link>
    <nav>{['enquiries', 'comments', 'users', 'audit', 'taxonomies', 'password'].map((t) => <button key={t} aria-pressed={t === tab} onClick={() => { setTab(t); setPage(1); }}>{t}</button>)}</nav>
    {tab === 'password' ? <Password mode="change" /> : <>
      {tab === 'taxonomies' && <><select value={tax} onChange={(e) => setTax(e.target.value)}>{taxes.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>{btn('New term', () => { const b = term(); return b && send(base, 'POST', b); })}</>}
      {tab === 'comments' && btn('Erase by email', () => { const email = ask('Email whose comments to erase'); return email && sure(`${base}/erase`, 'POST', { email }); })}
      {tab === 'users' && btn('New user', () => { const email = ask('Email'), name = email && ask('Name'), id = name && ask('Role ID'), password = id && ask('Password'); return password && send(base, 'POST', { email, name, roleIds: [id], password }); })}
      <p role="status">{msg}</p>
      {rows.map((x) => <div key={x.id} style={{ borderTop: '1px solid #ccc', padding: 8 }}>
        <b>{x.name || x.action}</b> {x.email} {x.status || x.outcome} {x.createdAt}<p>{x.comment || x.message || x.description}</p>{actions(x)}
      </div>)}
      {meta && <p><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button> {page}/{meta.totalPages} <button disabled={page >= meta.totalPages} onClick={() => setPage(page + 1)}>Next</button></p>}
    </>}
  </main>;
}
