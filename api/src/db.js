import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set (mysql://user:password@host:3306/database)');
  process.exit(1);
}

// Tables whose rows belong to one organisation. Every query on them inside an
// organisation scope must filter by org_id; see guard() below.
const TENANT_TABLES = ['roles', 'menus', 'templates', 'activities', 'records', 'counters', 'tickets', 'ticket_comments', 'audit_log'];
const TENANT_RE = new RegExp(`\\b(${TENANT_TABLES.join('|')})\\b`, 'i');
const JSON_COLS = new Set(['data', 'permissions', 'items', 'modules']);

const opts = {
  uri: url,
  connectionLimit: 10,
  timezone: 'Z',
  dateStrings: ['DATE'],
  decimalNumbers: true,
  supportBigNumbers: true,
  charset: 'utf8mb4',
  // TINYINT(1) columns are booleans.
  typeCast(field, next) {
    if (field.type === 'TINY' && field.length === 1) { const v = field.string(); return v === null ? null : v === '1'; }
    return next();
  },
};
if (process.env.DATABASE_SSL === 'true') opts.ssl = { rejectUnauthorized: false };
export const pool = mysql.createPool(opts);

// $1, $2… placeholders (used across the code base) → ? with parameters in order.
function convert(sql, params = []) {
  const out = [];
  const text = sql.replace(/\$(\d+)/g, (_, n) => { out.push(params[Number(n) - 1]); return '?'; });
  return [text, out.map((v) => (v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v))];
}

function parseRows(rows) {
  if (!Array.isArray(rows)) return rows;
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (JSON_COLS.has(k) && typeof r[k] === 'string') { try { r[k] = JSON.parse(r[k]); } catch { /* leave as text */ } }
    }
  }
  return rows;
}

// Refuse a query on an organisation's tables that does not filter by org_id,
// unless running with platform scope. This is the safety net that replaces
// database-level row security (not available in MariaDB).
function guard(scope, sql) {
  if (scope.platform || !TENANT_RE.test(sql)) return;
  if (!scope.orgId) throw new Error('Tenant table queried without an organisation scope');
  if (!/\borg_id\b/i.test(sql)) throw new Error(`Tenant query without org_id filter: ${sql.slice(0, 120)}`);
}

function wrap(conn, scope) {
  return {
    orgId: scope.orgId ?? null,
    platform: !!scope.platform,
    async query(sql, params) {
      guard(scope, sql);
      const [text, values] = convert(sql, params);
      const [res] = await conn.query(text, values);
      if (Array.isArray(res)) return { rows: parseRows(res), rowCount: res.length };
      return { rows: [], rowCount: res.affectedRows, insertId: res.insertId };
    },
  };
}

// Query outside any organisation scope: only the users and organizations tables.
export const query = (sql, params) => wrap(pool, {}).query(sql, params);

// Run fn(c) in a transaction scoped to one organisation (orgId) or across
// organisations (platform: true).
export async function tx(scope, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(wrap(conn, scope));
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}
