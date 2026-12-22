import type { PeriodTimes } from './schedule.ts';

// คาบสอนของครูที่ "ถึงเวลาแจ้งเตือน" ตอนนี้ (ใช้กติกาเวลาเดียวกับห้อง: prev_end / fixed + catch-up)
// ดึงเฉพาะครูที่มีเครื่องรับแจ้งเตือน (teacher_push) — ถ้าไม่มีเลยจะไม่ query ตารางครู
export type TItem = { day: number; period: number; subject: string; class?: string; room?: string };
export type TSub = { code_id: string; endpoint: string; p256dh: string; auth: string };
export type TDue = { code_id: string; it: TItem; subs: TSub[] };
// subs = คาบสอนแทนที่มีคนรับแล้วของวันนี้: gone = 'รหัสครู|คาบ' ของครูที่ขอคนสอนแทน (ไม่ต้องแจ้ง) · add = คาบที่ครูผู้รับได้มา
export type TSubs = { gone: Set<string>; add: Map<string, TItem[]> };
export type TOpts = { times: PeriodTimes; mode: 'prev_end' | 'fixed'; lead: number; firstLead: number; catchup: number; skip: Set<string>; subs?: TSubs };

// deno-lint-ignore no-explicit-any
export async function teacherDue(db: any, dow: number, minutes: number, o: TOpts): Promise<TDue[]> {
  const { data: subs } = await db.from('teacher_push').select('code_id, endpoint, p256dh, auth');
  if (!subs || subs.length === 0) return [];
  const ids = [...new Set((subs as TSub[]).map((s) => s.code_id))];
  const { data: teachers } = await db.from('teachers').select('code_id, schedule').in('code_id', ids);
  const out: TDue[] = [];
  for (const t of (teachers ?? []) as { code_id: string; schedule: TItem[] }[]) {
    const day = (t.schedule ?? []).filter((x) => x.day === dow && !o.subs?.gone.has(t.code_id + '|' + x.period))
      .concat((o.subs?.add.get(t.code_id) ?? []).filter((a) => !(t.schedule ?? []).some((x) => x.day === dow && x.period === a.period)));
    for (const it of day) {
      if (o.skip.has(it.subject) || !o.times.start[it.period]) continue;
      const hasPrev = day.some((x) => x.period === it.period - 1);
      const at = o.mode === 'fixed'
        ? o.times.start[it.period] - o.lead
        : hasPrev ? o.times.end[it.period - 1] : o.times.start[it.period] - o.firstLead;
      const lag = minutes - at;
      if (lag >= 0 && lag <= o.catchup) out.push({ code_id: t.code_id, it, subs: (subs as TSub[]).filter((s) => s.code_id === t.code_id) });
    }
  }
  return out;
}
// ห้องที่ครูสั่งการบ้าน/ประกาศ/แจ้งสอบได้ = ห้องในตารางสอนของครู + ห้องที่รับสอนแทนไว้
// (แถว substitutes ที่ครูคนนี้เป็นผู้รับ ช่วง 7 วันก่อนถึง 14 วันข้างหน้า) — extra = ห้องที่ได้มาจากการสอนแทน
export const SUB_ROOM_BACK_DAYS = 7, SUB_ROOM_AHEAD_DAYS = 14;
// ชื่อห้องในตารางสอนครูหลายช่องมีชื่อโครงการต่อท้าย ("ม.4/2 talent", "ม.6/4 Gift.E", "ม.1/1 พิเศษ", "ม.2/3 MEP")
// แต่ห้องจริงในระบบ (classes.id) คือ "ม.4/2" · ห้องที่แยกกลุ่มภาษา (ม.5/9(JAP|KOR|CHI)) ครูบางคนลงไว้ทั้งห้องว่า "ม.5/9" = ทุกกลุ่ม
// → แปลงเป็นห้องจริงก่อนใช้เสมอ (เดิมเทียบตรงตัว ห้องโครงการพิเศษจึงหายจากรายการสั่งงานของครู 65 คน · แก้ 14 ธ.ค. 2569)
const ROOM_HEAD = /^ม\.\s*(\d+)\s*\/\s*(\d+)\s*(?:\(\s*(JAP|KOR|CHI)\s*\))?/i;
export function roomsOfLabel(label: unknown, known: Set<string>): string[] {
  const m = String(label ?? '').trim().match(ROOM_HEAD);
  if (!m) return [];
  const base = `ม.${m[1]}/${m[2]}`;
  if (m[3]) { const g = `${base}(${m[3].toUpperCase()})`; return known.size === 0 || known.has(g) ? [g] : []; }
  if (known.size === 0 || known.has(base)) return [base];
  return [...known].filter((c) => c.startsWith(base + '('));
}
// กลุ่มอื่นของห้องเดียวกัน: ม.4/9(JAP) → ม.4/9(KOR), ม.4/9(CHI) · ม.6/9 (id เดิมของกลุ่มจีน) → ม.6/9(JAP), ม.6/9(KOR)
export function siblingRooms(room: string, known: Set<string>): string[] {
  const base = room.replace(/\(.*\)$/, '');
  const all = [...known].filter((c) => c === base || c.startsWith(base + '('));
  return all.length > 1 ? all.filter((c) => c !== room) : [];
}
// deno-lint-ignore no-explicit-any
export async function knownRooms(db: any): Promise<Set<string>> {
  try {
    const { data } = await db.from('classes').select('id').limit(1000);
    return new Set(((data ?? []) as { id: string }[]).map((c) => c.id));
  } catch (e) { console.error('knownRooms', String(e).slice(0, 120)); return new Set(); }
}
// deno-lint-ignore no-explicit-any
export async function teacherRooms(db: any, tid: string, schedule: unknown): Promise<{ rooms: string[]; extra: string[] }> {
  const own = new Set<string>();
  const known = await knownRooms(db);
  type Slot = { room: string; day: number; period: number; subject: string };
  const groupSlots: Slot[] = [];
  for (const s of Array.isArray(schedule) ? schedule as { class?: unknown; day?: unknown; period?: unknown; subject?: unknown }[] : []) {
    for (const c of roomsOfLabel(s?.class, known)) {
      own.add(c);
      if (siblingRooms(c, known).length) groupSlots.push({ room: c, day: Number(s?.day), period: Number(s?.period), subject: String(s?.subject ?? '').trim() });
    }
  }
  // ห้องแยกกลุ่มภาษา: ตารางครูมักลงไว้กลุ่มเดียว ("ม.4/9(JAP)") ทั้งที่สอนรวมทั้งห้อง → นับกลุ่มอื่นด้วยถ้าคาบเดียวกันเรียนวิชาเดียวกัน
  // (ครูที่สอนเฉพาะกลุ่ม เช่น ภาษาเกาหลี วิชาไม่ตรงกับกลุ่มอื่น จึงไม่ได้ห้องเกิน)
  if (groupSlots.length) {
    try {
      const sib = [...new Set(groupSlots.flatMap((g) => siblingRooms(g.room, known)))];
      const { data } = await db.from('schedule_items').select('class_id, day, period, subject').in('class_id', sib).limit(1000);
      for (const it of (data ?? []) as { class_id: string; day: number; period: number; subject: string }[]) {
        if (groupSlots.some((g) => g.subject && g.day === it.day && g.period === it.period && String(it.subject ?? '').trim() === g.subject && siblingRooms(g.room, known).includes(it.class_id))) own.add(it.class_id);
      }
    } catch (e) { console.error('teacherRooms groups', String(e).slice(0, 120)); }
  }
  const day = (d: number) => new Date(Date.now() + 7 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const extra = new Set<string>();
  try {
    const { data } = await db.from('substitutes').select('class_id').eq('taker_id', tid).eq('cancelled', false)
      .gte('day', day(-SUB_ROOM_BACK_DAYS)).lte('day', day(SUB_ROOM_AHEAD_DAYS)).limit(200);
    for (const r of (data ?? []) as { class_id: string }[]) if (!own.has(r.class_id)) extra.add(r.class_id);
  } catch (e) { console.error('teacherRooms', String(e).slice(0, 120)); }
  const byRoom = (a: string, b: string) => a.localeCompare(b, 'th', { numeric: true });
  return { rooms: [...own, ...extra].sort(byRoom), extra: [...extra].sort(byRoom) };
}
