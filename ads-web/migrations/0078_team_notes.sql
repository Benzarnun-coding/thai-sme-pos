-- What the team tells the bot in Discord (Benz 2026-11-30, worker/teamInbox.ts): one row per message that replied to
-- the bot or mentioned it, with the instruction Claude read from it. Active instructions go into the next picture and
-- caption prompts as "คำสั่งจากทีม".
CREATE TABLE team_notes (
  id TEXT PRIMARY KEY,          -- Discord message id
  channel TEXT NOT NULL,
  author TEXT NOT NULL,         -- display name, not the Discord id
  text TEXT NOT NULL,
  kind TEXT NOT NULL,           -- image | caption | ads | other
  instruction TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  needs_person INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX team_notes_kind ON team_notes(kind, active, at);
