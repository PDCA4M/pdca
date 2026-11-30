import { useLookup, labelOf } from '../lookups.js';

export function FieldInput({ field, value, onChange, disabled }) {
  const refRows = useLookup(field.type === 'ref' ? field.ref : null);
  const common = { id: field.name, value: value ?? '', required: field.required, disabled, onChange: (e) => onChange(e.target.value) };
  switch (field.type) {
    case 'textarea': return <textarea rows={3} {...common} />;
    case 'select':
      return (
        <select {...common}>
          <option value="">—</option>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    case 'ref':
      return (
        <select {...common}>
          <option value="">—</option>
          {refRows.map((r) => <option key={r.id} value={r.id}>{labelOf(r)}</option>)}
        </select>
      );
    case 'date': return <input type="date" {...common} value={value ? String(value).slice(0, 10) : ''} />;
    case 'number': case 'money': return <input type="number" step="any" {...common} />;
    case 'email': return <input type="email" {...common} />;
    case 'bool': return <input type="checkbox" checked={!!value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
    case 'lines': return <LinesInput field={field} value={value} onChange={onChange} disabled={disabled} />;
    default: return <input type="text" {...common} />;
  }
}

// Editable table for line items (quotation items, checklists, QC results, BOM…).
function LinesInput({ field, value, onChange, disabled }) {
  const rows = Array.isArray(value) ? value : [];
  const set = (i, col, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [col]: v } : r)));
  return (
    <div className="lines">
      <table>
        <thead><tr>{field.columns.map((c) => <th key={c.name}>{c.label}</th>)}<th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {field.columns.map((c) => (
                <td key={c.name}>
                  <input type={c.type === 'number' ? 'number' : 'text'} step="any" value={r[c.name] ?? ''} disabled={disabled}
                    onChange={(e) => set(i, c.name, e.target.value)} />
                </td>
              ))}
              <td>{!disabled && <button type="button" className="ghost small" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove row">✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled && <button type="button" className="ghost small" onClick={() => onChange([...rows, {}])}>+ Add row</button>}
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

export function FieldValue({ field, row }) {
  const refRows = useLookup(field.type === 'ref' ? field.ref : null);
  const v = row[field.name];
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
  if (field.type === 'ref') return labelOf(refRows.find((r) => r.id === v)) || `#${v}`;
  if (field.type === 'select') {
    const o = field.options.find((x) => x.value === v);
    return <span className={`badge b-${v}`}>{o ? o.label : v}</span>;
  }
  if (field.type === 'money') return '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (field.type === 'lines') return `${v.length} row${v.length === 1 ? '' : 's'}`;
  if (field.type === 'date') {
    const d = String(v).slice(0, 10);
    const overdue = field.overdueUnless && !field.overdueUnless.includes(row.status) && d < today();
    const soon = field.warnDays && row.status !== 'cancelled' && d <= addDays(field.warnDays);
    return <span className={overdue || (soon && d < today()) ? 'danger' : soon ? 'warn' : ''}>{d}</span>;
  }
  if (field.type === 'textarea') return <span className="clip">{String(v)}</span>;
  return String(v);
}
