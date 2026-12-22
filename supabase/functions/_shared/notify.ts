import { sendPush, pushToPerson, type PushPayload } from './push.ts';

// แจ้งเตือนแบบบอกเนื้อหาจริง (ฟีเจอร์ข้อ 4): บอกครู วิชา หัวข้อ วันเวลา
// ผู้รับ (who) = เลขประจำตัวนักเรียน หรือ 'T:'+รหัสครู
// ห้ามใส่คะแนน/ข้อมูลส่วนตัวในข้อความ push (ขึ้นบนหน้าจอล็อก) ให้บอกว่า "กดดูในแอป" แทน
// (ศูนย์แจ้งเตือนในแอป ข้อ 5 ปันให้ตัดออก 13 ธ.ค. 2569 — ไม่มีตาราง notifications)

export type NoteKind = 'homework' | 'graded' | 'announce' | 'exam' | 'social' | 'swap' | 'smartschool' | 'gradefix' | 'food' | 'delivery' | 'quiz' | 'sub' | 'appt';
export type Note = { kind: NoteKind; title: string; body: string; url: string; tag?: string };

// ความยาวที่ปลอดภัย: Android ตัดหัวเรื่อง ~50 ตัว เนื้อหา ~2 บรรทัด (ขยายดูได้) · LINE/Telegram รับยาวกว่านี้มาก
export const PUSH_TITLE_MAX = 60, PUSH_BODY_MAX = 160;
export const cut = (s: string, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
// "14 ธ.ค. 2569 08:00 น." (เวลาไทย, พ.ศ.)
export function thDateTime(iso: string | Date, withTime = true): string {
  const d = new Date(typeof iso === 'string' ? iso : iso.getTime());
  if (Number.isNaN(d.getTime())) return '';
  const b = new Date(d.getTime() + 7 * 3600_000);
  const day = `${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear() + 543}`;
  if (!withTime) return day;
  return `${day} ${String(b.getUTCHours()).padStart(2, '0')}:${String(b.getUTCMinutes()).padStart(2, '0')} น.`;
}
// "ครูสมชาย วิชา ค31101 คณิตศาสตร์พื้นฐาน" (ไม่มีวิชา = ชื่อครูอย่างเดียว)
export const teacherHead = (teacher: string, subject?: string | null) => subject ? `${teacher} วิชา ${subject}` : teacher;

const payload = (n: Note): PushPayload => ({ title: cut(n.title, PUSH_TITLE_MAX), body: cut(n.body, PUSH_BODY_MAX), url: n.url, tag: n.tag });

// แจ้งคนเดียว: push ถึงทุกเครื่องของคนนั้น (key/secs = กันส่งรัว ดู push_allow)
// deno-lint-ignore no-explicit-any
export async function notifyPerson(db: any, who: string, n: Note, key?: string, secs = 0): Promise<void> {
  await pushToPerson(db, who, payload(n), key, secs);
}

// แจ้งทั้งห้อง: push ทุกเครื่องที่สมัครกับห้องนี้ (รวมเครื่องที่เข้าด้วยรหัสห้อง) คืนผลการส่ง
// deno-lint-ignore no-explicit-any
export async function notifyClass(db: any, classId: string, n: Note): Promise<{ sent: number; failed: number; removed: number } | null> {
  try {
    const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').eq('class_id', classId);
    if (!subs?.length) return { sent: 0, failed: 0, removed: 0 };
    return await sendPush(db, subs, payload(n));
  } catch (e) { console.error('push class', classId, String(e).slice(0, 120)); return null; }
}

// ประกาศ/แจ้งสอบจากครู: "ประกาศจากครูสมชาย วิชา ค31101" + หัวข้อ
export function teacherPostNote(a: { id: number; kind: string; title: string; teacher_name: string | null; subject: string | null; start_at?: string | null; due_at: string | null }): Note {
  if (a.kind === 'homework') return homeworkNote({ ...a, start_at: a.start_at ?? null });
  const head = teacherHead(a.teacher_name ?? 'ครู', a.subject);
  if (a.kind === 'exam') return { kind: 'exam', title: head, body: `แจ้งสอบ หัวข้อ ${a.title}${a.due_at ? ' สอบ ' + thDateTime(a.due_at) : ''}`, url: `./?hw=${a.id}`, tag: `ann-${a.id}` };
  return { kind: 'announce', title: 'ประกาศจาก' + head, body: a.title, url: `./?hw=${a.id}`, tag: `ann-${a.id}` };
}

// ข้อความแจ้งเตือน "การบ้านใหม่" (ใช้ร่วมกับ homework-remind ตอนถึงเวลาเริ่มแจ้ง)
export function homeworkNote(a: { id: number; title: string; teacher_name: string | null; subject: string | null; start_at: string | null; due_at: string | null }) {
  const when = a.start_at && a.due_at ? ` ทำได้ ${thDateTime(a.start_at)} ถึง ${thDateTime(a.due_at)}` : a.due_at ? ` ส่งภายใน ${thDateTime(a.due_at)}` : '';
  return { kind: 'homework' as const, title: teacherHead(a.teacher_name ?? 'ครู', a.subject), body: `ลงการบ้าน หัวข้อ ${a.title}${when}`, url: `./?hw=${a.id}`, tag: `hw-${a.id}` };
}
