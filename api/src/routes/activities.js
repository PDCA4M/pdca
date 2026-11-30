import { Router } from 'express';
import { tx } from '../db.js';
import { requireOrg, requirePerm } from '../auth.js';
import { ALL_SCREENS } from '../perms.js';
import { logAction } from '../audit.js';
import { fail } from '../errors.js';

// Activities assigned to roles and people. Admins/managers with roles:edit assign them;
// everyone sees the activities for their role or assigned to them under "My activities".
const r = Router();
r.use(requireOrg, requirePerm('activities', 'view'));

const FREQ = ['once', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
const STATUS = ['open', 'in_progress', 'done'];
const canAssign = (req) => req.perms.roles?.includes('edit');

const SELECT = `SELECT a.*, r.name AS role_name, u.name AS assignee_name
  FROM activities a LEFT JOIN roles r ON r.id = a.role_id LEFT JOIN users u ON u.id = a.assignee_id`;
const getActivity = async (c, req, id, lock = false) =>
  (await c.query(`SELECT * FROM activities WHERE id = $1 AND org_id = $2${lock ? ' FOR UPDATE' : ''}`, [id, req.org.id])).rows[0];

r.get('/', async (req, res) => {
  const mine = req.query.scope !== 'all' || !canAssign(req);
  const params = [req.org.id]; const where = ['a.org_id = $1'];
  if (mine) {
    params.push(req.user.id, req.user.role_id || 0);
    where.push(`(a.assignee_id = $2 OR (a.role_id = $3 AND a.assignee_id IS NULL))`);
  }
  if (req.query.status) { params.push(req.query.status); where.push(`a.status = $${params.length}`); }
  if (req.query.role_id) { params.push(req.query.role_id); where.push(`a.role_id = $${params.length}`); }
  res.json(await tx(req.ctx, async (c) => (await c.query(
    `${SELECT} WHERE ${where.join(' AND ')} ORDER BY a.status = 'done', a.due_date IS NULL, a.due_date, a.id`, params)).rows));
});

function clean(b, partial) {
  const a = {};
  for (const col of ['title', 'description']) if (b[col] !== undefined) a[col] = b[col] || null;
  if (b.screen !== undefined) { if (b.screen && !ALL_SCREENS.includes(b.screen)) fail(400, 'Unknown screen'); a.screen = b.screen || null; }
  if (b.role_id !== undefined) a.role_id = b.role_id || null;
  if (b.assignee_id !== undefined) a.assignee_id = b.assignee_id || null;
  if (b.frequency !== undefined) { if (!FREQ.includes(b.frequency)) fail(400, 'Invalid frequency'); a.frequency = b.frequency; }
  if (b.due_date !== undefined) a.due_date = b.due_date || null;
  if (b.status !== undefined) { if (!STATUS.includes(b.status)) fail(400, 'Invalid status'); a.status = b.status; }
  if (!partial && !a.title) fail(400, 'Title is required');
  if (!partial && !a.role_id && !a.assignee_id) fail(400, 'Assign the activity to a role or a person');
  return a;
}

async function checkRefs(c, req, a) {
  if (a.role_id && !(await c.query('SELECT 1 FROM roles WHERE id = $1 AND org_id = $2', [a.role_id, req.org.id])).rowCount) fail(400, 'Role not found');
  if (a.assignee_id && !(await c.query('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [a.assignee_id, req.org.id])).rowCount) fail(400, 'Person not found');
}

r.post('/', async (req, res) => {
  if (!canAssign(req)) fail(403, 'Only admins and role managers assign activities.');
  const a = clean(req.body || {}, false);
  const row = await tx(req.ctx, async (c) => {
    await checkRefs(c, req, a);
    const cols = ['org_id', 'created_by', ...Object.keys(a)];
    const { insertId } = await c.query(
      `INSERT INTO activities (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
      [req.org.id, req.user.id, ...Object.values(a)]);
    await logAction(c, req, 'create', 'activities', insertId, a);
    return getActivity(c, req, insertId);
  });
  res.status(201).json(row);
});

r.put('/:id', async (req, res) => {
  const b = req.body || {};
  const row = await tx(req.ctx, async (c) => {
    const cur = await getActivity(c, req, req.params.id, true);
    if (!cur) fail(404, 'Not found');
    const mine = cur.assignee_id === req.user.id || (cur.role_id && cur.role_id === req.user.role_id);
    // People doing the activity may only change its status; assigners may change everything.
    if (!canAssign(req)) {
      if (!mine) fail(403, 'This activity is not assigned to you.');
      if (Object.keys(b).some((k) => k !== 'status')) fail(403, 'You can only update the status of your activities.');
    }
    const a = clean(b, true);
    await checkRefs(c, req, a);
    if (a.status === 'done' && cur.status !== 'done') { a.completed_at = new Date(); a.completed_by = req.user.id; }
    if (a.status && a.status !== 'done') { a.completed_at = null; a.completed_by = null; }
    const cols = Object.keys(a);
    if (!cols.length) fail(400, 'No fields given');
    await c.query(
      `UPDATE activities SET ${cols.map((col, i) => `${col} = $${i + 1}`).join(', ')}, updated_at = now()
       WHERE id = $${cols.length + 1} AND org_id = $${cols.length + 2}`,
      [...Object.values(a), cur.id, req.org.id]);
    await logAction(c, req, 'update', 'activities', cur.id, a);
    return getActivity(c, req, cur.id);
  });
  res.json(row);
});

r.delete('/:id', async (req, res) => {
  if (!canAssign(req)) fail(403, 'Only admins and role managers remove activities.');
  await tx(req.ctx, async (c) => {
    const { rowCount } = await c.query('DELETE FROM activities WHERE id = $1 AND org_id = $2', [req.params.id, req.org.id]);
    if (!rowCount) fail(404, 'Not found');
    await logAction(c, req, 'delete', 'activities', Number(req.params.id), null);
  });
  res.status(204).end();
});

export default r;
