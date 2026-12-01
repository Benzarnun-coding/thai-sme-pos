-- Bill cases closed as "จัดการแล้ว" (Max work order 2026-12-01, PR #54): who closed which bill's case and what they did.
CREATE TABLE IF NOT EXISTS case_done (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  bill_no INTEGER NOT NULL,
  by TEXT NOT NULL,      -- 'อูนิ' or the person's name/email
  action TEXT NOT NULL   -- what was done, one line
);
CREATE INDEX IF NOT EXISTS case_done_bill ON case_done (bill_no);
