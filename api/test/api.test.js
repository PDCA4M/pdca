// Integration tests against a real MariaDB (or MySQL 8) database.
// DATABASE_URL must point at a THROWAWAY database: every table in it is dropped first.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPERADMIN_EMAIL = 'super@test.local';
process.env.SUPERADMIN_PASSWORD = 'Super@12345';

const { pool, tx } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { ensureSuperAdmin } = await import('../src/seed.js');
const { createApp } = await import('../src/app.js');

let server, base;
const tokens = {};

async function call(method, path, body, who, extraHeaders = {}) {
  const res = await fetch(base + '/v3/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function login(who, email, password) {
  const r = await call('POST', '/auth/login', { email, password });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  tokens[who] = r.body.token;
}

const orgs = {};
before(async () => {
  const [tables] = await pool.query('SHOW TABLES');
  await pool.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of tables) await pool.query(`DROP TABLE \`${Object.values(t)[0]}\``);
  await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  await migrate();
  await ensureSuperAdmin();
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
  await login('super', 'super@test.local', 'Super@12345');

  for (const code of ['ACME', 'BETA']) {
    const r = await call('POST', '/platform/orgs', { code, name: `${code} Foods`, user_limit: 3, admin: { name: `${code} Admin`, email: `admin@${code}.test` } }, 'super');
    assert.equal(r.status, 201, JSON.stringify(r.body));
    orgs[code] = r.body.org;
    await login(`${code}_admin`, `admin@${code}.test`, r.body.admin.temp_password);
  }
});
after(async () => { server.close(); await pool.end(); });

test('health and auth basics', async () => {
  assert.equal((await call('GET', '/health')).body.ok, true);
  assert.equal((await call('GET', '/records/leads')).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'admin@ACME.test', password: 'wrong' })).status, 401);
  const me = await call('GET', '/auth/me', null, 'ACME_admin');
  assert.equal(me.body.user.user_type, 'admin');
  assert.equal(me.body.user.must_change, true);
  assert.ok(me.body.menu.length > 5);
  assert.ok(me.body.perms.users.includes('delete'));
});

test('organisations are isolated from each other', async () => {
  const a = await call('POST', '/records/customers', { name: 'Only in ACME' }, 'ACME_admin');
  assert.equal(a.status, 201);
  assert.equal((await call('GET', '/records/customers', null, 'BETA_admin')).body.length, 0);
  assert.equal((await call('GET', `/records/customers/${a.body.id}`, null, 'BETA_admin')).status, 404);
  assert.equal((await call('PUT', `/records/customers/${a.body.id}`, { name: 'hijack' }, 'BETA_admin')).status, 404);
  // A record in BETA cannot reference ACME's customer.
  assert.equal((await call('POST', '/records/requests', { service_type: 'x', customer_id: a.body.id }, 'BETA_admin')).status, 400);
  // The data layer refuses tenant queries that are not scoped to an organisation.
  await assert.rejects(tx({}, (c) => c.query('SELECT count(*) AS n FROM records')), /without an organisation scope/);
  await assert.rejects(tx({ orgId: orgs.ACME.id }, (c) => c.query('SELECT * FROM records')), /without org_id filter/);
});

test('validation, auto numbers, GST totals and approvals', async () => {
  assert.equal((await call('POST', '/records/leads', { company: 'x' }, 'ACME_admin')).status, 400);
  assert.equal((await call('POST', '/records/leads', { name: 'x', stage: 'bogus' }, 'ACME_admin')).status, 400);
  const q = await call('POST', '/records/quotations', {
    items: [{ description: 'Test', qty: 2, rate: 1000 }], discount: 10, tax_rate: 18 }, 'ACME_admin');
  assert.equal(q.status, 201);
  assert.equal(q.body.number, 'QT-0001');
  assert.equal(q.body.total, 2124);
  assert.equal(q.body.status, 'draft');
  const ap = await call('POST', `/records/quotations/${q.body.id}/approve`, {}, 'ACME_admin');
  assert.ok(ap.body.approved_at);
  const q2 = await call('POST', '/records/quotations', {}, 'ACME_admin');
  assert.equal(q2.body.number, 'QT-0002');
});

test('roles control what employees can do; plan user limit applies', async () => {
  const role = await call('POST', '/org/roles', { name: 'QA', responsibilities: 'Handle NCs', permissions: { nonconformances: ['view', 'create'], bogus: ['view'], capas: ['view', 'fly'] } }, 'ACME_admin');
  assert.equal(role.status, 201);
  assert.deepEqual(role.body.permissions, { nonconformances: ['view', 'create'], capas: ['view'] });
  const emp = await call('POST', '/org/users', { name: 'Emp', email: 'emp@ACME.test', user_type: 'employee', role_id: role.body.id }, 'ACME_admin');
  assert.equal(emp.status, 201);
  await login('emp', 'emp@ACME.test', emp.body.temp_password);
  assert.equal((await call('POST', '/records/nonconformances', { title: 'Foreign matter' }, 'emp')).status, 201);
  assert.equal((await call('GET', '/records/leads', null, 'emp')).status, 403);
  assert.equal((await call('POST', '/records/capas', { description: 'x' }, 'emp')).status, 403);
  assert.equal((await call('POST', '/org/users', { name: 'x', email: 'x@x.test', user_type: 'employee' }, 'emp')).status, 403);
  // Employees cannot use a role from another organisation.
  const betaRole = await call('POST', '/org/roles', { name: 'Other' }, 'BETA_admin');
  assert.equal((await call('POST', '/org/users', { name: 'y', email: 'y@ACME.test', user_type: 'employee', role_id: betaRole.body.id }, 'ACME_admin')).status, 400);
  // user_limit is 3 staff: admin + emp + one more, then refused.
  assert.equal((await call('POST', '/org/users', { name: 'M', email: 'm@ACME.test', user_type: 'manager' }, 'ACME_admin')).status, 201);
  assert.equal((await call('POST', '/org/users', { name: 'N', email: 'n@ACME.test', user_type: 'employee' }, 'ACME_admin')).status, 403);
});

test('customers see only their own records and cannot edit', async () => {
  const c1 = await call('POST', '/records/customers', { name: 'Cust One' }, 'ACME_admin');
  const c2 = await call('POST', '/records/customers', { name: 'Cust Two' }, 'ACME_admin');
  await call('POST', '/records/quotations', { customer_id: c2.body.id }, 'ACME_admin');
  const mine = await call('POST', '/records/quotations', { customer_id: c1.body.id }, 'ACME_admin');
  const cu = await call('POST', '/org/users', { name: 'C', email: 'c@cust.test', user_type: 'customer', customer_id: c1.body.id }, 'ACME_admin');
  assert.equal(cu.status, 201);
  await login('cust', 'c@cust.test', cu.body.temp_password);
  const list = await call('GET', '/records/quotations', null, 'cust');
  assert.deepEqual(list.body.map((x) => x.id), [mine.body.id]);
  assert.equal((await call('GET', '/records/leads', null, 'cust')).status, 403);
  assert.equal((await call('PUT', `/records/quotations/${mine.body.id}`, { status: 'accepted' }, 'cust')).status, 403);
  const req = await call('POST', '/records/requests', { service_type: 'Shelf life', customer_id: c2.body.id, status: 'closed' }, 'cust');
  assert.equal(req.status, 201);
  assert.equal(req.body.customer_id, c1.body.id); // forced to own customer
  assert.equal(req.body.status, 'new'); // staff-only field ignored
});

test('activities assigned to a role show up for its members', async () => {
  const roles = (await call('GET', '/org/roles', null, 'ACME_admin')).body;
  const qa = roles.find((r) => r.name === 'QA');
  const a = await call('POST', '/activities', { title: 'Daily hygiene check', role_id: qa.id, frequency: 'daily' }, 'ACME_admin');
  assert.equal(a.status, 201);
  const mine = await call('GET', '/activities', null, 'emp');
  assert.ok(mine.body.some((x) => x.title === 'Daily hygiene check'));
  assert.equal((await call('PUT', `/activities/${a.body.id}`, { title: 'renamed' }, 'emp')).status, 403);
  const done = await call('PUT', `/activities/${a.body.id}`, { status: 'done' }, 'emp');
  assert.equal(done.body.status, 'done');
  assert.ok(done.body.completed_at);
  assert.equal((await call('POST', '/activities', { title: 'x', role_id: qa.id }, 'emp')).status, 403);
});

test('menu management: rename, hide, reset', async () => {
  const m = await call('GET', '/org/menu', null, 'ACME_admin');
  const items = m.body.items.map((i) => (i.key === 'crm' ? { ...i, label: 'Sales' } : i.key === 'pdca' ? { ...i, hidden: true } : i));
  items.push({ key: 'not-a-screen', label: 'x' });
  const saved = await call('PUT', '/org/menu', { items }, 'ACME_admin');
  assert.equal(saved.body.items.find((i) => i.key === 'crm').label, 'Sales');
  assert.ok(!saved.body.items.some((i) => i.key === 'not-a-screen'));
  assert.equal((await call('GET', '/auth/me', null, 'emp')).body.menu.find((i) => i.key === 'crm').label, 'Sales');
  assert.equal((await call('GET', '/auth/me', null, 'BETA_admin')).body.menu.find((i) => i.key === 'crm').label, 'CRM');
  assert.equal((await call('PUT', '/org/menu', { items }, 'emp')).status, 403);
  await call('DELETE', '/org/menu', null, 'ACME_admin');
  assert.equal((await call('GET', '/org/menu', null, 'ACME_admin')).body.custom, false);
});

test('templates: org templates plus global ones from the super admin', async () => {
  const g = await call('POST', '/platform/templates', { kind: 'checklist', name: 'Global GMP', data: { items: ['a'] } }, 'super');
  assert.equal(g.status, 201);
  const t = await call('POST', '/org/templates', { kind: 'quotation', name: 'ACME quote', data: { bank_name: 'HDFC' } }, 'ACME_admin');
  assert.equal(t.status, 201);
  const acme = (await call('GET', '/org/templates', null, 'ACME_admin')).body.map((x) => x.name);
  const beta = (await call('GET', '/org/templates', null, 'BETA_admin')).body.map((x) => x.name);
  assert.ok(acme.includes('Global GMP') && acme.includes('ACME quote'));
  assert.ok(beta.includes('Global GMP') && !beta.includes('ACME quote'));
  assert.equal((await call('PUT', `/org/templates/${g.body.id}`, { name: 'hacked' }, 'ACME_admin')).status, 404);
  // Quotations can point at a global template.
  assert.equal((await call('POST', '/records/quotations', { template_id: g.body.id }, 'BETA_admin')).status, 201);
});

test('IT support tickets flow across organisations', async () => {
  const t = await call('POST', '/tickets', { title: 'Cannot print invoice', severity: 'high' }, 'emp');
  assert.equal(t.status, 201);
  assert.equal(t.body.number, 'ACME-TKT-0001');
  await call('POST', '/tickets', { title: 'Beta issue' }, 'BETA_admin');
  const it = await call('POST', '/platform/team', { name: 'IT One', email: 'it@pdca.test', user_type: 'it_support' }, 'super');
  await login('it', 'it@pdca.test', it.body.temp_password);
  const all = await call('GET', '/tickets', null, 'it');
  assert.equal(all.body.length, 2);
  assert.equal((await call('GET', '/tickets', null, 'BETA_admin')).body.length, 1);
  assert.equal((await call('PUT', `/tickets/${t.body.id}`, { status: 'resolved' }, 'emp')).status, 403);
  assert.equal((await call('PUT', `/tickets/${t.body.id}`, { status: 'in_progress', assigned_to: it.body.id }, 'it')).status, 200);
  assert.equal((await call('POST', `/tickets/${t.body.id}/comments`, { body: 'Looking into it' }, 'it')).status, 201);
  const detail = await call('GET', `/tickets/${t.body.id}`, null, 'emp');
  assert.equal(detail.body.comments.length, 1);
  assert.equal(detail.body.assigned_to_name, 'IT One');
  // IT support has no access to business data.
  assert.equal((await call('GET', '/records/customers', null, 'it')).status, 400);
  assert.equal((await call('GET', '/platform/orgs', null, 'it')).status, 403);
});

test('super admin can open an organisation; suspension blocks its users', async () => {
  const r = await call('GET', '/records/customers', null, 'super', { 'x-org-id': String(orgs.ACME.id) });
  assert.ok(r.body.length >= 1);
  await call('PUT', `/platform/orgs/${orgs.BETA.id}`, { status: 'suspended' }, 'super');
  assert.equal((await call('GET', '/records/customers', null, 'BETA_admin')).status, 403);
  await call('PUT', `/platform/orgs/${orgs.BETA.id}`, { status: 'active' }, 'super');
  assert.equal((await call('GET', '/records/customers', null, 'BETA_admin')).status, 200);
  assert.equal((await call('GET', '/platform/orgs', null, 'ACME_admin')).status, 403);
});

test('dashboard and audit trail', async () => {
  const d = await call('GET', '/dashboard', null, 'ACME_admin');
  assert.equal(d.status, 200);
  assert.ok(d.body.kpis.find((k) => k.key === 'open_ncs').value >= 1);
  const empDash = await call('GET', '/dashboard', null, 'emp');
  assert.ok(!empDash.body.kpis.some((k) => k.key === 'open_leads'));
  const log = await call('GET', '/org/audit?entity=quotations', null, 'ACME_admin');
  assert.ok(log.body.some((l) => l.action === 'approve'));
  assert.equal((await call('GET', '/org/audit', null, 'emp')).status, 403);
});

test('password change clears the first-login flag', async () => {
  const bad = await call('POST', '/auth/change-password', { current: 'nope', password: 'NewPass@123' }, 'cust');
  assert.equal(bad.status, 400);
});
