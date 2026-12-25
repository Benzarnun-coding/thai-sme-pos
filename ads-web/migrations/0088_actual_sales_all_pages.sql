-- actual_sales ("ยอดจริง" on the daily sales tab) = every bill of the shop again, like the other money pages.
-- While pages were split it was written with main-page bills only (since 15 Dec 2026).
UPDATE actual_sales SET
  orders = (SELECT COUNT(*) FROM p365_orders o WHERE o.date = actual_sales.date),
  pieces = (SELECT COALESCE(SUM(o.units), 0) FROM p365_orders o WHERE o.date = actual_sales.date),
  revenue = (SELECT COALESCE(SUM(o.total), 0) FROM p365_orders o WHERE o.date = actual_sales.date)
WHERE date >= '2026-12-15' AND date IN (SELECT date FROM p365_uploads) AND date IN (SELECT date FROM p365_orders);
