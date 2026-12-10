-- PK stock held at the bill (worker/stockPush.ts): `done` = the order sheet's Facebook round took the bill over (its
-- hold was released and the round cut it along its own routes); the bill is no longer watched.
ALTER TABLE stock_push ADD COLUMN done INTEGER NOT NULL DEFAULT 0;
