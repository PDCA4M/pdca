import { fileURLToPath } from 'node:url';
import { pool, query, tx } from './db.js';
import { hash } from './passwords.js';
import { modules } from '../../shared/modules.js';

// Creates the first super admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD when the platform has none.
export async function ensureSuperAdmin() {
  const { rows } = await query(`SELECT count(*) AS n FROM users WHERE user_type = 'super_admin'`);
  if (rows[0].n > 0) return;
  const email = process.env.SUPERADMIN_EMAIL;
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('No super admin exists. Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD to create one.');
    return;
  }
  await query(
    `INSERT INTO users (org_id, user_type, name, email, password_hash, must_change) VALUES (NULL,'super_admin',$1,$2,$3,true)`,
    [process.env.SUPERADMIN_NAME || 'Super admin', email, await hash(password)]);
  console.log('Created super admin', email);
}

// Demo organisation with sample data for local development and previews: `npm run seed`.
// Sample values are adapted from the earlier PFS / Smart Food Lab CRM prototypes.
export async function seedDemo() {
  await ensureSuperAdmin();
  if ((await query(`SELECT 1 FROM organizations WHERE code = 'DEMO'`)).rowCount) { console.log('Demo org exists'); return; }
  const { insertId: orgId } = await query(
    `INSERT INTO organizations (code, name, industry, city, state, modules, valid_until) VALUES
     ('DEMO','Demo Foods Pvt Ltd','Dairy & bakery','Hyderabad','Telangana', $1, CURRENT_DATE + INTERVAL 365 DAY)`, [Object.keys(modules)]);
  const org = (await query('SELECT * FROM organizations WHERE id = $1', [orgId])).rows[0];
  const pw = await hash('Demo@12345');
  const ctx = { orgId: org.id };
  await tx(ctx, async (c) => {
    const role = async (name, responsibilities, permissions) => (await c.query(
      'INSERT INTO roles (org_id, name, responsibilities, permissions) VALUES ($1,$2,$3,$4)',
      [org.id, name, responsibilities, permissions])).insertId;
    const rw = ['view', 'create', 'edit'];
    const qaRole = await role('QA executive', 'Raise and investigate NCs, run CAPA, maintain SOPs, internal audits.',
      { nonconformances: rw, capas: rw, complaints: rw, audits: rw, documents: rw, trainings: rw, reviews: ['view'], tests: ['view'], reports: ['view'] });
    const prodRole = await role('Production supervisor', 'Plan production orders, record batches and CCP logs, dispatch.',
      { products: ['view'], orders: rw, batches: rw, shelf_life: rw, dispatches: rw, items: ['view'], movements: rw });
    const salesRole = await role('Sales executive', 'Manage leads, quotations and customer requests.',
      { leads: rw, customers: rw, requests: rw, quotations: rw, jobs: ['view'] });

    const user = async (type, name, email, roleId = null, customerId = null) => (await c.query(
      `INSERT INTO users (org_id, user_type, role_id, customer_id, name, email, password_hash, must_change)
       VALUES ($1,$2,$3,$4,$5,$6,$7,false)`, [org.id, type, roleId, customerId, name, email, pw])).insertId;
    const admin = await user('admin', 'Demo Admin', 'admin@demo.pdca.in');
    const manager = await user('manager', 'Quality Manager', 'manager@demo.pdca.in');
    const qa = await user('employee', 'QA Executive', 'qa@demo.pdca.in', qaRole);
    await user('employee', 'Production Supervisor', 'production@demo.pdca.in', prodRole);
    await user('employee', 'Sales Executive', 'sales@demo.pdca.in', salesRole);

    const rec = async (collection, data) => (await c.query(
      'INSERT INTO records (org_id, collection, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$4)',
      [org.id, collection, data, admin])).insertId;
    const cust = await rec('customers', { name: 'Fresh Foods Ltd', contact_person: 'John Doe', mobile: '+91 98765 43210', email: 'john@freshfoods.example', city: 'Mumbai', status: 'active', gstin: '27AAAAA0000A1Z5' });
    await rec('customers', { name: 'Vegan Delights', contact_person: 'Alice White', city: 'Bengaluru', status: 'active' });
    await user('customer', 'John Doe (Fresh Foods)', 'customer@demo.pdca.in', null, cust);

    await rec('leads', { name: 'Jane Smith', company: 'Organics Inc', service_type: 'Nutritional analysis', stage: 'new', value: 12000, source: 'website' });
    await rec('leads', { name: 'Robert Brown', company: 'MeatPackers Co', service_type: 'FSSAI licence', stage: 'proposal_sent', value: 8500, source: 'referral' });
    await rec('requests', { customer_id: cust, service_type: 'Shelf life study', priority: 'high', status: 'new', samples: [{ sample: 'Paneer 200 g', batch: 'B2211', qty: '6 packs', tests: 'TPC, Y&M, Coliform' }] });
    await rec('quotations', { number: 'QT-0001', customer_id: cust, date: new Date().toISOString().slice(0, 10), status: 'sent', tax_rate: 18, discount: 0, supply_type: 'inter_state',
      items: [{ description: 'Comprehensive nutritional panel', sac: '998346', qty: 2, rate: 1200 }, { description: 'Label compliance review', sac: '998346', qty: 1, rate: 450 }], total: 3363 });
    await c.query(`INSERT INTO counters (org_id, name, value) VALUES ($1,'QT',1)`, [org.id]);

    await rec('licences', { customer_id: cust, licence_type: 'fssai_state', number: '10012345000123', expires_on: new Date(Date.now() + 25 * 864e5).toISOString().slice(0, 10), status: 'renewal_due' });
    await rec('compliance', { title: 'FSSAI annual return (Form D1)', regulation: 'FSS (Licensing & Registration) Regulations, 2011', due_date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), recurrence: 'yearly', status: 'pending', owner_id: manager });
    await rec('acts', { authority: 'FSSAI', act: 'Food Safety and Standards Act, 2006', rules: 'FSS Rules, 2011', regulations: 'FSS (Packaging & Labelling) Regulations' });
    const nc = await rec('nonconformances', { ref: 'NC-0001', title: 'TPC above limit in batch 2211', source: 'qc_result', severity: 'major', status: 'capa', owner_id: qa });
    await c.query(`INSERT INTO counters (org_id, name, value) VALUES ($1,'NC',1)`, [org.id]);
    await rec('capas', { nc_id: nc, action_type: 'corrective', description: 'Replace worn pasteuriser gasket and re-validate CIP', owner_id: qa, due_date: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), status: 'open' });
    await rec('audits', { title: 'Internal GMP/GHP audit', audit_type: 'internal', standard: 'fssai_schedule_4', status: 'planned', scheduled_on: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) });
    const milk = await rec('items', { code: 'RM-001', name: 'Raw milk', item_type: 'raw_material', uom: 'L', reorder_level: 500 });
    await rec('movements', { date: new Date().toISOString().slice(0, 10), item_id: milk, direction: 'in', qty: 400, lot: 'RM-1130', reason: 'purchase' });
    const prod = await rec('products', { code: 'FG-PAN', name: 'Paneer 200 g', category: 'Dairy', shelf_life_days: 10, bom: [{ item: 'Raw milk', qty: 1.2, uom: 'L' }, { item: 'Citric acid', qty: 0.002, uom: 'kg' }] });
    await rec('orders', { number: 'PO-0001', product_id: prod, planned_qty: 500, uom: 'packs', status: 'released', planned_on: new Date().toISOString().slice(0, 10) });
    await c.query(`INSERT INTO counters (org_id, name, value) VALUES ($1,'PO',1)`, [org.id]);
    await rec('cycles', { title: 'Reduce microbial NC in pasteurised milk', objective: 'Cut TPC failures by 50% this quarter', stage: 'do', owner_id: manager });

    await c.query(`INSERT INTO activities (org_id, title, screen, role_id, frequency, due_date, created_by) VALUES
      ($1,'Daily CCP verification sign-off','batches',$2,'daily',CURRENT_DATE,$4),
      ($1,'Monthly internal audit of one area','audits',$3,'monthly',CURRENT_DATE + INTERVAL 7 DAY,$4)`, [org.id, prodRole, qaRole, admin]);
    await c.query(`INSERT INTO templates (org_id, kind, name, description, data) VALUES
      ($1,'quotation','Smart Food Lab quotation','Standard quotation letterhead',$2)`, [org.id, {
      company_name: 'Smart Food Lab Solutions', address: '45 Science Tech Park, Bangalore - 560001', phone: '+91 88888 99999',
      email: 'lab@smartfoodlab.in', gstin: '29BBBBB1111B1Z6', bank_name: 'ICICI Bank', account_number: '987654321098', ifsc: 'ICIC0005678',
      upi: 'smartlab@icici', terms: '50% advance. Balance on delivery of reports. Prices exclusive of GST.',
      scope: 'Testing as per FSSAI methods. Reports within 7 working days of sample receipt.' }]);
  });
  await tx({ platform: true }, (c) => c.query(`INSERT INTO templates (org_id, kind, name, description, data) VALUES
    (NULL,'checklist','FSSAI Schedule 4 GMP/GHP checklist','Global template from PDCA',$1)`, [{
    items: ['Premises located away from sources of contamination', 'Potable water tested every 6 months', 'Pest control contract and records',
      'Medical fitness certificates for food handlers', 'Personal hygiene and protective clothing', 'Cleaning and sanitation schedule', 'Traceability and recall procedure'] }]));
  console.log('Demo organisation created. Logins (password Demo@12345): admin@, manager@, qa@, production@, sales@, customer@demo.pdca.in');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { migrate } = await import('./migrate.js');
  await migrate();
  await seedDemo();
  await pool.end();
}
