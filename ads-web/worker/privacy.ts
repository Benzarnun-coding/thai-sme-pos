// Privacy policy for the Meta app "Stat". Meta requires a public URL before an app can go live, and the app
// must be live for the Messenger webhook to receive events from the public. Since 27 Oct it also says the app asks
// customers for a missing ตำบล (tambonAsk.ts), which App Review for pages_messaging reads. Served under /webhook/ because
// that prefix is the one path Cloudflare Access leaves open.
// Rewritten 2026-11-30 before the Marketing API Access Tier review, to say what the system really does today: the old
// text said nothing is shared and no names are kept, but chat text and photos go to Anthropic (address reading, chat
// summaries), customer names appear in the team's Discord for problem orders and complaints, bills go into Page365 and
// purchases back to Meta. Keep this in step with the code: a new processor or data kind goes here the same day.

export const PRIVACY_HTML = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>นโยบายความเป็นส่วนตัว — PkJeans Ads (Stat)</title>
<style>body{font:16px/1.6 -apple-system,"Segoe UI",Roboto,sans-serif;max-width:720px;margin:40px auto;padding:0 16px;color:#222}h1{font-size:24px}h2{font-size:18px;margin-top:28px}td,th{border:1px solid #ddd;padding:6px 8px;vertical-align:top;text-align:left}table{border-collapse:collapse;width:100%}</style>
</head><body>
<h1>นโยบายความเป็นส่วนตัว / Privacy Policy</h1>
<p>ปรับปรุงล่าสุด 30 พฤศจิกายน 2569</p>
<p>แอป "Stat" เป็นเครื่องมือภายในของร้าน PkJeans (เพจ "กางเกงยีนส์ไทย แด่คนล่าฝัน") ใช้โดยทีมงานของร้านเท่านั้น ไม่เปิดให้บุคคลทั่วไปใช้ ใช้เพื่อ: วัดผลและจัดการโฆษณาของร้านบน Meta, ดูว่าลูกค้าที่ทักแชทมาจากโฆษณาตัวไหน, ช่วยแอดมินทำบิลสั่งซื้อจากบทสนทนา และปรับปรุงการตอบแชทของร้าน</p>

<h2>ข้อมูลที่แอปได้รับและใช้</h2>
<ul>
<li><b>ผลโฆษณา</b>ของบัญชีโฆษณาของร้าน (ค่าใช้จ่าย ยอดขาย จำนวนออเดอร์)</li>
<li><b>เมื่อลูกค้าเปิดแชทจากโฆษณา:</b> รหัสผู้ใช้เฉพาะเพจ (page-scoped id) รหัสโฆษณา และเวลา</li>
<li><b>ข้อความแชท</b>ระหว่างลูกค้ากับเพจ: ก่อนบันทึก แอปลบเบอร์โทร อีเมล ตัวเลขยาว (เช่น เลขพัสดุ เลขบัญชี) และข้อความที่เป็นที่อยู่ออก</li>
<li><b>ชื่อโปรไฟล์ Facebook</b>ของลูกค้า: แปลงเป็นรหัสทางเดียว (hash) เพื่อจับคู่แชทกับออเดอร์ของร้าน ไม่เก็บชื่อจริงในฐานข้อมูลของแอป แต่ชื่อจะแสดงในข้อความแจ้งทีมงานตามหัวข้อด้านล่าง</li>
<li><b>บรรทัดสรุปออเดอร์</b>ที่แอดมินพิมพ์ในแชท (รุ่น ไซส์ ยอด วิธีชำระ)</li>
<li><b>ที่อยู่จัดส่ง</b>ที่ลูกค้าพิมพ์หรือส่งเป็นรูปในแชท: แอปอ่านเพื่อใส่ในบิลจัดส่งของร้าน แล้วไม่เก็บไว้ในฐานข้อมูลของแอป</li>
</ul>

<h2>ใครเข้าถึงหรือประมวลผลข้อมูล</h2>
<table>
<tr><th>ผู้ให้บริการ</th><th>ใช้ทำอะไร</th><th>ข้อมูลที่ได้รับ</th></tr>
<tr><td>Cloudflare</td><td>โฮสต์แอปและฐานข้อมูล</td><td>ข้อมูลทั้งหมดที่แอปเก็บตามหัวข้อด้านบน</td></tr>
<tr><td>Anthropic (Claude AI)</td><td>อ่านที่อยู่จัดส่งจากแชทเพื่อใส่บิล, ตรวจว่าออเดอร์ตรงกับที่ลูกค้าตกลง, สรุปคำถามที่ลูกค้าถามบ่อยเพื่อปรับคำตอบของร้าน</td><td>ข้อความแชทและรูปที่ลูกค้าส่งในบทสนทนาที่เกี่ยวข้อง (ใช้ประมวลผลเท่านั้น ไม่ใช้ฝึกโมเดล ตามข้อตกลง API ของ Anthropic)</td></tr>
<tr><td>Discord (ช่องทางคุยงานของทีม)</td><td>แจ้งทีมงานเมื่อบิลต้องให้คนตรวจ หรือมีลูกค้าร้องเรียน</td><td>ชื่อโปรไฟล์ เลขบิล ข้อความที่ลูกค้าแจ้งปัญหา</td></tr>
<tr><td>Page365</td><td>ระบบบิลและจัดส่งของร้าน</td><td>รายการสินค้า ยอด ที่อยู่จัดส่ง</td></tr>
<tr><td>Meta</td><td>ส่งยอดซื้อกลับเพื่อวัดผลโฆษณา (Conversions API)</td><td>รหัสผู้ใช้เฉพาะเพจ ยอดเงิน และเวลา</td></tr>
</table>
<p>ร้านไม่ขายข้อมูล และไม่แบ่งปันข้อมูลให้ผู้อื่นนอกจากผู้ให้บริการในตารางนี้ ซึ่งใช้ข้อมูลเพื่อทำงานให้ร้านเท่านั้น</p>

<h2>ข้อความที่แอปส่งถึงลูกค้า</h2>
<p>เมื่อลูกค้าสั่งซื้อในแชทแล้วที่อยู่จัดส่งขาดตำบล/แขวง แอปส่งข้อความถามตำบลหนึ่งครั้งในแชทเดิม ภายใน 24 ชั่วโมงหลังข้อความล่าสุดของลูกค้า และนำคำตอบไปใส่ในบิลจัดส่งของร้าน แอปไม่ส่งโฆษณาหรือโปรโมชัน คำตอบอ่านแล้วไม่บันทึกเก็บไว้ บันทึกเพียงเลขบิลและเวลาที่ถาม</p>

<h2>ระยะเวลาเก็บ</h2>
<p>ข้อความแชทถูกลบอัตโนมัติเมื่อครบ 30 วัน ข้อมูลอื่น (รหัสผู้ใช้เฉพาะเพจ รหัสโฆษณา บรรทัดสรุปออเดอร์ ยอดขาย) เก็บไว้เพื่อการบัญชีและวัดผลโฆษณาของร้าน และลบเมื่อลูกค้าขอ</p>

<h2>การลบข้อมูล</h2>
<p>ลูกค้าที่ต้องการให้ลบข้อมูลที่เกี่ยวกับตน ติดต่อเพจ "กางเกงยีนส์ไทย แด่คนล่าฝัน" ทาง Messenger ร้านจะลบภายใน 7 วัน</p>
<p>คำขอลบข้อมูลที่ส่งผ่าน Facebook (การตั้งค่า › แอปและเว็บไซต์) ระบบลบให้อัตโนมัติทันที และให้รหัสยืนยันพร้อมลิงก์ตรวจสถานะ</p>

<hr>
<p lang="en"><b>English.</b> Last updated 30 November 2026. "Stat" is an internal tool used only by the staff of the PkJeans shop (Facebook page "กางเกงยีนส์ไทย แด่คนล่าฝัน"). It is used to measure and manage the shop's own Meta ads, to learn which ad a customer's chat came from, to help staff prepare order bills from the conversation, and to improve the shop's chat replies.</p>
<p lang="en"><b>Data:</b> ad performance of the shop's ad account; when a customer opens a chat from an ad, the page-scoped user id, the ad id and the time; the text of messages between the customer and the page, with phone numbers, e-mail addresses, long numbers (tracking, bank) and addresses removed before storage; the customer's profile name, turned into a one-way hash to match chats with orders (the name itself is not stored in the app's database, but it appears in staff notifications as described below); the order summary line the staff types in the chat; the shipping address the customer types or sends as a photo, which is read to fill the shop's shipping bill and not stored in the app's database.</p>
<p lang="en"><b>Who processes it:</b> Cloudflare (hosting and database: everything above); Anthropic (Claude AI: reads chat text and photos in the relevant conversation to fill shipping bills, check orders against what the customer agreed, and summarise common customer questions — processing only, not used to train models under Anthropic's API terms); Discord (the staff's team chat: profile name, bill number and the customer's message when a bill needs a person or a customer complains); Page365 (the shop's billing and shipping system: items, amount, shipping address); Meta (Conversions API: page-scoped id, purchase value and time, to measure the shop's ads). Data is never sold or shared with anyone else; these providers use it only to work for the shop.</p>
<p lang="en"><b>Messages to customers:</b> when an order's shipping address lacks a subdistrict, the app sends one message in that conversation, within 24 hours of the customer's last message, asking for it, and writes the answer into the shop's shipping bill. It sends no promotions. The answer is read, not stored; only the bill number and the time asked are kept.</p>
<p lang="en"><b>Retention and deletion:</b> message text is deleted automatically after 30 days; other data (page-scoped ids, ad ids, order summaries, sales) is kept for the shop's accounting and ad measurement and deleted on request. To have your data deleted, message the page; it will be removed within 7 days.</p>
</body></html>`;
