-- AI writes the order summary itself, in the shadow (Benz 2026-12-01: a 15-day trial before it replaces the admin's note).
-- One row per admin note: what the AI wrote from the same chat, and whether items / total / payment match the admin's.
CREATE TABLE IF NOT EXISTS note_shadow (
  mid TEXT PRIMARY KEY,          -- the admin's order note (order_notes.mid)
  note_at TEXT NOT NULL,
  done_at TEXT NOT NULL,
  admin_text TEXT NOT NULL,
  ai_text TEXT NOT NULL,         -- '' when the AI said there is no order yet
  confident INTEGER NOT NULL DEFAULT 0,
  why TEXT NOT NULL DEFAULT '',
  items_ok INTEGER NOT NULL DEFAULT 0,
  total_ok INTEGER NOT NULL DEFAULT 0,
  pay_ok INTEGER NOT NULL DEFAULT 0,
  all_ok INTEGER NOT NULL DEFAULT 0,
  usd REAL,
  kind TEXT NOT NULL DEFAULT 'live' -- 'live' (written when the note came) or 'backfill'
);
CREATE INDEX IF NOT EXISTS note_shadow_at ON note_shadow (note_at);
