import pg from 'pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

// DATE as 'YYYY-MM-DD' (no timezone shift), NUMERIC and BIGINT as numbers.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));

const ssl = /localhost|127\.0\.0\.1|\/tmp/.test(connectionString) || process.env.PGSSL === 'off'
  ? false : { rejectUnauthorized: false };

export const pool = new pg.Pool({ connectionString, ssl, max: 10 });

// Query outside any organisation context (users, organizations tables only).
export const query = (text, params) => pool.query(text, params);

// Run fn(client) in a transaction scoped to one organisation (row-level security),
// or across organisations when platform is true.
export async function tx({ orgId = null, platform = false }, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.org_id', $1, true), set_config('app.platform', $2, true)",
      [orgId ? String(orgId) : '', platform ? 'on' : '']);
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
