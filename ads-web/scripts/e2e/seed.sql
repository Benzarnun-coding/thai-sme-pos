-- Made-up data for the browser check (scripts/e2e/run.mjs): a few catalog rows and two posts. Local D1 only.
INSERT OR REPLACE INTO catalog (tab, sku, pos, spu, code, name, size, price) VALUES
 ('PK','801-BL-30',1,'801-BL','801','ยีนส์กระบอกเล็กผ้ายืด สีบลู','30',189),
 ('PK','801-BL-32',2,'801-BL','801','ยีนส์กระบอกเล็กผ้ายืด สีบลู','32',189),
 ('PK','5011-BK-30',3,'5011-BK','5011','ยีนส์ขาตรง REV สีดำ','30',369);
INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', 'e2e');
INSERT OR REPLACE INTO meta_posts (key, story_id, message, post_read, ads, spend, impressions, purchases, purchase_value, messages, code, active, first_seen, fetched_at, tags) VALUES
 ('p1','p1','ยีนส์กระบอก 801 1 ตัว 189 3 ตัว 549',1,'[{"ad_id":"a1","ad_name":"a1","campaign_id":"c1","campaign_name":"โพสผี : 801 1 ตัว 189"}]',2500,50000,40,9000,120,'801',1,'2026-10-22','2026-10-22','{"subject":"worn","text":"price_big"}'),
 ('p2','p2','REV 5011 ขาตรง 369',1,'[{"ad_id":"a2","ad_name":"a2","campaign_id":"c2","campaign_name":"REV 5011"}]',1800,30000,10,3600,60,'',1,'2026-10-22','2026-10-22',NULL);
-- Two pages in one Page365 shop (worker/pageSplit.ts): a main-page bill and one without a chat customer.
INSERT OR REPLACE INTO p365_uploads (date, orders, uploaded_by, uploaded_at) VALUES ('2026-12-21', 2, 'auto:page365', '2026-12-22T01:00:00Z');
INSERT OR REPLACE INTO p365_orders (order_no, date, created_at, total, shipping, cost, payment, units, items, name_hash, match, uploaded_at) VALUES
 ('90001','2026-12-21','2026-12-21T03:00:00Z',549,0,200,'cod',3,'[{"code":"801","sku":"801-PK-BK-30","name":"801","qty":3,"price":549}]','h1','none','2026-12-22T01:00:00Z'),
 ('90002','2026-12-21','2026-12-21T04:00:00Z',599,0,200,'transfer',3,'[{"code":"801","sku":"801-PK-BK-30","name":"801","qty":3,"price":599}]',NULL,'none','2026-12-22T01:00:00Z');
-- The page-split switch is the owner's.
INSERT OR REPLACE INTO users (email, role, note, added_by, added_at, updated_at) VALUES ('dev@localhost', 'owner', '', 'e2e', '2026-12-22', '2026-12-22');
