import { useEffect, useState } from 'react';
import { api } from './api.js';

// Small cache for reference lists used in pickers and tables.
let cache = {};
const pending = {};
const source = (name) => (name === 'users' ? '/org/users' : name === 'templates' ? '/org/templates' : name === 'roles' ? '/org/roles' : `/records/${name}?limit=2000`);

export function clearLookups() { cache = {}; }
export function invalidate(name) { delete cache[name]; }

export function useLookup(name) {
  const [rows, setRows] = useState(cache[name] || []);
  useEffect(() => {
    if (!name) return;
    if (cache[name]) { setRows(cache[name]); return; }
    pending[name] ||= api(source(name)).catch(() => []).finally(() => { delete pending[name]; });
    pending[name].then((r) => { cache[name] = r; setRows(r); });
  }, [name]);
  return rows;
}

export const labelOf = (row) => {
  if (!row) return '';
  const main = row.name || row.title || row.product || row.subject || row.sample || row.service_type || row.service || row.authority || row.batch_no || row.description;
  const num = row.number || row.ref || row.code;
  if (num && main) return `${num} · ${main}`;
  return num || main || `#${row.id}`;
};
