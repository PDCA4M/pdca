import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { invalidate } from '../lookups.js';
import Modal from '../components/Modal.jsx';
import RecordForm from '../components/RecordForm.jsx';
import { modules, PERMS } from '@shared/modules.js';

const opt = (...v) => v.map((x) => ({ value: x, label: x.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) }));
const TYPE_LABEL = { admin: 'Admin', manager: 'Manager', employee: 'Employee', customer: 'Customer' };

function TempPassword({ info, onClose }) {
  return (
    <Modal title="Login created" onClose={onClose}>
      <p>Share these sign-in details with <b>{info.name}</b>. The temporary password is shown only once and must be changed at first sign-in.</p>
      <p className="pre card">Email: {info.email}{'\n'}Temporary password: {info.temp_password}{'\n'}Sign in at: {window.location.origin}/v3/</p>
      <div className="actions"><span className="spacer" /><button onClick={onClose}>Done</button></div>
    </Modal>
  );
}

/* ---------------- Users ---------------- */
export function Users() {
  const { can, me } = useAuth();
  const [rows, setRows] = useState([]);
  const [roles, setRoles] = useState([]);
  const [editing, setEditing] = useState(null);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api('/org/users').then(setRows).catch((e) => setError(e.message));
    api('/org/roles').then(setRoles).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const types = ['admin', 'super_admin'].includes(me.user.user_type) ? ['admin', 'manager', 'employee', 'customer'] : ['manager', 'employee', 'customer'];
  const fields = [
    { name: 'name', label: 'Name', required: true },
    ...(editing?.id ? [] : [{ name: 'email', label: 'Email (login)', type: 'email', required: true }]),
    { name: 'user_type', label: 'Login type', type: 'select', options: types.map((t) => ({ value: t, label: TYPE_LABEL[t] })), required: true },
    { name: 'role_id', label: 'Role (managers & employees)', type: 'ref', ref: 'roles' },
    { name: 'customer_id', label: 'Customer company (customer logins)', type: 'ref', ref: 'customers' },
    { name: 'phone', label: 'Phone' },
    { name: 'employee_code', label: 'Employee ID' },
    ...(editing?.id ? [{ name: 'active', label: 'Active', type: 'bool' }] : []),
  ];

  const save = async (body) => {
    const r = editing.id
      ? await api(`/org/users/${editing.id}`, { method: 'PUT', body })
      : await api('/org/users', { method: 'POST', body });
    invalidate('users');
    setEditing(null); load();
    if (r.temp_password) setCreated(r);
  };
  const reset = async () => {
    if (!window.confirm(`Reset ${editing.name}'s password?`)) return;
    const r = await api(`/org/users/${editing.id}`, { method: 'PUT', body: { reset_password: true } });
    setEditing(null); setCreated(r);
  };

  return (
    <section>
      <header className="page-head">
        <div><h1>Users</h1><p className="muted">{rows.filter((u) => u.active && u.user_type !== 'customer').length} of {me.org.user_limit} staff logins used</p></div>
        {can('users', 'create') && <button onClick={() => setEditing({ user_type: 'employee' })}>+ New login</button>}
      </header>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Role</th><th>Status</th><th>Last sign-in</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => can('users', 'edit') && setEditing(u)}>
                <td>{u.name}</td><td>{u.email}</td><td><span className={`badge b-${u.user_type}`}>{TYPE_LABEL[u.user_type]}</span></td>
                <td>{roles.find((r) => r.id === u.role_id)?.name || <span className="muted">—</span>}</td>
                <td>{u.active ? (u.must_change ? <span className="warn">Awaiting first sign-in</span> : 'Active') : <span className="muted">Inactive</span>}</td>
                <td>{u.last_login ? String(u.last_login).slice(0, 10) : <span className="muted">Never</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? `Edit ${editing.name}` : 'New login'} onClose={() => setEditing(null)}>
          <RecordForm fields={fields} initial={editing} onSave={save} onCancel={() => setEditing(null)}
            extraActions={editing.id && <button type="button" className="ghost" onClick={reset}>Reset password</button>} />
        </Modal>
      )}
      {created && <TempPassword info={created} onClose={() => setCreated(null)} />}
    </section>
  );
}

/* ---------------- Roles & permissions ---------------- */
const ADMIN_SCREENS = [['users', 'Users'], ['roles', 'Roles & activities'], ['menus', 'Menu management'], ['templates', 'Templates'], ['audit', 'Audit trail']];

export function Roles() {
  const { can, me } = useAuth();
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/org/roles').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const toggle = (screen, perm) => setEditing((r) => {
    const cur = new Set(r.permissions?.[screen] || []);
    if (cur.has(perm)) cur.delete(perm); else { cur.add(perm); cur.add('view'); }
    if (perm === 'view' && !cur.has('view')) cur.clear();
    return { ...r, permissions: { ...r.permissions, [screen]: [...cur] } };
  });
  const setModule = (screens, perms) => setEditing((r) => ({
    ...r, permissions: { ...r.permissions, ...Object.fromEntries(screens.map((s) => [s, perms])) },
  }));

  const save = async () => {
    try {
      const body = { name: editing.name, description: editing.description, responsibilities: editing.responsibilities, permissions: editing.permissions };
      if (editing.id) await api(`/org/roles/${editing.id}`, { method: 'PUT', body });
      else await api('/org/roles', { method: 'POST', body });
      invalidate('roles'); setEditing(null); load();
    } catch (e) { setError(e.message); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete role ${editing.name}? Users holding it fall back to default permissions.`)) return;
    await api(`/org/roles/${editing.id}`, { method: 'DELETE' }); invalidate('roles'); setEditing(null); load();
  };

  const enabled = Object.entries(modules).filter(([m]) => me.org.modules.includes(m));
  return (
    <section>
      <header className="page-head">
        <div><h1>Roles & activities</h1><p className="muted">Each role sets what its holders can see and do on every screen. Assign recurring work under Activities.</p></div>
        {can('roles', 'create') && <button onClick={() => setEditing({ name: '', permissions: {} })}>+ New role</button>}
      </header>
      {error && <p className="error">{error}</p>}
      <div className="cards">
        {rows.map((r) => (
          <div key={r.id} className="card clickable" onClick={() => setEditing(r)}>
            <h3>{r.name}</h3>
            <p className="muted small">{r.user_count} user{r.user_count === 1 ? '' : 's'} · {Object.keys(r.permissions).length} screens</p>
            {r.responsibilities && <p className="small">{r.responsibilities}</p>}
          </div>
        ))}
        {!rows.length && <p className="muted">No roles yet. Managers and employees without a role get default access.</p>}
      </div>
      {editing && (
        <Modal wide title={editing.id ? `Role: ${editing.name}` : 'New role'} onClose={() => setEditing(null)}>
          <div className="form">
            <div className="grid2">
              <label><span>Role name *</span><input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
              <label><span>Description</span><input value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
              <label className="span2"><span>Responsibilities</span><textarea rows={2} value={editing.responsibilities || ''} onChange={(e) => setEditing({ ...editing, responsibilities: e.target.value })} /></label>
            </div>
            <div className="table-wrap perm-table">
              <table>
                <thead><tr><th>Screen</th>{PERMS.map((p) => <th key={p}>{p}</th>)}</tr></thead>
                <tbody>
                  {enabled.map(([m, def]) => (
                    <PermGroup key={m} label={def.label} screens={Object.entries(def.collections).map(([k, c]) => [k, c.title])}
                      perms={editing.permissions || {}} toggle={toggle} setModule={setModule} />
                  ))}
                  <PermGroup label="Administration" screens={ADMIN_SCREENS} perms={editing.permissions || {}} toggle={toggle} setModule={setModule} />
                </tbody>
              </table>
            </div>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              {editing.id && can('roles', 'delete') && <button className="danger-btn" onClick={remove}>Delete</button>}
              <span className="spacer" />
              <button className="ghost" onClick={() => setEditing(null)}>Cancel</button>
              {can('roles', editing.id ? 'edit' : 'create') && <button onClick={save}>Save role</button>}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function PermGroup({ label, screens, perms, toggle, setModule }) {
  const keys = screens.map(([k]) => k);
  return (
    <>
      <tr className="group-row">
        <td colSpan={PERMS.length + 1}>
          <b>{label}</b>
          <span className="row-gap inline-actions">
            <button type="button" className="ghost small" onClick={() => setModule(keys, ['view'])}>View only</button>
            <button type="button" className="ghost small" onClick={() => setModule(keys, ['view', 'create', 'edit'])}>Edit</button>
            <button type="button" className="ghost small" onClick={() => setModule(keys, [...PERMS])}>Full</button>
            <button type="button" className="ghost small" onClick={() => setModule(keys, [])}>None</button>
          </span>
        </td>
      </tr>
      {screens.map(([k, title]) => (
        <tr key={k}>
          <td>{title}</td>
          {PERMS.map((p) => (
            <td key={p}><input type="checkbox" aria-label={`${title} ${p}`} checked={!!perms[k]?.includes(p)} onChange={() => toggle(k, p)} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}

/* ---------------- Menu management ---------------- */
export function Menus() {
  const { can, refresh } = useAuth();
  const [items, setItems] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => api('/org/menu').then((r) => setItems(r.items));
  useEffect(() => { load(); }, []);
  if (!items) return <p className="muted">Loading…</p>;
  const edit = can('menus', 'edit');

  const update = (path, patch) => setItems((all) => all.map((it, i) => {
    if (i !== path[0]) return it;
    if (path.length === 1) return { ...it, ...patch };
    return { ...it, children: it.children.map((c, j) => (j === path[1] ? { ...c, ...patch } : c)) };
  }));
  const move = (path, dir) => setItems((all) => {
    const swap = (arr, i) => { const j = i + dir; if (j < 0 || j >= arr.length) return arr; const a = [...arr]; [a[i], a[j]] = [a[j], a[i]]; return a; };
    if (path.length === 1) return swap(all, path[0]);
    return all.map((it, i) => (i === path[0] ? { ...it, children: swap(it.children, path[1]) } : it));
  });
  const save = async () => { await api('/org/menu', { method: 'PUT', body: { items } }); await refresh(); setMsg('Menu saved.'); };
  const reset = async () => { if (!window.confirm('Go back to the standard menu?')) return; const r = await api('/org/menu', { method: 'DELETE' }); setItems(r.items); await refresh(); setMsg('Menu reset.'); };

  const Row = ({ it, path, child }) => (
    <div className={`menu-row${child ? ' child' : ''}${it.hidden ? ' hidden-item' : ''}`}>
      <input value={it.label} disabled={!edit} onChange={(e) => update(path, { label: e.target.value })} aria-label="Label" />
      <span className="muted small">{it.key}</span>
      {edit && (
        <span className="row-gap">
          <button className="ghost small" onClick={() => move(path, -1)} aria-label="Move up">↑</button>
          <button className="ghost small" onClick={() => move(path, 1)} aria-label="Move down">↓</button>
          <label className="inline small"><input type="checkbox" checked={!it.hidden} onChange={(e) => update(path, { hidden: !e.target.checked })} /> Show</label>
        </span>
      )}
    </div>
  );

  return (
    <section>
      <header className="page-head">
        <div><h1>Menu management</h1><p className="muted">Rename, reorder or hide menu items for your organisation. People still only see screens their role allows.</p></div>
        {edit && <div className="row-gap"><button className="ghost" onClick={reset}>Reset to standard</button><button onClick={save}>Save menu</button></div>}
      </header>
      {msg && <p className="note">{msg}</p>}
      <div className="card menu-editor">
        {items.map((it, i) => (
          <div key={it.key}>
            <Row it={it} path={[i]} />
            {it.children?.map((c, j) => <Row key={c.key} it={c} path={[i, j]} child />)}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Templates ---------------- */
const TEMPLATE_KINDS = opt('quotation', 'invoice', 'purchase_order', 'test_report', 'checklist', 'sop', 'product', 'quality', 'email', 'other');
const LETTERHEAD = [
  ['company_name', 'Company name'], ['from_name', 'Team member / signatory'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'],
  ['gstin', 'GSTIN'], ['logo_url', 'Logo URL'], ['signature_url', 'Signature image URL'],
  ['bank_name', 'Bank'], ['account_number', 'Account no.'], ['ifsc', 'IFSC'], ['upi', 'UPI ID'],
];
const hasLetterhead = (k) => ['quotation', 'invoice', 'purchase_order', 'test_report'].includes(k);

export function Templates({ platform }) {
  const { can } = useAuth();
  const base = platform ? '/platform/templates' : '/org/templates';
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(base).then(setRows).catch((e) => setError(e.message)), [base]);
  useEffect(() => { load(); }, [load]);
  const mayEdit = (t) => platform || (!t.global && can('templates', t.id ? 'edit' : 'create'));

  const set = (k, v) => setEditing((t) => ({ ...t, data: { ...t.data, [k]: v } }));
  const save = async () => {
    try {
      const body = { kind: editing.kind, name: editing.name, description: editing.description, data: editing.data || {} };
      if (editing.id) await api(`${base}/${editing.id}`, { method: 'PUT', body });
      else await api(base, { method: 'POST', body });
      invalidate('templates'); setEditing(null); load();
    } catch (e) { setError(e.message); }
  };
  const remove = async () => {
    if (!window.confirm('Delete this template?')) return;
    await api(`${base}/${editing.id}`, { method: 'DELETE' }); invalidate('templates'); setEditing(null); load();
  };

  const ro = editing && !mayEdit(editing);
  return (
    <section>
      <header className="page-head">
        <div><h1>{platform ? 'Global templates' : 'Templates'}</h1>
          <p className="muted">{platform ? 'Shared with every organisation.' : 'Letterheads for quotations, invoices, POs and reports, plus checklists and SOP formats.'}</p></div>
        {(platform || can('templates', 'create')) && <button onClick={() => setEditing({ kind: 'quotation', name: '', data: {} })}>+ New template</button>}
      </header>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Kind</th><th>Description</th><th>Source</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => setEditing(t)}>
                <td>{t.name}</td><td><span className="badge">{t.kind.replace(/_/g, ' ')}</span></td><td>{t.description}</td>
                <td>{t.global || t.org_id === null ? 'Global' : 'Your organisation'}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4} className="empty">No templates yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal wide title={editing.id ? editing.name : 'New template'} onClose={() => setEditing(null)}>
          <div className="form">
            {ro && <p className="note">This is a global template. Copy its contents into a new template to change it.</p>}
            <div className="grid2">
              <label><span>Name *</span><input disabled={ro} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
              <label><span>Kind</span>
                <select disabled={ro || !!editing.id} value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}>
                  {TEMPLATE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select></label>
              <label className="span2"><span>Description</span><input disabled={ro} value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
              {hasLetterhead(editing.kind) && LETTERHEAD.map(([k, l]) => (
                <label key={k}><span>{l}</span><input disabled={ro} value={editing.data?.[k] || ''} onChange={(e) => set(k, e.target.value)} /></label>
              ))}
              {hasLetterhead(editing.kind) && <>
                <label className="span2"><span>Default scope of work</span><textarea disabled={ro} rows={2} value={editing.data?.scope || ''} onChange={(e) => set('scope', e.target.value)} /></label>
                <label className="span2"><span>Terms & conditions</span><textarea disabled={ro} rows={3} value={editing.data?.terms || ''} onChange={(e) => set('terms', e.target.value)} /></label>
              </>}
              {!hasLetterhead(editing.kind) && <>
                <label className="span2"><span>Items / checklist points (one per line)</span>
                  <textarea disabled={ro} rows={8} value={(editing.data?.items || []).join('\n')} onChange={(e) => set('items', e.target.value.split('\n'))} /></label>
                <label className="span2"><span>Body / instructions</span><textarea disabled={ro} rows={6} value={editing.data?.body || ''} onChange={(e) => set('body', e.target.value)} /></label>
              </>}
            </div>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              {editing.id && !ro && !platform && can('templates', 'delete') && <button className="danger-btn" onClick={remove}>Delete</button>}
              <span className="spacer" />
              <button className="ghost" onClick={() => setEditing(null)}>{ro ? 'Close' : 'Cancel'}</button>
              {!ro && <button onClick={save}>Save template</button>}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

/* ---------------- Audit trail ---------------- */
export function Audit() {
  const [rows, setRows] = useState([]);
  const [entity, setEntity] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api(`/org/audit${entity ? `?entity=${entity}` : ''}`).then(setRows).catch((e) => setError(e.message)); }, [entity]);
  return (
    <section>
      <header className="page-head"><h1>Audit trail</h1></header>
      <div className="toolbar"><input placeholder="Filter by screen, e.g. invoices" value={entity} onChange={(e) => setEntity(e.target.value.trim())} /></div>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Screen</th><th>Record</th><th>Changes</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td>{String(l.at).replace('T', ' ').slice(0, 16)}</td><td>{l.user_name}</td><td>{l.action}</td><td>{l.entity}</td>
                <td>{l.entity_id ?? ''}</td><td className="clip small">{l.data ? JSON.stringify(l.data) : ''}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="empty">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export { opt };
