import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import Modal from '../components/Modal.jsx';
import RecordForm from '../components/RecordForm.jsx';

const opt = (...v) => v.map((x) => ({ value: x, label: x.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) }));
const STATUSES = opt('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed');

export default function Tickets() {
  const { me, can } = useAuth();
  const support = ['it_support', 'super_admin'].includes(me.user.user_type);
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(null);
  const [team, setTeam] = useState([]);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => api(`/tickets${status ? `?status=${status}` : ''}`).then(setRows).catch((e) => setError(e.message)), [status]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (me.user.user_type === 'super_admin') api('/platform/team').then(setTeam).catch(() => {}); }, [me.user.user_type]);

  const show = async (id) => setOpen(await api(`/tickets/${id}`));
  const update = async (body) => {
    try { await api(`/tickets/${open.id}`, { method: 'PUT', body }); await show(open.id); load(); } catch (e) { setError(e.message); }
  };
  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    await api(`/tickets/${open.id}/comments`, { method: 'POST', body: { body: comment } });
    setComment(''); show(open.id);
  };

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>IT support</h1>
          <p className="muted">{support ? 'Tickets from every organisation.' : 'Raise a ticket and the PDCA IT team will pick it up.'}</p>
        </div>
        {can('tickets', 'create') && me.org && <button onClick={() => setCreating(true)}>+ Raise ticket</button>}
      </header>
      <div className="toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Ticket</th><th>Title</th>{support && <th>Organisation</th>}<th>Severity</th><th>Status</th><th>Raised by</th><th>Assigned</th><th>Raised</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => show(t.id)}>
                <td>{t.number}</td><td>{t.title}</td>{support && <td>{t.org_name}</td>}
                <td><span className={`badge b-${t.severity}`}>{t.severity}</span></td>
                <td><span className={`badge b-${t.status}`}>{t.status.replace(/_/g, ' ')}</span></td>
                <td>{t.raised_by_name}</td><td>{t.assigned_to_name || <span className="muted">—</span>}</td>
                <td>{String(t.created_at).slice(0, 10)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">No tickets.</td></tr>}
          </tbody>
        </table>
      </div>

      {creating && (
        <Modal title="Raise IT support ticket" onClose={() => setCreating(false)}>
          <RecordForm
            fields={[
              { name: 'title', label: 'Title', required: true },
              { name: 'category', label: 'Category', type: 'select', options: opt('issue', 'access', 'feature_request', 'data_correction', 'training', 'other') },
              { name: 'severity', label: 'Severity', type: 'select', options: opt('low', 'medium', 'high', 'critical') },
              { name: 'description', label: 'What happened? Steps, screen, error message', type: 'textarea' },
            ]}
            initial={{ category: 'issue', severity: 'medium' }}
            onSave={async (body) => { await api('/tickets', { method: 'POST', body }); setCreating(false); load(); }}
            onCancel={() => setCreating(false)} />
        </Modal>
      )}

      {open && (
        <Modal wide title={`${open.number} · ${open.title}`} onClose={() => setOpen(null)}>
          <div className="ticket-meta">
            <span>{open.org_name}</span> · <span>{open.category.replace(/_/g, ' ')}</span> · <span>raised by {open.raised_by_name} on {String(open.created_at).slice(0, 10)}</span>
          </div>
          {open.description && <p className="pre">{open.description}</p>}
          <div className="row-gap">
            <label className="inline">Status
              <select value={open.status} onChange={(e) => update({ status: e.target.value })}
                disabled={!support && open.raised_by !== me.user.id}>
                {STATUSES.filter((s) => support || ['open', 'closed', open.status].includes(s.value)).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            {support && (
              <label className="inline">Assigned to
                <select value={open.assigned_to || ''} onChange={(e) => update({ assigned_to: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Unassigned</option>
                  {(team.length ? team : [me.user]).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <h3>Conversation</h3>
          <ul className="comments">
            {open.comments.map((c) => (
              <li key={c.id} className={['it_support', 'super_admin'].includes(c.user_type) ? 'support' : ''}>
                <b>{c.user_name}</b> <span className="muted small">{String(c.created_at).replace('T', ' ').slice(0, 16)}</span>
                <p className="pre">{c.body}</p>
              </li>
            ))}
            {!open.comments.length && <li className="muted">No replies yet.</li>}
          </ul>
          <form onSubmit={addComment} className="row-gap">
            <input placeholder="Write a reply…" value={comment} onChange={(e) => setComment(e.target.value)} />
            <button type="submit">Send</button>
          </form>
        </Modal>
      )}
    </section>
  );
}
