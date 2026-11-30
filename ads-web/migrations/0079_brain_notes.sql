-- สมองกลาง (worker/brain.ts, Benz 2026-11-30): one row per weekly analysis — the numbers it read, Claude's plan, and
-- what it changed (with the values before). Shown on /brain (behind login), never in git (the repo is public).
CREATE TABLE brain_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  trigger TEXT NOT NULL,       -- schedule | manual:<user>
  facts TEXT NOT NULL,         -- JSON BrainFacts
  plan TEXT NOT NULL,          -- JSON BrainPlan
  applied TEXT NOT NULL,       -- JSON string[] (Thai lines), [] when nothing changed or the switch is off
  text TEXT NOT NULL           -- the Discord text
);
