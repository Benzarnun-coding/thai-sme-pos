// สมองกลาง (worker/brain.ts): the weekly analyses, what they changed, and a "run now" for owners.
import { useEffect, useState } from 'react';
import { HomeLogo, SiteNav } from './SiteNav.tsx';
import { useUi } from './ui.tsx';

interface Note { id: number; at: string; trigger: string; plan: string; applied: string; text: string }

export function BrainApp() {
  useEffect(() => { document.title = 'สมองกลาง'; }, []);
  const { toast } = useUi();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [choice, setChoice] = useState<{ focus: string[]; avoid: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/brain').then((r) => r.json()).then((j) => { setNotes(j.notes ?? []); setChoice(j.choice); }).catch((e) => toast(String(e), 'bad'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async () => {
    if (!confirm('ให้สมองกลางวิเคราะห์ตอนนี้? (ใช้ Claude ~1 นาที · ถ้าเปิดออโต้ "สมองกลางปรับเอง" จะปรับค่าตามที่สรุปด้วย และโพสต์ใน Discord)')) return;
    setBusy(true);
    try {
      const r = await fetch('/api/brain/run', { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      toast('วิเคราะห์เสร็จแล้ว', 'ok'); await load();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <div className="kb-page">
      <SiteNav current="/brain" />
      <header className="kb-head">
        <div className="row"><HomeLogo text="🧠" /><h1>สมองกลาง</h1></div>
        <p className="muted small">ทุกวันจันทร์หลังกฎรอบเช้า AI อ่านตัวเลขจริงทั้งสัปดาห์ (ยอด Page365 กำไร เทียบเป้า กลุ่มสินค้า ผลแอดทดสอบ คำสั่งทีมใน Discord) แล้วสรุป ดัน/พักกลุ่มสินค้าในงานแอดทดสอบ และปรับค่าในกรอบ (เกณฑ์ขยายงบ MER 3.4–4.4 · งบแอดทดสอบ 50–150 · ภาพ/วัน 6–12) · เรื่องราคา โปร สินค้าใหม่ บอกคนทำ · เปิด/ปิดการปรับเองที่หน้าตั้งค่า › ออโต้</p>
        {choice && <p className="small"><b>ตอนนี้:</b> ดันกลุ่ม {choice.focus.join(', ') || '–'} · พักกลุ่ม {choice.avoid.join(', ') || '–'}</p>}
        <button disabled={busy} onClick={run}>{busy ? 'กำลังวิเคราะห์…' : '🧠 วิเคราะห์ตอนนี้'}</button>
      </header>
      {!notes ? <div className="skeleton" style={{ height: 120 }} /> : !notes.length ? <p className="muted">ยังไม่มีบันทึก — รอบแรกคือวันจันทร์ หรือกด "วิเคราะห์ตอนนี้"</p> : notes.map((n) => (
        <section key={n.id} className="card">
          <div className="small muted">{new Date(n.at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} · {n.trigger.startsWith('manual') ? 'กดเอง' : 'ตามรอบ'}</div>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{n.text.replace(/<@\d+>/g, '').replace(/\*\*/g, '')}</pre>
        </section>
      ))}
    </div>
  );
}
