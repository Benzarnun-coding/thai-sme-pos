# UX / UI rules for ads-web pages

Written 2026-12-08 after the สั่งของ page rebuild. Benz's words that set the direction:

- "Interface มันดูใช้ยากจัง … มันไม่ Friendly" (the old page)
- "สีต้องโทนเดิม ลองเอา UX UI เข้ามาควบคุมวิธีคิด วิธีทำงาน"
- "Interface มันเยอะเกินไป" (after mockup v3) → v4 cut it down, approved with "พอแล้ว ทำเลย"

Use these rules to check every page you build or change. The สั่งของ page (`web/src/OrdersPage.tsx`) is the worked example.

## Before touching code

1. **Write who uses the page and what jobs they come to do, and how often.** Example for สั่งของ:

   | Who | Job | How often |
   |---|---|---|
   | Admin handing out orders | upload Bigseller file → send each shop its sheet | every day, several rounds |
   | Admin | shop says out of stock → tick → send the เก็บตกแทน file | every round |
   | Admin / Max | know how much to transfer to each shop → transfer → tick paid | every round |
   | Admin | find an order number, size rules, move a line, add a missing cost | now and then |

2. **Write the problems seen for real**, with the date. For สั่งของ on 8 Dec:
   - Benz couldn't find "คัดลอกสรุปโอน".
   - The amount due was inside a folded card.
   - "ขาดทุน" read as losing money.
   - "84% priced" counted our own warehouses.
   - 10 sections on one page.

## Rules

- **Order the page by the job, not by the data.** Each step people do is one place (on สั่งของ: tabs ส่งใบ / ของไม่มี / โอนเงิน). The page says which step you're on.
- **Frequent jobs are visible at once.** No opening or scrolling to reach them. Rare jobs go behind small links at the bottom (รอบเก่า · หาเลขคำสั่งซื้อ · ตั้งค่าร้าน). A link's name says what is inside.
- **Show less.** One primary action per screen. Details open only when asked: a sheet's money and buttons show only when that sheet is opened. If a screen needs a paragraph to explain itself, cut the screen, not the words.
- **One primary button per section,** in the site's purple. Everything else is a plain button or a small link. A button looks like a button, ≥ 38px high.
- **Every money figure says whether it can be trusted.** "ครบ / ไม่ครบ / ไม่มีทุน" goes right next to the number, with the fix one click away (shop name → add cost). Example: "ห้ามโอนตามยอดนี้" when pieces have no cost.
- **A colour has one meaning.** Use the site's existing colours:
  - green = done
  - orange = look at this
  - red = stop
  - purple = primary action only
- **Use the words people use.**
  - One word, one meaning.
  - Descriptions are at most one line.
  - Where each number comes from: one line (project rule).
- **Keep the site's look.** Use the tokens in `web/src/styles.css` (indigo accent, IBM Plex Sans Thai, light/dark from the system). Never hard-code white on accent: use `--accent-text`, because dark mode's accent is light.
- **Don't drop features.** Every old button still exists, moved or folded away.
- **Navigation is grouped by job.** The link bar (`web/src/SiteNav.tsx`) shows 6 groups on top and the current group's pages under it. A new page goes into the group whose job it serves. Don't add a seventh group without Benz.

## How to work

1. Write the who/job table and the real problems (above) first.
2. Make a mockup with real numbers in the site's colours.
   - Render it with headless Chrome. Not `screencapture`, which is banned.
   - Keep it in the scratchpad, not the repo.
   - Show it to Benz / Max and iterate until Benz approves.
3. Test with real users when possible: give an admin 3 jobs without directions and note where they get stuck. **Not done yet for สั่งของ** (8 Dec 2026).
4. Build in a worktree. Check it locally:
   - desktop and 375px mobile
   - light and dark
   - no console errors
5. Deploy, then check one real round or real day on production before moving on to the next page.
6. Measure clicks and scrolling per job, before and after. Example: copying the transfer summary went from 2 clicks + 2 scrolls (bottom table → "เปิด" → back up to the card) to 2 clicks and no scroll (tap the round, which opens on โอนเงิน → "คัดลอกสรุปโอน").
