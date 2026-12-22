import { Account } from './Account';
import { ContentTools, Users, Enquiries, Confirm } from './Tools';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminRequest as api, mediaUrl } from '../lib/api';

const json = (path, method, body) => api(path, { method, ...(body && { body: JSON.stringify(body) }) });
const form = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
const box = { borderTop: '1px solid #ccc', padding: '12px 0', display: 'grid', gap: 8 };
const Field = ({ label, ...p }) => <label>{label} <input {...p} /></label>;
const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'publish'];
const SYSTEM = ['users', 'roles', 'content-types', 'media', 'taxonomy', 'menus', 'settings', 'seo', 'enquiries', 'comments'].map((s) => `${s}.manage`).concat('audit.view');

function useData(path) {
  const [data, setData] = useState(), [meta, setMeta] = useState(), [msg, setMsg] = useState('Loading…'), [busy, setBusy] = useState(false);
  const load = () => api(path).then((r) => { setData(r.data); setMeta(r.meta); setMsg(''); }).catch((e) => setMsg(e.message));
  useEffect(() => { setData(); setMsg('Loading…'); load(); }, [path]);
  const run = async (fn, done = 'Saved') => { setBusy(true); try { await fn(); await load(); setMsg(done); return true; } catch (e) { setMsg(e.message); return false; } finally { setBusy(false); } };
  return { data, setData, meta, msg, run, busy };
}
const Status = ({ d }) => <p role="status">{d.msg || (d.data?.length === 0 ? 'Nothing here yet.' : '')}</p>;
function Roles() {
  const d = useData('/admin/roles'), types = useData('/admin/content-types');
  const [role, setRole] = useState(), [detail, setDetail] = useState(), [err, setErr] = useState('');
  const open = async (id, then) => { setErr('Loading role…'); try { then((await api(`/admin/roles/${id}`)).data); setErr(''); } catch (e) { setErr(e.message); } };
  async function save(e) {
    const v = form(e), f = new FormData(e.target);
    const known = ['*', ...(types.data || []).map((t) => t.key)];
    const kept = (role.contentPermissions || []).filter((p) => !known.includes(p.contentType));
    const body = { name: v.name, description: v.description, mfaRequired: !!v.mfaRequired, ownContentOnly: !!v.ownContentOnly, systemPermissions: f.getAll('system'),
      contentPermissions: [...kept, ...known.map((k) => ({ contentType: k, actions: f.getAll(`c:${k}`) })).filter((p) => p.actions.length)] };
    if (await d.run(() => role.id ? json(`/admin/roles/${role.id}`, 'PATCH', body) : json('/admin/roles', 'POST', { ...body, key: v.key }))) setRole();
  }
  const check = (name, value, on, label = value) => <label key={name + value}><input type="checkbox" name={name} value={value} defaultChecked={on} /> {label} </label>;
  return <><button onClick={() => setRole({})}>New role</button><Status d={d} /><p role="status">{err}</p>
    {detail && <div style={box}><b>{detail.name}</b> <span>{detail.key}</span> <p>{detail.description}</p><p>{detail.superAdmin ? 'Super Admin: all permissions' : `System: ${detail.systemPermissions?.join(', ') || 'none'}`}</p>{detail.contentPermissions?.map((p) => <p key={p.contentType}>{p.contentType}: {p.actions.join(', ')}</p>)}<p>MFA required: {detail.mfaRequired ? 'yes' : 'no'}. Own content only: {detail.ownContentOnly ? 'yes' : 'no'}. Built-in: {detail.isSystem ? 'yes' : 'no'}.</p><button onClick={() => setDetail()}>Close</button></div>}
    {role && <form key={role.id || 'new'} onSubmit={save} style={box}>
      {!role.id && <Field label="Key" name="key" required pattern="[a-z][a-z0-9_]{1,39}" />}
      <Field label="Name" name="name" required minLength={2} maxLength={80} defaultValue={role.name} />
      <Field label="Description" name="description" maxLength={300} defaultValue={role.description} />
      <div>{check('mfaRequired', 'on', role.mfaRequired, 'Require MFA')}{check('ownContentOnly', 'on', role.ownContentOnly, 'Own content only')}</div>
      <fieldset><legend>System permissions</legend>{SYSTEM.map((s) => check('system', s, role.systemPermissions?.includes(s)))}</fieldset>
      {['*', ...(types.data || []).map((t) => t.key)].map((k) => <fieldset key={k}><legend>{k === '*' ? 'All content types' : k}</legend>
        {ACTIONS.map((a) => check(`c:${k}`, a, role.contentPermissions?.find((p) => p.contentType === k)?.actions.includes(a), a))}</fieldset>)}
      <div><button disabled={d.busy || !types.data}>Save role</button> <button type="button" onClick={() => setRole()}>Cancel</button></div>
    </form>}
    {d.data?.map((r) => <div key={r.id} style={box}><b>{r.name}</b> <button onClick={() => open(r.id, setDetail)}>View</button>
      {!r.superAdmin && <div><button onClick={() => open(r.id, setRole)}>Edit</button> {!r.isSystem && <Confirm label="Delete" onYes={() => d.run(() => json(`/admin/roles/${r.id}`, 'DELETE'), 'Deleted')} />}</div>}</div>)}</>;
}

function Types() {
  const d = useData('/admin/content-types'), ft = useData('/admin/content-types/field-types');
  const [view, setView] = useState();
  const show = (path) => api(path).then((r) => setView(r.data)).catch((e) => setView(e.message));
  return <><Status d={d} />{d.data?.map((t) => <div key={t.key} style={box}><b>{t.name} (v{t.version}, {t.enabled ? 'enabled' : 'disabled'})</b>
    <div><button onClick={() => show(`/admin/content-types/${t.key}`)}>Definition</button> <button onClick={() => show(`/admin/content-types/${t.key}/versions`)}>Versions</button>{' '}
      {Array.from({ length: t.version }, (_, i) => <button key={i} onClick={() => show(`/admin/content-types/${t.key}/versions/${i + 1}`)}>v{i + 1}</button>)}{' '}
      <Confirm label={t.enabled ? 'Disable' : 'Enable'} disabled={d.busy} onYes={() => d.run(() => json(`/admin/content-types/${t.key}/${t.enabled ? 'disable' : 'enable'}`, 'POST'))} /></div></div>)}
    {view && <pre style={{ overflow: 'auto' }}>{JSON.stringify(view, null, 2)}</pre>}
    <details><summary>Field types</summary><pre style={{ overflow: 'auto' }}>{ft.msg || JSON.stringify(ft.data?.fieldTypes, null, 2)}</pre></details></>;
}

function Redirects() {
  const d = useData('/admin/redirects');
  const add = async (e) => { const v = form(e), el = e.target; if (await d.run(() => json('/admin/redirects', 'POST', { ...v, status: Number(v.status) }))) el.reset(); };
  return <><form onSubmit={add} style={box}><Field label="From" name="from" required placeholder="/old-page" /><Field label="To" name="to" required placeholder="/new-page" />
    <select name="status"><option value="301">301 permanent</option><option value="302">302 temporary</option></select><button disabled={d.busy}>Add redirect</button></form>
    <Status d={d} />{d.data?.map((r) => <div key={r.id} style={box}>{r.from} to {r.to} ({r.status})<div><Confirm label="Delete" onYes={() => d.run(() => json(`/admin/redirects/${r.id}`, 'DELETE'), 'Deleted')} /></div></div>)}</>;
}

const TEXT = ['companyName', 'tagline', 'email', 'phone', 'address', 'footerText', 'enquiryRecipient'], SOCIAL = ['linkedin', 'facebook', 'instagram', 'x', 'youtube'];
function Settings() {
  const d = useData('/admin/settings'), s = d.data;
  const save = (e) => { const v = form(e); d.run(() => json('/admin/settings', 'PATCH', { ...Object.fromEntries(TEXT.map((k) => [k, v[k]])), social: Object.fromEntries(SOCIAL.map((k) => [k, v[k]])), logo: v.logo || null, commentsAutoApprove: !!v.commentsAutoApprove })); };
  return <><Status d={d} />{s && <form onSubmit={save} style={box}>
    {TEXT.map((k) => <Field key={k} label={k} name={k} type={/email|Recipient/.test(k) ? 'email' : 'text'} defaultValue={s[k]} />)}
    {SOCIAL.map((k) => <Field key={k} label={k} name={k} type="url" defaultValue={s.social?.[k]} />)}
    <Field label="Logo media ID" name="logo" defaultValue={s.logo || ''} />
    <label><input type="checkbox" name="commentsAutoApprove" defaultChecked={s.commentsAutoApprove} /> Auto-approve comments</label>
    <button disabled={d.busy}>Save settings</button></form>}</>;
}

function Menus() {
  const [loc, setLoc] = useState('header');
  const d = useData(`/admin/menus/${loc}`), items = d.data?.items || [];
  const set = (next) => d.setData({ ...d.data, items: next });
  const blank = { label: '', url: '/', newTab: false };
  const list = (rows, change, top) => <>{rows.map((x, i) => {
    const edit = (patch) => change(rows.map((r, j) => j === i ? { ...r, ...patch } : r));
    return <div key={i} style={{ ...box, marginLeft: top ? 0 : 24 }}><div>
      <input aria-label="Label" placeholder="Label" required maxLength={40} value={x.label} onChange={(e) => edit({ label: e.target.value })} />
      <input aria-label="URL" required value={x.url} onChange={(e) => edit({ url: e.target.value })} />
      <label><input type="checkbox" checked={x.newTab} onChange={(e) => edit({ newTab: e.target.checked })} /> New tab</label>
      <button type="button" disabled={!i} onClick={() => { const n = [...rows]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; change(n); }}>Move up</button>
      <button type="button" onClick={() => change(rows.filter((_, j) => j !== i))}>Remove</button></div>
      {top && list(x.children || [], (children) => edit({ children }))}</div>;
  })}<div><button type="button" disabled={rows.length >= (top ? 12 : 10)} onClick={() => change([...rows, top ? { ...blank, children: [] } : blank])}>Add {top ? 'link' : 'nested link'}</button></div></>;
  return <><select value={loc} onChange={(e) => setLoc(e.target.value)}><option>header</option><option>footer</option></select><Status d={{ msg: d.msg }} />
    {d.data && <form onSubmit={(e) => { e.preventDefault(); d.run(() => json(`/admin/menus/${loc}`, 'PUT', { items })); }}>{list(items, set, true)}<button disabled={d.busy}>Save menu</button></form>}</>;
}

function Media({ canManage }) {
  const [page, setPage] = useState(1), [q, setQ] = useState(''), [used, setUsed] = useState({}), [detail, setDetail] = useState();
  const d = useData(`/admin/media?page=${page}&limit=20&q=${encodeURIComponent(q)}`);
  const send = (path, method, body) => d.run(() => api(path, { method, body }));
  return <><form onSubmit={async (e) => { e.preventDefault(); const el = e.target; if (await send('/admin/media', 'POST', new FormData(el))) el.reset(); }} style={box}>
    <input type="file" name="file" required /><Field label="Alt text" name="alt" maxLength={200} /><button disabled={d.busy}>Upload</button></form>
    <Field label="Search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /><Status d={d} />
    {d.data?.map((m) => <div key={m.id} style={box}>{m.kind === 'image' && <img src={mediaUrl(m)} alt={m.alt || ''} width="120" />}<b>{m.filename}</b>
      <form onSubmit={(e) => { const v = form(e); d.run(() => json(`/admin/media/${m.id}`, 'PATCH', { ...v, decorative: !!v.decorative })); }}>
        {[['title', 120], ['alt', 200], ['caption', 300]].map(([k, n]) => <Field key={k} label={k} name={k} maxLength={n} defaultValue={m[k]} />)}
        <label><input type="checkbox" name="decorative" defaultChecked={m.decorative} /> Decorative</label><button disabled={d.busy}>Save</button></form>
      <div><button onClick={() => api(`/admin/media/${m.id}`).then((r) => setDetail(r.data)).catch((e) => setDetail({ id: m.id, error: e.message }))}>View details</button>{detail?.id === m.id && <pre style={{ overflow: 'auto' }}>{JSON.stringify(detail, null, 2)}</pre>} <button onClick={() => api(`/admin/media/${m.id}/usage`).then((r) => setUsed((u) => ({ ...u, [m.id]: r.data.map((x) => `${x.type}/${x.slug} (${x.status})`).join(', ') || 'Not used' }))).catch((e) => setUsed((u) => ({ ...u, [m.id]: e.message })))}>Show usage</button> {used[m.id]}</div>
      {canManage && <div><label>Replace file <input type="file" onChange={(e) => { const b = new FormData(); b.append('file', e.target.files[0]); send(`/admin/media/${m.id}/file`, 'PUT', b); e.target.value = ''; }} /></label>
        <Confirm label="Delete" onYes={() => d.run(() => json(`/admin/media/${m.id}`, 'DELETE'), 'Deleted')} /></div>}</div>)}
    {d.meta && <p><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button> {page}/{d.meta.totalPages} <button disabled={page >= d.meta.totalPages} onClick={() => setPage(page + 1)}>Next</button></p>}</>;
}

const TABS = [['Content workflows', ContentTools], ['Users', Users, 'users.manage'], ['Enquiries', Enquiries, 'enquiries.manage'], ['Roles', Roles, 'roles.manage'], ['Content types', Types, 'content-types.manage'], ['Media', Media], ['Menus', Menus, 'menus.manage'], ['Redirects', Redirects, 'seo.manage'], ['Settings', Settings, 'settings.manage'], ['My account', Account]];
export function Console() {
  const d = useData('/permissions'), [tab, setTab] = useState();
  const has = (p) => !p || d.data?.system.includes(p);
  const tabs = d.data ? TABS.filter(([, , p]) => has(p)) : [];
  const [name, View] = tabs.find(([n]) => n === tab) || tabs[0] || [];
  return <main style={{ padding: 24 }}><Link to="/admin">Back to dashboard</Link><p role="status">{d.msg}</p>
    <nav>{tabs.map(([n]) => <button key={n} aria-pressed={n === name} onClick={() => setTab(n)}>{n}</button>)}</nav>
    {View && <View canManage={has('media.manage')} />}</main>;
}
