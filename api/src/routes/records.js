import { Router } from 'express';
import { collections } from '../../../shared/modules.js';
import { tx } from '../db.js';
import { requireOrg } from '../auth.js';
import { can } from '../perms.js';
import { logAction } from '../audit.js';
import { cleanRecord, withComputed } from '../validate.js';
import { HttpError, fail } from '../errors.js';

// Generic records API for every module collection. Every query filters by org_id.
const r = Router();
r.use(requireOrg);

const flat = (row) => row && ({
  id: row.id, ...row.data,
  approved_by: row.approved_by, approved_at: row.approved_at,
  created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at,
});
// JSON field accessor; field names come from shared/modules.js, never from the request.
const jv = (name) => `JSON_VALUE(data, '$.${name}')`;

function collectionFor(req, perm) {
  const def = collections[req.params.collection];
  if (!def) fail(404, 'Unknown module screen');
  if (!can(req, def.name, perm)) fail(403, 'Your role does not allow this.');
  return def;
}

// Customer logins only see their own customer's records.
function customerScope(req, def) {
  if (req.user.user_type !== 'customer') return null;
  if (!def.customer) fail(403, 'Not available to customers.');
  if (!req.user.customer_id) fail(403, 'Your login is not linked to a customer account.');
  return req.user.customer_id;
}

async function checkRefs(c, orgId, refs) {
  for (const [target, id, label] of refs) {
    let found;
    if (target === 'users') found = (await c.query('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [id, orgId])).rowCount;
    else if (target === 'templates') found = (await c.query('SELECT 1 FROM templates WHERE id = $1 AND (org_id = $2 OR org_id IS NULL)', [id, orgId])).rowCount;
    else found = (await c.query('SELECT 1 FROM records WHERE id = $1 AND org_id = $2 AND collection = $3', [id, orgId, target])).rowCount;
    if (!found) throw new HttpError(400, `${label}: selected item does not exist`);
  }
}

// Per-organisation running numbers (QT-0001, INV-0001…).
export async function nextNumber(c, orgId, prefix) {
  await c.query(
    `INSERT INTO counters (org_id, name, value) VALUES ($1, $2, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value + 1)`, [orgId, prefix]);
  const n = (await c.query('SELECT LAST_INSERT_ID() AS n')).rows[0].n;
  return { n, text: `${prefix}-${String(n).padStart(4, '0')}` };
}

// Stock on hand for inventory items, from stock movements.
async function stockFor(c, orgId, ids) {
  if (!ids.length) return {};
  const { rows } = await c.query(
    `SELECT CAST(${jv('item_id')} AS UNSIGNED) AS item,
            SUM(CASE WHEN ${jv('direction')} = 'in' THEN CAST(${jv('qty')} AS DOUBLE) ELSE -CAST(${jv('qty')} AS DOUBLE) END) AS stock
     FROM records WHERE org_id = $1 AND collection = 'movements' AND ${jv('item_id')} IN (${ids.map((_, i) => `$${i + 2}`).join(',')})
     GROUP BY item`, [orgId, ...ids.map(String)]);
  return Object.fromEntries(rows.map((x) => [Number(x.item), Number(x.stock)]));
}

const getRecord = async (c, orgId, collection, id, lock = false) => (await c.query(
  `SELECT * FROM records WHERE id = $1 AND org_id = $2 AND collection = $3${lock ? ' FOR UPDATE' : ''}`, [id, orgId, collection])).rows[0];

r.get('/:collection', async (req, res) => {
  const def = collectionFor(req, 'view');
  const cust = customerScope(req, def);
  const params = [req.org.id, def.name];
  const where = ['org_id = $1', 'collection = $2'];
  if (cust) { params.push(String(cust)); where.push(`customer_ref = $${params.length}`); }
  for (const f of def.fields) {
    const v = req.query[f.name];
    if (v !== undefined && v !== '' && (f.filter || f.type === 'ref')) {
      params.push(String(v));
      where.push(`${jv(f.name)} = $${params.length}`);
    }
  }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`data LIKE $${params.length}`); }
  const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);
  const rows = await tx(req.ctx, async (c) => {
    const out = (await c.query(
      `SELECT * FROM records WHERE ${where.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ${limit}`, params)).rows.map(flat);
    if (def.name === 'items') {
      const s = await stockFor(c, req.org.id, out.map((x) => x.id));
      out.forEach((x) => { x.stock = s[x.id] ?? 0; });
    }
    return out;
  });
  res.json(rows);
});

r.get('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'view');
  const cust = customerScope(req, def);
  const row = await tx(req.ctx, (c) => getRecord(c, req.org.id, def.name, req.params.id));
  if (!row || (cust && String(row.data.customer_id) !== String(cust))) fail(404, 'Not found');
  res.json(flat(row));
});

r.post('/:collection', async (req, res) => {
  const def = collectionFor(req, 'create');
  const cust = customerScope(req, def);
  const { data, refs } = cleanRecord(def.name, req.body || {}, { staff: !cust });
  if (cust) data.customer_id = cust;
  const row = await tx(req.ctx, async (c) => {
    await checkRefs(c, req.org.id, refs.filter(([t]) => !(cust && t === 'customers')));
    for (const f of def.fields) if (f.auto && !data[f.name]) data[f.name] = (await nextNumber(c, req.org.id, f.auto)).text;
    withComputed(def.name, data);
    const { insertId } = await c.query(
      'INSERT INTO records (org_id, collection, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$4)',
      [req.org.id, def.name, data, req.user.id]);
    await logAction(c, req, 'create', def.name, insertId, data);
    return getRecord(c, req.org.id, def.name, insertId);
  });
  res.status(201).json(flat(row));
});

r.put('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'edit');
  if (req.user.user_type === 'customer') fail(403, 'Customers cannot edit records. Please contact us.');
  const { data, refs } = cleanRecord(def.name, req.body || {}, { partial: true });
  const row = await tx(req.ctx, async (c) => {
    const cur = await getRecord(c, req.org.id, def.name, req.params.id, true);
    if (!cur) fail(404, 'Not found');
    if (cur.approved_at && !can(req, def.name, 'approve')) fail(403, 'This record is approved. Only an approver can change it.');
    await checkRefs(c, req.org.id, refs);
    const merged = withComputed(def.name, { ...cur.data, ...data });
    await c.query('UPDATE records SET data = $1, updated_by = $2, updated_at = now() WHERE id = $3 AND org_id = $4',
      [merged, req.user.id, cur.id, req.org.id]);
    await logAction(c, req, 'update', def.name, cur.id, data);
    return getRecord(c, req.org.id, def.name, cur.id);
  });
  res.json(flat(row));
});

r.post('/:collection/:id/approve', async (req, res) => {
  const def = collectionFor(req, 'approve');
  if (!def.approvable) fail(400, 'This record type has no approval step.');
  const undo = req.body?.undo === true;
  const row = await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query(
      `UPDATE records SET approved_by = $1, approved_at = ${undo ? 'NULL' : 'now()'}, updated_at = now()
       WHERE id = $2 AND org_id = $3 AND collection = $4`, [undo ? null : req.user.id, req.params.id, req.org.id, def.name]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, undo ? 'unapprove' : 'approve', def.name, Number(req.params.id), null);
    return getRecord(c, req.org.id, def.name, req.params.id);
  });
  res.json(flat(row));
});

r.delete('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'delete');
  await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query('DELETE FROM records WHERE id = $1 AND org_id = $2 AND collection = $3',
      [req.params.id, req.org.id, def.name]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, 'delete', def.name, Number(req.params.id), null);
  });
  res.status(204).end();
});

export default r;
