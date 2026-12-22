// ตัวช่วยเรื่องเวลา (Asia/Bangkok) และข้อความตาราง ใช้ร่วมกันทุกฟังก์ชัน

// เวลาเริ่มคาบ (นาทีนับจาก 00:00) และข้อความเวลา
export const PERIOD_START: Record<number, number> = {
  1: 8 * 60 + 20, 2: 9 * 60 + 15, 3: 10 * 60 + 20, 4: 11 * 60 + 15, 5: 12 * 60 + 10,
  6: 13 * 60 + 5, 7: 14 * 60, 8: 14 * 60 + 55, 9: 15 * 60 + 50, 10: 16 * 60 + 45,
};
// เวลาจบคาบ (นาทีนับจาก 00:00)
export const PERIOD_END: Record<number, number> = {
  1: 9 * 60 + 10, 2: 10 * 60 + 5, 3: 11 * 60 + 10, 4: 12 * 60 + 5, 5: 13 * 60,
  6: 13 * 60 + 55, 7: 14 * 60 + 50, 8: 15 * 60 + 45, 9: 16 * 60 + 40, 10: 17 * 60 + 35,
};
export const PERIOD_LABEL: Record<number, string> = {
  1: '08:20', 2: '09:15', 3: '10:20', 4: '11:15', 5: '12:10',
  6: '13:05', 7: '14:00', 8: '14:55', 9: '15:50', 10: '16:45',
};

// เวลาคาบ ณ วันที่กำหนด: เวลาปกติ + ทับด้วยตาราง period_schedules ที่ครอบคลุมวันนั้น (ถ้ามี)
export type PeriodTimes = { start: Record<number, number>; end: Record<number, number>; label: Record<number, string> };
export const DEFAULT_TIMES: PeriodTimes = { start: PERIOD_START, end: PERIOD_END, label: PERIOD_LABEL };
const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
// deno-lint-ignore no-explicit-any
export async function periodTimes(db: any, date: string): Promise<PeriodTimes> {
  const { data } = await db.from('period_schedules').select('times').lte('start_date', date).gte('end_date', date)
    .order('id', { ascending: false }).limit(1).maybeSingle();
  return applyOverride(data?.times);
}
export function applyOverride(times: Record<string, [string, string]> | null | undefined): PeriodTimes {
  if (!times) return DEFAULT_TIMES;
  const t: PeriodTimes = { start: { ...PERIOD_START }, end: { ...PERIOD_END }, label: { ...PERIOD_LABEL } };
  for (const [p, v] of Object.entries(times)) {
    const n = Number(p);
    if (!Array.isArray(v) || !/^\d{2}:\d{2}$/.test(v[0]) || !/^\d{2}:\d{2}$/.test(v[1]) || !(n >= 1 && n <= 10)) continue;
    t.start[n] = toMin(v[0]); t.end[n] = toMin(v[1]); t.label[n] = v[0];
  }
  return t;
}
export const DAY_TH: Record<number, string> = {
  1: 'จันทร์', 2: 'อังคาร', 3: 'พุธ', 4: 'พฤหัสบดี', 5: 'ศุกร์', 6: 'เสาร์', 7: 'อาทิตย์',
};

export type Item = {
  period: number;
  subject: string;
  subject_name?: string | null;
  room: string | null;
  teacher: string | null;
};

// วัน(1=จันทร์..7=อาทิตย์) วันที่ YYYY-MM-DD และนาทีของวัน ในเวลาไทย
export function bangkok(t: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short',
    }).formatToParts(t).map((x) => [x.type, x.value]),
  );
  const dow = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[p.weekday];
  return { dow, date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// คืนข้อความโน้ตวันหยุด (หรือ '' ถ้าไม่มีโน้ต) ถ้าวันนั้นเป็นวันหยุด ไม่ใช่ -> null
// deno-lint-ignore no-explicit-any
export async function holidayNote(db: any, date: string): Promise<string | null> {
  const { data } = await db.from('holidays').select('note').eq('date', date).maybeSingle();
  return data ? (data.note ?? '') : null;
}

export function isReal(it: { subject: string }) {
  return it.subject !== 'พักกลางวัน';
}

export function describe(it: Item): string {
  const parts = [it.subject_name ? `${it.subject_name} (${it.subject})` : it.subject];
  if (it.room && it.room !== '-') parts.push(`ห้อง ${it.room}`);
  if (it.teacher && it.teacher !== '-') parts.push(it.teacher);
  return parts.join(' | ');
}

// ตารางทั้งวัน (ข้ามบรรทัดพักกลางวัน)
export function formatDay(classId: string, dow: number, items: Item[], heading = 'ตาราง'): string {
  const rows = items.filter(isReal).sort((a, b) => a.period - b.period)
    .map((it) => `${PERIOD_LABEL[it.period]} คาบ ${it.period}: ${describe(it)}`);
  if (rows.length === 0) return `${classId} วัน${DAY_TH[dow]} ไม่มีคาบเรียน`;
  return `${heading} ${classId} วัน${DAY_TH[dow]}\n${rows.join('\n')}`;
}

// ดึงตารางของห้อง ณ วันที่กำหนด
// deno-lint-ignore no-explicit-any
export async function dayItems(db: any, classId: string, dow: number): Promise<Item[]> {
  const { data } = await db.from('schedule_items')
    .select('period, subject, subject_name, room, teacher').eq('class_id', classId).eq('day', dow);
  return (data ?? []) as Item[];
}
