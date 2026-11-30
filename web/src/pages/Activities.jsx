import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLookup } from '../lookups.js';
import Modal from '../components/Modal.jsx';
import RecordForm from '../components/RecordForm.jsx';
import { collections } from '@shared/modules.js';

const opt = (...v) => v.map((x) => ({ value: x, label: x.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) }));

export default function Activities() {
  const { can } = useAuth();
  const assigner = can('roles', 'edit');
  const [scope, setScope] = useState(assigner ? 'all' : 'mine');
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const roles = useLookup(assigner ? 'roles' : null);

  const load = useCallback(() => api(`/activities?scope=${scope}`).then(setRows).catch((e) => setError(e.message)), [scope]);
  useEffect(() => { load(); }, [load]);

  const fields = [
    { name: 'title', label: 'Activity', required: true },
    { name: 'role_id', label: 'Assign to role', type: 'ref', ref: 'roles' },
    { name: 'assignee_id', label: 'Or to a person', type: 'ref', ref: 'users' },
    { name: 'screen', label: 'Screen', type: 'select', options: Object.values(collections).map((c) => ({ value: c.name, label: c.title })) },
    { name: 'frequency', label: 'Frequency', type: 'select', options: opt('once', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly') },
    { name: 'due_date', label: 'Due', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', options: opt('open', 'in_progress', 'done') },
    { name: 'description', label: 'Details / responsibility', type: 'textarea' },
  ];

  const save = async (body) => {
    if (editing.id) await api(`/activities/${editing.id}`, { method: 'PUT', body });
    else await api('/activities', { method: 'POST', body });
    setEditing(null); load();
  };
  const setStatus = async (a, status) => {
    try { await api(`/activities/${a.id}`, { method: 'PUT', body: { status } }); load(); } catch (e) { setError(e.message); }
  };

  return (
    <section>
      <header className="page-head">
        <h1>{scope === 'all' ? 'Activities' : 'My activities'}</h1>
        {assigner && (
          <div className="row-gap">
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">All activities</option><option value="mine">Assigned to me</option>
            </select>
            <button onClick={() => setEditing({ frequency: 'once', status: 'open' })}>+ Assign activity</button>
          </div>
        )}
      </header>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Activity</th><th>Role / person</th><th>Screen</th><th>Frequency</th><th>Due</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className={assigner ? 'clickable' : ''} onClick={() => assigner && setEditing(a)}>
                <td>{a.title}{a.description && <div className="muted small">{a.description}</div>}</td>
                <td>{a.assignee_name || a.role_name || <span className="muted">—</span>}</td>
                <td>{collections[a.screen]?.title || <span className="muted">—</span>}</td>
                <td>{a.frequency}</td>
                <td>{a.due_date || <span className="muted">—</span>}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <select value={a.status} onChange={(e) => setStatus(a, e.target.value)}>
                    <option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option>
                  </select>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="empty">No activities.</td></tr>}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? 'Edit activity' : 'Assign activity'} onClose={() => setEditing(null)}>
          {!roles.length && <p className="note">Create roles under Administration → Roles first to assign by role.</p>}
          <RecordForm fields={fields} initial={editing} onSave={save} onCancel={() => setEditing(null)}
            onDelete={editing.id ? async () => { await api(`/activities/${editing.id}`, { method: 'DELETE' }); setEditing(null); load(); } : null} />
        </Modal>
      )}
    </section>
  );
}
