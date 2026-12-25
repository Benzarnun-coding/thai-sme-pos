# Back office (catalog, order sheets, sales, profit)

Standalone pages behind the main Cloudflare Access app (they call `/api`). Every page has the same link bar
(`web/src/SiteNav.tsx`), grouped by job since 2026-12-08: แอด (แอด, คลังคำตอบบอท) · สั่งของ (สั่งของ, งานค้าง, สต็อก, สั่งผลิต, GoSell) · สินค้า (แคตตาล็อก, ตัวแทน) · ตัวเลข (ยอดขาย, กำไร, กำไรต่อ SKU) · คอนเทนต์ (วัตถุดิบ, ห้องฝึก, ห้องจับคู่) · ทีม (สมองกลาง, ไอเดียเว็บ). Top row = groups, second row = the pages of the group you are in. A new page goes in the group whose job it serves.

Pages and the one job each does:

| Page | Job | Main files |
|---|---|---|
| `/catalog` แคตตาล็อก | find a product, its pictures, cost, selling price, supplier | `web/src/CatalogPage.tsx`, `web/src/catalog.ts`, `worker/catalog.ts` |
| `/catalog/orders` สั่งของ | Bigseller file → order sheets per supplier / warehouse; what we owe suppliers | `web/src/OrdersPage.tsx`, `web/src/purchase.ts`, `worker/purchase.ts` |
| `/catalog/sales` ยอดขาย | pieces sold per day and channel | `web/src/UnitsPage.tsx`, `web/src/sales.ts`, `worker/sales.ts` |
| `/catalog/profit` กำไร | money per channel and product; upload TikTok/Shopee money files | `web/src/ProfitPage.tsx`, `web/src/profit.ts`, `web/src/money.ts`, `worker/mpOrders.ts` |
| `/catalog/profit/sku` กำไรต่อ SKU | which products made the profit and which lost money, after ads | `web/src/SkuProfitPage.tsx`, `web/src/profit.ts` |
| `/catalog/stock` สต็อก | our own stock: พี่เปีย's BB branch and GoSell's warehouse | `web/src/StockPage.tsx`, `worker/stock.ts` |
| `/catalog/todo` งานค้าง | missing data, most sold first, fixed inline | `web/src/TodoPage.tsx` |
| `/catalog/production` สั่งผลิต | tracking list of production orders (spec → quote → sample → order + deposit → QC → done); typed by hand, feeds nothing (idea #43) | `web/src/ProductionPage.tsx`, `worker/production.ts`, table `production_orders` |

Shared rule for every page: a cost or price typed on the website wins over the sheet; nothing here changes the ads
rules, the monthly goal or the sheet.

ทุน follows Page365 (Benz 27 Oct): after every Page365 upload, `worker/p365Costs.ts` solves Page365's cost per product ×
size band (≥ 38) from the last 14 days of whole-order costs (one-product orders directly, mixed ones by taking off the
known products; the orders must agree ±1 baht) and sets the website cost (`catalog_prices`, per size) wherever ours
differs or is empty — so order sheets, supplier amounts, profit and งานค้าง use it. Audited as `catalog.price.p365`
(SKU, before, after); preview `GET /api/p365/costs`, run now `POST`. Products Page365 sold that aren't in the catalog
are only reported (add them on งานค้าง). Baseline 13–26 Oct: 1,486 of 1,502 orders explained by our costs; differed:
1712/1713 BLD 155 → 200, R429/3 235 → 225, 205/1 38+ 218.88 → 215.88; empty: 801/1–3 and 501/1–3 BB 38+.

## Catalog `/catalog`

- Source: the `SKU+Price` sheet (id in setting `catalog_sheet_id`, falls back to `sheet_id`; kept separate because
  production `sheet_id` is empty (2026-10-13) and filling it would start the 07:30 cost sync feeding the live rules;
  owners/admins paste the link on the page). One tab per warehouse.
- Columns A–J by position (B SKU · C code · D description · H cost · I price · J image); ร้านค้า / รหัสแทน /
  ราคาร้านค้า / รหัสเก่า by header (they move per tab; only BB-style tabs have real suppliers).
- Sync is a button, done by the browser: tab gids from the sheet's `/htmlview`, each tab's raw
  `/export?format=csv&gid=` passed through the Worker (gviz blanks mixed-type cells and drops rows), parsed and diffed
  in the browser (`web/src/catalog.ts`, shared with the Worker); only changed rows are sent (position-only moves
  skipped). Rows load in pages cached by the browser per `catalog_version`.
- Tables: `catalog` (sheet copy, PK tab+sku), `catalog_tabs` (counts + gid), `catalog_web` (SKUs added on the page,
  never touched by syncs; the "เพิ่มจากเว็บ" tab copies them as TSV to paste into the sheet).
- Filters: chips per warehouse (names from คู่มือ); for tabs with a ร้านค้า column (BB, BBW, BLD) a supplier
  sub-filter (statuses like เลิกผลิต and "(ไม่ระบุร้าน)" last); "ไม่มีรูป".
- Pictures: column J (Shopee `_tn` thumbnails), or added on the page (`catalog_images`, per product = tab|SKU minus
  size: upload / photo / paste / drop, resized in the browser to ~400 px + ~1200 px JPEG, stored as D1 BLOBs, bytes
  checked server-side; or an https link), which wins over column J. Other sites' photos via
  `/api/catalog/image-proxy` (allowlisted hosts only).
- Product view: supplier (`catalog_suppliers`, per product, wins over the sheet; used for PK models bought from a BB
  supplier), and "แก้ทุน / ราคาขาย" (Benz 2026-10-15): every size, blank = sheet, "ทุกไซส์" fills all; saved per size
  (key tab|SKU) or once per product (tab|SPU) when every size is the same (`planPrices`), read by `overrideOf`
  (size > product > sheet). Cost → `catalog_prices` (the same cost the order page types; a cost typed there clears the
  product's per-size ones); selling price → `catalog_sell_prices` (migration 0032, `PUT /api/catalog/sell-price`),
  shown in the catalog only. "เว็บ" marks a typed value (sheet value on hover).
- SKU matching (2026-10-15): a SKU the catalog doesn't know (Lazada's own id, a typo, an old code) is matched once to
  one of ours ("จับคู่ SKU ของเรา" on ตรวจสอบ rows and on งานค้าง; `catalog_aliases`, `PUT /api/catalog/alias`, must
  point at a real catalog/web SKU). `makeLookup` reads it as ours on every page, but a SKU really in the catalog
  always wins. Suggestions: `suggestSkus`.
- Baseline 2026-10-13: 17,423 SKUs.

## Order sheets `/catalog/orders`

- Input: Bigseller's daily "Order-SKU-inprocess" export, .xlsx or .csv (CSV via `parseExport` in `gosell.ts`: UTF-16
  tabs, UTF-8 commas, or Thai Excel's Windows-874), read in the browser. Columns ร้านค้า BigSeller, SKU, ชื่อสินค้า,
  ชื่อตัวเลือก, จำนวน, หมายเลขคำสั่งซื้อ … or Bigseller's English names. It has no prices.
- Other sources on the same round (Benz 2026-10-16): **Facebook orders** — Page365's per-item export (UTF-16 tabs; `No.`,
  `SKU`, `Item Qty`…; `isFacebookExport`, `readFacebookItems`), picked with the same file button or "+ เพิ่มไฟล์ Facebook",
  before or after the Bigseller file (on its own it is the day's "รอบ Facebook" = round 0, `FB_ROUND`/`roundLabel`; Bigseller rounds are 1–9); read in the browser, only order no. + SKU + qty + item name kept; cancelled
  orders left out. Facebook items of products in GoSell's stock go to the "GoSell" sheet while GoSell's balance lasts
  (GoSell ships them; cut by the GoSell page's button, not here); the rest go where any row goes. **Typed lines** —
  "+ เพิ่มรายการเอง": SKU (search by code/colour/size) + qty, or text the catalog doesn't know (→ ตรวจสอบ). Both are
  saved with the round (`purchase_uploads.extra`, migration 0049) and come back when the same Bigseller file is
  uploaded again; neither goes into `purchase_items` (Facebook units are counted from the Page365 upload; typed lines
  are not sales). A SKU split over groups (พี่เปีย / GoSell / PK) is not turned into a "move" when a round reopens.
- "รหัสของเรา" (Benz 2026-10-19): "แก้" on a row (not PK's own) also offers our codes (the PK tab); picking one
  saves a forced match (`catalog_aliases.force`, migration 0050) from the row's SKU to that code's same size, e.g.
  39-BB-MD-34 → 5011-PK-MD-34. From then on every page reads it as ours, so the two rows add up; the merged row says
  "รวม 39-BB-MD-34 · แยก" to undo. Ordinary matches (unknown SKUs) never override a catalog SKU; forced ones do.
- "+ เพิ่มสินค้าร้านนี้" (idea #15, มอส): on each supplier / warehouse card, searches only that shop's products (`groupOf` = this card) and adds a typed line to the open round — same storage as "+ เพิ่มรายการเอง"; not on history views.
- Where a row goes (`groupOf`): a hand move on this round > พี่เปีย/GoSell stock while the balance lasts >
  a size rule (`catalog_supplier_sizes`, migration 0082) > a supplier saved on the page ("จำไว้ทุกวัน") >
  an owner route (`web/src/ownerRoutes.ts`, `OWNER_ROUTES` — edit that list) > sheet ร้านค้า (statuses like เลิกผลิต ignored) >
  "BB · ยังไม่ระบุร้าน" (only if the BB owner route is removed; `SUPPLIER_TABS`) > the warehouse itself (PK, CM, CN, BBW …;
  BBW products with นอร์ท still go to นอร์ท). Owner routes, first match: jewelry (tab JW, or SKU warehouse JW/CJ,
  including the other spelling so `CWRI39-CJ-GD-10` finds `CWRI39-JW-GD-10`) → แพคของPK; model 101 / 101/x / SKU stem
  1011-… (not a size 1011) → CM; 501/1–3 (stems 5011, 5012, 5013, any warehouse) sizes 38–44 → J.BIG; any L68 → J.BIG;
  200, 200-3, 200-4, 200-5 sizes 28–36 → PK; BB with no shop → J.BIG. The line's note is the rule (`กฎ: …`), shown on
  screen; the printed หมายเหตุ cell gets that short text. A marketplace SKU can match from its product name.
  Unknown SKUs that match nothing → "ตรวจสอบ" (match, or add via `/catalog?q=SKU&add=1`); their size comes from the
  SKU's last part, or Bigseller's option text after the last comma (`optionParts`). No migration: the list is code.
- Size rules (Max 2026-12-02, "ร้านตามไซส์" on this page): one model can send a listed size set to one shop and,
  optionally, every other size to a second shop ("ไซส์อื่น"). A listed size wins over the model rule (จำไว้ทุกวัน);
  sizes not listed use "ไซส์อื่น" when that is set, otherwise the model rule, otherwise the sheet. A size rule that
  names a warehouse tab (PK) is that warehouse's sheet; the model rule stays a supplier, as before. Tokens: `28`
  exact, `38+` every numeric size from 38 up (an exact size still wins). Several colours of one code can be saved
  together. `PUT /api/catalog/supplier-sizes` replaces the size rules of the models it names (`rules: []` clears
  them) and does not touch `catalog_suppliers`. A size rule or "จำไว้ทุกวัน" still beats an owner route (delete that
  saved rule if the standing list should win). 501/1–3 sizes 38–44 → J.BIG and 200 sizes 28–36 → PK are owner routes
  now, so they apply with no size rule saved. A rule on the PK product does not move the BB rows of a different code.
- PK stock short (same card, same day): a line already routed to the PK sheet, for a SKU the PK warehouse tracks,
  after PK's starting balance and only on a round dated after that day. What is on hand stays on the PK sheet; the
  rest of that order line goes to ส.ประสาน (`PK_SHORT_SHOP`, note "สต็อก PK ไม่พอ" on screen, blank on the sheet
  sent to the shop). One order of 5 with 2 in stock → 2 on PK, 3 at ส.ประสาน. The warning is the same card as
  "สต็อกพี่เปียไม่พอ". An order a previous round already cut from PK stays entirely on PK (not ordered from
  ส.ประสาน again). Reopening this same round adds back what this round already cut, so the split does not grow.
  A hand move still overrides it for that round. No split until PK has a starting balance, and none for a SKU PK
  does not track.
- Print all (`พิมพ์ทุกร้าน`): one print job, each store on its own page (same sheet as the per-card พิมพ์ button),
  header date / store / round. `PDF แยกร้าน (ZIP)` downloads one PDF per store named `<store> <d-m> <round>`
  (ส.ประสาน 2-12 รอบ3). Both call `save()` once for the round (`printAllJob.roundId` is `date#round`); a second click
  of the same lines does not save again, and saving the same date+round replaces the row and re-cuts stock for that
  id rather than adding a second cut. ตรวจสอบ is not printed.
- Moves: any row, any group, also in a reopened round, can go to any supplier/warehouse for that round only
  (`applyMoves`, keyed by group + SKU (`moveKey`) so a SKU split between พี่เปีย and a shop moves one row at a time (QA B1 2026-10-21), rows meeting in one group merge; "ย้อนกลับไป …" undoes; whole group at once, or only the rows ticked in the group's first column — idea #6); "จำไว้ทุกวัน" also sets the product's
  supplier. A reopened round saves itself after each change.
- Label: a name typed on the page (`catalog_labels`, per product, every size, or with "เฉพาะไซส์ …" ticked for one size under key tab|SKU, which wins; saving for every size clears the per-size ones; rows not in the catalog: that round
  only), else our code + colour name, plus the supplier's code from column M in brackets only when it looks like a code
  (`supplierCodeOf`). BB's column M is mostly notes ("มีทุกร้าน", "ร้าน ส.") shown on screen as "หมายเหตุชีต", never
  printed. Labels are recomputed when a saved round is reopened.
- Order numbers + sales store (`storeLabel`: platform from the shipping name + Bigseller store → "TikTok · STM-SHOP")
  on screen, Excel, print and pictures. Bigseller has TikTok/Shopee only; Facebook orders come from Page365.
  Search order numbers in the round and in saved rounds; copy all order numbers of a group.
- Output: Excel (`web/src/xlsxWrite.ts`), print/PDF (A4, one table per sheet, header repeated), and "รูปภาพ" PNG pages
  1080 px wide (`web/src/pictureSheet.ts`): per order by default (Bigseller picking-list layout, text as in Bigseller,
  no translation; order/tracking numbers only drawn, never saved) or per product (the only choice for history).
  Highlighted for CN, which packs each order itself.
- History: downloading / printing / ticking saves the round per date+round (`purchase_uploads`, `purchase_lines`:
  SKU, qty, group, order numbers, `missing`, price; tracking numbers never saved; the สั่งของ page shows them next to each order number from the file you just loaded, not on reopened rounds) and `purchase_items` (order + SKU +
  qty + store, for units sold). Tracking next to the order number (idea #27) shows only while the Bigseller file is open in the browser; a round reopened from history has none (open question: keep the full number?). Uploading the same file again (by file name) reopens that round and fills in what's new.
- Out of stock: tick "ของไม่มี" (all or N pieces; `PUT /api/purchase/missing`, kept across re-saves) → the round's
  "เก็บตกแทน" sheet (`missingGroup`, `MISSING_GROUP`), picked up elsewhere instead. Ticks are per sheet + SKU (`lineKey`; until 2026-12-08 by SKU alone, so one SKU on two sheets — PK and J.BIG, 8 Dec round 3 — showed as out of stock on both: the other shop's amount dropped and the เก็บตกแทน file listed it twice). Moving a ticked row takes its tick along; a re-save keeps ticks by sheet + SKU and moves one only when its row went to another sheet (`carryMissing`). It was called "พี่เปีย" until
  2026-10-15; that name is now the stock branch below (payments recorded under the old name were renamed).
- Order page: the "พี่เปีย" and "GoSell" group tables have a "คงเหลือ" column = current stock balance (same numbers as `/catalog/stock`, read-only; idea #13).
- พี่เปีย stock: rows of stock products (`stock_items`) go to the "พี่เปีย" group (`STOCK_GROUP`, kind warehouse, no
  supplier to pay) while the balance lasts, first come first served (`stockPlacer`); orders already cut stay there; the
  rest stay on their usual sheet with a notice. Rows can also be moved there by hand. Saving / ticking / deleting a
  round re-cuts its stock (`syncRoundStock`).
- What we pay (internal, never on supplier sheets): ทุน = sheet column H only (Benz 2026-10-15; ราคาร้านค้า N not used),
  or a cost typed on the page; amount = (qty − out of stock) × price. "ยอดจ่ายร้าน" card per supplier + internal
  Excel "สรุปจ่ายร้าน (ภายใน)" (`paymentWorkbook`). Payments: amount, "จ่ายแล้ว" tick (no amount = the amount owed),
  note (`purchase_payments`, `PUT /api/purchase/payments`). "ยอดค้างจ่ายร้าน" = last 60 days of rounds not ticked
  paid (`GET /api/purchase/ledger`).
- "ร้านที่ต้องโอน มีทุน xx% ของชิ้น · เป้า 95%" on the ยอดจ่ายร้าน card (Max 2026-12-08, so the books don't leak; admins must see how much to transfer to each shop): received pieces with a cost ÷ all received pieces, suppliers + เก็บตกแทน only (our own warehouses left out — round 3 of 8 Dec: 84% with them, far lower without), rounded down (`pricedShare`); green at ≥ 95%, orange below. Pieces without a cost are not in the amount owed — fill them on งานค้าง.
- "โอนร้าน" row on the same card, shown without opening it (Benz 2026-12-08: when admins hand out the orders they must see how much to transfer to each shop): one chip per shop we pay that delivered something (`transferList`), orange + "ยอดไม่ครบ" when pieces have no cost (don't transfer by that amount), green once ticked paid; "คัดลอกสรุปโอน" copies it as text for LINE (`transferText`). The history table has the same button on every saved round (from its ledger rows, `transfersFromLedger`), and its "เปิด" is a button, not a small link. No bank account numbers in the system.
- Page layout (v4, Benz 2026-12-08 "Interface มันเยอะเกินไป"): home = one upload button + the last 6 rounds (pieces, amount due, paid state); a round = three tabs ส่งใบ (sheets, closed by default, money/buttons only when opened) · ของไม่มี (เก็บตกแทน file) · โอนเงิน (one row per shop: amount, state, paid tick, "คัดลอกสรุปโอน"; the full PaymentCard behind "รายละเอียด / จดยอดโอนจริง"). A reopened round starts on โอนเงิน, a new file on ส่งใบ. History table, order search, shop rules and Facebook/typed sources sit behind the small links at the bottom.
- Baseline 2026-10-13: today's Bigseller file 304/335 pieces matched.

## Units sold `/catalog/sales`

- `GET /api/sales?from&to` (≤ 62 days). Bigseller from `purchase_items`: each order + SKU counted once, on the day of
  the round where it first appeared (in-process orders come back in later rounds). Page365 (Facebook) from
  `p365_orders` by the order's date.
- Product tab: search, click a row for pieces per size, tick 2–4 products to compare per size (`sizes` in `byProduct`, same rows as the totals).
- Daily chart + table by channel with which source had a file that day; tabs by sales store / product / warehouse.
  "ต้นทุนของเรา" = cost of what was sold, labelled as not sales. Revenue here is Facebook only; money for every
  channel is on the profit page. Rounds saved before 2026-10-15 have no order rows (upload the file again).

## Profit `/catalog/profit`

- Per channel and per product: revenue − fees − cost − ads (`GET /api/profit`). A Facebook bill's cost is Page365's own (split over its
  products by catalog ทุน), so the total equals the overview's to the baht (Benz 2026-12-25); marketplaces use the catalog ทุน.
- Facebook: Page365 orders with `settings.order_fees`; ads = Meta spend only on days that have a Page365 file.
- TikTok / Shopee / Lazada: the platform's own order or income export, uploaded on this page. Read in the browser
  (`web/src/money.ts`): header row found under title rows; columns guessed (order no., amount gross or net of fees,
  fee columns, date, status, SKU / qty / item amount), picked once and saved per header layout (`mp_import_maps`);
  cancelled / unpaid / returned left out by default; only order no., date, status, amounts, fees and SKUs are sent →
  `mp_orders` (migration 0041, upsert by order no.; no date = the day the order first appeared on an order sheet).
- Items come from the file or the order-sheet rounds; an order's money and fees are split over its items by value, so
  products add up to channels. Cost = catalog ทุน (the same raw cost as Page365's, kept equal on upload) + the one set of `order_fees`, as on every page.
- `/catalog/profit/sku` (Benz 2026-12-25): the same data per product (or per SKU) after ads, winners and losers side by side. Ads per
  product are an estimate: a campaign's spend goes to the products in the bills credited to it, by their sales; page two's account spend
  goes over page two's bills; campaigns with no credited bill stay in their own line ("แอดไม่มีออเดอร์"), on no product. Products' net less that line =
  the profit page's total (a test holds this). Bills no ad fits carry no ads, so organic sales look better. A product with no cost counts as 0 and is flagged.
- No real TikTok/Shopee export has been tried yet: check the guessed columns on the first upload.

## Two Facebook pages in one Page365 shop (Benz 2026-12-23; `worker/pageSplit.ts`, migration 0086)

- Main page = ad account PkJeans; page two (Stm Shop) = PKjeans2 (`META_AD_ACCOUNT_ID_2`). Both open bills in the same Page365 shop.
- A bill is **second** when staff wrote page two's sign on it: `P2` or `STM` as its own word in any text of the bill (`signOf`; in practice
  the customer's channel `customer_origin` = "P2STM Shop", or STM in the name;
  not products, addresses or links; Benz 2026-12-25) or a person says so; else **main** when Page365 has a Messenger customer on it
  (`customer_fbid`; only the main page is connected), otherwise **unknown**. An empty `name_hash`, or who opened the bill, proves nothing.
- Stored in `p365_order_pages`, apart from `p365_orders`: a re-fetch or a new file never touches `manual_page`. Key = number + day.
- Switch: `meta_capi` `page_split`, owner only, button at the bottom of `/catalog/sales`; ships off (off = every bill is main,
  as before). Counts from 15 Dec 2026. Turning it either way credits every day since then again.
- On: only main bills are credited to ads and feed the rules, break-evens, cap raise (goal `mer_7d`), brain, post ideas and Meta purchases.
- Money people are shown is always the whole shop, both ad accounts, with the pages named under it (Benz 2026-12-25; `worker/shopTotals.ts`):
  overview cards, goal card, daily sales (rows `page-second` / `page-unknown`), profit page and the Discord numbers. Don't show a main-only total.
  An unknown bill lowers a day's credited share (the rules' 80% check); page two's bills don't.
- Overview `/`: switch เพจหลัก / เพจสอง / รวม (remembered per browser). A page's board = its bills less its own ad account
  (`pageTotals`); รวม adds a table of both and the goal. Page two's campaigns: `GET /api/page-two`, to look at only.
- Signs on bills already in the books, or written after the fetch: "อ่าน P2/STM ใหม่" at the bottom of `/catalog/sales`
  (`POST /api/page-split/signs {page, apply}`, one list page a call; without `apply` a dry run).
- Page two's spend: `secondPageSpend`, one GET at account level, daily rows checked against the total; unreadable =
  red warning and `null`, never 0. That account is never written to (a test holds this).
- `/catalog/profit` and `/catalog/sales`: เพจหลัก / เพจสอง / รวม (marketplaces only under รวม) and the unknown count.
- Days uploaded as a file: `fillPages` reads each bill's page from Page365, a step per morning tick (or `POST /api/page-split/fill`).
- Bills filled in after the 08:00 fetch used to be missing (many of page two's): `docs/orders.md`, "Bills filled in after their day was read".

## Stock `/catalog/stock` (Benz 2026-10-15; replaces the "Stock BB" sheet)

- Idea #45 (Moss, พี่เปีย / GoSell / PK grids): 🗑 at the end of a row takes the code off that place's list (`stock_locs`; moves stay, adding it again restores the balance); "+ เพิ่มรหัสสินค้า" adds a code with its sizes from the catalog's PK tab (`POST/DELETE /api/stock/items`); 30 codes per page; size header + code column pinned while scrolling.

- Products: `stock_items`; which place keeps which: `stock_locs` (migration 0050). พี่เปีย and GoSell = 501/1, 501/2,
  501/3, 701/1, 701/2 × sizes 28–36; PK = every size of our 39 codes in the PK tab (200 … 009/2, Ni8/Ni9, D01/D02).
  Idea #33 (0074): D01, D02, 009/1, 009/2 added at พี่เปีย, 20 per size.
  `stock_links`: 601/1–3 sold at พี่เปีย are cut from 501/1–3 of the same size. Balance = Σ `stock_moves.qty`
  (open / in / out / adjust):
  - PK (`pk`, our PK warehouse, 2026-10-19): cut by the order sheets' "PK" sheet, like พี่เปีย, including the round's
    Facebook orders and typed lines. Starts once its starting balance is set ("ตั้งยอดเริ่ม", owner/admin).
  - พี่เปีย (`pia`, our branch at BB, the sheet's tab BB): cut by the order sheets — what is in a saved round's
    "พี่เปีย" group, each order + SKU once (`stock_orders`, so in-process orders that come back are not cut again),
    less pieces ticked "ของไม่มี". Only rounds dated after the starting balance count.
  - GoSell (`gosell`, the fulfillment warehouse, the sheet's tab Fulfillment): cut by "ตัดสต็อก GoSell…" on the GoSell
    page after a file — it hands the file's order + SKU + qty to this page (localStorage, same browser; the GoSell page's
    own Access app can't call `/api`), which shows what would be cut and cuts on confirm (`POST /api/stock/gosell`),
    each order + SKU once.
- Page: tabs พี่เปีย / GoSell, model × size grid (≤ 5 orange, ≤ 0 red), "รับของเข้า" (received), "ปรับยอด (นับจริง)"
  (counted → only the difference is saved), 45 days of history (typed entries can be deleted). Team members add stock
  themselves; a starting balance is owner/admin only.
- New at พี่เปีย (idea #29, migrations 0070–0071): 101/1 ดำ and ST-01 ดำ (CM SKUs, moved from CM's stock), 200 มิดไนท์ (PK SKU) × the sizes asked, 20 each as `in` at พี่เปีย and `out` at CM (PK only once it has a starting balance); ref `idea-29`.
- New at PK (idea #31, migration 0073): 301/5 ดำ (3015-PK-BL) sizes 28,30,32,34,36, no pieces (counts typed on the page).
- รับของเข้า at พี่เปีย (idea #16, มอส): the same SKUs are also cut from PK's stock (`out`, ref `pia-in:…`, once PK has a starting
  balance; SKUs PK doesn't keep are left alone); deleting the typed receipt deletes that cut too (`cutPkForPia`).
- Shops ปรับยอด (idea #34, Moss): the count form is a grid like PK (model + colour down, sizes across, a box per cell; pieces already counted show as the placeholder); search still adds SKUs. รับของเข้า keeps the list.
- Shops (idea #25, Moss): tabs AR / BB / BBW / BLD (idea #41, Moss) / BT / GG / Clima(CM) / CN, one place per catalog tab (`SHOP_LOCS`,
  `web/src/stockLocs.ts`), BB = every BB supplier as one. Any SKU of the tab; no starting balance — "รับของเข้า" /
  "ปรับยอด" search the catalog tab and save moves. A saved round cuts a shop for its rows (`purchase_lines.tab`) that are
  not in พี่เปีย / GoSell / เก็บตกแทน, only for SKUs with stock entered on or before the round's day, less "ของไม่มี"
  (`syncPlace`, same once-per-order+SKU rule). The order page shows a คงเหลือ column + "ตัดจากสต็อก" on those rows.
  No forecast / returns for shops yet.
- Starting balance: the sheet's "Stock คงเหลือ" on 2026-10-15 after the noon round (pia 540, gosell 811; sizes at 0
  left out), loaded once; cutting from the order sheets starts with rounds of 2026-10-16. The sheet is retired after that.
- Forecast (`web/src/forecast.ts`, Benz 2026-10-15 "ตาม trend"): each cell shows how many days the balance lasts, and a
  card lists per model the last-7-day sales, trend vs the 7 days before, tomorrow's forecast, and the sizes that won't
  last the chosen 7/14/21/30 days with how much to add. Demand: พี่เปีย = TikTok/Shopee pieces from the order-sheet
  rounds, GoSell = Facebook pieces from Page365; last 28 days with data, today left out. Per model: ≥ 7 data days → a
  weighted straight line (recent days count more, 0.9 per day back), kept between ¼ and 3× the average; fewer → the
  average. Split over sizes by their share of the model's pieces (+½ piece per size). พี่เปีย has little history until
  the order rounds build up (only rounds saved with order rows count).
- New PK models (2003, 2003/1, 2003/2, L68-1, L68-2; idea #26, migration 0067) take their sizes from the catalog PK tab, balance 0.
- 07:30 #report lists sizes at ≤ 5 pieces.

- Returned parcels (idea #20, Mzmuchzeee; `worker/stockReturns.ts`, `web/src/returns.ts`, table `stock_returns`): card on the stock page. Pick the
  Bigseller Order-SKU file in the browser (parcel number → SKU, never sent), scan the number on each parcel → "รออนุมัติ"
  rows (SKU, qty, last 4 of the parcel number, hash to refuse the same parcel twice). Owner/admin presses อนุมัติ → an
  'in' move today (same as รับของเข้า, so พี่เปีย also cuts PK); ไม่อนุมัติ drops it. Scanning is open to the cost-editor role, deciding is not.

- Idea #28 (Moss, round 2): no file any more. Saving a round from a Bigseller file also keeps, per order row, the hash + last 4 of
  its parcel number (`purchase_items.track_hash/track_tail`, migration 0069; rounds saved before need the file saved again). Scan or type a
  number on the card (any stock tab): `POST /api/stock/returns/scan` (`scanReturn`) finds its SKUs there, picks the stock from the SKU's tab
  part (PK → pk, AR → ar, BB → bb … `locOfSku`) and adds an 'in' move at once (`stock_returns` row `approved`, history only); the same parcel
  is refused a second time. Old "รออนุมัติ" rows from the file version can still be decided.

- Sheet scan confirm (2026-12-24): card "คืนเข้าสต็อกจากชีตสแกน" on `/catalog/stock`. Button pulls tab `สแกนรับของ` + `รายการตีกลับ` from the public sheet `ติดตามของตีกลับ BigSeller` into `stock_sheet_returns` (migration 0087) as pending. Nothing enters stock until staff press ยืนยันคืนเข้าสต็อก (or skip). Includes `ยกเลิกก่อนส่ง` (already cut from stock). SKUs match case-insensitively; warehouse from the SKU tab part (`locOfSku`, and codes like `NI8-2-PK-…`). Duplicate guard: order ID + parcel hashes already in `stock_returns`. After confirm, Worker writes column H `ยืนยันเข้าสต็อกแล้ว` and I Bangkok time + approver; the sheet already highlights the row. Write-back uses secret `GOOGLE_SA_KEY` (Sheets API + share the sheet with the service account as editor). If write-back fails, stock stays confirmed and the card offers retry. Does not overwrite columns A–G. Only condition `ครบ` goes into the batch button (blank or bad = one by one). Pull and confirm use a fixed number of D1 queries (`json_each`; the sheet has ~1,000 scans), and a confirm is one transaction: all warehouses of an order go in, or none and it stays pending; ≤ 50 orders per request, the page sends more in rounds.

- Idea #30 (Moss): Facebook returns have no parcel number, so the same box also takes the Page365 order number ("32594", or
  "32594 1071-BB-CR-44" to pick one SKU). Items come from the saved Facebook lines of the rounds (`purchase_uploads.extra`, newest round with the order; not `purchase_items`) (store
  `Facebook · Page365`); one SKU → 'in' move at once (`scanFacebookReturn`), several and no SKU typed → asks for the SKU.
  Repeat guard: `stock_returns.track_hash = fb:<order>:<sku>`, counted in pieces (26 Nov): pieces may be typed at the end
  ("32594 1071-BB-CR-44 x1") for a part return; untyped = the order's pieces minus those already back; never more than the
  order had (`fbReturnQty`). Old rounds' lines shared by several orders count 1 untyped, up to the line's qty when typed.

- Idea #17 (not built, waiting for answers from มอส): more places on this page for the shops' own stock — AR, BB (เจ๊ศรี,
  ส.ประสาน, NBG, แพลนเนท, KM, J.Big, ป.ไพรศาล, พี่เปีย's separate shop), BBW (นอร์ท), BT, GG, Clima (CM), CN (CYD China
  warehouse) — each cut by its order-sheet group, and returned goods going back into stock when scanned/keyed.

## งานค้าง `/catalog/todo`

From units sold in the last 7/14/30 days, most sold first: unknown SKUs (match / add), products without a cost (type
it), BB products the order sheets would put in "ยังไม่ระบุร้าน" (same `groupOf` rule; set supplier), products without
a picture ("＋ ใส่รูป" uploads it in the row, same as the catalog; Benz 2026-12-03 — the site's image AI skips products
without one), web SKUs not yet in the sheet. Linked from the order page's "ต้องตรวจสอบ" box.

## Morning report in #report

07:30 Discord "หลังบ้าน" (`worker/opsDigest.ts`; secret `DISCORD_REPORT_WEBHOOK_URL`, else `DISCORD_WEBHOOK_URL`;
preview `GET /api/ops-digest?date=`, post now with `POST` as owner/admin): yesterday's order-sheet rounds (pieces per
round; per supplier from the latest round, since later rounds repeat in-process orders), pieces sold per channel,
marketplace orders with / without money, owed to suppliers (60-day ledger, suppliers + พี่เปีย), SKUs sold in 7 days
that the catalog doesn't know.

## Stock — more places (idea #12, มอส; not built yet, waiting for answers in the PR)

Asked: one stock sheet per shop, each cut by the order-sheet groups of its suppliers: AR ← AR · BB ← เจ๊ศรี, ส.ประสาน,
NBG, แพลนเนท, KM, J.Big, ป.ไพรศาล, พี่เปีย · BBW ← นอร์ท · BT ← BT · GG ← GG · CM ← CM · CN ← CYD โกดังจีน; and a return
("ตีกลับ") scanned/keyed puts the product back into stock.

## PK stock held at the Page365 bill (Max's request, Benz 2026-12-10)

- Why: the PK balance used to drop only when an order-sheet round was saved, so between rounds admins could sell
  more than PK holds. (Max first proposed cutting his own "สต็อกคลัง PK" Google Sheet; Benz chose the website's PK stock
  instead — one set of numbers, no sheet.)
- `worker/stockPush.ts`: every Page365 bill (admins' own too) created after the switch, counted as in p365Fetch
  (`countsAsSale`: drafts only once they hold items). Its PK pieces are held at once: stock_moves 'out' + stock_orders,
  loc 'pk', order `fb:<bill>`, ref `p365:<bill>`, note "จองตามบิล #…". Edited bill → the hold is replaced; voided /
  expired / deleted or PK pieces taken out → given back.
- Which pieces: SKUs in stock_locs 'pk', except what the Facebook round sends elsewhere — a SKU GoSell keeps while GoSell
  has the quantity, a พี่เปีย bill model (`isPiaBillSku`, PP-…) while พี่เปีย has it.
- The round stays the final word: saving a round (`syncRoundStock`) first calls `releaseBillHolds`, which gives back
  the holds of the round's Facebook orders and marks those bills `done` (no longer watched); then the round cuts along
  its own routes as before. The order page's PK shortfall (`pkFallback`, param `orders`) counts the holds of the
  round's own Facebook orders as on hand, so they are not sent to ส.ประสาน by mistake.
- When: Meta webhook deliveries without an order note, at most every 3 min; plus the hourly cron (`15 * * * *`).
  A step = list page 1 + ≤ 8 bills. Tables `stock_push` (+ `done`, migration 0085), `stock_push_log` (14 days).
- Switch on the stock page, PK tab (owner): ปิด / ทดลอง (logs what it would hold, stock untouched) / ส่งจริง (holds
  for real). A new mode counts only bills opened after it. Marketplace (Bigseller) orders are still cut by the rounds only.
