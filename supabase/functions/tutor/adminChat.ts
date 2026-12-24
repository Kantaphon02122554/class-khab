// น้องคาบของแอดมิน: ตัวเลขของระบบน้องคาบเอง และปุ่มพาไปส่วนต่างๆ ของหน้าแอดมิน · อ่านอย่างเดียว ไม่เขียนอะไร
import { bangkok, holidayNote } from '../_shared/schedule.ts';
import { addDays } from './context.ts';
import { SUMMARY_DEFAULT, SUMMARY_FROM, SUMMARY_TO } from './remind.ts';
import { usageFacts } from './adminfacts.ts';

// คีย์ต้องตรงกับ AI_SECTIONS ใน admin.html (มีเทสต์ตรวจ)
export const ADMIN_SECTIONS: Record<string, string> = {
  rooms: 'ห้องและข้อความ', bans: 'ผู้ถูกระงับ',
  holidays: 'ตั้งวันหยุดหรือกิจกรรม', live: 'ถ่ายทอดสด', content: 'ข้อมูลในระบบ', visits: 'ผู้ใช้ต่อวัน',
  appointments: 'นัดนักเรียน', substitutes: 'สอนแทน', quizzes: 'ควิซ',
  logins: 'บัญชีที่ล็อกอินแล้ว', login_gaps: 'นักเรียนที่ยังเข้าระบบไม่ได้', ndlp: 'คำขอผูกอีเมล', push: 'เครื่องที่เปิดแจ้งเตือน', cut_accounts: 'ตัดการเข้าสู่ระบบ',
  status: 'เช็กสดทุกส่วน', storage: 'พื้นที่เซิร์ฟเวอร์', ai_reports: 'คำตอบ AI ที่ถูกรายงาน', ai_switch: 'เปิดปิดแชตบอท',
  food: 'ร้านอาหาร', market: 'ร้านนักเรียน', games: 'เกม', open_chat: 'โอเพ่นแชท', chat_reports: 'รายงานแชท', videos: 'คลิปรออนุมัติ', library: 'คลังชีท',
};

export const OPEN_SECTION_TOOL = {
  name: 'open_section',
  description: 'แสดงปุ่มให้แอดมินกดไปส่วนนั้นของหน้าแอดมิน (ไม่ได้เปิดหรือแก้อะไรเอง) · ' + Object.entries(ADMIN_SECTIONS).map(([k, v]) => `${k}=${v}`).join(', '),
  input_schema: { type: 'object', properties: { section: { type: 'string', enum: Object.keys(ADMIN_SECTIONS) } }, required: ['section'] },
};

export function adminPage(input: unknown): { key: string; label: string } | null {
  const key = String((input as { section?: unknown } | null)?.section ?? '');
  return Object.hasOwn(ADMIN_SECTIONS, key) ? { key, label: ADMIN_SECTIONS[key] } : null;
}

// อ่านทีละ 1000 แถว (เพดานต่อคำขอของฐานข้อมูล) · อ่านไม่ได้ให้โยน error ไม่คืน 0
// deno-lint-ignore no-explicit-any
async function rowsOf(query: () => any): Promise<any[]> {
  const out = [];
  for (let i = 0; i < 20_000; i += 1000) {
    const { data, error } = await query().range(i, i + 999);
    if (error) throw new Error('rows ' + error.code);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function countOf(query: any): Promise<number> {
  const { count, error } = await query;
  if (error || typeof count !== 'number') throw new Error('count');
  return count;
}

// deno-lint-ignore no-explicit-any
export async function nongkhabStats(db: any, now: Date) {
  const { dow, date, minutes } = bangkok(now);
  const count = (table: string, col: string) => db.from(table).select(col, { count: 'exact', head: true });
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();

  const days = await Promise.all(Array.from({ length: 7 }, (_, i) => addDays(date, i - 6)).map(async (day) =>
    ({ day, rows: await rowsOf(() => db.from('tutor_usage').select('student_id, n, tokens').eq('day', day).order('student_id')) })));

  const [pending, overdue, sent7] = await Promise.all([
    countOf(count('tutor_reminders', 'id').is('sent_at', null).gte('at', now.toISOString())),
    countOf(count('tutor_reminders', 'id').is('sent_at', null).lt('at', before(10 * 60_000))),
    countOf(count('tutor_reminders', 'id').gte('sent_at', before(7 * 86_400_000))),
  ]);

  // สรุปเช้า: ห้องที่ควรได้คิดแบบเดียวกับ tutor-remind (ห้องที่มีเครื่องรับแจ้งเตือนของคนที่ไม่ได้ปิด)
  const [done, written, blank, off, subs, holiday] = await Promise.all([
    rowsOf(() => db.from('tutor_summary_sent').select('class_id').eq('day', date).order('class_id').order('slot')),
    countOf(count('tutor_summary', 'class_id').eq('day', date)),
    countOf(count('tutor_summary', 'class_id').eq('day', date).eq('body', '')),
    rowsOf(() => db.from('tutor_summary_pref').select('student_id').eq('enabled', false).order('student_id')),
    rowsOf(() => db.from('push_subscriptions').select('class_id, student_id').order('endpoint')),
    holidayNote(db, date),
  ]);
  const only = new Set((Deno.env.get('TUTOR_SUMMARY_CLASSES') ?? '').split(',').map((c) => c.trim()).filter(Boolean));
  const stopped = new Set(off.map((p) => p.student_id));
  const expected = new Set(subs.filter((s) => s.class_id && (!only.size || only.has(s.class_id)) && !stopped.has(s.student_id)).map((s) => s.class_id)).size;

  const [student, teacher, admin] = await Promise.all(['student', 'teacher', 'admin'].map((role) => countOf(count('ai_reports', 'id').eq('status', 'open').eq('role', role))));
  const sw = await db.from('tutor_switch').select('enabled').eq('id', 1).maybeSingle();
  if (sw.error) throw new Error('switch');

  return usageFacts({
    enabled: sw.data?.enabled !== false,
    days,
    reminders: { pending, sent7, overdue },
    summary: {
      system_on: Deno.env.get('TUTOR_SUMMARY') !== '0', school_day: dow <= 5 && holiday === null, minutes_now: minutes,
      expected, done: new Set(done.map((r) => r.class_id)).size, written, blank, turned_off: stopped.size,
      window: `เวลาเริ่มต้น ${SUMMARY_DEFAULT} นักเรียนตั้งได้ ${SUMMARY_FROM}–${SUMMARY_TO}`,
    },
    reports: { student, teacher, admin },
  });
}
