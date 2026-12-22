import { UserDetails } from './Account';
import { useEffect, useState } from 'react';
import { adminRequest as api } from '../lib/api';

const box = { border: '1px solid #ccd', padding: 12, margin: '8px 0', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', overflowX: 'auto' };
const send = (path, method, body) => api(path, { method, ...(body && { body: JSON.stringify(body) }) });
const form = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
const Json = ({ v }) => v ? <pre style={{ width: '100%', overflow: 'auto', maxHeight: 320 }}>{JSON.stringify(v, null, 2)}</pre> : null;

export function Confirm({ label, onYes, disabled }) {
  const [ask, set] = useState(false);
  return ask ? <span role="alertdialog">{label}: are you sure? <button type="button" onClick={() => { set(false); onYes(); }}>{label}</button> <button type="button" onClick={() => set(false)}>Cancel</button></span>
    : <button type="button" disabled={disabled} onClick={() => set(true)}>{label}</button>;
}

function useList(path) {
  const [r, set] = useState({ data: [] }), [msg, setMsg] = useState(''), [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    set({ data: [] });
    if (path) api(path).then((x) => live && set(x)).catch((e) => live && setMsg(e.message));
    return () => { live = false; };
  }, [path, tick]);
  const run = async (fn, done = 'Saved') => { try { await fn(); setMsg(done); setTick((t) => t + 1); return true; } catch (e) { setMsg(e.message); return false; } };
  return { ...r, msg, run };
}

const Pager = ({ meta, page, set }) => meta?.totalPages > 1 && <p><button disabled={page <= 1} onClick={() => set(page - 1)}>Previous</button> {page}/{meta.totalPages} <button disabled={page >= meta.totalPages} onClick={() => set(page + 1)}>Next</button></p>;

function Revisions({ base, entry, run }) {
  const [page, setPage] = useState(1), [view, setView] = useState(), [against, setAgainst] = useState('');
  const d = useList(`${base}/revisions?page=${page}&limit=20&v=${entry.version}`);
  const show = async (path) => { try { setView((await api(path)).data); } catch (e) { setView({ error: e.message }); } };
  return <div style={box}><b>Revision history</b> <label>Compare against version (blank = current) <input type="number" min="1" value={against} onChange={(e) => setAgainst(e.target.value)} /></label><span role="status">{d.msg}</span>
    {d.data.map((v) => <div key={v.version} style={{ width: '100%' }}>v{v.version} {v.action} {v.summary} {v.createdAt && new Date(v.createdAt).toLocaleString()}{' '}
      <button onClick={() => show(`${base}/revisions/${v.version}`)}>Details</button> <button onClick={() => show(`${base}/revisions/${v.version}/diff${against ? `?against=${against}` : ''}`)}>Compare</button>{' '}
      {entry.allowedActions?.includes('restore') && <Confirm label="Restore" onYes={() => run(() => send(`${base}/revisions/${v.version}/restore`, 'POST', { version: entry.version }), `Restored version ${v.version}`)} />}</div>)}
    <Pager meta={d.meta} page={page} set={setPage} /><Json v={view} /></div>;
}

const ACTIONS = { submit: 'Submit for review', approve: 'Approve', reject: 'Reject', publish: 'Publish', unpublish: 'Unpublish', archive: 'Archive' };

export function ContentTools() {
  const [type, setType] = useState('blog-post'), [page, setPage] = useState(1), [q, setQ] = useState(''), [status, setStatus] = useState('');
  const [open, setOpen] = useState(), [note, setNote] = useState(''), [date, setDate] = useState(''), [preview, setPreview] = useState();
  const d = useList(`/admin/content/${encodeURIComponent(type)}?page=${page}&limit=20&q=${encodeURIComponent(q)}${status && `&status=${status}`}`);
  const base = open && `/admin/content/${encodeURIComponent(type)}/${open.id}`;
  const load = async (id) => setOpen((await api(`/admin/content/${encodeURIComponent(type)}/${id}`)).data.entry);
  // Unwraps both { entry } and bare-entry responses by refetching.
  const run = (fn, done) => d.run(async () => { await fn(); await load(open.id); setPreview(); }, done);
  const act = (a) => run(() => {
    const body = { version: open.version };
    if (note && ['submit', 'approve', 'reject', 'publish'].includes(a)) body.note = note;
    if (a === 'publish' && date) body.publishedAt = new Date(date).toISOString();
    return send(`${base}/${a}`, 'POST', body);
  }, `${ACTIONS[a]}: done`);
  return <>
    <div style={box}><label>Content type <input list="types" defaultValue={type} onBlur={(e) => { setType(e.target.value.trim()); setOpen(); setPage(1); }} /></label><datalist id="types">{['blog-post', 'service', 'project', 'page'].map((t) => <option key={t} value={t} />)}</datalist>
      <label>Search <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
      <label>Status <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{['draft', 'in_review', 'approved', 'published', 'archived'].map((s) => <option key={s}>{s}</option>)}</select></label></div>
    <p role="status">{d.msg}</p>
    {d.data.map((x) => <div key={x.id} style={box}><b>{x.data?.title || x.data?.name || x.slug}</b> {x.status} v{x.version} <button onClick={() => { setPreview(); load(x.id).catch((e) => d.run(() => { throw e; })); }}>Open</button></div>)}
    <Pager meta={d.meta} page={page} set={setPage} />
    {open && <section key={open.id}><h2>{open.data?.title || open.data?.name || open.slug} ({open.status}, v{open.version})</h2>
      <div style={box}><label>Review note <input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {open.allowedActions?.includes('publish') && <label>Publish date (past only) <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        {Object.keys(ACTIONS).filter((a) => open.allowedActions?.includes(a)).map((a) => <Confirm key={a} label={ACTIONS[a]} onYes={() => act(a)} />)}
        {open.allowedActions?.includes('duplicate') && <button onClick={() => d.run(() => send(`${base}/duplicate`, 'POST'), 'Duplicated')}>Duplicate</button>}
        <button onClick={() => d.run(async () => { const t = (await send(`${base}/preview`, 'POST')).data; setPreview((await api(`/preview?token=${encodeURIComponent(t.token)}`)).data); }, 'Preview loaded')}>Preview content</button></div>
      <Json v={preview} /><Revisions base={base} entry={open} run={run} /></section>}
  </>;
}

function UserForm({ user, roles, onSubmit }) {
  const held = user?.roles?.map((r) => r.id || r) || [];
  return <form style={box} onSubmit={async (e) => {
    const el = e.target, v = form(e), roleIds = new FormData(el).getAll('roleIds');
    const body = user ? { name: v.name, ...(roles.length && { roleIds }) } : { name: v.name, email: v.email, password: v.password, roleIds };
    if (await onSubmit(body) && !user) el.reset();
  }}>
    <label>Name <input name="name" required minLength={2} maxLength={120} defaultValue={user?.name} /></label>
    {!user && <><label>Email <input name="email" type="email" required /></label><label>Password <input name="password" type="password" required autoComplete="new-password" /></label></>}
    {roles.length > 0 && <fieldset><legend>Roles (1 to 5)</legend>{roles.map((r) => <label key={r.id}><input type="checkbox" name="roleIds" value={r.id} defaultChecked={held.includes(r.id)} /> {r.name} </label>)}</fieldset>}
    <button>{user ? 'Save user' : 'Create user'}</button></form>;
}

export function Users() {
  const [page, setPage] = useState(1), [q, setQ] = useState('');
  const [user, setUser] = useState(), [err, setErr] = useState('');
  const open = async (id) => { setUser(); setErr('Loading user…'); try { setUser((await api(`/admin/users/${id}`)).data); setErr(''); } catch (e) { setErr(e.message); } };
  const d = useList(`/admin/users?page=${page}&limit=20&q=${encodeURIComponent(q)}`), roles = useList('/admin/roles');
  return <><label>Search <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label><p role="status">{d.msg || roles.msg}</p>
    <h3>New user (Super Admin only)</h3><UserForm roles={roles.data} onSubmit={(b) => d.run(() => send('/admin/users', 'POST', b), 'User created')} />
    <p role="status">{err}</p>{user && <div style={box}><UserDetails user={user} />
      <UserForm key={`${user.id}-${user.name}-${user.roles?.map((r) => r.id)}`} user={user} roles={roles.data} onSubmit={async (b) => { const ok = await d.run(() => send(`/admin/users/${user.id}`, 'PATCH', b)); if (ok) await open(user.id); return ok; }} /><button onClick={() => setUser()}>Close</button></div>}
    {d.data.map((u) => <div key={u.id} style={box}><b>{u.email}</b> {u.status} {u.roles?.map((r) => r.name).join(', ')}
      <button onClick={() => open(u.id)}>View / edit</button>
      {(u.status === 'active' ? ['deactivate', 'reset-mfa'] : ['reactivate', 'reset-mfa']).map((a) => <Confirm key={a} label={a} onYes={() => d.run(() => send(`/admin/users/${u.id}/${a}`, 'POST')).then((ok) => ok && user?.id === u.id && open(u.id))} />)}
      <form onSubmit={(e) => { const el = e.target, v = form(e); d.run(() => send(`/admin/users/${u.id}/set-password`, 'POST', v), 'Password set').then((ok) => ok && el.reset()); }}><input name="password" type="password" aria-label="New password" placeholder="New password" required /><button>Set password</button></form></div>)}
    <Pager meta={d.meta} page={page} set={setPage} /></>;
}

export function Enquiries() {
  const [page, setPage] = useState(1), [q, setQ] = useState(''), [status, setStatus] = useState(''), [view, setView] = useState();
  const d = useList(`/admin/enquiries?page=${page}&limit=20&q=${encodeURIComponent(q)}${status && `&status=${status}`}`);
  const users = useList('/admin/users?status=active&limit=100');
  const statuses = ['new', 'in-progress', 'closed', 'spam'];
  const patch = (id, b) => d.run(() => send(`/admin/enquiries/${id}`, 'PATCH', b));
  return <><div style={box}><label>Search <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
    <label>Status <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{statuses.map((s) => <option key={s}>{s}</option>)}</select></label></div>
    <p role="status">{d.msg || (users.msg && `Assignee list unavailable: ${users.msg}`)}</p>
    {d.data.map((x) => <div key={x.id} style={box}><b>{x.name}</b> {x.email} {x.company}
      <select aria-label="Status" value={x.status} onChange={(e) => patch(x.id, { status: e.target.value })}>{statuses.map((s) => <option key={s}>{s}</option>)}</select>
      <select aria-label="Assignee" value={x.assignee || ''} onChange={(e) => patch(x.id, { assignee: e.target.value || null })}><option value="">Unassigned</option>
        {x.assignee && !users.data.some((u) => u.id === x.assignee) && <option value={x.assignee}>Current assignee</option>}{users.data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      <button onClick={() => api(`/admin/enquiries/${x.id}`).then((r) => setView(r.data)).catch((e) => setView({ error: e.message }))}>View</button>
      <Confirm label="Delete" onYes={() => d.run(() => send(`/admin/enquiries/${x.id}`, 'DELETE'), 'Deleted')} />
      {view?.id === x.id && <p style={{ width: '100%', whiteSpace: 'pre-wrap' }}>{x.phone}{'\n'}{view.message}</p>}</div>)}
    <Pager meta={d.meta} page={page} set={setPage} /></>;
}
