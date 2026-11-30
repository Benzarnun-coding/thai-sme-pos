# ร่างคำตอบ App Review — แอป "Stat" (Marketing API Access Tier)

ร่างโดย Claude 30 พ.ย. 2026 · **เบ้นอ่านและแก้ก่อนกรอก — ส่งแล้วแก้/ยกเลิกไม่ได้ และ Meta ตรวจทั้งแอปรวมสิทธิ์ที่ใช้อยู่**
อยู่ใน git ให้แม็กซ์อ่านได้ (repo public: ไม่มี token หรือข้อมูลลูกค้าในไฟล์นี้)

แบบร่างอยู่ที่: developers.facebook.com › Stat › ตรวจสอบ › การตรวจพิจารณาแอพ (สถานะ "ยังไม่ได้ส่ง") มี 5 ขั้น

---

## ✅ นโยบายความเป็นส่วนตัว — แก้แล้ว (30 พ.ย. เวอร์ชัน 7cddcfb2)

หน้า `https://pkjeans-ads.ads-web.workers.dev/webhook/privacy` ตอนนี้บอกตามที่ระบบทำจริง: ผู้ประมวลผลข้อมูล 5 ราย (Cloudflare, Anthropic, Discord, Page365, Meta), ชื่อโปรไฟล์แปลงเป็น hash, ที่อยู่อ่านแล้วไม่เก็บ, แชทลบอัตโนมัติ 30 วัน, ข้อมูลอื่นลบเมื่อลูกค้าขอ (7 วัน) — ไทย + อังกฤษ
เบ้นเช็ก 1 ข้อ: ประโยค "Anthropic ไม่ใช้ข้อมูลฝึกโมเดล ตามข้อตกลง API" มาจากเงื่อนไข API เชิงพาณิชย์ของ Anthropic — ถ้าไม่แน่ใจให้ตัดออกได้

---

## ขั้น 1 · การตรวจสอบยืนยัน (Business Verification)

ต้องยืนยันตัวตนธุรกิจใน Business Manager — **เบ้นทำเอง** ใช้เอกสารธุรกิจ (หนังสือรับรองบริษัท / ทะเบียนพาณิชย์ / ใบเสร็จค่าน้ำค่าไฟที่มีชื่อและที่อยู่ธุรกิจ) ถ้ายืนยันแล้วขั้นนี้จะผ่านเอง

## ขั้น 2 · การตั้งค่าแอพ (Basic settings)

เช็กใน การตั้งค่าแอพ › ข้อมูลพื้นฐาน ว่ามีครบ:
- ชื่อแอพ: Stat · อีเมลติดต่อ: (อีเมลธุรกิจของเบ้น)
- ไอคอน 1024×1024 (ถ้ายังไม่มี ใช้โลโก้ร้าน)
- Privacy Policy URL: `https://pkjeans-ads.ads-web.workers.dev/webhook/privacy` (แก้แล้ว)
- Data deletion: ใช้ "Data deletion instructions URL" = หน้าเดียวกัน (มีหัวข้อ "การลบข้อมูล")
- หมวดหมู่: Business and Pages

## ขั้น 3 · การใช้งานที่อนุญาต — "แอพนี้จะใช้ Marketing API Access Tier อย่างไร"

กล่องอธิบาย (ภาษาอังกฤษ ผู้ตรวจอ่านง่ายกว่า):

> Stat is an internal tool used only by the staff of one Thai clothing shop (PkJeans) to manage the ads of the shop's own ad account (act_2149666808519411) through a System User. It does not serve other businesses or users.
> Every day it reads the campaigns' and ad sets' performance (spend, purchases, value) and compares it with the shop's real orders, then adjusts daily budgets by at most ±20%, pauses campaigns that lose money, and creates small test campaigns (50 THB/day) from approved creatives — all inside budget caps the owner sets, with a kill switch.
> These actions need more Marketing API calls than the development tier allows: on 30 Nov 2026 campaign creation failed with "User request limit reached" (subcode 2446079) and "(#613) concurrent request rate limit". The higher tier lets the shop's own automation create and adjust its ads reliably. Ad data is used only for the shop's own advertising and is never shared or sold.

- **การเรียกทดสอบ API:** ระบบเรียก Marketing API ทุกวันอยู่แล้ว (insights, campaigns, adsets, ads) ถ้าหน้าเว็บบอกว่ายังขาด ให้กดดูว่าต้องเรียก endpoint ไหน แล้วบอกผม
- **ตกลงปฏิบัติตามการใช้งานที่อนุญาต:** ติ๊กยอมรับ (เบ้นอ่านนโยบายก่อน)

## ขั้น 4 · การจัดการข้อมูล (Data Handling)

คำถามมาตรฐานของ Meta (ถ้าหน้าจอถามต่างจากนี้ ส่งภาพมาให้ผมช่วยตอบ):

| คำถาม | ร่างคำตอบ | ต้องเช็ก |
|---|---|---|
| มีผู้ประมวลผลข้อมูล/ผู้ให้บริการที่เข้าถึงข้อมูลแพลตฟอร์มไหม | **มี:** Cloudflare (โฮสต์และฐานข้อมูล), Anthropic (AI อ่านข้อความแชทที่ลบข้อมูลติดต่อแล้ว เพื่อใส่บิล/สรุปคำถาม), Discord (แจ้งทีมงานเคสลูกค้า), Page365 (ระบบบิลของร้าน) | ตรงกับนโยบายแล้ว (มี Meta อีกราย: Conversions API) |
| ผู้รับผิดชอบข้อมูล (Responsible entity) | ร้าน PkJeans / นิติบุคคลที่จดทะเบียน | ชื่อจดทะเบียนจริง |
| ประเทศ | ประเทศไทย | |
| ใน 12 เดือนที่ผ่านมา ได้รับคำขอข้อมูลจากหน่วยงานรัฐไหม | ไม่ (ถ้าจริง) | เบ้นยืนยัน |
| นโยบายรับมือคำขอจากรัฐ | ตรวจสอบความถูกต้องตามกฎหมายของคำขอทุกครั้ง, ให้ข้อมูลเท่าที่จำเป็นขั้นต่ำ, บันทึกคำขอไว้ | เบ้นเลือกข้อที่ร้านทำจริง |

## ขั้น 5 · คำแนะนำของผู้ตรวจสอบ

> Stat has no public user interface or Facebook Login for end users. It is a server-side tool for one business: a System User of the shop's Business Manager calls the Marketing API for the shop's own ad account only. Reviewers do not need to log in. The use is visible in the API call history of app 1410718820800711 on ad account act_2149666808519411 (insights reads, campaign/ad set budget updates, campaign creation for small test ads).

ถ้า Meta ขอวิดีโอ (screencast): อัดหน้าจอเว็บ pkjeans-ads ตอนดูหน้าแอด + หน้าห้องจับคู่ที่โชว์แอดทดสอบที่ระบบลงเอง 1–2 นาที (ผมช่วยเขียนสคริปต์ได้)

---

## ลำดับที่แนะนำ

1. ~~แก้หน้านโยบายความเป็นส่วนตัว~~ ✅ เสร็จแล้ว
2. เบ้นยืนยันธุรกิจ (ถ้ายัง) + เช็กการตั้งค่าแอพ
3. กรอกขั้น 3–5 จากร่างนี้ แล้วเบ้นกด "ส่งเพื่อรับการตรวจสอบ" เอง
4. รอผล (ปกติไม่กี่วันถึงไม่กี่สัปดาห์) ระหว่างนั้นระบบทำงานต่อได้ แค่ลงแอดช้ากว่า
