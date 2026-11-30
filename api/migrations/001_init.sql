-- pdca.in v3 schema. Multi-tenant: every business row carries org_id, and
-- PostgreSQL row-level security (forced, so it applies to the app's own user)
-- hides rows of other organisations. The platform team (super admin, IT support)
-- runs with app.platform = 'on' to see across organisations.

CREATE OR REPLACE FUNCTION app_org() RETURNS int LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.org_id', true), '')::int $$;
CREATE OR REPLACE FUNCTION app_platform() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.platform', true), '') = 'on' $$;

CREATE TABLE organizations (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  industry TEXT,
  gstin TEXT,
  fssai_no TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  phone TEXT,
  email TEXT,
  plan TEXT NOT NULL DEFAULT 'standard',
  modules TEXT[] NOT NULL DEFAULT ARRAY['crm','regulatory','quality','production','qc','inventory','pdca'],
  user_limit INT NOT NULL DEFAULT 25,
  valid_until DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id SERIAL PRIMARY KEY,
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  responsibilities TEXT,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { screen_key: ["view","create","edit","delete","approve"] }
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, name)
);

-- org_id NULL = platform team. Email is unique across the platform (one login per person).
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
  user_type TEXT NOT NULL CHECK (user_type IN ('super_admin','it_support','admin','manager','employee','customer')),
  role_id INT REFERENCES roles(id) ON DELETE SET NULL,
  customer_id BIGINT,                                 -- customer logins: their record in the customers collection
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  employee_code TEXT,
  password_hash TEXT NOT NULL,
  must_change BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((org_id IS NULL) = (user_type IN ('super_admin','it_support')))
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE INDEX users_org_idx ON users (org_id);

-- Per-organisation menu override; NULL row (org_id IS NULL) is not used, the code default applies.
CREATE TABLE menus (
  org_id INT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  items JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Templates: quotation / invoice / purchase order letterheads (company, bank, terms),
-- checklists, SOP and report formats. org_id NULL = global template from the super admin.
CREATE TABLE templates (
  id SERIAL PRIMARY KEY,
  org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('quotation','invoice','purchase_order','test_report','checklist','sop','product','quality','email','other')),
  name TEXT NOT NULL,
  description TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Activities assigned to a role (everyone holding it) and/or a person.
CREATE TABLE activities (
  id SERIAL PRIMARY KEY,
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  screen TEXT,
  role_id INT REFERENCES roles(id) ON DELETE CASCADE,
  assignee_id INT REFERENCES users(id) ON DELETE SET NULL,
  frequency TEXT NOT NULL DEFAULT 'once' CHECK (frequency IN ('once','daily','weekly','monthly','quarterly','yearly')),
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done')),
  completed_at TIMESTAMPTZ,
  completed_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Business records for every module collection (see shared/modules.js).
CREATE TABLE records (
  id BIGSERIAL PRIMARY KEY,
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  data JSONB NOT NULL,
  approved_by INT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX records_org_coll_idx ON records (org_id, collection);
CREATE INDEX records_customer_idx ON records (org_id, ((data->>'customer_id')));

CREATE TABLE counters (
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  value INT NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, name)
);

-- IT support tickets: raised by anyone in an organisation, handled by the platform IT team.
CREATE TABLE tickets (
  id SERIAL PRIMARY KEY,
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'issue' CHECK (category IN ('issue','access','feature_request','data_correction','training','other')),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high','critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_on_customer','resolved','closed')),
  raised_by INT REFERENCES users(id) ON DELETE SET NULL,
  assigned_to INT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE ticket_comments (
  id SERIAL PRIMARY KEY,
  ticket_id INT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id BIGINT,
  data JSONB,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_org_idx ON audit_log (org_id, at DESC);

-- Row-level security
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['roles','menus','activities','records','counters','tickets','ticket_comments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY org_isolation ON %I USING (org_id = app_org() OR app_platform()) WITH CHECK (org_id = app_org() OR app_platform())', t);
  END LOOP;
END $$;

ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates FORCE ROW LEVEL SECURITY;
CREATE POLICY tpl_read ON templates FOR SELECT USING (org_id IS NULL OR org_id = app_org() OR app_platform());
CREATE POLICY tpl_write ON templates FOR ALL USING (org_id = app_org() OR app_platform()) WITH CHECK (org_id = app_org() OR app_platform());

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_isolation ON audit_log USING (org_id = app_org() OR app_platform())
  WITH CHECK (org_id IS NOT DISTINCT FROM app_org() OR app_platform());
