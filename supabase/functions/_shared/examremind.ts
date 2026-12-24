// ข้อความเตือน "อีก 3 วันสอบ": รวมสอบจากปฏิทินโรงเรียน (ทุกห้อง) กับโพสต์แจ้งสอบของแต่ละห้อง เป็นหนึ่งข้อความต่อห้อง
// ฟังก์ชันล้วน · ทดสอบ: node --test supabase/functions/_shared/examremind.test.ts
export type ExamPost = { class_id: string; title: string; subject: string | null };
export type ExamNote = { class_id: string; title: string; body: string };

const BODY_MAX = 160;

/** วันที่ YYYY-MM-DD บวก n วัน */
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/**
 * events = ชื่อสอบในปฏิทินของวันนั้น (ใช้กับทุกห้องใน rooms) · posts = โพสต์แจ้งสอบของวันนั้น
 * ห้องที่ไม่มีทั้งสองอย่างไม่ได้ข้อความ
 */
export function examNotes(events: string[], posts: ExamPost[], rooms: Iterable<string>): ExamNote[] {
  const byRoom = new Map<string, string[]>();
  if (events.length) for (const r of rooms) byRoom.set(r, [...events]);
  for (const p of posts) {
    if (!byRoom.has(p.class_id)) byRoom.set(p.class_id, [...events]);
    const code = String(p.subject ?? '').trim().split(' ')[0];
    byRoom.get(p.class_id)!.push(code ? `${code}: ${p.title}` : p.title);
  }
  return [...byRoom].map(([class_id, items]) => {
    const shown = [...new Set(items)];
    const text = shown.slice(0, 3).join(' · ') + (shown.length > 3 ? ` และอีก ${shown.length - 3} รายการ` : '');
    return { class_id, title: `อีก 3 วันสอบ (${class_id})`, body: text.length > BODY_MAX ? text.slice(0, BODY_MAX - 1) + '…' : text };
  });
}
