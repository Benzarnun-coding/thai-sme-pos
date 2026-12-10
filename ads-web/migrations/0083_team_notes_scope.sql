-- Team notes per product and Max's "ไม่ผ่าน" (Benz 2026-12-10, worker/teamInbox.ts): a reply to a "(Grok)" post
-- carries that post's product code and set; `scope` 'product' = only that product family's next pictures/captions,
-- 'all' = every product. `verdict` 'reject' = the team said the post doesn't pass; `stopped` = what was done about
-- the running ad ('paused', 'dry' while the autopilot switch `teamstop` is off, or '' when there was nothing to stop).
ALTER TABLE team_notes ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE team_notes ADD COLUMN set_id INTEGER;
ALTER TABLE team_notes ADD COLUMN scope TEXT NOT NULL DEFAULT 'all';
ALTER TABLE team_notes ADD COLUMN verdict TEXT NOT NULL DEFAULT '';
ALTER TABLE team_notes ADD COLUMN stopped TEXT NOT NULL DEFAULT '';
