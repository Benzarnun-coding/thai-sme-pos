-- Which Facebook page a Page365 bill came from (worker/pageSplit.ts). Both pages open bills in the same Page365 shop.
-- Kept apart from p365_orders because a re-fetch or a new file replaces those rows whole: `manual_page` (chosen on the
-- website) must survive that. The date is part of the key because Page365 reuses the number of a deleted draft.
CREATE TABLE p365_order_pages (
  order_no TEXT NOT NULL,
  date TEXT NOT NULL,            -- Bangkok day of the bill
  auto_page TEXT,                -- main (the bill has a chat customer of the main page) | unknown
  opener TEXT,                   -- who opened the bill in Page365 (staff), a hint when choosing
  manual_page TEXT,              -- main | second | unknown, chosen by a person; wins over auto_page
  manual_by TEXT,
  manual_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (order_no, date)
);
-- Confirmed by Benz on 2026-12-23 as page two's.
INSERT INTO p365_order_pages (order_no, date, auto_page, manual_page, manual_by, manual_at, updated_at) VALUES
  ('40906', '2026-12-22', 'unknown', 'second', 'Benz', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z'),
  ('40961', '2026-12-22', 'unknown', 'second', 'Benz', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z'),
  ('40962', '2026-12-22', 'unknown', 'second', 'Benz', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z');
