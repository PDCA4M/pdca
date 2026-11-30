import { Router } from 'express';
import { query, tx } from '../db.js';
import { requireType } from '../auth.js';
import { tempPassword, hash } from '../passwords.js';
import { modules } from '../../../shared/modules.js';
import { fail } from '../errors.js';

// Super admin console: organisations, the platform team and global templates.
const r = Router();
r.use(requireType('super_admin'));

const ORG_FIELDS = ['code', 'name', 'industry', 'gstin', 'fssai_no', 'address', 'city', 'state', 'phone', 'email', 'plan', 'modules', 'user_limit', 'valid_until', 'status'];
const pickOrg = (b) => {
  const o = {};
  for (const f of ORG_FIELDS) if (b[f] !== undefined) o[f] = b[f] === '' ? null : b[f];
  if (o.modules && (!Array.isArray(o.modules) || o.modules.some((m) => !modules[m]))) fail(400, 'Unknown module in list');
  if (o.status && !['active', 'suspended'].includes(o.status)) fail(400, 'Status must be active or suspended');
  return o;
};
const TEAM_COLS = 'id, name, email, phone, user_type, active, last_login';
const getOrg = async (c, id) => (await c.query('SELECT * FROM organizations WHERE id = $1', [id])).rows[0];

r.get('/overview', async (_req, res) => {
  const row = await tx({ platform: true }, async (c) => (await c.query(`SELECT
    (SELECT count(*) FROM organizations) AS orgs,
    (SELECT count(*) FROM organizations WHERE status = 'active') AS active_orgs,
    (SELECT count(*) FROM users WHERE org_id IS NOT NULL AND active) AS users,
    (SELECT count(*) FROM tickets WHERE status NOT IN ('resolved','closed')) AS open_tickets,
    (SELECT count(*) FROM organizations WHERE valid_until < CURRENT_DATE + INTERVAL 30 DAY) AS renewals_due`)).rows[0]);
  res.json(row);
});

r.get('/orgs', async (_req, res) => {
  res.json((await query(`SELECT o.*, (SELECT count(*) FROM users u WHERE u.org_id = o.id AND u.active AND u.user_type <> 'customer') AS user_count
    FROM organizations o ORDER BY o.name`)).rows);
});

// Creates an organisation and its first admin login in one step.
r.post('/orgs', async (req, res) => {
  const org = pickOrg(req.body || {});
  const admin = req.body?.admin || {};
  if (!org.name || !org.code) fail(400, 'Organisation name and code are required');
  if (!admin.name || !admin.email) fail(400, 'The first admin\'s name and email are required');
  org.modules ||= Object.keys(modules);
  const password = tempPassword();
  const passwordHash = await hash(password);
  try {
    const out = await tx({ platform: true }, async (c) => {
      const cols = Object.keys(org);
      const { insertId } = await c.query(
        `INSERT INTO organizations (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(org));
      const u = await c.query(
        `INSERT INTO users (org_id, user_type, name, email, phone, password_hash) VALUES ($1,'admin',$2,$3,$4,$5)`,
        [insertId, admin.name, String(admin.email).trim(), admin.phone || null, passwordHash]);
      return { org: await getOrg(c, insertId), admin: { id: u.insertId, name: admin.name, email: String(admin.email).trim(), temp_password: password } };
    });
    res.status(201).json(out);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') fail(409, /users_email_uq/.test(e.message) ? 'That admin email already has a login' : 'That organisation code is taken');
    throw e;
  }
});

r.put('/orgs/:id', async (req, res) => {
  const org = pickOrg(req.body || {});
  const cols = Object.keys(org);
  if (!cols.length) fail(400, 'No fields given');
  const row = await tx({ platform: true }, async (c) => {
    await c.query(`UPDATE organizations SET ${cols.map((col, i) => `${col} = $${i + 1}`).join(', ')} WHERE id = $${cols.length + 1}`,
      [...Object.values(org), req.params.id]);
    return getOrg(c, req.params.id);
  }).catch((e) => { if (e.code === 'ER_DUP_ENTRY') fail(409, 'That organisation code is taken'); throw e; });
  if (!row) fail(404, 'Not found');
  res.json(row);
});

// Platform team (super admins and IT support).
r.get('/team', async (_req, res) => {
  res.json((await query(`SELECT ${TEAM_COLS} FROM users WHERE org_id IS NULL ORDER BY name`)).rows);
});

r.post('/team', async (req, res) => {
  const { name, email, phone, user_type = 'it_support' } = req.body || {};
  if (!name || !email) fail(400, 'Name and email are required');
  if (!['super_admin', 'it_support'].includes(user_type)) fail(400, 'Platform team members are super admins or IT support');
  const password = tempPassword();
  try {
    const { insertId } = await query(
      `INSERT INTO users (org_id, user_type, name, email, phone, password_hash) VALUES (NULL,$1,$2,$3,$4,$5)`,
      [user_type, name, String(email).trim(), phone || null, await hash(password)]);
    const u = (await query(`SELECT ${TEAM_COLS} FROM users WHERE id = $1`, [insertId])).rows[0];
    res.status(201).json({ ...u, temp_password: password });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') fail(409, 'That email already has a login');
    throw e;
  }
});

r.put('/team/:id', async (req, res) => {
  const { name, phone, active, user_type, reset_password } = req.body || {};
  if (Number(req.params.id) === req.user.id && active === false) fail(400, 'You cannot deactivate yourself');
  const sets = []; const params = [];
  const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
  if (name !== undefined) add('name', name);
  if (phone !== undefined) add('phone', phone);
  if (active !== undefined) add('active', !!active);
  if (user_type !== undefined) {
    if (!['super_admin', 'it_support'].includes(user_type)) fail(400, 'Invalid type');
    add('user_type', user_type);
  }
  let password;
  if (reset_password) { password = tempPassword(); add('password_hash', await hash(password)); add('must_change', true); }
  if (!sets.length) fail(400, 'No fields given');
  params.push(req.params.id);
  const { rowCount } = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} AND org_id IS NULL`, params);
  const u = (await query(`SELECT ${TEAM_COLS} FROM users WHERE id = $1 AND org_id IS NULL`, [req.params.id])).rows[0];
  if (!u && !rowCount) fail(404, 'Not found');
  res.json({ ...u, ...(password ? { temp_password: password } : {}) });
});

// Global templates (visible to every organisation).
const KINDS = ['quotation', 'invoice', 'purchase_order', 'test_report', 'checklist', 'sop', 'product', 'quality', 'email', 'other'];
r.get('/templates', async (_req, res) => {
  res.json(await tx({ platform: true }, async (c) => (await c.query('SELECT * FROM templates WHERE org_id IS NULL ORDER BY name')).rows));
});
r.post('/templates', async (req, res) => {
  const { kind, name, description, data = {} } = req.body || {};
  if (!KINDS.includes(kind) || !name) fail(400, 'Template kind and name are required');
  res.status(201).json(await tx({ platform: true }, async (c) => {
    const { insertId } = await c.query(
      'INSERT INTO templates (org_id, kind, name, description, data) VALUES (NULL,$1,$2,$3,$4)', [kind, name, description || null, data]);
    return (await c.query('SELECT * FROM templates WHERE id = $1', [insertId])).rows[0];
  }));
});
r.put('/templates/:id', async (req, res) => {
  const { name, description, data, active } = req.body || {};
  const row = await tx({ platform: true }, async (c) => {
    await c.query(
      `UPDATE templates SET name = coalesce($1, name), description = coalesce($2, description), data = coalesce($3, data),
       active = coalesce($4, active), updated_at = now() WHERE id = $5 AND org_id IS NULL`,
      [name ?? null, description ?? null, data ?? null, active ?? null, req.params.id]);
    return (await c.query('SELECT * FROM templates WHERE id = $1 AND org_id IS NULL', [req.params.id])).rows[0];
  });
  if (!row) fail(404, 'Not found');
  res.json(row);
});

export default r;
