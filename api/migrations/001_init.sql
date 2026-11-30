-- pdca.in v3 schema (MariaDB 10.6+ / MySQL 8 compatible).
-- Multi-tenant: every business row carries org_id. Isolation is enforced in the
-- data layer (src/db.js refuses tenant-table queries without an org_id filter).

CREATE TABLE organizations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  industry VARCHAR(255),
  gstin VARCHAR(32),
  fssai_no VARCHAR(32),
  address TEXT,
  city VARCHAR(120),
  state VARCHAR(120),
  phone VARCHAR(40),
  email VARCHAR(255),
  plan VARCHAR(60) NOT NULL DEFAULT 'standard',
  modules JSON NOT NULL,
  user_limit INT NOT NULL DEFAULT 25,
  valid_until DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  responsibilities TEXT,
  permissions JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY roles_org_name (org_id, name),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- org_id NULL = platform team (super_admin, it_support); enforced in code.
-- Email is unique across the platform (case-insensitive collation).
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NULL,
  user_type VARCHAR(20) NOT NULL CHECK (user_type IN ('super_admin','it_support','admin','manager','employee','customer')),
  role_id INT NULL,
  customer_id BIGINT NULL,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(40),
  employee_code VARCHAR(60),
  password_hash VARCHAR(255) NOT NULL,
  must_change TINYINT(1) NOT NULL DEFAULT 1,
  active TINYINT(1) NOT NULL DEFAULT 1,
  last_login DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY users_email_uq (email),
  KEY users_org_idx (org_id),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE menus (
  org_id INT PRIMARY KEY,
  items JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- org_id NULL = global template from the super admin.
CREATE TABLE templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NULL,
  kind VARCHAR(30) NOT NULL CHECK (kind IN ('quotation','invoice','purchase_order','test_report','checklist','sop','product','quality','email','other')),
  name VARCHAR(255) NOT NULL,
  description TEXT,
  data JSON NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY templates_org_idx (org_id),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE activities (
  id INT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  screen VARCHAR(60),
  role_id INT NULL,
  assignee_id INT NULL,
  frequency VARCHAR(20) NOT NULL DEFAULT 'once' CHECK (frequency IN ('once','daily','weekly','monthly','quarterly','yearly')),
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done')),
  completed_at DATETIME NULL,
  completed_by INT NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY activities_org_idx (org_id),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (completed_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Business records for every module collection (see shared/modules.js).
CREATE TABLE records (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NOT NULL,
  collection VARCHAR(60) NOT NULL,
  data JSON NOT NULL,
  customer_ref VARCHAR(40) AS (JSON_VALUE(data, '$.customer_id')) VIRTUAL,
  approved_by INT NULL,
  approved_at DATETIME NULL,
  created_by INT NULL,
  updated_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY records_org_coll_idx (org_id, collection),
  KEY records_customer_idx (org_id, customer_ref),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE counters (
  org_id INT NOT NULL,
  name VARCHAR(20) NOT NULL,
  value INT NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, name),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NOT NULL,
  number VARCHAR(60) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(30) NOT NULL DEFAULT 'issue' CHECK (category IN ('issue','access','feature_request','data_correction','training','other')),
  severity VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high','critical')),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_on_customer','resolved','closed')),
  raised_by INT NULL,
  assigned_to INT NULL,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY tickets_org_idx (org_id),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (raised_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ticket_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id INT NOT NULL,
  org_id INT NOT NULL,
  user_id INT NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  org_id INT NULL,
  user_id INT NULL,
  action VARCHAR(30) NOT NULL,
  entity VARCHAR(60) NOT NULL,
  entity_id BIGINT NULL,
  data JSON NULL,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY audit_log_org_idx (org_id, at),
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
