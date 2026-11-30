import { Router } from 'express';
import { tx } from '../db.js';
import { requireOrg } from '../auth.js';

// Organisation dashboard: counts across modules the signed-in user can see.
const r = Router();
r.use(requireOrg);

const jv = (name) => `JSON_VALUE(data, '$.${name}')`;
const date = (name) => `CAST(${jv(name)} AS DATE)`;

const KPIS = [
  { key: 'open_leads', screen: 'leads', label: 'Open leads', sql: `${jv('stage')} NOT IN ('won','lost')` },
  { key: 'pending_invoices', screen: 'invoices', label: 'Unpaid invoices', sql: `${jv('status')} IN ('pending','overdue')` },
  { key: 'open_requests', screen: 'requests', label: 'New service requests', sql: `${jv('status')} = 'new'` },
  { key: 'licences_due', screen: 'licences', label: 'Licences expiring in 60 days', sql: `${jv('status')} <> 'cancelled' AND ${date('expires_on')} <= CURRENT_DATE + INTERVAL 60 DAY` },
  { key: 'compliance_overdue', screen: 'compliance', label: 'Overdue compliance', sql: `${jv('status')} IN ('pending','in_progress') AND ${date('due_date')} < CURRENT_DATE` },
  { key: 'open_ncs', screen: 'nonconformances', label: 'Open non-conformances', sql: `${jv('status')} <> 'closed'` },
  { key: 'overdue_capas', screen: 'capas', label: 'Overdue CAPA', sql: `${jv('status')} = 'open' AND ${date('due_date')} < CURRENT_DATE` },
  { key: 'open_complaints', screen: 'complaints', label: 'Open complaints', sql: `${jv('status')} IN ('received','investigating')` },
  { key: 'orders_running', screen: 'orders', label: 'Production orders running', sql: `${jv('status')} IN ('released','in_progress')` },
  { key: 'batches_on_hold', screen: 'batches', label: 'Batches on QC hold', sql: `${jv('status')} = 'qc_hold'` },
  { key: 'qc_failed', screen: 'tests', label: 'QC failures (30 days)', sql: `${jv('verdict')} = 'fail' AND ${date('tested_on')} >= CURRENT_DATE - INTERVAL 30 DAY` },
  { key: 'reports_pending', screen: 'reports', label: 'Test reports awaiting approval', sql: `approved_at IS NULL` },
];

r.get('/', async (req, res) => {
  const visible = KPIS.filter((k) => req.perms[k.screen]?.includes('view'));
  const isCustomer = req.user.user_type === 'customer';
  const orgId = req.org.id;
  const out = await tx(req.ctx, async (c) => {
    const kpis = [];
    for (const k of visible) {
      const params = [orgId, k.screen];
      let sql = `SELECT count(*) AS n FROM records WHERE org_id = $1 AND collection = $2 AND ${k.sql}`;
      if (isCustomer) { params.push(String(req.user.customer_id)); sql += ` AND customer_ref = $3`; }
      kpis.push({ key: k.key, screen: k.screen, label: k.label, value: Number((await c.query(sql, params)).rows[0].n) });
    }
    let lowStock = [];
    if (req.perms.items?.includes('view')) {
      const qty = `CASE WHEN JSON_VALUE(m.data, '$.direction') = 'in' THEN CAST(JSON_VALUE(m.data, '$.qty') AS DOUBLE) ELSE -CAST(JSON_VALUE(m.data, '$.qty') AS DOUBLE) END`;
      lowStock = (await c.query(`
        SELECT i.id, JSON_VALUE(i.data, '$.name') AS name, JSON_VALUE(i.data, '$.uom') AS uom,
          CAST(JSON_VALUE(i.data, '$.reorder_level') AS DOUBLE) AS reorder_level, COALESCE(SUM(${qty}), 0) AS stock
        FROM records i LEFT JOIN records m ON m.org_id = i.org_id AND m.collection = 'movements'
          AND CAST(JSON_VALUE(m.data, '$.item_id') AS UNSIGNED) = i.id
        WHERE i.org_id = $1 AND i.collection = 'items' AND JSON_VALUE(i.data, '$.reorder_level') IS NOT NULL
        GROUP BY i.id, i.data HAVING stock <= reorder_level LIMIT 10`, [orgId])).rows
        .map((x) => ({ ...x, stock: Number(x.stock), reorder_level: Number(x.reorder_level) }));
    }
    const myActivities = req.perms.activities ? (await c.query(
      `SELECT id, title, due_date, status FROM activities WHERE org_id = $1 AND status <> 'done'
       AND (assignee_id = $2 OR (role_id = $3 AND assignee_id IS NULL)) ORDER BY due_date IS NULL, due_date LIMIT 10`,
      [orgId, req.user.id, req.user.role_id || 0])).rows : [];
    const seesAll = ['admin', 'manager', 'super_admin'].includes(req.user.user_type);
    const openTickets = Number((await c.query(
      `SELECT count(*) AS n FROM tickets WHERE org_id = $1 AND status NOT IN ('resolved','closed')${seesAll ? '' : ' AND raised_by = $2'}`,
      seesAll ? [orgId] : [orgId, req.user.id])).rows[0].n);
    const pdca = req.perms.cycles ? (await c.query(
      `SELECT ${jv('stage')} AS stage, count(*) AS n FROM records WHERE org_id = $1 AND collection = 'cycles' GROUP BY stage`, [orgId])).rows
      .map((x) => ({ stage: x.stage, n: Number(x.n) })) : [];
    return { kpis, lowStock, myActivities, openTickets, pdca };
  });
  res.json(out);
});

export default r;
