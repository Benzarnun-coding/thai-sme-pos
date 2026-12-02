-- Which supplier some sizes of a model are ordered from (Max 2026-12-02). Wins over catalog_suppliers for the
-- sizes it lists. key = `${tab}|${spu}|${sizes}` or `${tab}|${spu}|*` when rest = 1 ("ไซส์อื่น").
-- sizes is a comma list: "28" exact, "38+" every numeric size from 38 up. Empty shop is not stored (the row is deleted).
CREATE TABLE catalog_supplier_sizes (
  key TEXT PRIMARY KEY,
  tab TEXT NOT NULL,
  spu TEXT NOT NULL,
  sizes TEXT NOT NULL DEFAULT '',
  rest INTEGER NOT NULL DEFAULT 0,
  shop TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_catalog_supplier_sizes_product ON catalog_supplier_sizes (tab, spu);
