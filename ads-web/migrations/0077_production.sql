-- สั่งผลิต (idea #43, Moss): one row per production order, moved through 5 steps by hand.
-- stage: spec → quote → sample → order (confirmed + deposit) → qc → done. needs_sample = 0 skips the sample step.
-- Nothing here feeds stock, costs or the ads rules; it is a tracking list.
CREATE TABLE IF NOT EXISTS production_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  spec TEXT NOT NULL DEFAULT '',
  moq INTEGER,
  qty INTEGER,
  factory TEXT NOT NULL DEFAULT '',
  unit_price REAL,
  extra_cost REAL,
  lead_days INTEGER,
  needs_sample INTEGER NOT NULL DEFAULT 1,
  stage TEXT NOT NULL DEFAULT 'spec',
  deposit REAL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
