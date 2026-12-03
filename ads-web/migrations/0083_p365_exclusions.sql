-- Bills an admin has marked not to count (a duplicate shipped bill, for example).
-- Upload and the Page365 fetch drop these order numbers. Adding one deletes it from
-- p365_orders when it is already stored. No customer name, phone or address.
CREATE TABLE p365_exclusions (
  order_no TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
