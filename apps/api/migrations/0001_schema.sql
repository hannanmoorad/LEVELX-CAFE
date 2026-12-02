-- LEVELX CAFE - initial relational schema (Cloudflare D1 / SQLite)
-- All money columns are INTEGER paisa. All timestamps are INTEGER epoch-ms UTC.
-- business_date is YYYY-MM-DD in Asia/Karachi for exact daily grouping.

CREATE TABLE IF NOT EXISTS roles (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_key TEXT NOT NULL REFERENCES roles(key),
  permission TEXT NOT NULL,
  PRIMARY KEY (role_key, permission)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  role_key TEXT NOT NULL REFERENCES roles(key),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_label TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  notes TEXT,
  is_walkin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_visit_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT UNIQUE,
  category_id TEXT REFERENCES categories(id),
  image_key TEXT,
  purchase_price_paisa INTEGER NOT NULL DEFAULT 0,
  selling_price_paisa INTEGER NOT NULL DEFAULT 0,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  low_stock_at INTEGER NOT NULL DEFAULT 5,
  unit TEXT NOT NULL DEFAULT 'pcs',
  allow_discount INTEGER NOT NULL DEFAULT 1,
  max_discount_pct INTEGER,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  is_custom INTEGER NOT NULL DEFAULT 0,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (selling_price_paisa >= 0),
  CHECK (purchase_price_paisa >= 0)
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id, active);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  delta_qty INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_id TEXT,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY,
  bill_number TEXT NOT NULL UNIQUE,
  customer_id TEXT REFERENCES customers(id),
  guest_name TEXT,
  guest_phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','void')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','partial','paid')),
  subtotal_paisa INTEGER NOT NULL DEFAULT 0,
  item_discount_paisa INTEGER NOT NULL DEFAULT 0,
  bill_discount_paisa INTEGER NOT NULL DEFAULT 0,
  tax_paisa INTEGER NOT NULL DEFAULT 0,
  total_paisa INTEGER NOT NULL DEFAULT 0,
  paid_paisa INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  business_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  voided_at INTEGER,
  voided_by TEXT REFERENCES users(id),
  void_reason TEXT,
  CHECK (total_paisa >= 0),
  CHECK (paid_paisa >= 0)
);
CREATE INDEX IF NOT EXISTS idx_bills_status_date ON bills(status, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_bills_customer ON bills(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bills_number ON bills(bill_number);

CREATE TABLE IF NOT EXISTS bill_items (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES bills(id),
  product_id TEXT REFERENCES products(id),
  name TEXT NOT NULL,
  sku TEXT,
  unit_price_paisa INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'none',
  discount_value REAL NOT NULL DEFAULT 0,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  line_total_paisa INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT 'pcs',
  is_custom INTEGER NOT NULL DEFAULT 0,
  source_type TEXT,
  source_id TEXT,
  created_at INTEGER NOT NULL,
  CHECK (qty > 0),
  CHECK (line_total_paisa >= 0)
);
CREATE INDEX IF NOT EXISTS idx_bill_items_bill ON bill_items(bill_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_items_source ON bill_items(source_type, source_id) WHERE source_type IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_methods (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES bills(id),
  amount_paisa INTEGER NOT NULL,
  method TEXT NOT NULL REFERENCES payment_methods(key),
  reference TEXT,
  received_by TEXT NOT NULL REFERENCES users(id),
  received_at INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','voided')),
  note TEXT,
  CHECK (amount_paisa > 0)
);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON payments(bill_id, received_at);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(business_date DESC);
CREATE INDEX IF NOT EXISTS idx_payments_method ON payments(method, business_date);

CREATE TABLE IF NOT EXISTS payment_voids (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id),
  reason TEXT NOT NULL,
  voided_by TEXT NOT NULL REFERENCES users(id),
  voided_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gaming_stations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT,
  hourly_rate_paisa INTEGER NOT NULL,
  billing_interval_min INTEGER NOT NULL DEFAULT 60,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','occupied','reserved','maintenance')),
  active INTEGER NOT NULL DEFAULT 1,
  assigned_customer_id TEXT REFERENCES customers(id),
  session_started_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gaming_sessions (
  id TEXT PRIMARY KEY,
  station_id TEXT NOT NULL REFERENCES gaming_stations(id),
  customer_id TEXT REFERENCES customers(id),
  bill_id TEXT REFERENCES bills(id),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  billed_minutes INTEGER,
  rate_snapshot_paisa INTEGER NOT NULL,
  amount_paisa INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','billed','void')),
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  CHECK (rate_snapshot_paisa >= 0)
);
CREATE INDEX IF NOT EXISTS idx_sessions_station ON gaming_sessions(station_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_customer ON gaming_sessions(customer_id, started_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Used to roll back a D1 batch when an application invariant fails.
-- Append: INSERT INTO tx_assert(x) SELECT 1 WHERE (<failing condition>);
CREATE TABLE IF NOT EXISTS tx_assert (
  x INTEGER NOT NULL CHECK (x = 0)
);
