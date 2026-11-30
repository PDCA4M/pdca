import { Router } from 'express';
import { collections } from '../../../shared/modules.js';
import { tx } from '../db.js';
import { requireOrg } from '../auth.js';
import { can } from '../perms.js';
import { logAction } from '../audit.js';
import { cleanRecord, withComputed } from '../validate.js';
import { HttpError, fail } from '../errors.js';

const r = Router();
r.use(requireOrg);

const flat = (row) => row && ({
  id: row.id, ...row.data,
  approved_by: row.approved_by, approved_at: row.approved_at,
  created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at,
});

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

async function checkRefs(c, refs) {
  for (const [target, id, label] of refs) {
    let sql;
    if (target === 'users') sql = 'SELECT 1 FROM users WHERE id = $1 AND org_id = app_org()';
    else if (target === 'templates') sql = 'SELECT 1 FROM templates WHERE id = $1';
    else sql = 'SELECT 1 FROM records WHERE id = $1 AND collection = $2';
    const params = target === 'users' || target === 'templates' ? [id] : [id, target];
    if (!(await c.query(sql, params)).rowCount) throw new HttpError(400, `${label}: selected item does not exist`);
  }
}

async function nextNumber(c, orgId, prefix) {
  const { rows } = await c.query(
    `INSERT INTO counters (org_id, name, value) VALUES ($1, $2, 1)
     ON CONFLICT (org_id, name) DO UPDATE SET value = counters.value + 1 RETURNING value`, [orgId, prefix]);
  return `${prefix}-${String(rows[0].value).padStart(4, '0')}`;
}

// Stock on hand for inventory items, from stock movements.
async function stockFor(c, ids) {
  if (!ids.length) return {};
  const { rows } = await c.query(
    `SELECT (data->>'item_id')::bigint AS item,
            sum(CASE WHEN data->>'direction' = 'in' THEN (data->>'qty')::numeric ELSE -(data->>'qty')::numeric END)::float AS stock
     FROM records WHERE collection = 'movements' AND (data->>'item_id')::bigint = ANY($1) GROUP BY 1`, [ids]);
  return Object.fromEntries(rows.map((x) => [x.item, x.stock]));
}

r.get('/:collection', async (req, res) => {
  const def = collectionFor(req, 'view');
  const cust = customerScope(req, def);
  const where = ['collection = $1'];
  const params = [def.name];
  if (cust) { params.push(String(cust)); where.push(`data->>'customer_id' = $${params.length}`); }
  for (const f of def.fields) {
    const v = req.query[f.name];
    if (v !== undefined && v !== '' && (f.filter || f.type === 'ref')) {
      params.push(String(v));
      where.push(`data->>'${f.name}' = $${params.length}`);
    }
  }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`data::text ILIKE $${params.length}`); }
  const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);
  const rows = await tx(req.ctx, async (c) => {
    const out = (await c.query(
      `SELECT * FROM records WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT ${limit}`, params)).rows.map(flat);
    if (def.name === 'items') {
      const s = await stockFor(c, out.map((x) => x.id));
      out.forEach((x) => { x.stock = s[x.id] ?? 0; });
    }
    return out;
  });
  res.json(rows);
});

r.get('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'view');
  const cust = customerScope(req, def);
  const row = await tx(req.ctx, async (c) =>
    (await c.query('SELECT * FROM records WHERE id = $1 AND collection = $2', [req.params.id, def.name])).rows[0]);
  if (!row || (cust && String(row.data.customer_id) !== String(cust))) fail(404, 'Not found');
  res.json(flat(row));
});

r.post('/:collection', async (req, res) => {
  const def = collectionFor(req, 'create');
  const cust = customerScope(req, def);
  const { data, refs } = cleanRecord(def.name, req.body || {}, { staff: !cust });
  if (cust) data.customer_id = cust;
  const row = await tx(req.ctx, async (c) => {
    await checkRefs(c, refs.filter(([t]) => !(cust && t === 'customers')));
    for (const f of def.fields) if (f.auto && !data[f.name]) data[f.name] = await nextNumber(c, req.org.id, f.auto);
    withComputed(def.name, data);
    const created = (await c.query(
      'INSERT INTO records (org_id, collection, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$4) RETURNING *',
      [req.org.id, def.name, data, req.user.id])).rows[0];
    await logAction(c, req, 'create', def.name, created.id, data);
    return created;
  });
  res.status(201).json(flat(row));
});

r.put('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'edit');
  if (req.user.user_type === 'customer') fail(403, 'Customers cannot edit records. Please contact us.');
  const { data, refs } = cleanRecord(def.name, req.body || {}, { partial: true });
  const row = await tx(req.ctx, async (c) => {
    const cur = (await c.query(
      'SELECT * FROM records WHERE id = $1 AND collection = $2 FOR UPDATE', [req.params.id, def.name])).rows[0];
    if (!cur) fail(404, 'Not found');
    if (cur.approved_at && !can(req, def.name, 'approve')) fail(403, 'This record is approved. Only an approver can change it.');
    await checkRefs(c, refs);
    const merged = withComputed(def.name, { ...cur.data, ...data });
    const updated = (await c.query(
      'UPDATE records SET data = $1, updated_by = $2, updated_at = now() WHERE id = $3 RETURNING *',
      [merged, req.user.id, cur.id])).rows[0];
    await logAction(c, req, 'update', def.name, cur.id, data);
    return updated;
  });
  res.json(flat(row));
});

r.post('/:collection/:id/approve', async (req, res) => {
  const def = collectionFor(req, 'approve');
  if (!def.approvable) fail(400, 'This record type has no approval step.');
  const undo = req.body?.undo === true;
  const row = await tx(req.ctx, async (c) => {
    const updated = (await c.query(
      `UPDATE records SET approved_by = $1, approved_at = ${undo ? 'NULL' : 'now()'}, updated_at = now()
       WHERE id = $2 AND collection = $3 RETURNING *`, [undo ? null : req.user.id, req.params.id, def.name])).rows[0];
    if (!updated) fail(404, 'Not found');
    await logAction(c, req, undo ? 'unapprove' : 'approve', def.name, updated.id, null);
    return updated;
  });
  res.json(flat(row));
});

r.delete('/:collection/:id', async (req, res) => {
  const def = collectionFor(req, 'delete');
  await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query('DELETE FROM records WHERE id = $1 AND collection = $2', [req.params.id, def.name]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, 'delete', def.name, Number(req.params.id), null);
  });
  res.status(204).end();
});

export default r;
