import { Router } from 'express';
import { tx } from '../db.js';
import { requirePerm } from '../auth.js';
import { fail } from '../errors.js';

// IT support tickets. Anyone in an organisation raises them; the platform IT team
// (it_support, super_admin) sees tickets of every organisation and works them.
const r = Router();
r.use(requirePerm('tickets', 'view'));

const CATEGORIES = ['issue', 'access', 'feature_request', 'data_correction', 'training', 'other'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const STATUSES = ['open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed'];
const isSupport = (req) => ['it_support', 'super_admin'].includes(req.user.user_type);
const isOrgAdmin = (req) => ['admin', 'manager'].includes(req.user.user_type) || req.user.user_type === 'super_admin';

const SELECT = `SELECT t.*, o.name AS org_name, rb.name AS raised_by_name, at.name AS assigned_to_name
  FROM tickets t JOIN organizations o ON o.id = t.org_id
  LEFT JOIN users rb ON rb.id = t.raised_by LEFT JOIN users at ON at.id = t.assigned_to`;

r.get('/', async (req, res) => {
  const params = []; const where = [];
  // Org admins/managers see all their organisation's tickets; others see their own.
  if (!isSupport(req) && !isOrgAdmin(req)) { params.push(req.user.id); where.push(`t.raised_by = $${params.length}`); }
  if (req.query.status) { params.push(req.query.status); where.push(`t.status = $${params.length}`); }
  if (req.query.org_id && req.ctx.platform) { params.push(req.query.org_id); where.push(`t.org_id = $${params.length}`); }
  res.json(await tx(req.ctx, async (c) => (await c.query(
    `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.status IN ('resolved','closed'), array_position(ARRAY['critical','high','medium','low'], t.severity), t.created_at DESC LIMIT 500`, params)).rows));
});

r.get('/:id', async (req, res) => {
  const out = await tx(req.ctx, async (c) => {
    const t = (await c.query(`${SELECT} WHERE t.id = $1`, [req.params.id])).rows[0];
    if (!t || (!isSupport(req) && !isOrgAdmin(req) && t.raised_by !== req.user.id)) fail(404, 'Not found');
    const comments = (await c.query(
      `SELECT c.*, u.name AS user_name, u.user_type FROM ticket_comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.ticket_id = $1 ORDER BY c.created_at`, [t.id])).rows;
    return { ...t, comments };
  });
  res.json(out);
});

r.post('/', requirePerm('tickets', 'create'), async (req, res) => {
  if (!req.org) fail(400, 'Tickets are raised from within an organisation.');
  const { title, description, category = 'issue', severity = 'medium' } = req.body || {};
  if (!title) fail(400, 'Title is required');
  if (!CATEGORIES.includes(category) || !SEVERITIES.includes(severity)) fail(400, 'Invalid category or severity');
  const row = await tx(req.ctx, async (c) => {
    const n = (await c.query(
      `INSERT INTO counters (org_id, name, value) VALUES ($1, 'TKT', 1)
       ON CONFLICT (org_id, name) DO UPDATE SET value = counters.value + 1 RETURNING value`, [req.org.id])).rows[0].value;
    const number = `${req.org.code}-TKT-${String(n).padStart(4, '0')}`;
    return (await c.query(
      `INSERT INTO tickets (org_id, number, title, description, category, severity, raised_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.org.id, number, title, description || null, category, severity, req.user.id])).rows[0];
  });
  res.status(201).json(row);
});

// Support staff update status/assignment; the raiser can close or reopen their own ticket.
r.put('/:id', async (req, res) => {
  const b = req.body || {};
  const row = await tx(req.ctx, async (c) => {
    const t = (await c.query('SELECT * FROM tickets WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!t) fail(404, 'Not found');
    const own = t.raised_by === req.user.id;
    const sets = []; const params = [];
    const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) fail(400, 'Invalid status');
      if (!isSupport(req) && !(own && ['closed', 'open'].includes(b.status))) fail(403, 'Only IT support can change this status');
      add('status', b.status);
      add('resolved_at', ['resolved', 'closed'].includes(b.status) ? new Date().toISOString() : null);
    }
    if (b.assigned_to !== undefined) {
      if (!isSupport(req)) fail(403, 'Only IT support assigns tickets');
      if (b.assigned_to && !(await c.query(`SELECT 1 FROM users WHERE id = $1 AND user_type IN ('it_support','super_admin')`, [b.assigned_to])).rowCount) {
        fail(400, 'Tickets are assigned to IT support team members');
      }
      add('assigned_to', b.assigned_to || null);
    }
    if (b.severity !== undefined) {
      if (!SEVERITIES.includes(b.severity)) fail(400, 'Invalid severity');
      if (!isSupport(req) && !own) fail(403, 'Not allowed');
      add('severity', b.severity);
    }
    if (!sets.length) fail(400, 'No fields given');
    params.push(t.id);
    return (await c.query(`UPDATE tickets SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`, params)).rows[0];
  });
  res.json(row);
});

r.post('/:id/comments', async (req, res) => {
  const body = String(req.body?.body || '').trim();
  if (!body) fail(400, 'Write a comment first');
  const row = await tx(req.ctx, async (c) => {
    const t = (await c.query('SELECT * FROM tickets WHERE id = $1', [req.params.id])).rows[0];
    if (!t || (!isSupport(req) && !isOrgAdmin(req) && t.raised_by !== req.user.id)) fail(404, 'Not found');
    await c.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [t.id]);
    return (await c.query(
      'INSERT INTO ticket_comments (ticket_id, org_id, user_id, body) VALUES ($1,$2,$3,$4) RETURNING *',
      [t.id, t.org_id, req.user.id, body])).rows[0];
  });
  res.status(201).json(row);
});

export default r;
