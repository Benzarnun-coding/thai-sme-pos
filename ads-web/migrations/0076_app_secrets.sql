-- Keys pasted on the Settings page (Benz 2026-11-30: Max pastes the OpenAI key there instead of the terminal).
-- Kept out of `settings`, which loadSettings returns whole to the page. Never sent back to the browser; a Worker
-- secret of the same name wins over a row here.
CREATE TABLE app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  set_by TEXT NOT NULL,
  set_at TEXT NOT NULL
);
