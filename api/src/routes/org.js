import { Router } from 'express';
import { query, tx } from '../db.js';
import { requireOrg, requirePerm } from '../auth.js';
import { ALL_SCREENS } from '../perms.js';
import { PERMS, defaultMenu, modules } from '../../../shared/modules.js';
import { tempPassword, hash } from '../passwords.js';
import { logAction } from '../audit.js';
import { fail } from '../errors.js';

// Organisation administration: users, roles & permissions, menu, templates, audit trail.
// Every query filters by the caller's organisation (req.org.id).
const r = Router();
r.use(requireOrg);

const ORG_TYPES = ['admin', 'manager', 'employee', 'customer'];
const USER_COLS = 'id, org_id, user_type, role_id, customer_id, name, email, phone, employee_code, active, must_change, last_login, created_at';

/* ---------- users ---------- */

// Every signed-in staff member can list colleagues (for owner / assignee pickers).
r.get('/users', async (req, res) => {
  if (req.user.user_type === 'customer') fail(403, 'Not available to customers.');
  res.json((await query(`SELECT ${USER_COLS} FROM users WHERE org_id = $1 ORDER BY name`, [req.org.id])).rows);
});

async function checkUserRefs(req, b) {
  if (b.role_id) {
    const ok = await tx(req.ctx, async (c) =>
      (await c.query('SELECT 1 FROM roles WHERE id = $1 AND org_id = $2', [b.role_id, req.org.id])).rowCount);
    if (!ok) fail(400, 'Role not found');
  }
  if (b.customer_id) {
    const ok = await tx(req.ctx, async (c) =>
      (await c.query(`SELECT 1 FROM records WHERE id = $1 AND org_id = $2 AND collection = 'customers'`, [b.customer_id, req.org.id])).rowCount);
    if (!ok) fail(400, 'Customer not found');
  }
}

r.post('/users', requirePerm('users', 'create'), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.email) fail(400, 'Name and email are required');
  if (!ORG_TYPES.includes(b.user_type)) fail(400, 'Login type must be admin, manager, employee or customer');
  if (b.user_type === 'admin' && !['admin', 'super_admin'].includes(req.user.user_type)) fail(403, 'Only an admin can create another admin');
  if (b.user_type === 'customer' && !b.customer_id) fail(400, 'Pick the customer this login belongs to');
  const count = (await query('SELECT count(*) AS n FROM users WHERE org_id = $1 AND active AND user_type <> $2', [req.org.id, 'customer'])).rows[0].n;
  if (b.user_type !== 'customer' && count >= req.org.user_limit) fail(403, `Your plan allows ${req.org.user_limit} staff logins. Please contact support to add more.`);
  await checkUserRefs(req, b);
  const password = tempPassword();
  try {
    const { insertId } = await query(
      `INSERT INTO users (org_id, user_type, role_id, customer_id, name, email, phone, employee_code, password_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [req.org.id, b.user_type, b.role_id || null, b.user_type === 'customer' ? b.customer_id : null,
        b.name, String(b.email).trim(), b.phone || null, b.employee_code || null, await hash(password)]);
    const u = (await query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [insertId])).rows[0];
    await tx(req.ctx, (c) => logAction(c, req, 'create', 'users', u.id, { name: u.name, email: u.email, user_type: u.user_type }));
    res.status(201).json({ ...u, temp_password: password });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') fail(409, 'That email already has a login');
    throw e;
  }
});

r.put('/users/:id', requirePerm('users', 'edit'), async (req, res) => {
  const b = req.body || {};
  const target = (await query(`SELECT * FROM users WHERE id = $1 AND org_id = $2`, [req.params.id, req.org.id])).rows[0];
  if (!target) fail(404, 'Not found');
  if ((target.user_type === 'admin' || b.user_type === 'admin') && !['admin', 'super_admin'].includes(req.user.user_type)) fail(403, 'Only an admin can change an admin');
  if (target.id === req.user.id && (b.active === false || (b.user_type && b.user_type !== target.user_type))) fail(400, 'You cannot deactivate or demote yourself');
  if (b.user_type !== undefined && !ORG_TYPES.includes(b.user_type)) fail(400, 'Invalid login type');
  await checkUserRefs(req, b);
  const sets = []; const params = [];
  const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
  for (const col of ['name', 'phone', 'employee_code', 'user_type']) if (b[col] !== undefined) add(col, b[col] || null);
  if (b.role_id !== undefined) add('role_id', b.role_id || null);
  if (b.customer_id !== undefined) add('customer_id', b.customer_id || null);
  if (b.active !== undefined) add('active', !!b.active);
  let password;
  if (b.reset_password) { password = tempPassword(); add('password_hash', await hash(password)); add('must_change', true); }
  if (!sets.length) fail(400, 'No fields given');
  params.push(target.id, req.org.id);
  await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND org_id = $${params.length}`, params);
  const u = (await query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [target.id])).rows[0];
  await tx(req.ctx, (c) => logAction(c, req, b.reset_password ? 'reset_password' : 'update', 'users', u.id,
    { ...b, reset_password: undefined }));
  res.json({ ...u, ...(password ? { temp_password: password } : {}) });
});

/* ---------- roles & permissions ---------- */

const cleanPerms = (p) => {
  const out = {};
  for (const [screen, list] of Object.entries(p || {})) {
    if (!ALL_SCREENS.includes(screen) || !Array.isArray(list)) continue;
    const ok = list.filter((x) => PERMS.includes(x));
    if (ok.length) out[screen] = [...new Set(ok)];
  }
  return out;
};
const getRole = async (c, req, id) => (await c.query('SELECT * FROM roles WHERE id = $1 AND org_id = $2', [id, req.org.id])).rows[0];

r.get('/roles', async (req, res) => {
  res.json(await tx(req.ctx, async (c) => (await c.query(
    `SELECT r.*, (SELECT count(*) FROM users u WHERE u.role_id = r.id) AS user_count
     FROM roles r WHERE r.org_id = $1 ORDER BY r.name`, [req.org.id])).rows));
});

r.post('/roles', requirePerm('roles', 'create'), async (req, res) => {
  const { name, description, responsibilities, permissions } = req.body || {};
  if (!name) fail(400, 'Role name is required');
  const row = await tx(req.ctx, async (c) => {
    const { insertId } = await c.query(
      'INSERT INTO roles (org_id, name, description, responsibilities, permissions) VALUES ($1,$2,$3,$4,$5)',
      [req.org.id, name, description || null, responsibilities || null, cleanPerms(permissions)]);
    const created = await getRole(c, req, insertId);
    await logAction(c, req, 'create', 'roles', created.id, { name, permissions: created.permissions });
    return created;
  }).catch((e) => { if (e.code === 'ER_DUP_ENTRY') fail(409, 'A role with that name exists'); throw e; });
  res.status(201).json(row);
});

r.put('/roles/:id', requirePerm('roles', 'edit'), async (req, res) => {
  const b = req.body || {};
  const row = await tx(req.ctx, async (c) => {
    if (!(await getRole(c, req, req.params.id))) fail(404, 'Not found');
    const sets = []; const params = [];
    const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    for (const col of ['name', 'description', 'responsibilities']) if (b[col] !== undefined) add(col, b[col] || null);
    if (b.permissions !== undefined) add('permissions', cleanPerms(b.permissions));
    if (!sets.length) fail(400, 'No fields given');
    params.push(req.params.id, req.org.id);
    await c.query(`UPDATE roles SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND org_id = $${params.length}`, params);
    const updated = await getRole(c, req, req.params.id);
    await logAction(c, req, 'update', 'roles', updated.id, b);
    return updated;
  }).catch((e) => { if (e.code === 'ER_DUP_ENTRY') fail(409, 'A role with that name exists'); throw e; });
  res.json(row);
});

r.delete('/roles/:id', requirePerm('roles', 'delete'), async (req, res) => {
  await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query('DELETE FROM roles WHERE id = $1 AND org_id = $2', [req.params.id, req.org.id]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, 'delete', 'roles', Number(req.params.id), null);
  });
  res.status(204).end();
});

/* ---------- menu management ---------- */

const validKeys = new Set(['dashboard', 'admin', 'activities', 'tickets', ...ALL_SCREENS, ...Object.keys(modules)]);
function cleanMenu(items, depth = 0) {
  if (!Array.isArray(items)) fail(400, 'Menu must be a list');
  return items.filter((i) => i && validKeys.has(i.key)).map((i) => ({
    key: i.key,
    label: String(i.label || i.key).slice(0, 60),
    ...(i.hidden ? { hidden: true } : {}),
    ...(depth === 0 && Array.isArray(i.children) ? { children: cleanMenu(i.children, 1) } : {}),
  }));
}

r.get('/menu', requirePerm('menus', 'view'), async (req, res) => {
  const row = await tx(req.ctx, async (c) => (await c.query('SELECT items FROM menus WHERE org_id = $1', [req.org.id])).rows[0]);
  res.json({ items: row?.items || defaultMenu(), custom: !!row, default: defaultMenu() });
});

r.put('/menu', requirePerm('menus', 'edit'), async (req, res) => {
  const items = cleanMenu(req.body?.items);
  await tx(req.ctx, async (c) => {
    await c.query(`INSERT INTO menus (org_id, items) VALUES ($1,$2)
      ON DUPLICATE KEY UPDATE items = VALUES(items), updated_at = now()`, [req.org.id, items]);
    await logAction(c, req, 'update', 'menus', null, null);
  });
  res.json({ items });
});

r.delete('/menu', requirePerm('menus', 'edit'), async (req, res) => {
  await tx(req.ctx, async (c) => {
    await c.query('DELETE FROM menus WHERE org_id = $1', [req.org.id]);
    await logAction(c, req, 'reset', 'menus', null, null);
  });
  res.json({ items: defaultMenu() });
});

/* ---------- templates ---------- */

const KINDS = ['quotation', 'invoice', 'purchase_order', 'test_report', 'checklist', 'sop', 'product', 'quality', 'email', 'other'];

r.get('/templates', async (req, res) => {
  if (req.user.user_type === 'customer') fail(403, 'Not available to customers.');
  const params = [req.org.id];
  let where = '';
  if (req.query.kind) { params.push(req.query.kind); where = 'AND kind = $2'; }
  const rows = await tx(req.ctx, async (c) => (await c.query(
    `SELECT *, (org_id IS NULL) AS global FROM templates WHERE (org_id = $1 OR org_id IS NULL) ${where}
     ORDER BY org_id IS NULL, name`, params)).rows);
  res.json(rows.map((t) => ({ ...t, global: !!t.global })));
});

const cleanTemplate = (b, partial) => {
  const t = {};
  if (b.kind !== undefined) { if (!KINDS.includes(b.kind)) fail(400, 'Unknown template kind'); t.kind = b.kind; }
  for (const col of ['name', 'description']) if (b[col] !== undefined) t[col] = b[col] || null;
  if (b.active !== undefined) t.active = !!b.active;
  if (b.data !== undefined) { if (typeof b.data !== 'object' || b.data === null || Array.isArray(b.data)) fail(400, 'Template data must be an object'); t.data = b.data; }
  if (!partial && (!t.kind || !t.name)) fail(400, 'Template kind and name are required');
  if (!partial && t.data === undefined) t.data = {};
  return t;
};
const getTemplate = async (c, req, id) => (await c.query('SELECT * FROM templates WHERE id = $1 AND org_id = $2', [id, req.org.id])).rows[0];

r.post('/templates', requirePerm('templates', 'create'), async (req, res) => {
  const t = cleanTemplate(req.body || {}, false);
  const row = await tx(req.ctx, async (c) => {
    const cols = ['org_id', ...Object.keys(t)];
    const { insertId } = await c.query(
      `INSERT INTO templates (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
      [req.org.id, ...Object.values(t)]);
    await logAction(c, req, 'create', 'templates', insertId, { kind: t.kind, name: t.name });
    return getTemplate(c, req, insertId);
  });
  res.status(201).json(row);
});

r.put('/templates/:id', requirePerm('templates', 'edit'), async (req, res) => {
  const t = cleanTemplate(req.body || {}, true);
  const cols = Object.keys(t);
  if (!cols.length) fail(400, 'No fields given');
  const row = await tx(req.ctx, async (c) => {
    if (!(await getTemplate(c, req, req.params.id))) fail(404, 'Not found (global templates can only be changed by the super admin)');
    await c.query(
      `UPDATE templates SET ${cols.map((col, i) => `${col} = $${i + 1}`).join(', ')}, updated_at = now()
       WHERE id = $${cols.length + 1} AND org_id = $${cols.length + 2}`,
      [...Object.values(t), req.params.id, req.org.id]);
    await logAction(c, req, 'update', 'templates', Number(req.params.id), t);
    return getTemplate(c, req, req.params.id);
  });
  res.json(row);
});

r.delete('/templates/:id', requirePerm('templates', 'delete'), async (req, res) => {
  await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query('DELETE FROM templates WHERE id = $1 AND org_id = $2', [req.params.id, req.org.id]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, 'delete', 'templates', Number(req.params.id), null);
  });
  res.status(204).end();
});

/* ---------- audit trail ---------- */

r.get('/audit', requirePerm('audit', 'view'), async (req, res) => {
  const params = [req.org.id]; const where = ['l.org_id = $1'];
  if (req.query.entity) { params.push(req.query.entity); where.push(`l.entity = $${params.length}`); }
  if (req.query.entity_id) { params.push(req.query.entity_id); where.push(`l.entity_id = $${params.length}`); }
  res.json(await tx(req.ctx, async (c) => (await c.query(
    `SELECT l.*, u.name AS user_name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id
     WHERE ${where.join(' AND ')} ORDER BY l.at DESC, l.id DESC LIMIT 500`, params)).rows));
});

export default r;
