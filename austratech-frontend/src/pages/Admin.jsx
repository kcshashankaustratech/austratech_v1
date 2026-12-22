
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  adminLogin,
  adminLogout,
  adminRequest,
  getToken,
  setToken
} from '../lib/api';
import { CONTENT_FORMS, insertImage, titleField, toForm, toPayload } from '../lib/contentForm';
import MediaField, { BodyImageButton } from '../components/MediaField';

import {
  ArrowLeft,
  LogOut,
  RefreshCw,
  Plus,
  Edit,
  Trash2,
  Send,
  Check,
  LayoutDashboard,
  FileText,
  Inbox,
  MessageSquare,
  Users,
  Settings
} from 'lucide-react';

const modules = [
  ['Overview', 'overview', LayoutDashboard],
  ['Blog posts', 'content/blog-post', FileText],
  ['Pages', 'content/page', FileText],
  ['Services', 'content/service', FileText],
  ['Portfolio', 'content/project', FileText],
  ['Team', 'content/team-member', Users],
  ['Partners', 'content/partner', FileText],
  ['Testimonials', 'content/testimonial', MessageSquare],
  ['Enquiries', 'enquiries', Inbox],
  ['Comments', 'comments', MessageSquare],
  ['Users', 'users', Users],
  ['Settings', 'settings', Settings]
];

// ==============================
// LOGIN COMPONENT WITH MFA
// ==============================

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [step, setStep] = useState('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [enrollmentData, setEnrollmentData] = useState(null);

  const nav = useNavigate();

  async function submitLogin(e) {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      const result = await adminLogin(email, password);

      if (result.status === 'mfa_required') {
        setMfaToken(result.mfaToken);
        setStep('mfa');
        return;
      }

      if (result.status === 'mfa_enrollment_required') {
        setMfaToken(result.mfaToken);

        const enrollment = await adminRequest(
          '/auth/mfa/enroll/start',
          {
            method: 'POST',
            body: JSON.stringify({
              mfaToken: result.mfaToken
            })
          }
        );

        setNotice(
          'Set up MFA using an authenticator app. ' +
          'Enter the generated secret into your authenticator ' +
          'and then submit the verification code.'
        );

        setCode('');
        setStep('enroll');
        setEnrollmentData(enrollment.data);

        return;
      }

      if (result.accessToken) {
        nav('/admin');
      } else {
        throw new Error('Unexpected login response.');
      }

    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyMfa(e) {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      const result = await adminRequest(
        '/auth/mfa/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            mfaToken,
            code: code.trim(),
            ...(recoveryCode
              ? { recoveryCode: recoveryCode.trim() }
              : {})
          })
        }
      );

      if (result.data?.accessToken) {
        setToken(result.data.accessToken);
        nav('/admin');
      } else {
        throw new Error('MFA verification did not return a session.');
      }

    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function finishEnrollment(e) {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      const result = await adminRequest(
        '/auth/mfa/enroll/finish',
        {
          method: 'POST',
          body: JSON.stringify({
            mfaToken,
            code: code.trim()
          })
        }
      );

      if (result.data?.accessToken) {
        setToken(result.data.accessToken);

        if (result.data.recoveryCodes) {
          setNotice(
            'MFA enabled. Save your recovery codes securely.'
          );
        }

        nav('/admin');
      } else {
        throw new Error('MFA enrollment was not completed.');
      }

    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-login">

      <Link to="/" className="admin-back">
        <ArrowLeft size={16} />
        Back to Austratech
      </Link>

      <form
        className="admin-login-card"
        onSubmit={
          step === 'login'
            ? submitLogin
            : step === 'mfa'
              ? verifyMfa
              : finishEnrollment
        }
      >

        <span className="eyebrow">
          AUSTRATECH / CMS
        </span>

        <h1>
          {step === 'login'
            ? <>Administrator<br />sign in.</>
            : step === 'mfa'
              ? <>Verify your<br />identity.</>
              : <>Set up<br />authenticator.</>}
        </h1>

        <p>
          {step === 'login'
            ? 'Use your authorised CMS account to manage website content.'
            : step === 'mfa'
              ? 'Enter the 6-digit verification code from your authenticator app.'
              : 'Complete MFA setup to securely access the CMS.'}
        </p>

        {step === 'login' && (
          <>
            <label>
              Email address
              <input
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                autoComplete="username"
              />
            </label>

            <label>
              Password
              <input
                type="password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>
          </>
        )}

        {step === 'mfa' && (
          <>
            <label>
              Authenticator code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required={!recoveryCode}
                value={code}
                onChange={e => setCode(e.target.value)}
                placeholder="000000"
              />
            </label>

            <label>
              Recovery code (optional)
              <input
                value={recoveryCode}
                onChange={e => setRecoveryCode(e.target.value)}
                placeholder="Enter recovery code"
              />
            </label>
          </>
        )}

        {step === 'enroll' && enrollmentData && (
          <>
            <label>
              MFA Secret
              <input
                readOnly
                value={enrollmentData.secret || ''}
              />
            </label>

            <p>
              Add this secret to Google Authenticator,
              Microsoft Authenticator, or another TOTP app.
            </p>

            <label>
              Verification code
              <input
                inputMode="numeric"
                maxLength={6}
                required
                value={code}
                onChange={e => setCode(e.target.value)}
                placeholder="000000"
              />
            </label>
          </>
        )}

        {notice && (
          <div className="admin-notice">
            {notice}
          </div>
        )}

        {error && (
          <div className="admin-error">
            {error}
          </div>
        )}

        <button
          className="button button-dark"
          disabled={busy}
        >
          {busy
            ? 'Verifying…'
            : step === 'login'
              ? 'Sign in securely'
              : step === 'mfa'
                ? 'Verify and sign in'
                : 'Enable MFA and sign in'}
        </button>

        {step !== 'login' && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setStep('login');
              setCode('');
              setRecoveryCode('');
              setMfaToken('');
              setEnrollmentData(null);
              setError('');
              setNotice('');
            }}
          >
            Back to login
          </button>
        )}

        <small>
          Admin access is intentionally not linked from public pages.
        </small>

        <Link to="/forgot-password">Forgot password?</Link>
</form>
    </main>
  );
}

// ==============================
// ADMIN COMPONENT
// ==============================

function Admin() {
  const nav = useNavigate();

  const [section, setSection] = useState('overview');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState(null);

  const [form, setForm] = useState(null);
  const [uploads, setUploads] = useState(0);
  const bodyRef = useRef(null);
  const config = edit && CONTENT_FORMS[edit.type];

  useEffect(() => {
    if (!getToken()) nav('/login');
  }, []);

  const load = async () => {
    setLoading(true);
    setError('');

    try {
      if (section === 'overview') {
        const [
          blogs,
          enquiries,
          comments,
          users
        ] = await Promise.allSettled([
          adminRequest('/admin/content/blog-post?limit=100'),
          adminRequest('/admin/enquiries?limit=100'),
          adminRequest('/admin/comments?limit=100'),
          adminRequest('/admin/users?limit=100')
        ]);

        setData([
          {
            label: 'Blog entries',
            value: blogs.status === 'fulfilled'
              ? (blogs.value.data?.length ??
                blogs.value.data?.items?.length ?? '—')
              : '—'
          },
          {
            label: 'Enquiries',
            value: enquiries.status === 'fulfilled'
              ? (enquiries.value.data?.length ??
                enquiries.value.data?.items?.length ?? '—')
              : '—'
          },
          {
            label: 'Comments',
            value: comments.status === 'fulfilled'
              ? (comments.value.data?.length ??
                comments.value.data?.items?.length ?? '—')
              : '—'
          },
          {
            label: 'Users',
            value: users.status === 'fulfilled'
              ? (users.value.data?.length ??
                users.value.data?.items?.length ?? '—')
              : '—'
          }
        ]);
      }

      else if (section.startsWith('content/')) {
        const r = await adminRequest(
          `/admin/${section}?limit=100&q=${encodeURIComponent(query)}`
        );

        setData(r.data?.items || r.data || []);
      }

      else if (
        section === 'enquiries' ||
        section === 'comments' ||
        section === 'users'
      ) {
        const r = await adminRequest(
          `/admin/${section}?limit=100&q=${encodeURIComponent(query)}`
        );

        setData(r.data?.items || r.data || []);
      }

      else if (section === 'settings') {
        const r = await adminRequest('/admin/settings');
        setData([r.data || {}]);
      }

      else {
        setData([]);
      }

    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [section]);

  function startCreate() {
    const type = section.split('/')[1];
    setError('');
    setForm(toForm(type));
    setEdit({ id: null, type });
  }

  async function startEdit(item) {
    const type = section.split('/')[1];
    const id = item.id || item._id;
    setError('');

    try {
      // The list response omits most fields, so load the full entry.
      const { data: entry } = await adminRequest(`/admin/content/${type}/${id}`);
      setForm(toForm(type, entry));
      setEdit({ id, type, version: entry.version });
    } catch (e) {
      setError(e.message);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (uploads) return;
    setError('');

    const missing = config.media.find(m => m.required && !form.media[m.key]?.length);
    if (missing) {
      setError(`${missing.label} is required.`);
      return;
    }

    try {
      const payload = toPayload(edit.type, form);

      await adminRequest(
        edit.id
          ? `/admin/content/${edit.type}/${edit.id}`
          : `/admin/content/${edit.type}`,
        {
          method: edit.id ? 'PATCH' : 'POST',
          body: JSON.stringify(
            edit.id ? { version: edit.version, ...payload } : payload
          )
        }
      );

      setEdit(null);

      setNotice(
        'Saved. You can submit for review or publish according to your CMS permissions.'
      );

      load();

    } catch (e) {
      setError(e.message);
    }
  }

  const setMedia = key => next =>
    setForm(current => ({
      ...current,
      media: { ...current.media, [key]: next(current.media[key]) }
    }));

  async function action(item, verb) {
    try {
      const id = item.id || item._id;
      const type = section.split('/')[1];

      const version = item.version || item.currentVersion || 1;

      await adminRequest(
        `/admin/content/${type}/${id}/${verb}`,
        {
          method: 'POST',
          body: JSON.stringify({ version })
        }
      );

      setNotice(`Content ${verb} action completed.`);
      load();

    } catch (e) {
      setError(e.message);
    }
  }

  async function remove(item) {
    if (!confirm('Delete this item? This cannot be undone.')) return;

    try {
      await adminRequest(
        `/admin/content/${section.split('/')[1]}/${item.id || item._id}`,
        {
          method: 'DELETE'
        }
      );

      load();

    } catch (e) {
      setError(e.message);
    }
  }

  async function moderate(item, status) {
    try {
      await adminRequest(
        `/admin/comments/${item.id || item._id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status })
        }
      );

      load();

    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="admin-shell">

      <aside className="admin-sidebar">

        <Link to="/" className="admin-brand">
          AUSTRATECH
          <small>CONTENT MANAGEMENT</small>
        </Link>

        {modules.map(([label, key, Icon]) => (
          <button
            className={section === key ? 'selected' : ''}
            key={key}
            onClick={() => {
              setSection(key);
              setEdit(null);
            }}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}

        <Link to="/admin/manage">More tools &amp; password</Link>

        <button
          className="admin-logout"
          onClick={async () => {
            await adminLogout();
            nav('/login');
          }}
        >
          <LogOut size={17} />
          Sign out
        </button>

      </aside>

      <main className="admin-main">

        <header className="admin-top">
          <div>
            <span className="eyebrow">
              CONTENT MANAGEMENT SYSTEM
            </span>

            <h1>
              {modules.find(m => m[1] === section)?.[0] || section}
            </h1>
          </div>

          <button className="admin-refresh" onClick={load}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </header>

        {notice && (
          <div className="admin-notice">
            {notice}
            <button onClick={() => setNotice('')}>×</button>
          </div>
        )}

        {error && (
          <div className="admin-error">
            {error}
            <button onClick={() => setError('')}>×</button>
          </div>
        )}

        {section !== 'overview' && !edit && (
          <div className="admin-toolbar">

            <input
              placeholder="Search records…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && load()}
            />

            {section.startsWith('content/') && (
              <button
                className="button button-dark"
                onClick={startCreate}
              >
                <Plus size={16} />
                New entry
              </button>
            )}

          </div>
        )}

        {edit ? (
          <form className="admin-editor" onSubmit={save}>

            <h2>
              {edit.id ? 'Edit content' : 'Create content'}
            </h2>

            <label>
              {titleField(edit.type).label}
              <input
                required
                maxLength={titleField(edit.type).max}
                value={form.title}
                onChange={e =>
                  setForm({ ...form, title: e.target.value })
                }
              />
            </label>

            {!config.noSlug && (
              <label>
                Slug (optional)
                <input
                  value={form.slug}
                  placeholder={edit.id ? 'Leave blank to keep the current slug' : 'Leave blank to generate from the title'}
                  onChange={e =>
                    setForm({ ...form, slug: e.target.value })
                  }
                />
              </label>
            )}

            {config.extra?.map(field => {
              const Control = field.type === 'textarea' ? 'textarea' : 'input';
              const isCheckbox = field.type === 'checkbox';
              return (
                <label key={field.key}>
                  {field.label}{field.required || isCheckbox ? '' : ' (optional)'}
                  <Control
                    type={field.type === 'textarea' ? undefined : field.type || 'text'}
                    required={field.required}
                    maxLength={field.max}
                    min={field.type === 'number' ? 0 : undefined}
                    max={field.type === 'number' ? 9999 : undefined}
                    checked={isCheckbox ? form.extra[field.key] : undefined}
                    value={isCheckbox ? undefined : form.extra[field.key]}
                    onChange={e => {
                      const value = isCheckbox ? e.target.checked : e.target.value;
                      setForm(current => ({
                        ...current,
                        extra: { ...current.extra, [field.key]: value }
                      }));
                    }}
                  />
                </label>
              );
            })}

            {config.summary && (
              <label>
                {config.summary.label}
                <input
                  required
                  maxLength={config.summary.max}
                  value={form.summary}
                  onChange={e =>
                    setForm({ ...form, summary: e.target.value })
                  }
                />
              </label>
            )}

            {config.media.map(field => (
              <MediaField
                key={`${edit.type}-${edit.id || 'new'}-${field.key}`}
                field={field}
                value={form.media[field.key]}
                defaultAlt={form.title}
                onChange={setMedia(field.key)}
                onBusy={n => setUploads(count => count + n)}
              />
            ))}

            {config.body && (
              <label>
                {config.body.label} (plain text or rich-text JSON{config.body.required ? '' : ', optional'})
                <textarea
                  ref={bodyRef}
                  rows="12"
                  required={config.body.required}
                  value={form.body}
                  onChange={e =>
                    setForm({ ...form, body: e.target.value })
                  }
                />
              </label>
            )}

            {config.bodyImages && (
              <BodyImageButton
                key={`${edit.type}-${edit.id || 'new'}-body`}
                onBusy={n => setUploads(count => count + n)}
                onInsert={id => {
                  const position = bodyRef.current?.selectionStart;
                  setForm(current => ({
                    ...current,
                    body: insertImage(current.body, id, position)
                  }));
                }}
              />
            )}

            <label>
              Change note (optional)
              <input
                maxLength={200}
                value={form.note}
                onChange={e =>
                  setForm({ ...form, note: e.target.value })
                }
              />
            </label>

            <div className="admin-actions">

              <button className="button button-dark" disabled={uploads > 0}>
                {uploads > 0 ? 'Uploading image…' : 'Save'}
              </button>

              <button
                type="button"
                className="button"
                onClick={() => setEdit(null)}
              >
                Cancel
              </button>

            </div>

          </form>
        ) : loading ? (
          <p className="status">Loading admin data…</p>

        ) : section === 'overview' ? (
          <div className="admin-stats">

            {data.map((x, index) => (
                <article key={`stat-${x.label || 'item'}-${index}`}>
                <span>{x.label}</span>
                <strong>{x.value}</strong>
                </article>
            ))}

          </div>

        ) : error ? null : (
          <div className="admin-table-wrap">

            <table className="admin-table">

              <thead>
                <tr>
                  <th>Title / record</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>

                {data.map(item => (
                  <tr key={item.id || item._id}>

                    <td>
                      <strong>
                        {item.data?.title ||
                          item.data?.name ||
                          item.data?.authorName ||
                          item.title ||
                          item.name ||
                          item.email ||
                          item.message ||
                          item.slug ||
                          item._id}
                      </strong>

                      <small>
                        {item.slug || item.email || item._id}
                      </small>
                    </td>

                    <td>
                      {item.status || item.workflow?.status || '—'}
                    </td>

                    <td>
                      {item.updatedAt
                        ? new Date(item.updatedAt).toLocaleDateString()
                        : '—'}
                    </td>

                    <td className="admin-actions">

                      {section.startsWith('content/') ? (
                        <>
                          <button
                            title="Edit"
                            onClick={() => startEdit(item)}
                          >
                            <Edit size={15} />
                          </button>

                          <button
                            title="Submit"
                            onClick={() => action(item, 'submit')}
                          >
                            <Send size={15} />
                          </button>

                          <button
                            title="Publish"
                            onClick={() => action(item, 'publish')}
                          >
                            <Check size={15} />
                          </button>

                          <button
                            title="Delete"
                            onClick={() => remove(item)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </>
                      ) : section === 'comments' ? (
                        <>
                          <button
                            onClick={() => moderate(item, 'approved')}
                          >
                            Approve
                          </button>

                          <button
                            onClick={() => moderate(item, 'rejected')}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span>Read only / managed by API</span>
                      )}

                    </td>

                  </tr>
                ))}

              </tbody>

            </table>

            {!data.length && (
              <div className="empty-state">
                No records found.
              </div>
            )}

          </div>
        )}

      </main>
    </div>
  );
}

export { Login, Admin };














// import React, { useEffect, useRef, useState } from 'react';
// import { Link, useNavigate } from 'react-router-dom';
// import {
//   adminLogin,
//   adminLogout,
//   adminRequest,
//   getToken,
//   setToken
// } from '../lib/api';
// import { CONTENT_FORMS, insertImage, titleField, toForm, toPayload } from '../lib/contentForm';
// import MediaField, { BodyImageButton } from '../components/MediaField';

// import {
//   ArrowLeft,
//   LogOut,
//   RefreshCw,
//   Plus,
//   Edit,
//   Trash2,
//   Send,
//   Check,
//   LayoutDashboard,
//   FileText,
//   Inbox,
//   MessageSquare,
//   Users,
//   Settings
// } from 'lucide-react';

// const modules = [
//   ['Overview', 'overview', LayoutDashboard],
//   ['Blog posts', 'content/blog-post', FileText],
//   ['Pages', 'content/page', FileText],
//   ['Services', 'content/service', FileText],
//   ['Portfolio', 'content/project', FileText],
//   ['Team', 'content/team-member', Users],
//   ['Partners', 'content/partner', FileText],
//   ['Testimonials', 'content/testimonial', MessageSquare],
//   ['Enquiries', 'enquiries', Inbox],
//   ['Comments', 'comments', MessageSquare],
//   ['Users', 'users', Users],
//   ['Settings', 'settings', Settings]
// ];

// // ==============================
// // LOGIN COMPONENT WITH MFA
// // ==============================

// function Login() {
//   const [email, setEmail] = useState('');
//   const [password, setPassword] = useState('');
//   const [code, setCode] = useState('');
//   const [recoveryCode, setRecoveryCode] = useState('');
//   const [mfaToken, setMfaToken] = useState('');
//   const [step, setStep] = useState('login');
//   const [busy, setBusy] = useState(false);
//   const [error, setError] = useState('');
//   const [notice, setNotice] = useState('');
//   const [enrollmentData, setEnrollmentData] = useState(null);

//   const nav = useNavigate();

//   async function submitLogin(e) {
//     e.preventDefault();
//     setBusy(true);
//     setError('');

//     try {
//       const result = await adminLogin(email, password);

//       if (result.status === 'mfa_required') {
//         setMfaToken(result.mfaToken);
//         setStep('mfa');
//         return;
//       }

//       if (result.status === 'mfa_enrollment_required') {
//         setMfaToken(result.mfaToken);

//         const enrollment = await adminRequest(
//           '/auth/mfa/enroll/start',
//           {
//             method: 'POST',
//             body: JSON.stringify({
//               mfaToken: result.mfaToken
//             })
//           }
//         );

//         setNotice(
//           'Set up MFA using an authenticator app. ' +
//           'Enter the generated secret into your authenticator ' +
//           'and then submit the verification code.'
//         );

//         setCode('');
//         setStep('enroll');
//         setEnrollmentData(enrollment.data);

//         return;
//       }

//       if (result.accessToken) {
//         nav('/admin');
//       } else {
//         throw new Error('Unexpected login response.');
//       }

//     } catch (e) {
//       setError(e.message);
//     } finally {
//       setBusy(false);
//     }
//   }

//   async function verifyMfa(e) {
//     e.preventDefault();
//     setBusy(true);
//     setError('');

//     try {
//       const result = await adminRequest(
//         '/auth/mfa/verify',
//         {
//           method: 'POST',
//           body: JSON.stringify({
//             mfaToken,
//             code: code.trim(),
//             ...(recoveryCode
//               ? { recoveryCode: recoveryCode.trim() }
//               : {})
//           })
//         }
//       );

//       if (result.data?.accessToken) {
//         setToken(result.data.accessToken);
//         nav('/admin');
//       } else {
//         throw new Error('MFA verification did not return a session.');
//       }

//     } catch (e) {
//       setError(e.message);
//     } finally {
//       setBusy(false);
//     }
//   }

//   async function finishEnrollment(e) {
//     e.preventDefault();
//     setBusy(true);
//     setError('');

//     try {
//       const result = await adminRequest(
//         '/auth/mfa/enroll/finish',
//         {
//           method: 'POST',
//           body: JSON.stringify({
//             mfaToken,
//             code: code.trim()
//           })
//         }
//       );

//       if (result.data?.accessToken) {
//         setToken(result.data.accessToken);

//         if (result.data.recoveryCodes) {
//           setNotice(
//             'MFA enabled. Save your recovery codes securely.'
//           );
//         }

//         nav('/admin');
//       } else {
//         throw new Error('MFA enrollment was not completed.');
//       }

//     } catch (e) {
//       setError(e.message);
//     } finally {
//       setBusy(false);
//     }
//   }

//   return (
//     <main className="admin-login">

//       <Link to="/" className="admin-back">
//         <ArrowLeft size={16} />
//         Back to Austratech
//       </Link>

//       <form
//         className="admin-login-card"
//         onSubmit={
//           step === 'login'
//             ? submitLogin
//             : step === 'mfa'
//               ? verifyMfa
//               : finishEnrollment
//         }
//       >

//         <span className="eyebrow">
//           AUSTRATECH / CMS
//         </span>

//         <h1>
//           {step === 'login'
//             ? <>Administrator<br />sign in.</>
//             : step === 'mfa'
//               ? <>Verify your<br />identity.</>
//               : <>Set up<br />authenticator.</>}
//         </h1>

//         <p>
//           {step === 'login'
//             ? 'Use your authorised CMS account to manage website content.'
//             : step === 'mfa'
//               ? 'Enter the 6-digit verification code from your authenticator app.'
//               : 'Complete MFA setup to securely access the CMS.'}
//         </p>

//         {step === 'login' && (
//           <>
//             <label>
//               Email address
//               <input
//                 type="email"
//                 required
//                 value={email}
//                 onChange={e => setEmail(e.target.value)}
//                 autoComplete="username"
//               />
//             </label>

//             <label>
//               Password
//               <input
//                 type="password"
//                 required
//                 value={password}
//                 onChange={e => setPassword(e.target.value)}
//                 autoComplete="current-password"
//               />
//             </label>
//           </>
//         )}

//         {step === 'mfa' && (
//           <>
//             <label>
//               Authenticator code
//               <input
//                 inputMode="numeric"
//                 autoComplete="one-time-code"
//                 maxLength={6}
//                 required={!recoveryCode}
//                 value={code}
//                 onChange={e => setCode(e.target.value)}
//                 placeholder="000000"
//               />
//             </label>

//             <label>
//               Recovery code (optional)
//               <input
//                 value={recoveryCode}
//                 onChange={e => setRecoveryCode(e.target.value)}
//                 placeholder="Enter recovery code"
//               />
//             </label>
//           </>
//         )}

//         {step === 'enroll' && enrollmentData && (
//           <>
//             <label>
//               MFA Secret
//               <input
//                 readOnly
//                 value={enrollmentData.secret || ''}
//               />
//             </label>

//             <p>
//               Add this secret to Google Authenticator,
//               Microsoft Authenticator, or another TOTP app.
//             </p>

//             <label>
//               Verification code
//               <input
//                 inputMode="numeric"
//                 maxLength={6}
//                 required
//                 value={code}
//                 onChange={e => setCode(e.target.value)}
//                 placeholder="000000"
//               />
//             </label>
//           </>
//         )}

//         {notice && (
//           <div className="admin-notice">
//             {notice}
//           </div>
//         )}

//         {error && (
//           <div className="admin-error">
//             {error}
//           </div>
//         )}

//         <button
//           className="button button-dark"
//           disabled={busy}
//         >
//           {busy
//             ? 'Verifying…'
//             : step === 'login'
//               ? 'Sign in securely'
//               : step === 'mfa'
//                 ? 'Verify and sign in'
//                 : 'Enable MFA and sign in'}
//         </button>

//         {step !== 'login' && (
//           <button
//             type="button"
//             className="button"
//             onClick={() => {
//               setStep('login');
//               setCode('');
//               setRecoveryCode('');
//               setMfaToken('');
//               setEnrollmentData(null);
//               setError('');
//               setNotice('');
//             }}
//           >
//             Back to login
//           </button>
//         )}

//         <small>
//           Admin access is intentionally not linked from public pages.
//         </small>

//       </form>
//     </main>
//   );
// }

// // ==============================
// // ADMIN COMPONENT
// // ==============================

// function Admin() {
//   const nav = useNavigate();

//   const [section, setSection] = useState('overview');
//   const [data, setData] = useState([]);
//   const [loading, setLoading] = useState(false);
//   const [error, setError] = useState('');
//   const [notice, setNotice] = useState('');
//   const [query, setQuery] = useState('');
//   const [edit, setEdit] = useState(null);

//   const [form, setForm] = useState(null);
//   const [uploads, setUploads] = useState(0);
//   const bodyRef = useRef(null);
//   const config = edit && CONTENT_FORMS[edit.type];

//   useEffect(() => {
//     if (!getToken()) nav('/login');
//   }, []);

//   const load = async () => {
//     setLoading(true);
//     setError('');

//     try {
//       if (section === 'overview') {
//         const [
//           blogs,
//           enquiries,
//           comments,
//           users
//         ] = await Promise.allSettled([
//           adminRequest('/admin/content/blog-post?limit=100'),
//           adminRequest('/admin/enquiries?limit=100'),
//           adminRequest('/admin/comments?limit=100'),
//           adminRequest('/admin/users?limit=100')
//         ]);

//         setData([
//           {
//             label: 'Blog entries',
//             value: blogs.status === 'fulfilled'
//               ? (blogs.value.data?.length ??
//                 blogs.value.data?.items?.length ?? '—')
//               : '—'
//           },
//           {
//             label: 'Enquiries',
//             value: enquiries.status === 'fulfilled'
//               ? (enquiries.value.data?.length ??
//                 enquiries.value.data?.items?.length ?? '—')
//               : '—'
//           },
//           {
//             label: 'Comments',
//             value: comments.status === 'fulfilled'
//               ? (comments.value.data?.length ??
//                 comments.value.data?.items?.length ?? '—')
//               : '—'
//           },
//           {
//             label: 'Users',
//             value: users.status === 'fulfilled'
//               ? (users.value.data?.length ??
//                 users.value.data?.items?.length ?? '—')
//               : '—'
//           }
//         ]);
//       }

//       else if (section.startsWith('content/')) {
//         const r = await adminRequest(
//           `/admin/${section}?limit=100&q=${encodeURIComponent(query)}`
//         );

//         setData(r.data?.items || r.data || []);
//       }

//       else if (
//         section === 'enquiries' ||
//         section === 'comments' ||
//         section === 'users'
//       ) {
//         const r = await adminRequest(
//           `/admin/${section}?limit=100&q=${encodeURIComponent(query)}`
//         );

//         setData(r.data?.items || r.data || []);
//       }

//       else if (section === 'settings') {
//         const r = await adminRequest('/admin/settings');
//         setData([r.data || {}]);
//       }

//       else {
//         setData([]);
//       }

//     } catch (e) {
//       setError(e.message);
//     } finally {
//       setLoading(false);
//     }
//   };

//   useEffect(() => {
//     load();
//   }, [section]);

//   function startCreate() {
//     const type = section.split('/')[1];
//     setError('');
//     setForm(toForm(type));
//     setEdit({ id: null, type });
//   }

//   async function startEdit(item) {
//     const type = section.split('/')[1];
//     const id = item.id || item._id;
//     setError('');

//     try {
//       // The list response omits most fields, so load the full entry.
//       const { data: entry } = await adminRequest(`/admin/content/${type}/${id}`);
//       setForm(toForm(type, entry));
//       setEdit({ id, type, version: entry.version });
//     } catch (e) {
//       setError(e.message);
//     }
//   }

//   async function save(e) {
//     e.preventDefault();
//     if (uploads) return;
//     setError('');

//     const missing = config.media.find(m => m.required && !form.media[m.key]?.length);
//     if (missing) {
//       setError(`${missing.label} is required.`);
//       return;
//     }

//     try {
//       const payload = toPayload(edit.type, form);

//       await adminRequest(
//         edit.id
//           ? `/admin/content/${edit.type}/${edit.id}`
//           : `/admin/content/${edit.type}`,
//         {
//           method: edit.id ? 'PATCH' : 'POST',
//           body: JSON.stringify(
//             edit.id ? { version: edit.version, ...payload } : payload
//           )
//         }
//       );

//       setEdit(null);

//       setNotice(
//         'Saved. You can submit for review or publish according to your CMS permissions.'
//       );

//       load();

//     } catch (e) {
//       setError(e.message);
//     }
//   }

//   const setMedia = key => next =>
//     setForm(current => ({
//       ...current,
//       media: { ...current.media, [key]: next(current.media[key]) }
//     }));

//   async function action(item, verb) {
//     try {
//       const id = item.id || item._id;
//       const type = section.split('/')[1];

//       const version = item.version || item.currentVersion || 1;

//       await adminRequest(
//         `/admin/content/${type}/${id}/${verb}`,
//         {
//           method: 'POST',
//           body: JSON.stringify({ version })
//         }
//       );

//       setNotice(`Content ${verb} action completed.`);
//       load();

//     } catch (e) {
//       setError(e.message);
//     }
//   }

//   async function remove(item) {
//     if (!confirm('Delete this item? This cannot be undone.')) return;

//     try {
//       await adminRequest(
//         `/admin/content/${section.split('/')[1]}/${item.id || item._id}`,
//         {
//           method: 'DELETE'
//         }
//       );

//       load();

//     } catch (e) {
//       setError(e.message);
//     }
//   }

//   async function moderate(item, status) {
//     try {
//       await adminRequest(
//         `/admin/comments/${item.id || item._id}`,
//         {
//           method: 'PATCH',
//           body: JSON.stringify({ status })
//         }
//       );

//       load();

//     } catch (e) {
//       setError(e.message);
//     }
//   }

//   return (
//     <div className="admin-shell">

//       <aside className="admin-sidebar">

//         <Link to="/" className="admin-brand">
//           AUSTRATECH
//           <small>CONTENT MANAGEMENT</small>
//         </Link>

//         {modules.map(([label, key, Icon]) => (
//           <button
//             className={section === key ? 'selected' : ''}
//             key={key}
//             onClick={() => {
//               setSection(key);
//               setEdit(null);
//             }}
//           >
//             <Icon size={17} />
//             {label}
//           </button>
//         ))}

//         <button
//           className="admin-logout"
//           onClick={async () => {
//             await adminLogout();
//             nav('/login');
//           }}
//         >
//           <LogOut size={17} />
//           Sign out
//         </button>

//       </aside>

//       <main className="admin-main">

//         <header className="admin-top">
//           <div>
//             <span className="eyebrow">
//               CONTENT MANAGEMENT SYSTEM
//             </span>

//             <h1>
//               {modules.find(m => m[1] === section)?.[0] || section}
//             </h1>
//           </div>

//           <button className="admin-refresh" onClick={load}>
//             <RefreshCw size={16} />
//             Refresh
//           </button>
//         </header>

//         {notice && (
//           <div className="admin-notice">
//             {notice}
//             <button onClick={() => setNotice('')}>×</button>
//           </div>
//         )}

//         {error && (
//           <div className="admin-error">
//             {error}
//             <button onClick={() => setError('')}>×</button>
//           </div>
//         )}

//         {section !== 'overview' && !edit && (
//           <div className="admin-toolbar">

//             <input
//               placeholder="Search records…"
//               value={query}
//               onChange={e => setQuery(e.target.value)}
//               onKeyDown={e => e.key === 'Enter' && load()}
//             />

//             {section.startsWith('content/') && (
//               <button
//                 className="button button-dark"
//                 onClick={startCreate}
//               >
//                 <Plus size={16} />
//                 New entry
//               </button>
//             )}

//           </div>
//         )}

//         {edit ? (
//           <form className="admin-editor" onSubmit={save}>

//             <h2>
//               {edit.id ? 'Edit content' : 'Create content'}
//             </h2>

//             <label>
//               {titleField(edit.type).label}
//               <input
//                 required
//                 maxLength={titleField(edit.type).max}
//                 value={form.title}
//                 onChange={e =>
//                   setForm({ ...form, title: e.target.value })
//                 }
//               />
//             </label>

//             {!config.noSlug && (
//               <label>
//                 Slug
//                 <input
//                   value={form.slug}
//                   onChange={e =>
//                     setForm({ ...form, slug: e.target.value })
//                   }
//                 />
//               </label>
//             )}

//             {config.extra?.map(field => {
//               const Control = field.type === 'textarea' ? 'textarea' : 'input';
//               const isCheckbox = field.type === 'checkbox';
//               return (
//                 <label key={field.key}>
//                   {field.label}
//                   <Control
//                     type={field.type === 'textarea' ? undefined : field.type || 'text'}
//                     required={field.required}
//                     maxLength={field.max}
//                     min={field.type === 'number' ? 0 : undefined}
//                     max={field.type === 'number' ? 9999 : undefined}
//                     checked={isCheckbox ? form.extra[field.key] : undefined}
//                     value={isCheckbox ? undefined : form.extra[field.key]}
//                     onChange={e => {
//                       const value = isCheckbox ? e.target.checked : e.target.value;
//                       setForm(current => ({
//                         ...current,
//                         extra: { ...current.extra, [field.key]: value }
//                       }));
//                     }}
//                   />
//                 </label>
//               );
//             })}

//             {config.summary && (
//               <label>
//                 {config.summary.label}
//                 <input
//                   required
//                   maxLength={config.summary.max}
//                   value={form.summary}
//                   onChange={e =>
//                     setForm({ ...form, summary: e.target.value })
//                   }
//                 />
//               </label>
//             )}

//             {config.media.map(field => (
//               <MediaField
//                 key={`${edit.type}-${edit.id || 'new'}-${field.key}`}
//                 field={field}
//                 value={form.media[field.key]}
//                 defaultAlt={form.title}
//                 onChange={setMedia(field.key)}
//                 onBusy={n => setUploads(count => count + n)}
//               />
//             ))}

//             {config.body && (
//               <label>
//                 {config.body.label} (plain text or rich-text JSON)
//                 <textarea
//                   ref={bodyRef}
//                   rows="12"
//                   required={config.body.required}
//                   value={form.body}
//                   onChange={e =>
//                     setForm({ ...form, body: e.target.value })
//                   }
//                 />
//               </label>
//             )}

//             {config.bodyImages && (
//               <BodyImageButton
//                 key={`${edit.type}-${edit.id || 'new'}-body`}
//                 onBusy={n => setUploads(count => count + n)}
//                 onInsert={id => {
//                   const position = bodyRef.current?.selectionStart;
//                   setForm(current => ({
//                     ...current,
//                     body: insertImage(current.body, id, position)
//                   }));
//                 }}
//               />
//             )}

//             <label>
//               Change note (optional)
//               <input
//                 maxLength={200}
//                 value={form.note}
//                 onChange={e =>
//                   setForm({ ...form, note: e.target.value })
//                 }
//               />
//             </label>

//             <div className="admin-actions">

//               <button className="button button-dark" disabled={uploads > 0}>
//                 {uploads > 0 ? 'Uploading image…' : 'Save'}
//               </button>

//               <button
//                 type="button"
//                 className="button"
//                 onClick={() => setEdit(null)}
//               >
//                 Cancel
//               </button>

//             </div>

//           </form>
//         ) : loading ? (
//           <p className="status">Loading admin data…</p>

//         ) : section === 'overview' ? (
//           <div className="admin-stats">

//             {data.map((x, index) => (
//                 <article key={`stat-${x.label || 'item'}-${index}`}>
//                 <span>{x.label}</span>
//                 <strong>{x.value}</strong>
//                 </article>
//             ))}

//           </div>

//         ) : error ? null : (
//           <div className="admin-table-wrap">

//             <table className="admin-table">

//               <thead>
//                 <tr>
//                   <th>Title / record</th>
//                   <th>Status</th>
//                   <th>Updated</th>
//                   <th>Actions</th>
//                 </tr>
//               </thead>

//               <tbody>

//                 {data.map(item => (
//                   <tr key={item.id || item._id}>

//                     <td>
//                       <strong>
//                         {item.data?.title ||
//                           item.data?.name ||
//                           item.data?.authorName ||
//                           item.title ||
//                           item.name ||
//                           item.email ||
//                           item.message ||
//                           item.slug ||
//                           item._id}
//                       </strong>

//                       <small>
//                         {item.slug || item.email || item._id}
//                       </small>
//                     </td>

//                     <td>
//                       {item.status || item.workflow?.status || '—'}
//                     </td>

//                     <td>
//                       {item.updatedAt
//                         ? new Date(item.updatedAt).toLocaleDateString()
//                         : '—'}
//                     </td>

//                     <td className="admin-actions">

//                       {section.startsWith('content/') ? (
//                         <>
//                           <button
//                             title="Edit"
//                             onClick={() => startEdit(item)}
//                           >
//                             <Edit size={15} />
//                           </button>

//                           <button
//                             title="Submit"
//                             onClick={() => action(item, 'submit')}
//                           >
//                             <Send size={15} />
//                           </button>

//                           <button
//                             title="Publish"
//                             onClick={() => action(item, 'publish')}
//                           >
//                             <Check size={15} />
//                           </button>

//                           <button
//                             title="Delete"
//                             onClick={() => remove(item)}
//                           >
//                             <Trash2 size={15} />
//                           </button>
//                         </>
//                       ) : section === 'comments' ? (
//                         <>
//                           <button
//                             onClick={() => moderate(item, 'approved')}
//                           >
//                             Approve
//                           </button>

//                           <button
//                             onClick={() => moderate(item, 'rejected')}
//                           >
//                             Reject
//                           </button>
//                         </>
//                       ) : (
//                         <span>Read only / managed by API</span>
//                       )}

//                     </td>

//                   </tr>
//                 ))}

//               </tbody>

//             </table>

//             {!data.length && (
//               <div className="empty-state">
//                 No records found.
//               </div>
//             )}

//           </div>
//         )}

//       </main>
//     </div>
//   );
// }

// export { Login, Admin };
