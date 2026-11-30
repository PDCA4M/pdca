import { Router } from 'express';
import { tx } from '../db.js';
import { requireOrg } from '../auth.js';

// Organisation dashboard: counts across modules the signed-in user can see.
const r = Router();
r.use(requireOrg);

const KPIS = [
  { key: 'open_leads', screen: 'leads', label: 'Open leads', sql: `collection = 'leads' AND data->>'stage' NOT IN ('won','lost')` },
  { key: 'pending_invoices', screen: 'invoices', label: 'Unpaid invoices', sql: `collection = 'invoices' AND data->>'status' IN ('pending','overdue')` },
  { key: 'open_requests', screen: 'requests', label: 'New service requests', sql: `collection = 'requests' AND data->>'status' = 'new'` },
  { key: 'licences_due', screen: 'licences', label: 'Licences expiring in 60 days', sql: `collection = 'licences' AND data->>'status' <> 'cancelled' AND (data->>'expires_on')::date <= CURRENT_DATE + 60` },
  { key: 'compliance_overdue', screen: 'compliance', label: 'Overdue compliance', sql: `collection = 'compliance' AND data->>'status' IN ('pending','in_progress') AND (data->>'due_date')::date < CURRENT_DATE` },
  { key: 'open_ncs', screen: 'nonconformances', label: 'Open non-conformances', sql: `collection = 'nonconformances' AND data->>'status' <> 'closed'` },
  { key: 'overdue_capas', screen: 'capas', label: 'Overdue CAPA', sql: `collection = 'capas' AND data->>'status' = 'open' AND (data->>'due_date')::date < CURRENT_DATE` },
  { key: 'open_complaints', screen: 'complaints', label: 'Open complaints', sql: `collection = 'complaints' AND data->>'status' IN ('received','investigating')` },
  { key: 'orders_running', screen: 'orders', label: 'Production orders running', sql: `collection = 'orders' AND data->>'status' IN ('released','in_progress')` },
  { key: 'batches_on_hold', screen: 'batches', label: 'Batches on QC hold', sql: `collection = 'batches' AND data->>'status' = 'qc_hold'` },
  { key: 'qc_failed', screen: 'tests', label: 'QC failures (30 days)', sql: `collection = 'tests' AND data->>'verdict' = 'fail' AND (data->>'tested_on')::date >= CURRENT_DATE - 30` },
  { key: 'reports_pending', screen: 'reports', label: 'Test reports awaiting approval', sql: `collection = 'reports' AND approved_at IS NULL` },
];

r.get('/', async (req, res) => {
  const visible = KPIS.filter((k) => req.perms[k.screen]?.includes('view'));
  const isCustomer = req.user.user_type === 'customer';
  const out = await tx(req.ctx, async (c) => {
    const kpis = [];
    for (const k of visible) {
      const params = [];
      let sql = `SELECT count(*)::int AS n FROM records WHERE ${k.sql}`;
      if (isCustomer) { params.push(String(req.user.customer_id)); sql += ` AND data->>'customer_id' = $1`; }
      kpis.push({ key: k.key, screen: k.screen, label: k.label, value: (await c.query(sql, params)).rows[0].n });
    }
    let lowStock = [];
    if (req.perms.items?.includes('view')) {
      lowStock = (await c.query(`
        SELECT i.id, i.data->>'name' AS name, i.data->>'uom' AS uom, (i.data->>'reorder_level')::float AS reorder_level,
          coalesce(sum(CASE WHEN m.data->>'direction' = 'in' THEN (m.data->>'qty')::numeric ELSE -(m.data->>'qty')::numeric END), 0)::float AS stock
        FROM records i LEFT JOIN records m ON m.collection = 'movements' AND (m.data->>'item_id')::bigint = i.id
        WHERE i.collection = 'items' AND i.data->>'reorder_level' IS NOT NULL
        GROUP BY i.id HAVING coalesce(sum(CASE WHEN m.data->>'direction' = 'in' THEN (m.data->>'qty')::numeric ELSE -(m.data->>'qty')::numeric END), 0) <= (i.data->>'reorder_level')::numeric
        LIMIT 10`)).rows;
    }
    const myActivities = req.perms.activities ? (await c.query(
      `SELECT id, title, due_date, status FROM activities WHERE status <> 'done'
       AND (assignee_id = $1 OR (role_id = $2 AND assignee_id IS NULL)) ORDER BY due_date NULLS LAST LIMIT 10`,
      [req.user.id, req.user.role_id || 0])).rows : [];
    const openTickets = (await c.query(
      `SELECT count(*)::int AS n FROM tickets WHERE status NOT IN ('resolved','closed') ${isCustomer || !['admin', 'manager', 'super_admin'].includes(req.user.user_type) ? 'AND raised_by = $1' : 'AND $1::int IS NOT NULL'}`,
      [req.user.id])).rows[0].n;
    const pdca = req.perms.cycles ? (await c.query(
      `SELECT data->>'stage' AS stage, count(*)::int AS n FROM records WHERE collection = 'cycles' GROUP BY 1`)).rows : [];
    return { kpis, lowStock, myActivities, openTickets, pdca };
  });
  res.json(out);
});

export default r;
