import { collections, computeTotal } from '../../shared/modules.js';
import { HttpError } from './errors.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Cleans and validates a record body against its collection definition.
// partial = true for updates (required fields only checked if present).
// Returns { data, refs } where refs lists [collection|'users'|'templates', id, label] to verify.
export function cleanRecord(colName, body, { partial = false, staff = true } = {}) {
  const def = collections[colName];
  const data = {};
  const refs = [];
  for (const f of def.fields) {
    if (f.computed) continue;
    if (f.staffOnly && !staff) {
      if (!partial && f.default !== undefined) data[f.name] = f.default;
      continue;
    }
    let v = body[f.name];
    if (v === undefined) {
      if (!partial && f.default !== undefined) data[f.name] = f.default;
      continue;
    }
    if (v === '' || v === null) v = null;
    if (v !== null) {
      switch (f.type) {
        case 'number': case 'money':
          v = Number(v);
          if (!Number.isFinite(v)) throw new HttpError(400, `${f.label} must be a number`);
          break;
        case 'date':
          if (!DATE.test(String(v))) throw new HttpError(400, `${f.label} must be a date (YYYY-MM-DD)`);
          break;
        case 'select':
          if (!f.options.some((o) => o.value === v)) throw new HttpError(400, `${f.label}: "${v}" is not an allowed value`);
          break;
        case 'ref':
          v = parseInt(v, 10);
          if (!Number.isInteger(v)) throw new HttpError(400, `${f.label} is invalid`);
          refs.push([f.ref, v, f.label]);
          break;
        case 'bool':
          v = !!v;
          break;
        case 'lines':
          if (!Array.isArray(v)) throw new HttpError(400, `${f.label} must be a list`);
          v = v.filter((l) => l && typeof l === 'object').map((l) =>
            Object.fromEntries(f.columns.map((c) => [c.name, c.type === 'number' ? (l[c.name] === '' || l[c.name] == null ? null : Number(l[c.name])) : String(l[c.name] ?? '')])));
          break;
        default:
          v = String(v).slice(0, 20000);
      }
    }
    data[f.name] = v;
  }
  for (const f of def.fields) {
    if (!f.required) continue;
    const missing = data[f.name] === undefined || data[f.name] === null;
    if (partial ? (f.name in data && data[f.name] === null) : missing) throw new HttpError(400, `${f.label} is required`);
  }
  return { data, refs };
}

export function withComputed(colName, data) {
  const def = collections[colName];
  if (def.fields.some((f) => f.name === 'total' && f.computed)) data.total = computeTotal(data);
  return data;
}
