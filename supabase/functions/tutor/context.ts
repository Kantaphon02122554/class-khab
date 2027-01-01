// ดึงข้อมูลของห้องให้น้องคาบ (ตารางวันนี้/พรุ่งนี้ การบ้านและสอบ 7 วัน ประกาศ วันหยุด 14 วัน) เก็บไว้ 5 นาทีต่อห้องในหน่วยความจำ
// เลือกเฉพาะคอลัมน์ที่ไม่ระบุตัวคน ส่วนชื่อครูใช้เพื่อ "ตัดออก" จากข้อความเท่านั้น
import { bangkok, DAY_TH, dayItems, holidayNote, isReal, periodTimes } from '../_shared/schedule.ts';
import { type ClassContext, contextBlock, type Day, dueText } from './prompt.ts';

const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

// ตัวช่วยเรื่องตารางกลืน error ทิ้ง: ห่อ db ให้โยนทันที จะได้ไม่เอาข้อมูลว่างไปตอบว่า "ไม่มี" แล้วแคชไว้
// deno-lint-ignore no-explicit-any
export const chain = (q: any): any => new Proxy(q, {
  get: (t, p) => {
    if (p === 'then') {
      // deno-lint-ignore no-explicit-any
      return (ok: any, no: any) => new Promise((res, rej) => t.then(res, rej)).then((r: any) => { if (r.error) throw new Error('context query ' + r.error.code); return r; }).then(ok, no);
    }
    return typeof t[p] === 'function' ? (...a: unknown[]) => chain(t[p](...a)) : t[p];
  },
});

export const COLS = 'id, kind, title, subject, due_date, due_at, start_at, ai_mode, teacher_name';

// ตารางหนึ่งวันของห้อง (วันหยุด คาบจริง สอนแทน) · เติมชื่อครูที่เจอลง teachers ไว้ตัดออกจากข้อความ
// deno-lint-ignore no-explicit-any
export async function dayInfo(db: any, classId: string, date: string, label: string, subs: any[], teachers: string[]): Promise<Day> {
  const dow = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
  const [holiday, items, times] = await Promise.all([holidayNote(db, date), dayItems(db, classId, dow), periodTimes(db, date)]);
  for (const it of items) if (it.teacher) teachers.push(it.teacher);
  return {
    label, date, holiday,
    lessons: items.filter(isReal).sort((a, b) => a.period - b.period).map((it) => {
      const sub = subs.find((s) => s.day === date && s.period === it.period);
      return { time: times.label[it.period], period: it.period, subject: it.subject_name || it.subject, room: it.room, ...(sub ? { note: sub.taker_id ? 'มีครูสอนแทน' : 'ครูประจำไม่ว่าง รอครูสอนแทน' } : {}) };
    }),
  };
}

// ตัดรายการที่ถูกรายงานหรือยังไม่ถึงเวลาแจ้ง
// deno-lint-ignore no-explicit-any
export async function visibleRows(db: any, rows: any[], now: Date): Promise<any[]> {
  if (!rows.length) return [];
  const { data } = await db.from('announcement_reports').select('announcement_id').in('announcement_id', rows.map((a) => a.id));
  // deno-lint-ignore no-explicit-any
  const reported = new Set((data ?? []).map((r: any) => r.announcement_id));
  const nowIso = now.toISOString();
  return rows.filter((a) => !reported.has(a.id) && (!a.start_at || a.start_at <= nowIso || Date.parse(a.start_at) <= now.getTime()));
}

// deno-lint-ignore no-explicit-any
export async function studentContext(raw: any, classId: string, now = new Date()): Promise<string> {
  const db = { from: (table: string) => chain(raw.from(table)) };
  const hit = cache.get(classId);
  if (hit && now.getTime() - hit.at < TTL) return hit.text;

  const today = bangkok(now).date, teachers: string[] = [];
  const dates = [today, addDays(today, 1)];
  const { data: subs } = await db.from('substitutes').select('day, period, taker_id').eq('class_id', classId).eq('cancelled', false).in('day', dates);
  const days: Day[] = [];
  for (const [i, date] of dates.entries()) {
    const dow = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    days.push(await dayInfo(db, classId, date, `${i ? 'พรุ่งนี้' : 'วันนี้'} วัน${DAY_TH[dow]}`, subs ?? [], teachers));
  }

  const [{ data: dueRows }, { data: newsRows }, { data: off }] = await Promise.all([
    db.from('announcements').select(COLS).eq('class_id', classId).in('kind', ['homework', 'exam']).gte('due_date', today).lte('due_date', addDays(today, 7)).order('due_date').limit(20),
    db.from('announcements').select(COLS).eq('class_id', classId).eq('kind', 'announce').gte('created_at', new Date(now.getTime() - 14 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(15),
    db.from('holidays').select('date, note').gt('date', today).lte('date', addDays(today, 14)).order('date').limit(8),
  ]);
  // deno-lint-ignore no-explicit-any
  const all: any[] = [...(dueRows ?? []), ...(newsRows ?? [])];
  const shown = new Set((await visibleRows(db, all, now)).map((a) => a.id));
  // deno-lint-ignore no-explicit-any
  const visible = (a: any) => shown.has(a.id);
  for (const a of all) if (a.teacher_name) teachers.push(a.teacher_name);

  const ctx: ClassContext = {
    teachers, days,
    // deno-lint-ignore no-explicit-any
    due: (dueRows ?? []).filter(visible).slice(0, 8).map((a: any) => ({ kind: a.kind, title: a.title, subject: a.subject, date: a.due_date, mode: a.ai_mode })),
    // deno-lint-ignore no-explicit-any
    news: (newsRows ?? []).filter(visible).slice(0, 5).map((a: any) => a.title),
    holidays: off ?? [],
  };
  const text = contextBlock(ctx);
  if (cache.size > 200) cache.clear();
  cache.set(classId, { at: now.getTime(), text });
  return text;
}

// งานที่นักเรียนคนนี้ติ๊กว่าทำแล้วหรือส่งแล้ว (เครื่องส่งมาเป็นเลขประกาศ) · อ่านชื่องานจากของห้องตัวเองเท่านั้น และไม่ปนกับแคชของห้อง
// deno-lint-ignore no-explicit-any
export async function doneBlock(raw: any, classId: string, ids: unknown, now = new Date()): Promise<string> {
  const list = Array.isArray(ids) ? [...new Set(ids.filter((n): n is number => Number.isInteger(n) && n > 0))].slice(0, 50) : [];
  if (!list.length) return '';
  const db = { from: (table: string) => chain(raw.from(table)) };
  const [{ data: rows }, { data: own }] = await Promise.all([
    db.from('announcements').select(COLS).eq('class_id', classId).in('id', list).in('kind', ['homework', 'exam']).gte('due_date', bangkok(now).date).order('due_date').limit(20),
    db.from('schedule_items').select('teacher').eq('class_id', classId),
  ]);
  const shown = await visibleRows(db, rows ?? [], now);
  // deno-lint-ignore no-explicit-any
  const teachers: string[] = [...(own ?? []).map((r: any) => r.teacher), ...shown.map((a) => a.teacher_name)].filter(Boolean);
  const lines = shown.map((a) => dueText({ kind: a.kind, title: a.title, subject: a.subject, date: a.due_date, mode: 'explain' }, teachers));
  return lines.length ? `<done>\n${lines.join('\n').slice(0, 900)}\n</done>` : '';
}
