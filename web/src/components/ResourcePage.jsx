import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { invalidate } from '../lookups.js';
import { FieldValue } from './Field.jsx';
import Modal from './Modal.jsx';
import RecordForm from './RecordForm.jsx';
import { printRecord } from '../print.js';
import { collections } from '@shared/modules.js';

// List + create/edit screen for any module collection defined in shared/modules.js.
export default function ResourcePage({ def }) {
  const { can, me } = useAuth();
  const name = def.name;
  const isCustomer = me.user.user_type === 'customer';
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState({});
  const [editing, setEditing] = useState(null); // null | {} (new) | row
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
    api(`/records/${name}?${p}`).then(setRows).catch((e) => setError(e.message));
  }, [name, q, filters]);

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setQ(''); setFilters({}); setEditing(null); setError(''); }, [name]);

  // Customers don't see internal fields or pickers for lists they cannot open.
  const customerVisible = (f) => !f.staffOnly && !['customer_id', 'owner_id'].includes(f.name)
    && !(f.type === 'ref' && !collections[f.ref]?.customer);
  const formFields = isCustomer ? def.fields.filter(customerVisible) : def.fields;

  const save = async (body) => {
    if (editing.id) await api(`/records/${name}/${editing.id}`, { method: 'PUT', body });
    else await api(`/records/${name}`, { method: 'POST', body });
    invalidate(name); setEditing(null); load();
  };
  const remove = async () => {
    await api(`/records/${name}/${editing.id}`, { method: 'DELETE' });
    invalidate(name); setEditing(null); load();
  };
  const approve = async (undo) => {
    const r = await api(`/records/${name}/${editing.id}/approve`, { method: 'POST', body: { undo } });
    setEditing(r); load();
  };

  const cols = def.fields.filter((f) => f.list && (!isCustomer || customerVisible(f)));
  const readOnly = editing?.id ? !can(name, 'edit') || isCustomer || (editing.approved_at && !can(name, 'approve')) : false;
  const printable = ['quotations', 'invoices', 'purchase_orders', 'reports'].includes(name);

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{def.title}</h1>
          {isCustomer && <p className="muted">Showing records for your company only.</p>}
        </div>
        {can(name, 'create') && <button onClick={() => setEditing({})}>+ New {def.singular.toLowerCase()}</button>}
      </header>
      <div className="toolbar">
        <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        {def.fields.filter((f) => f.filter).map((f) => (
          <select key={f.name} value={filters[f.name] || ''} onChange={(e) => setFilters((s) => ({ ...s, [f.name]: e.target.value }))}>
            <option value="">All {f.label.toLowerCase()}</option>
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ))}
        <span className="muted">{rows.length} record{rows.length === 1 ? '' : 's'}</span>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr>{cols.map((c) => <th key={c.name}>{c.label}</th>)}{def.approvable && <th>Approved</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => setEditing(r)} className="clickable">
                {cols.map((c) => <td key={c.name}><FieldValue field={c} row={r} /></td>)}
                {def.approvable && <td>{r.approved_at ? <span className="badge b-approved">Approved</span> : <span className="muted">Pending</span>}</td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={cols.length + 1} className="empty">Nothing here yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {editing && (
        <Modal wide title={editing.id ? `${def.singular}${editing.number || editing.ref ? ' ' + (editing.number || editing.ref) : ''}` : `New ${def.singular.toLowerCase()}`}
          onClose={() => setEditing(null)}>
          {editing.approved_at && <p className="note">Approved on {String(editing.approved_at).slice(0, 10)}. {can(name, 'approve') ? '' : 'Only an approver can change it.'}</p>}
          <RecordForm key={editing.id || 'new'} fields={formFields} initial={editing} onSave={save} onCancel={() => setEditing(null)}
            readOnly={readOnly}
            onDelete={editing.id && can(name, 'delete') ? remove : null}
            extraActions={editing.id && (
              <>
                {def.approvable && can(name, 'approve') && (
                  <button type="button" className="ghost" onClick={() => approve(!!editing.approved_at)}>
                    {editing.approved_at ? 'Withdraw approval' : 'Approve'}
                  </button>
                )}
                {printable && <button type="button" className="ghost" onClick={() => printRecord(def, editing, me.org)}>Print / PDF</button>}
              </>
            )} />
        </Modal>
      )}
    </section>
  );
}
