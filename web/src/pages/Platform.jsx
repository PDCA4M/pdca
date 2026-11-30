import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import Modal from '../components/Modal.jsx';
import RecordForm from '../components/RecordForm.jsx';
import { modules } from '@shared/modules.js';

export function Console() {
  const [o, setO] = useState(null);
  useEffect(() => { api('/platform/overview').then(setO).catch(() => {}); }, []);
  if (!o) return <p className="muted">Loading…</p>;
  const tiles = [['Organisations', o.orgs], ['Active organisations', o.active_orgs], ['Active users', o.users], ['Open IT tickets', o.open_tickets], ['Renewals due in 30 days', o.renewals_due]];
  return (
    <section>
      <header className="page-head"><h1>Super admin console</h1></header>
      <div className="kpis">{tiles.map(([l, v]) => <div key={l} className="kpi card"><div className="kpi-value">{v}</div><div className="kpi-label">{l}</div></div>)}</div>
      <p className="muted">Create organisations and their admin logins under Organisations. Use “Open” on an organisation to work inside it as its admin. IT support staff handle tickets from every organisation.</p>
    </section>
  );
}

export function Orgs() {
  const { openOrg } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/platform/orgs').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const fields = [
    { name: 'name', label: 'Organisation name', required: true },
    { name: 'code', label: 'Short code (e.g. SFL)', required: true },
    { name: 'industry', label: 'Industry' },
    { name: 'fssai_no', label: 'FSSAI No.' },
    { name: 'gstin', label: 'GSTIN' },
    { name: 'city', label: 'City' },
    { name: 'state', label: 'State' },
    { name: 'phone', label: 'Phone' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Address', type: 'textarea' },
    { name: 'plan', label: 'Plan' },
    { name: 'user_limit', label: 'Staff login limit', type: 'number' },
    { name: 'valid_until', label: 'Subscription valid until', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }] },
    ...(editing && !editing.id ? [
      { name: 'admin_name', label: 'First admin: name', required: true },
      { name: 'admin_email', label: 'First admin: email', type: 'email', required: true },
      { name: 'admin_phone', label: 'First admin: phone' },
    ] : []),
  ];

  const [mods, setMods] = useState([]);
  const startEdit = (o) => { setEditing(o); setMods(o.modules || Object.keys(modules)); };

  const save = async (body) => {
    const { admin_name, admin_email, admin_phone, ...org } = body;
    org.modules = mods;
    if (org.user_limit !== undefined) org.user_limit = Number(org.user_limit) || 25;
    if (editing.id) {
      await api(`/platform/orgs/${editing.id}`, { method: 'PUT', body: org });
    } else {
      const r = await api('/platform/orgs', { method: 'POST', body: { ...org, admin: { name: admin_name, email: admin_email, phone: admin_phone } } });
      setCreated(r.admin);
    }
    setEditing(null); load();
  };

  return (
    <section>
      <header className="page-head">
        <h1>Organisations</h1>
        <button onClick={() => startEdit({ status: 'active', user_limit: 25, plan: 'standard' })}>+ New organisation</button>
      </header>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>City</th><th>Plan</th><th>Users</th><th>Valid until</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="clickable" onClick={() => startEdit(o)}>
                <td>{o.code}</td><td>{o.name}</td><td>{o.city}</td><td>{o.plan}</td><td>{o.user_count} / {o.user_limit}</td>
                <td>{o.valid_until || '—'}</td><td><span className={`badge b-${o.status}`}>{o.status}</span></td>
                <td><button className="small" onClick={async (e) => { e.stopPropagation(); await openOrg(o.id); nav('/'); }}>Open</button></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">No organisations yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal wide title={editing.id ? editing.name : 'New organisation'} onClose={() => setEditing(null)}>
          <fieldset className="mods">
            <legend>Modules in this organisation's plan</legend>
            {Object.entries(modules).map(([k, m]) => (
              <label key={k} className="inline"><input type="checkbox" checked={mods.includes(k)}
                onChange={(e) => setMods((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} /> {m.label}</label>
            ))}
          </fieldset>
          <RecordForm fields={fields} initial={editing} onSave={save} onCancel={() => setEditing(null)} />
        </Modal>
      )}
      {created && (
        <Modal title="Organisation created" onClose={() => setCreated(null)}>
          <p>Share these sign-in details with the organisation's admin. The temporary password is shown only once.</p>
          <p className="pre card">Email: {created.email}{'\n'}Temporary password: {created.temp_password}{'\n'}Sign in at: {window.location.origin}/v3/</p>
          <div className="actions"><span className="spacer" /><button onClick={() => setCreated(null)}>Done</button></div>
        </Modal>
      )}
    </section>
  );
}

export function Team() {
  const { me } = useAuth();
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [created, setCreated] = useState(null);
  const load = useCallback(() => api('/platform/team').then(setRows), []);
  useEffect(() => { load(); }, [load]);
  const types = [{ value: 'super_admin', label: 'Super admin' }, { value: 'it_support', label: 'IT support' }];

  const save = async (body) => {
    const r = editing.id ? await api(`/platform/team/${editing.id}`, { method: 'PUT', body }) : await api('/platform/team', { method: 'POST', body });
    setEditing(null); load();
    if (r.temp_password) setCreated(r);
  };
  return (
    <section>
      <header className="page-head">
        <div><h1>Platform team</h1><p className="muted">Super admins manage every organisation. IT support staff work tickets from every organisation.</p></div>
        <button onClick={() => setEditing({ user_type: 'it_support' })}>+ Add member</button>
      </header>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Status</th><th>Last sign-in</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => setEditing(u)}>
                <td>{u.name}{u.id === me.user.id && ' (you)'}</td><td>{u.email}</td><td>{types.find((t) => t.value === u.user_type)?.label}</td>
                <td>{u.active ? 'Active' : 'Inactive'}</td><td>{u.last_login ? String(u.last_login).slice(0, 10) : 'Never'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? editing.name : 'Add platform team member'} onClose={() => setEditing(null)}>
          <RecordForm
            fields={[
              { name: 'name', label: 'Name', required: true },
              ...(editing.id ? [] : [{ name: 'email', label: 'Email', type: 'email', required: true }]),
              { name: 'phone', label: 'Phone' },
              { name: 'user_type', label: 'Type', type: 'select', options: types },
              ...(editing.id ? [{ name: 'active', label: 'Active', type: 'bool' }] : []),
            ]}
            initial={editing} onSave={save} onCancel={() => setEditing(null)}
            extraActions={editing.id && <button type="button" className="ghost" onClick={async () => {
              const r = await api(`/platform/team/${editing.id}`, { method: 'PUT', body: { reset_password: true } }); setEditing(null); setCreated(r);
            }}>Reset password</button>} />
        </Modal>
      )}
      {created && (
        <Modal title="Sign-in details" onClose={() => setCreated(null)}>
          <p className="pre card">Email: {created.email}{'\n'}Temporary password: {created.temp_password}</p>
          <div className="actions"><span className="spacer" /><button onClick={() => setCreated(null)}>Done</button></div>
        </Modal>
      )}
    </section>
  );
}
