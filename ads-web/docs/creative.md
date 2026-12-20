# ห้องฝึก (creative training room)

Benz 2026-10-22: before any AI-made post reaches Meta, two agents (captions, images) are trained in a closed room
where staff judge their output. Nothing here touches Meta, Page365 or customers. Decisions so far:

- Judges: 2–3 staff (people who talk to customers, not only graphics). Judging is **A/B pairs** (two candidates, pick
  one, one-tap reason), plus "แก้แล้วผ่าน": a judge may edit a caption, and the edited text becomes a gold example.
- Two rooms first (captions are cheap and fast, images slow and costly, and they fail for different reasons), then a
  third step **จับคู่** that pairs an approved caption with an approved image of the same product into a "ชุดโพสต์".
  Only approved sets can ever be handed to the ads side (through the existing `proposals` buttons, later).
- Images in v1 are made by staff in ChatGPT Plus from a prompt the room writes (a Plus subscription has no API; the
  OpenAI image API needs a platform key with prepaid credit — switch later by setting `OPENAI_API_KEY`). The room
  still records the prompt, style card and product behind every uploaded image, so the learning is the same.
- Product photos come from a Google Drive folder, synced by name to the catalog (below).

## Starting with the team (Benz 2026-10-23)

State on 2026-10-23: everything in the build order below except the learned page is live, but nothing has been
judged yet (0 pairs). The Drive photo sync can wait: the image check uses the catalog photo. Captions first (cheap,
fast); images from week 2.

0. **Agree once with the team.** Judges 2–3 (include someone who talks to customers in the chat); 3–5 starting
   products that run as ads and sell (so real posts have something to play against); time: one-off 2–3 h of
   materials, then ~10 min/day per judge (≈20 caption pairs + 10 image pairs). Everyone reads the PDF manual in the
   training room's how-to box first. Benz decides: who judges, which products, who does step 1.
1. **Owner, ~30 min, `/studio/posts`.** "ดึงโพสต์จากเพจ" → fill missing product codes → "ให้ AI วิเคราะห์โพสต์ที่ยิงอยู่"
   → read/edit the draft playbook → "ใช้คู่มือนี้" → "ให้ AI ติดป้ายภาพ".
2. **Team, `/studio` วัตถุดิบ.** Selling points + promos of the chosen products (the agent may only use numbers from
   here); 3–5 liked and 3–5 disliked caption examples, each with a one-line reason; banned / required phrases; 1–2
   style cards with 3–5 reference images (needed only for the image room).
3. **Week 1, captions only.** "ให้ AI เขียนแคปชัน 6 แบบ" per product, judges every day. Watch "AI ชนะโพสต์จริง":
   target ≥ 50% over ≥ 40 pairs. Read it after a week, not after a day.
4. **Week 2, images.** The room writes the prompt → staff make it in ChatGPT Plus → upload → judges. Passed caption ×
   passed image → `/studio/sets` → approve.
5. **Not now.** Drive photo sync (when the image room gets serious; the folder must be "anyone with the link can
   view", for `GOOGLE_API_KEY`). Hand-off to the ads side stays off until the room's pick matches the judges ≥ 70%
   for two weeks, and Benz switches it on.

## Foundation: posts running as ads (`/studio/posts`, Benz 2026-10-22)

Since 2026-10-23 (Benz) this is the first tab of วัตถุดิบ (`/studio#posts`; `/studio/posts` still opens it), not its own page in the link bar. The training room's product box suggests these posts' products, most 14-day spend first (`/api/studio/products/recommended`).

"ดึงโพสต์จากเพจ" reads every ACTIVE ad from Meta (read only: `activeAdPosts` in ads-engine/meta.ts — ads list, the
posts' `message,full_picture,permalink_url` 50 per call, ad-level last-14-day insights), groups ads by post
(`groupPosts`: numbers summed, product code guessed from the campaign name with `nameHasFamily`, longest code first,
editable; a name with only the model ("801", "Ni9", "SH004") gets its biggest sub-model ("801/1", "Ni9-1", "SH-004"), `modelOf`) into `meta_posts` (migration 0056). Posts no longer running stay, marked inactive. Pictures: Meta's links
expire, so right after the import the browser fetches each through `/api/catalog/image-proxy` (fbcdn is allowed),
resizes and stores it. Numbers are Meta-tagged (real runs ~11–14% lower). The 6 posts with ≥ 1,000 spend and the best
ROAS go into the caption agent's prompt first; any post can become a liked/disliked caption example with a reason.

### AI read of the posts + blind test against them (Benz 2026-10-22)

- "ให้ AI วิเคราะห์โพสต์ที่ยิงอยู่" (`analyzePosts`): Claude reads every active post with ≥ 300 spend (caption +
  numbers, pictures of the best 8 and worst 6) and returns 5–8 findings with evidence + a draft playbook, saved as a
  proposal (`playbook_versions.approved_by` NULL, findings in `note`, migration 0057). Used only after "ใช้คู่มือนี้"
  (editable first). `/studio` shows a banner while a proposal waits.
- Real posts in the A/B (`seedRealCaptions`, after every import and before every generation): posts with ≥ 500
  spend, a caption and a product code become caption candidates with hook `real`, once each. `nextPair` serves an AI
  vs real pair first, A/B order random; labels are hidden while judging, the answer is revealed after the vote. The
  room shows "AI ชนะโพสต์จริง x/y" — readiness target ≥ 50% over ≥ 40 pairs. The agent is told not to copy sentences.

### The AI looks at images (Benz 2026-10-22)

Every uploaded image is checked by Claude on upload (`checkImage`; again with "ตรวจใหม่"): compared with the real
product photo (catalog upload, else column J) and up to 3 style references → JSON product_match / text_readable /
style_match / looks_fake / verdict pass·check·fail + summary, stored in `creative_candidates.ai_check` (migration
0058). Staff see it right after upload and can take an image out of the room ("เอาออกจากห้อง" = status rejected).
While judging the AI's scores stay hidden; after the vote they're shown. The room shows how often the AI's
better-scored image was the judges' pick (`stats.ai_eye`) — high enough, and the AI can screen images instead of people.
Product-code boxes on `/studio/posts` suggest codes + names as you type (`CodePicker`, list read once).
The staff manual is `web/public/studio-guide.pdf` (exported from the Claude Docs doc "คู่มือห้องฝึกโพสต์ PK Jeans", https://claude.ai/artifact/ByLU5Q73xjT6KrXDTmFXAA), linked from the training room's how-to box; re-export and replace it when the doc changes. Page 1 is a one-picture overview (5 steps from training to real use, the pass mark between each) and the first section, "เริ่มใช้ครั้งแรก", is the start plan above in Thai (Benz 2026-10-23: one file, not two; the team found the text alone hard to follow).

### ห้องจับคู่ (`/studio/sets`, Benz 2026-10-22)

`passedFor(code)`: captions (not real posts) that won more than they lost or that a judge edited (the edit is the
text), and images with ≥ 1 win, no more losses than wins and no AI "fail". Products with something passed are listed
(`readyProducts`). Pick one of each → preview as a post (caption editable) → "บันทึกเป็นชุดโพสต์": Claude checks the
picture and caption agree (same product, same price/promo) → `creative_sets` (migration 0059) as draft → อนุมัติ /
ไม่ใช้. Approved sets are what the ads side may take later; nothing is sent to Meta from here.

### The image room learns (Benz 2026-10-22)

1. **Tags.** A fixed list (`IMAGE_TAGS`: subject worn/flat lay/…, text on it, background, face, colours, look;
   migration 0060). "ให้ AI ติดป้ายภาพ" on `/studio/posts` tags the posts' pictures 6 per Claude call (`tagMetaPosts`,
   the page loops); every uploaded image gets tags in the same call as its check. "ภาพแบบไหนขายดี" (`imageTagStats`):
   per tag value, posts, spend, combined Meta-tagged ROAS, and room wins/losses where two judged images differ on it.
2. **Real pictures in the A/B** (`seedRealImages`, ≥ 500 spend, a code and a stored picture; after import and after
   tagging), hook `real`, blind like the captions; "ภาพใหม่ชนะภาพโพสต์จริง x/y" (target ≥ 50% over ≥ 30 pairs).
3. **Prompt that learns** (`learnedImagePrompt`): Claude rewrites the template from the tag table, the prompts of
   images that won and the reasons images lost, keeps the "don't change the product" rule (else the template is
   used), and names one thing to try this round from a tag with little data. **Gate**: an image whose product scores
   ≤ `HOLD_BELOW` (4) is `held`, not shown to judges, until staff press "ส่งให้กรรมการอยู่ดี". **Checker lessons**
   (`checkerLessons`): images the AI passed but judges turned down for product/text/fake/style go into the next
   check's prompt (latest 6).

### Playbook trial: a new playbook has to win first (Benz 2026-11-09)

Benz trains Grok outside the site (his ChatGPT history, the page); Grok logs into the site like the team and writes
what it learned into the caption playbook. So that the loop closes without anyone approving each version, a draft
has to beat the live playbook in the room (`worker/playbookTrial.ts`, migration 0062):

1. `/studio` playbook card: "ทดสอบก่อนใช้ (แนะนำ)" saves the text as a `playbook_versions` row with `trial =
   'running'`, `base_id` = the live version (NULL = built-in default), `approved_by` NULL. One trial at a time.
   "บันทึกและใช้ทันที" (the old save) and approving an AI analysis draft still go live at once and stop a running
   trial (`stopTrials`): the draft was being compared with a version no longer used.
2. Captions: for the `TRIAL_PRODUCTS` (4) products with most ad spend (`recommendedProducts`), `PER_SIDE` (5) open AI
   captions written with the draft and 5 with the live version (`generateCaptions(..., use)`; candidates keep
   `playbook_id`, so existing live-playbook captions count). One Claude call per `trialStep`: `/studio/train` loops
   it while the trial isn't ready, and the hourly studio cron (`15 * * * *`, Benz 2026-11-13) does one step as backup.
3. **AI judge** (Benz 2026-11-09: no daily human judging, "ต้อง AI ทำเองเลย"): once the captions are ready each
   `trialStep` decides `JUDGE_BATCH` (5) draft-vs-live pairs in one Claude call (`aiJudgeStep`, judge
   `ai-judge`). Pairs from `trialPairs`: draft[i] × live[i] per product, then shifted, so 20 distinct pairs exist
   even with 2 products. Blind: random A/B, the judge never sees either playbook or a side label; it is anchored on
   `provenPosts` (best-ROAS running posts), the team's liked/disliked examples and the product facts (wrong
   price/promo loses). The hourly studio cron runs up to 10 steps, so a trial finishes with nobody on the site. People
   may still judge on `/studio/train` (`nextPair` serves trial pairs first); every vote counts.
4. After every caption judgement, `checkTrial`: at `TRIAL_PAIRS` (20) decided pairs (every judge's vote counts),
   draft wins ≥ `TRIAL_WIN` (55%) → `approved_by = 'ทดสอบชนะ'`, live by itself; else `trial = 'lost'`. Result in
   `trial_result`, audit `studio.trial.won|lost`, a bot note in #studio-training (`DISCORD_STUDIO_CHANNEL_ID`, Benz 2026-11-09; was #meta-chat).
5. "ย้อนกลับฉบับก่อน" puts the previous different approved text back as a new version (`undoPlaybook`).
6. The AI judge also writes one line per pair, what the winner does that the other doesn't (`creative_judgements.note`,
   migration 0063). `/studio` shows the last settled trial (`lastTrial`): score, and every pair's line grouped by
   which side won, with both captions folded — what Grok reads before the next draft. First real trial (2026-11-09,
   draft #2 from Grok): lost 10/20; it ran before the reason lines existed.

Trial drafts never show as the AI-analysis pending draft (`pendingPlaybook` skips `trial IS NOT NULL`). 20 / 55% /
4 products / 5 per side are the starting numbers Benz accepted; change them in `playbookTrial.ts`. Weak spot: an AI
judging AI-written captions may prefer what reads well to an AI, not what sells; the real test is ad ROAS, which
needs the hand-off to the ads side (off until Benz switches it on). Benz's instructions to Grok:
the PDF "คู่มือสอน Grok" (sent 2026-11-09, not in git).

### "(Grok)" test ads: from the room to a real ad (Benz 2026-11-09)

Benz: the room should make the picture, write the caption, open the ad and test it itself; ad names carry "(Grok)";
14 days; Max approves each one in Discord; 100 baht/day for the first three, 50 from the next six (Benz 2026-11-09).
`worker/grokAds.ts`, migration 0064 (`grok_ads`), settings key `studio_ads` (defaults {budget 50, days 14,
max_active 9}; production set to budget 100 on 2026-11-10 so a test reaches 500 spend by day 5). Runs in the hourly studio cron after the playbook trial
(`studioCron`), or "ตรวจ/เสนอตอนนี้" on `/studio/sets`.

1. **Images**: Grok has ChatGPT in Max's account make them from the room's prompt ("ขอ prompt สำหรับ ChatGPT"), then
   adds them on `/studio/train` as a file or by link ("เพิ่มจากลิงก์": `/api/studio/image-fetch` fetches the https
   link, the browser resizes and uploads as before, the AI check runs on upload). No image API, no extra cost.
2. **AI image judge** (`aiJudgeImages`, ≤ 3 Claude calls a run): two images of one product + the real product photo,
   blind, one line why (`note`). A passed image = ≥ 1 win, no more losses, AI check not "fail" (`passedFor`).
3. **Sets by themselves** (`autoSets`, ≤ 6 a run): one set per fresh image (`freshImages`: new, in no set, AI check
   not "fail"; best A/B record first; no A/B win needed since the ad is the test, Benz 2026-11-09 "6 more posts"),
   with the product's best passed caption not used yet; approved by `auto` when `checkSet` says picture and caption
   agree, else the caption is rewritten once from the picture (`captionForPicture`) and checked again, else the set
   is rejected. A product may have several posts. The first three proposals (sets 4–6) used current-ad pictures
   before this rule; Benz kept them to try (100/day, ran from 2026-11-09).
   **Ad gate** (`adGate`, Benz 2026-11-09 after rejecting a folded-jeans picture the product check had passed): before
   a set is made, Claude checks the picture against `AD_RULES` (worn by a person, waist down or full body, jeans
   60–80% of the frame, colours side by side, price readable and matching the promo, bottom bar SIZE/COD, no 🔥);
   stored in `ai_check.ad_gate` (with `v` = `GATE_VERSION`; older results are checked again), a failed picture is
   never proposed and is listed with its reason on `/studio/sets`. v2 (2026-11-10): pass/fail on the main rules only
   (person wearing them, readable price not clashing with the promo, jeans, no 🔥); the rest only goes into `why` —
   v1 had dropped a good 501/3 picture for "SIZE without sizes". The room's ChatGPT prompt (`imagePrompt`, and
   `learnedImagePrompt`'s rewrite) now carries the same rules; it used to say "no people".
4. **Proposal** (`proposeStep`): each approved set is posted once in #studio-training (`DISCORD_STUDIO_CHANNEL_ID`)
   with the picture attached, the caption, what will be created, Max tagged (`DISCORD_DECIDER_IDS`), buttons
   `grokad:<set>:yes|no`. Only `DISCORD_APPROVER_IDS` (Max, Benz) may press; kill switch refuses ✅.
   ✅ answers Discord at once (3 s limit) and does the kill-switch check, claim and launch afterwards (2026-11-09:
   three presses timed out and stuck in `working`); a row `working` for 10 min (`claimed_at`, migration 0065) can be
   pressed again, and the message keeps 🔁 while it builds.
5. **Launch** on ✅ (`launchSet`, in the background, the message is edited with the result): template = the product's
   running ad with the most spend (`meta_posts`); its campaign copied alone, PAUSED, suffix " ชุด#<n> (Grok)"
   (`copyCampaignOnly`); a NEW ad set built from that ad's ad set settings (`createAdsetFrom`: targeting minus the
   fields Meta removed, optimisation, bidding, promoted object, destination). Copying the ad set failed on the first
   real presses (2026-11-09: "The targeting_optimization field has been removed"). Budget 100 on the campaign if it
   is CBO (`campaignHasBudget`), else on the new ad set; picture uploaded (`uploadImage`); new creative = the
   `object_story_spec` of the first running ad that has one, this product's first (`creativeCandidates`: the 801/3
   ad was made from a page post, no spec), with our caption and image hash (`buildSpec`; video refused); ad
   "<code> ชุด#<n> (Grok)" ACTIVE; ad set and campaign ACTIVE. Refused at 3 running or over the shop-wide cap.
   Anything half-made is paused and named in the message; a failed message keeps 🔁 ลองใหม่ / ❌
   (`/api/grok-ads/retry-buttons` puts them back on older failures). No stage: the rules engine leaves it alone.
6. **After 14 days** (`stopExpired`): campaign paused, Meta's 14-day spend / purchases / value / ROAS stored and posted.

7. **Back into the room** (Benz 2026-11-09): the 07:30 run imports the posts running as ads (`studioImport`, read
   only: `activeAdPosts` + `fetchMissingPostPictures`, server-side, no resize), so "(Grok)" posts with ≥ 500 spend (other posts ≥ 1,000;
   `PROVEN_SPEND_GROK`, Benz 2026-11-10 "fastest full loop") and a good ROAS become `provenPosts` (what the caption writer and the AI judge measure against) and real-post
   pairs, with nobody pressing ดึงโพสต์จากเพจ. `/studio` shows "ผลแอดทดสอบ (Grok)" (`grokResults`: picture, caption,
   14-day ROAS, best first; running ones with their dates) for Grok to read before the next round.

### Full loop, phase 1 (Benz 2026-11-10)

Benz's plan: phase 1 = Grok trains the room and has ChatGPT make the pictures by hand; phase 2 = the site makes the
pictures itself (needs an image API, not built). What phase 1 adds so the month's goal drives the room
(`worker/grokLoop.ts`, tests beside it; migration 0066 `grok_ads.review`):

- **Brief** (`brief`, `loadBrief`, `GET /api/studio/brief`, card "งานวันนี้ของ Grok" on `/studio`): goal gap per day
  (`loadGoal`) ÷ net per ad baht (real 7-day MER × gross margin − 1) = extra spend → ÷ 1,000 a winner
  (`WINNER_ABSORBS`) = winners → ÷ hit rate (assumed 1 in 3 until 5 tests ended, then graduated ÷ ended) = tests →
  capped by free slots, less images waiting and proposals open = images to make today, with the products to make
  them for (running spend first, fewest tests in hand first) and what customers asked in chat.
- **Review of running ads** (`reviewAd`, `reviewRunning`, each hourly studio cron): real orders = Page365 orders credited
  to the campaign since launch (`realByCampaign`), spend = Meta 14 days. Graduate: spend ≥ 500, ≥ 3 real orders, real
  ROAS ≥ 1.5× shop break-even → testing stage (`applyMoves`; the stage rules then own the budget), row `graduated`,
  slot freed. Stop early: ≥ 5 days, ≥ 300 spend, no order in Meta or Page365 → paused, row `done`. Switch
  `studio_ads.review` off | dry | on, **ships `dry`** (verdict stored and shown, Meta untouched; kill switch also
  holds it); Benz switches it on in `/studio/sets` → ตั้งค่า (owners; also budget / days / slots,
  `POST /api/studio/ads-settings`).
- **Results in real orders**: the 14-day result and both cards show Page365 orders / value / ROAS beside Meta's.
- **Chat → captions** (`chatVoice`, `customerVoice`): "ลูกค้าถามบ่อย" and "ทำไมไม่ซื้อ" from the last 3 daily chat
  reads (audit `chat.insights`) go into the caption writer's prompt and the brief; product facts still only from
  Max's notes.

Still by hand in phase 1: making the pictures, Max's ✅ per ad, closing the sale in chat.

8. **Hand-made "Grok …" campaigns** (Benz 2026-11-12: Max/Grok also make campaigns named "Grok : …" in Ads
   Manager; "ดูแลด้วย"): the 07:30 run adopts every switched-on campaign whose name starts with "Grok" or ends with
   "(Grok)" and isn't one of ours (`adoptExternal`, `grokCampaigns`, table `grok_external`, migration 0068): 14
   days from Meta's `created_time`, then paused with its 14-day numbers posted in #studio-training (`stopExternal`
   in the hourly studio run). Budget and ads are never touched. Listed on `/studio/sets`; `POST /api/grok-ads/adopt`
   adopts now.

9. **Into the scale up / down rules at once** (Benz 2026-11-12: "ต้องจัดกลุ่ม automate ไม่ต้องมาถาม"): every running
   "(Grok)" campaign without a stage (ours and adopted) goes into "experiment" / ทดลอง (`stageGrok`, each hourly
   run, after a launch and after adopting): no sale after 300 → pause; ≥ 1× BE with ≥ 3 sales after 3 days → testing,
   where ±20% budget moves run. Their pauses and moves to retest are not asked in Discord (`isGrokCampaign` in
   run.ts); the kill switch still stops everything. At 14 days a campaign the rules moved to testing / winning is
   not paused (status `graduated`); the stage rules own it from then on. From 2026-11-12 (Benz: "ไม่ต้องหยุด ปล่อยไปเลย
อันไหนดีก็ scale") nothing is paused at 14 days at all: the day-14 step only posts the numbers; stopping is the
   experiment rules' job (no sale after 300 spend).

10. **Test slots** (Benz 2026-11-12): `max_active` (default 15, was 9) counts only the room's campaigns still in the
    experiment stage (`testSlotsUsed`). One the rules moved up frees its slot; one Meta shows switched off becomes
    `stopped` (`syncStopped`, each hourly run, one `listEntities` call). The brief then asks Grok for pictures again.

11. **Task list on "งานวันนี้ของ Grok"** (Benz 2026-11-12: the site tells Grok what to make from real data, Grok's own
    prompt never changes). `worker/grokTasks.ts` `planTasks`: for the free slots, ~70% exploit — a test ad with ≥ 3
    Page365 orders and real ROAS ≥ break-even (from its stored review) is the control and the picture changes ONE
    variable not tried for that product (`VARIABLES`: offer3, offer1, back, front, single); the rest explore — a
    product running as ads the room has no picture for (`new`). The upload on `/studio/train` has "ภาพนี้ทดสอบอะไร"
    (`task`, stored in the image's `hook`; `?task=` presets it); the results card shows what each ad tested.
    Real results order the list (item 12): winning variables first, ones that always lost dropped.

12. **Real results back into the room** (Benz 2026-11-26, full loop item 3; `worker/realLessons.ts`): every "(Grok)"
    test ad is scored on Page365, not Meta and not the AI judge: **win** = graduated, or ≥ 3 real orders with real
    ROAS ≥ the shop break-even (same as a task-list winner); **lose** = ended (stopped / done) without that; **open** =
    still running. Summed per picture task (`creative_candidates.hook` of the set's image: offer3 / back / … / '' before
    tasks / real) and per caption hook (price / promo_math / …), from `grok_ads.result`, else the latest `review`.
    Used by: the task list (`rankVariables`: most wins first, (wins+1)/(decided+2); ≥ 2 losses and no win = never
    again; a new product's picture uses the variable that won most), the caption writer (`captionPrompt`), the AI
    judge of playbook trials and the image prompt writer (`learnedImagePrompt`) as a "ผลจากแอดทดสอบจริง" section
    (empty until a test has ended), and the card "แอดทดสอบจริงสอนอะไร" in "งานวันนี้ของ Grok". First data
    (2026-11-26, 14 tests): caption "price" 6 won / 3 lost, "promo_math" 1/2; pictures: offer3 1/0, offer1 / single /
    back / front 0/1 each. One test each is little: nothing is dropped until a second loss.
13. **The site makes the picture** (Benz 2026-11-30, full loop item 2, OpenAI only after a price check of xAI /
    OpenAI / Google; `worker/openaiImage.ts`): on `/studio/train` (images), after "ขอ prompt", the button
    "🤖 ให้ AI ทำภาพเลย (OpenAI)" sends the prompt + the product's catalog photo + up to 2 pictures of the chosen
    style to `POST /v1/images/edits` (model `OPENAI_IMAGE_MODEL`, default `gpt-image-2`; 1024×1024 JPEG; quality
    from settings). The answer is streamed through untouched (no base64 parsing in the Worker: free-plan CPU), and
    the browser uploads the picture through the usual `/api/studio/image` (thumb, AI check, task key), so the room
    treats it like a ChatGPT picture. **Off** until the secret `OPENAI_API_KEY` is set; Benz makes the key and sets
    the spend limit on platform.openai.com. Cap: settings `studio_image_ai` {max_per_day 10, quality medium}
    (`POST /api/studio/image-ai/settings`, owners), counted from audit rows `studio.image.ai` since midnight Bangkok,
    counted before the call. The page shows the cost of each picture from OpenAI's `usage` at list price
    ($5 text in / $8 image in / $30 image out per 1M tokens, read 2026-11-30).
    **By itself** (Benz 2026-11-30 "ให้เว็บมันทำภาพเอง … ไหลตาม Data"): the hourly studio cron (`studioCron`, first
    step) makes ONE picture per run for the first task of "งานวันนี้ของ Grok" (`autoImage`; 08:00–20:00 Bangkok;
    same daily cap; settings `auto` (default true), `style_id` (else the first style card with pictures)). Prompt =
    `learnedImagePrompt` + "งานของภาพนี้: <task line>"; stored with the task key, `created_by 'ai'`, thumb = the full
    JPEG (the Worker can't resize; `output_compression 80`); then `checkImage`. From there the existing loop runs:
    image judge → autoSets (caption) → ad gate → Discord proposal → **Max's ✅ still opens the ad** (spend). A picture
    the check holds back still counts as that task tried. Audit `studio.image.ai.made` / `.error`.
    **5–10 a day** (Benz 2026-12-03 "ทำวันละ 5-10 โพสต์ทุกวัน … อันไหนไม่เวิร์คมันก็ปิด ads เอง"): `brief`
    (`worker/grokLoop.ts`, `MIN_IMAGES_PER_DAY` 5) asks for the goal's number or, if that is smaller, 5 minus the AI images made today (`usedToday`), within the free
    test slots after images/proposals already waiting. 2 Dec the goal was on pace, the brief asked for 0, no picture
    was made and only 6 of 100 test slots ran. The ceiling is the daily cap `max_per_day`, set to 10 the same day; the central brain moves it within 5–12. For its own pictures the site plans tasks only from products with a catalog photo (`loadBrief(env, { photoOnly: true })`, `hasProductPhoto`) — a photo is a web upload, a link pasted on the web (allowed hosts) or sheet column J: 3 Dec 15:15 every task left was E200, which has none, and the hour made nothing; the /studio card still lists every product. The site's own pictures plan from the 40 products with the most ad spend (the card shows 8): 4–7 Dec the 8 had every task used, the list was empty and no picture was made for four days; an empty list while pictures are wanted is now audited `studio.image.ai.none`. When that list is empty anyway, it starts a second round (`studio.image.ai.restart`) that skips what the AI drew in the last 7 days and takes the products drawn longest ago first (8 Dec: forgetting everything drew 801/3 "offer3" seven times). The price on the picture is the web promo, else the catalog's price for one piece ("1 ตัว N"): the ad gate refuses a picture with no price. Alarms (Benz 2026-12-08): the 15:15 run tags Benz and Max if no picture was made that day yet (`watchdog.images`), and the 10:00 watchdog says why when yesterday had none; `watchdog.run` now keeps the alert text. A product with no promo on the web gets "ห้ามใส่ราคาหรือโปรบนภาพ" (3 Dec: the AI invented 597 / 3 ตัว 750 and the check failed both) (Benz "ปรับเพดานเองได้ดีกว่า"; 12 = one image per hourly run, 08:15–19:15).
    **The key** (Benz 2026-11-30, so Max needn't use a terminal): Settings page card "กุญแจ OpenAI" (owners) pastes
    it; `saveKey` asks OpenAI `GET /v1/models` first, then stores it in `app_secrets` (migration 0076, not `settings`,
    which goes whole to the page). Only the source and last 4 characters ever come back (`/api/openai-key`). Every
    use goes through `withOpenAiKey`: a Worker secret `OPENAI_API_KEY` wins over the pasted one. Readable by whoever
    can read the D1 database; the spend limit on platform.openai.com is the backstop.
    **Several colours** (Max 2026-11-30: one colour sells badly in chat, customers ask how many colours): the other
    colours of the model (same code with another trailing number: Ni9-1/-2/-3, 501/1/2/3; colour from the catalog
    name "สี…") go in as real photos, up to 3, Max's order first (ดำ กรม เทา น้ำตาล), and the prompt names each
    (`colourSet`, `colourLine`); a colour without a photo is skipped; a code without siblings stays one colour.
    **Product type** (2026-11-30): the first picture (TS-03, a T-shirt) came out with "ยีนส์" and waist sizes because
    `AD_RULES` only knew jeans. `garmentKind` (name/code: กางเกง/ยีนส์ → bottom, else เสื้อ/shirt/TS- → top, else
    bottom) picks `adRules(kind)` in `imagePrompt`, `learnedImagePrompt` and the ad gate; tops: a person wearing it,
    different people if several, no jeans words or waist sizes, sizes only as the shop gives them.
    **Pictures made after a "ไม่ผ่าน" came out wrong** (Benz 2026-12-11; 7 redo pictures of 10 Dec, 3 held by the
    check): the prompt fought itself. Fixed in five places. (1) The prompt writer now knows which real photos will be
    attached (`colourPick` with `hasProductPhoto`, no download) and says the number of colours once (`colourRule`);
    before, the rewrite said "one colour only" and the line added at the call said "three" — the AI dyed one pair
    three ways. (2) The team's notes beat old lessons: the rewrite is told so, `dropClashes` removes "ห้ามมุมหันหลัง" /
    "สีเดียว" lines that fight the attached colours or a team note about the back, and the notes are appended word for
    word after the rewrite. (3) `redoTasks`: one task per product with every picture note and its sorted instruction;
    a "no" about the caption or its price still gets a new picture but its words stay out of the task ("ราคาไม่ผ่าน" +
    "ต้องแก้ทุกข้อ" had made the AI invent "750 บาท"); without a web promo the prompt allows only a price the task
    line gives (`priceLine`). (4) Codes that differ in the last digit with the same catalog name up to the colour are
    one model (D01 / D02; `lastDigitFamily`), so D02 gets both real photos. (5) `checkImage` sees the team's notes: a
    picture that follows them is not marked down for leaving the style card (Max's lighter background on 501/1).
    The same evening the first picture after the deploy (301/4) had three true colours and poses but no price: the
    rewrite, which can't see the task line, had turned "only a price the task gives" into "no price". The price is now
    settled before the rewrite (`priceLine(product, task)`: web promo, else the task's "ราคาบนภาพ: …", else none).
    Same night: KZ-070 (a jogger) was drawn with KZ-016 / KZ-017 as "its colours" (other trousers; "KZ-" is a brand).
    Codes of one family are colours of one model only when the catalog names them the same up to the colour word.
14. **The test campaign is named with the test price** (Benz 2026-11-30; `testCampaignName` in `worker/grokAds.ts`): the
    copy used to keep the template campaign's name, so the 3-for-549 price test of Ni9-1 ran as "ni9 ผ้าสี 3ตัว499 ฿400
    ชุด#33 (Grok)" and costing (`tiersFromName`) read 499 from it. `launchSet` now renames the new campaign: the
    template's "N ตัว P" prices and budget tag (฿400) are taken out and the product's promo of today
    (`product_notes.promo`) is written in, e.g. "ni9 ผ้าสี 1ตัว189 (3ตัว549) ชุด#33 (Grok)". A promo without an
    "N ตัว P" price keeps the old name; a failed rename never stops the launch. To test a price: change the
    product's promo on `/studio`; pictures, captions, the bot answer and now the campaign name follow it.

Not done yet: the AI judge still decides room pairs (real ROAS reaches it through `provenPosts` and, from
2026-11-26, the per-hook real results); promos
come from Max's "สินค้า: จุดขายและโปร", never invented; chat replies stay with the admins and Business AI.

## Materials (`/studio` วัตถุดิบ)

| Material | Where it lives | Notes |
|---|---|---|
| Product photos, several angles per model | Drive folder, file name `<code>_<angle>.jpg` (e.g. `801_front.jpg`, `801_model1.jpg`); `<code>` = catalog product code (column C) | Synced by a button (and 07:30): public folder read with a Drive API key (`GOOGLE_API_KEY`, var), file ids stored in `creative_assets`, bytes fetched on demand and cached — not copied into D1 |
| Style cards | `/studio`: name, 1–2 lines "what we like about it", 3–5 reference images (uploaded, or Drive `styles/<name>/`) | Reference images = staff's own ChatGPT results they liked, competitors' posts |
| Caption examples, liked and disliked, each with a one-line reason | `/studio` | The reason is required: a bare example teaches nothing |
| Product facts: price, promos, sizes, fabric, selling points | catalog + `campaign_costs` already; a free-text "จุดขาย" per product on `/studio` | Agents may only use numbers that come from here |
| Banned / required phrases | `/studio` | e.g. no body claims; "ส่งฟรี" when the promo has it |

## Rooms (`/studio/train`)

- **Captions**: pick a product + promo → Claude writes 6 captions, each tagged with its hook (price / durability / big
  sizes / review / scarcity / promo math …). Judges see pairs. Model `claude-opus-5-5` via the existing
  `ANTHROPIC_API_KEY`; the playbook + gold examples are the cached system prompt.
- **Images**: pick a product + style card → the room writes the ChatGPT prompt (product photo attached by the staff,
  "do not change the product") → staff paste the result back. Judges see pairs. Tagged with style + layout.
- **Pairing**: approved caption × approved image of the same product → one more A/B or approve → `creative_sets`.
- Every candidate stores its inputs (product, promo, style, playbook version, prompt) → "which styles were already tried
  for this product" is a query, no Meta sync needed.

## What it learns (`/studio/learned`)

- Gold examples (approved / edited) → few-shot in the next generation (immediate).
- One-tap reasons → the weekly "3 bullet" playbook proposal: Claude drafts ≤ 3 changes with the judgement rows behind
  each; applied only on a button press; every version kept (`playbook_versions`).
- Win rate per hook / style from A/B pairs → the planner's prior before any Meta result exists.
- Agreement: a share of pairs goes to two judges; the page shows how often they agree. Below ~70% the team talks
  before the room is trusted.
- Graduation: when the room's own pick matches the judges' ≥ 70% for two weeks, the ads side may start taking
  approved sets (that step ships off; Benz switches it on).

## Tables

`creative_assets` (kind photo/style_ref/caption_example, product key, drive id or blob ref, note, by/at) ·
`style_cards` · `creative_candidates` (kind caption/image, product, promo, hook/style tags, text or image ref,
prompt, playbook_version, created_by agent/staff) · `creative_judgements` (pair a/b, winner, reason, edited_text,
judge, at) · `creative_sets` (caption id + image id, status) · `playbook_versions` (version, text, proposed_by,
approved_by, at).

## Costs

Captions: well under 100 THB/month. Images via staff's ChatGPT Plus: 0 extra. Image API later: ~1,000–1,500 THB/month at
50 images/week. Staff time: a one-off 2–3 h of uploads, then ~10 min/day of judging (≈20 caption pairs + 10 image pairs).

## Build order

1. ✅ 2026-10-22: `/studio` (playbook, style cards + reference pictures, caption examples, per-product จุดขาย/โปร) and `/studio/train` (Claude writes 6 captions per product, A/B pairs with one-tap reasons, edit-and-pass, ChatGPT image prompt + upload, a short learned block). Routes `/api/studio/*` in `worker/studio.ts`; everyone who can log in may write there, viewers included (Benz 2026-10-22). Drive photo sync parked (Benz 2026-10-22: "เอาไว้ก่อน"); the image check uses the catalog photo until then.
2. Image room (prompt writer + upload of ChatGPT results); `OPENAI_API_KEY` optional later.
3. Pairing + learned page + weekly playbook proposal.
4. Hand-off to the ads side (off until Benz switches it on).

## AI cost of the room (Benz 2026-12-13)

1–13 Dec the Console workspace `pkjeans-ads` reached $90 of its $100: ~$20 was the logged Haiku/Opus jobs (address
reads $13, note shadow $6, chat < $1) and the rest (~$70, by difference — nothing was logged) the room's picture
loop on `claude-opus-5-5` after the site started making pictures by itself on 8 Dec: 281 pictures → 289 product
checks, ~289 screenings, 711 pair verdicts (2–3 pictures each), 125 captions, 174 caption × picture checks. OpenAI's
bill for drawing them (~$28) is separate.

- Every `askClaude` call now names its job (`judge` pair verdict, `screen` ad gate, `check` product check, `pair`
  caption × picture, `caption`, `prompt`, `tag`, `playbook`, `refine`, `inbox`) and leaves an audit row: actor
  `ai`, action `studio.ai`, target = the job, detail {model, input_tokens, output_tokens, images, usd}.
  Month by job: `SELECT target, count(*), round(sum(detail ->> '$.usd'), 2) FROM audit WHERE action = 'studio.ai' AND at >= '2026-12-01' GROUP BY 1`.
- `judge` and `screen` run on `claude-haiku-5-5` (var `STUDIO_CHEAP_MODEL` to change); everything else stays on
  `STUDIO_AI_MODEL` (default `claude-opus-5-5`). Not yet compared: whether Haiku's verdicts agree with Opus's and
  the human judges' — check `creative_judgements` (judge `ai-judge`) against people's picks after a week.

### Haiku vs Opus on judge + screen: baseline to compare with (Benz 2026-12-13 "เทียบเอาไว้ด้วย")

Haiku went live 2026-12-13 17:05 UTC. People have judged only 2 picture pairs ever, so there is no human answer key
for the pair judge; compare the same numbers before and after instead. Opus period, 1 Dec → the deploy:

| What | Opus (1–13 Dec) | Worse if |
|---|---|---|
| Screening (`ai_check.ad_gate`, v3): passed / screened | 127 / 147 = 86.4% | far higher (lets bad pictures through) or far lower |
| Sets people rejected in Discord (`team_notes.verdict = 'reject'`, distinct `set_id`) / sets approved by the room | 7 / 127 = 5.5% | higher — the real test of the screening |
| Pair judge: A wins (order is random, so ~50%) | 51.1% of 714 | drifts from 50% (picks by position) |
| Pair judge reasons: better / product_wrong / fake / unreadable / style_off | 256 / 392 / 42 / 21 / 3 | product_wrong share (55%) collapses — it stopped looking at the product |
| Pair judge answers that could be read: verdicts stored / `studio.ai` rows with target `judge` | not logged before | clearly under 100% |

After a week of Haiku, run the same counts for `created_at >= '2026-12-13T17:05:00Z'`. If the reject rate or the
A-share moved clearly, set `STUDIO_CHEAP_MODEL` to `claude-sonnet-5-5` (wrangler var, no code change).

**14 Dec:** Haiku's first 60 pair verdicts (13 Dec 17:16 → 14 Dec 02:45 UTC, $0.0008 each): product_wrong 6/60 = 10% (Opus 55%), A wins
60%. Benz switched judge + screen to `claude-sonnet-5-5` (`STUDIO_CHEAP_MODEL` in wrangler.jsonc) the same day; the
workspace cap is $150 from 14 Dec. Compare Sonnet's numbers from its deploy time on; the audit rows carry the model.

**One week on (20 Dec, read from production):**

| What | Opus (1–13 Dec) | Haiku (13 Dec 17:05 → 14 Dec 11:35 UTC) | Sonnet (14 Dec 11:35 UTC → 20 Dec) |
|---|---|---|---|
| Screening: passed / screened | 127 / 147 = 86.4% | 1 / 3 | 15 / 26 = 58% |
| Sets people rejected / sets announced | 17 / 127 = 13.4% (7 at the baseline; 10 more on 18 Dec, all sets from 12–13 Dec) | 0 / 1 | 0 / 15 (no reject yet; nobody may have reviewed them) |
| Pair judge: A wins | 51.1% of 714 | 64.0% of 111 | 50.1% of 861 |
| Pair judge reasons: better / product_wrong / fake / unreadable / style_off | 256 / 392 / 42 / 21 / 3 (product_wrong 55%) | 36 / 11 / 9 / 24 / 31 (10%) | 573 / 175 / 16 / 19 / 78 (20%) |
| Verdicts stored / `studio.ai` judge rows | not logged | 111 / 111 | 861 / 861 |
| Cost per pair verdict | not logged | $0.0008 | $0.011 (about $1.45 a day at 144 pairs) |

Reading: Haiku picked by position (A 64%) and rarely named a wrong product, so it stays off. Sonnet shows no position
bias and every answer could be read. Its product_wrong share is lower than Opus's, but the pictures changed too (from
8 a day, each already checked by Opus before it is paired), so that alone does not show Sonnet misses wrong products;
only re-judging the same pairs with both models would. Sonnet's screening is stricter than Opus's (58% vs 86% passed),
and the 10 late rejects were all sets Opus's screening had let through. Room spend after the change: about $2.7–3.1 a
day (judge ≈ $1.45, prompt ≈ $0.62, check ≈ $0.50).
