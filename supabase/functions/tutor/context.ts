// ดึงข้อมูลของห้องให้น้องคาบ (ตารางวันนี้/พรุ่งนี้ การบ้านและสอบ 7 วัน ประกาศ วันหยุด 14 วัน) เก็บไว้ 5 นาทีต่อห้องในหน่วยความจำ
// เลือกเฉพาะคอลัมน์ที่ไม่ระบุตัวคน ส่วนชื่อครูใช้เพื่อ "ตัดออก" จากข้อความเท่านั้น
import { bangkok, DAY_TH, dayItems, holidayNote, isReal, periodTimes } from '../_shared/schedule.ts';
import { type ClassContext, contextBlock, type Day } from './prompt.ts';

const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

// ตัวช่วยเรื่องตารางกลืน error ทิ้ง: ห่อ db ให้โยนทันที จะได้ไม่เอาข้อมูลว่างไปตอบว่า "ไม่มี" แล้วแคชไว้
// deno-lint-ignore no-explicit-any
const chain = (q: any): any => new Proxy(q, {
  get: (t, p) => {
    if (p === 'then') {
      // deno-lint-ignore no-explicit-any
      return (ok: any, no: any) => new Promise((res, rej) => t.then(res, rej)).then((r: any) => { if (r.error) throw new Error('context query ' + r.error.code); return r; }).then(ok, no);
    }
    return typeof t[p] === 'function' ? (...a: unknown[]) => chain(t[p](...a)) : t[p];
  },
});

// deno-lint-ignore no-explicit-any
export async function studentContext(raw: any, classId: string, now = new Date()): Promise<string> {
  const db = { from: (table: string) => chain(raw.from(table)) };
  const hit = cache.get(classId);
  if (hit && now.getTime() - hit.at < TTL) return hit.text;

  const today = bangkok(now).date, nowIso = now.toISOString(), teachers: string[] = [];
  const dates = [today, addDays(today, 1)];
  const { data: subs } = await db.from('substitutes').select('day, period, taker_id').eq('class_id', classId).eq('cancelled', false).in('day', dates);
  const days: Day[] = [];
  for (const [i, date] of dates.entries()) {
    const dow = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    const [holiday, items, times] = await Promise.all([holidayNote(db, date), dayItems(db, classId, dow), periodTimes(db, date)]);
    for (const it of items) if (it.teacher) teachers.push(it.teacher);
    days.push({
      label: `${i ? 'พรุ่งนี้' : 'วันนี้'} วัน${DAY_TH[dow]}`, date, holiday,
      lessons: items.filter(isReal).sort((a, b) => a.period - b.period).map((it) => {
        // deno-lint-ignore no-explicit-any
        const sub = (subs ?? []).find((s: any) => s.day === date && s.period === it.period);
        return { time: times.label[it.period], period: it.period, subject: it.subject_name || it.subject, room: it.room, ...(sub ? { note: sub.taker_id ? 'มีครูสอนแทน' : 'ครูประจำไม่ว่าง รอครูสอนแทน' } : {}) };
      }),
    });
  }

  const cols = 'id, kind, title, subject, due_date, due_at, start_at, ai_mode, teacher_name';
  const [{ data: dueRows }, { data: newsRows }, { data: off }] = await Promise.all([
    db.from('announcements').select(cols).eq('class_id', classId).in('kind', ['homework', 'exam']).gte('due_date', today).lte('due_date', addDays(today, 7)).order('due_date').limit(20),
    db.from('announcements').select(cols).eq('class_id', classId).eq('kind', 'announce').gte('created_at', new Date(now.getTime() - 14 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(15),
    db.from('holidays').select('date, note').gt('date', today).lte('date', addDays(today, 14)).order('date').limit(8),
  ]);
  // deno-lint-ignore no-explicit-any
  const all: any[] = [...(dueRows ?? []), ...(newsRows ?? [])];
  const { data: reports } = all.length ? await db.from('announcement_reports').select('announcement_id').in('announcement_id', all.map((a) => a.id)) : { data: [] };
  // deno-lint-ignore no-explicit-any
  const reported = new Set((reports ?? []).map((r: any) => r.announcement_id));
  // deno-lint-ignore no-explicit-any
  const visible = (a: any) => !reported.has(a.id) && (!a.start_at || a.start_at <= nowIso || Date.parse(a.start_at) <= now.getTime());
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
