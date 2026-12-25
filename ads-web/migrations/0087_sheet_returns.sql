-- Scanned BigSeller returns from the Google Sheet "ติดตามของตีกลับ BigSeller" wait here until staff confirm.
-- Confirming adds 'in' stock moves; skipping does not. Sheet columns H–I are written only after confirm.
CREATE TABLE IF NOT EXISTS stock_sheet_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL UNIQUE,
  tracks TEXT NOT NULL DEFAULT '[]',
  track_hashes TEXT NOT NULL DEFAULT '[]',
  condition TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  scanner TEXT NOT NULL DEFAULT '',
  scanned_at TEXT NOT NULL DEFAULT '',
  order_type TEXT NOT NULL DEFAULT '',
  shop TEXT NOT NULL DEFAULT '',
  items_raw TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  problems TEXT NOT NULL DEFAULT '[]',
  flags TEXT NOT NULL DEFAULT '[]',
  sheet_rows TEXT NOT NULL DEFAULT '[]',
  sheet_status TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected | already
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS stock_sheet_returns_status ON stock_sheet_returns (status);
