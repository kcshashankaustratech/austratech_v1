import { useEffect, useState } from 'react';
import { adminRequest as api } from '../lib/api';

const box = { border: '1px solid #ccd', padding: 12, margin: '8px 0', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', overflowWrap: 'anywhere' };
const post = (path, body, method = 'POST') => api(path, { method, ...(body && { body: JSON.stringify(body) }) });
const when = (v) => v ? new Date(v).toLocaleString() : 'Never';

export function UserDetails({ user }) {
  return <dl style={{ width: '100%' }}>{[['Name', user.name], ['Email', user.email], ['Status', user.status], ['Roles', user.roles?.map((r) => r.name).join(', ')],
    ['MFA', user.mfaEnabled ?? user.mfa?.enabled ? 'Enabled' : 'Not enabled'], ['Last sign-in', when(user.lastLoginAt)], ['Created', when(user.createdAt)], ['ID', user.id]]
    .map(([k, v]) => <div key={k}><dt><b>{k}</b></dt><dd>{v}</dd></div>)}</dl>;
}

export function Account() {
  const [me, setMe] = useState(), [msg, setMsg] = useState('Loading…'), [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(), [code, setCode] = useState(''), [codes, setCodes] = useState();
  const run = async (fn) => { setBusy(true); setMsg('Working…'); try { setMsg(await fn()); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const load = async () => setMe((await api('/me')).data);
  useEffect(() => { run(async () => { await load(); return ''; }); }, []);
  const save = (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get('name').trim();
    if (name.length < 2 || name.length > 120) return setMsg('Name must be 2 to 120 characters.');
    run(async () => { await post('/me', { name }, 'PATCH'); await load(); return 'Profile updated'; });
  };
  const enable = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await post('/auth/mfa/enable', { code });
      // Update locally: the recovery codes are shown once, so don't risk a reload or sign-out here.
      setCodes(r.data.recoveryCodes); setSetup(); setCode(''); setMe((m) => ({ ...m, mfaEnabled: true }));
      return 'MFA enabled. Save your recovery codes now.';
    });
  };
  return <><p role="status">{msg}</p>
    {!me && !busy && <button onClick={() => run(async () => { await load(); return ''; })}>Try again</button>}
    {me && <><h2>My profile</h2><div style={box}><UserDetails user={me} />
      <form key={me.name} onSubmit={save}><label>Name <input name="name" defaultValue={me.name} required minLength={2} maxLength={120} /></label> <button disabled={busy}>Save profile</button></form></div>
      <h2>Two-step verification</h2><div style={box}>
        {me.mfaEnabled ? <span>MFA is enabled.</span> : !setup && <button disabled={busy} onClick={() => run(async () => { setSetup((await post('/auth/mfa/setup')).data); return 'Add the key to your authenticator app, then enter its code.'; })}>Set up MFA</button>}
        {setup && <form onSubmit={enable}><p>Setup key: <code>{setup.secret}</code></p><p><a href={setup.otpauthUrl}>Open in authenticator app</a></p>
          <label>6-digit code <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required /></label> <button disabled={busy}>Enable MFA</button> <button type="button" onClick={() => { setSetup(); setCode(''); setMsg(''); }}>Cancel</button></form>}
        {codes && <div style={{ width: '100%' }}><p>Recovery codes (shown only once):</p><pre>{codes.join('\n')}</pre><button onClick={() => setCodes()}>I have saved them</button></div>}
      </div></>}</>;
}
