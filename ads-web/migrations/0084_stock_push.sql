-- PK stock sheet cut when a Page365 bill opens (worker/stockPush.ts, Max's proposal, Benz 2026-12-10).
-- stock_push: per mode (dry/live) and bill, what was last sent to the sheet's script (sent_items JSON; NULL/[] = nothing).
CREATE TABLE IF NOT EXISTS stock_push (
  mode TEXT NOT NULL,
  bill_no INTEGER NOT NULL,
  bill_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  stage TEXT NOT NULL,
  sent_items TEXT,
  checked_at TEXT,
  retry INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (mode, bill_no)
);
-- Every event sent (or, in dry run, that would have been sent); kept 14 days.
CREATE TABLE IF NOT EXISTS stock_push_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  mode TEXT NOT NULL,
  bill_no INTEGER NOT NULL,
  action TEXT NOT NULL,
  payload TEXT NOT NULL,
  ok INTEGER NOT NULL,
  response TEXT
);
CREATE INDEX IF NOT EXISTS stock_push_log_at ON stock_push_log (at);
