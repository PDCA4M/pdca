import { useState } from 'react';
import { FieldInput } from './Field.jsx';

// Generic create/edit form. `fields` come from shared/modules.js or an admin page.
export default function RecordForm({ fields, initial = {}, onSave, onDelete, onCancel, readOnly, extraActions }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = {};
      for (const f of fields) if (!f.computed && data[f.name] !== undefined) body[f.name] = data[f.name];
      await onSave(body);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!window.confirm('Delete this record? This cannot be undone.')) return;
    try { await onDelete(); } catch (err) { setError(err.message); }
  };

  return (
    <form onSubmit={submit} className="form">
      <div className="grid2">
        {fields.map((f) => (
          <label key={f.name} className={['textarea', 'lines'].includes(f.type) ? 'span2' : ''}>
            <span>{f.label}{f.required && ' *'}</span>
            <FieldInput field={f} value={data[f.name]} disabled={readOnly || f.computed}
              onChange={(v) => setData((d) => ({ ...d, [f.name]: v }))} />
          </label>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {onDelete && !readOnly && <button type="button" className="danger-btn" onClick={remove}>Delete</button>}
        {extraActions}
        <span className="spacer" />
        <button type="button" className="ghost" onClick={onCancel}>{readOnly ? 'Close' : 'Cancel'}</button>
        {!readOnly && <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
      </div>
    </form>
  );
}
