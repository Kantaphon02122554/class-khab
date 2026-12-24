// เลือกครูที่ว่างมาสอนแทน จากตารางสอน (เพดานตามแผนของปัน 12 ธ.ค. 2569)
//  - สอนแทนไม่เกิน 2 คาบ/วัน · รวมคาบสอนตัวเอง + สอนแทนไม่เกิน 6 คาบ/วัน
//  - ครูที่ไม่มีตารางสอนในระบบ ไม่ถูกเลือก (ไม่รู้ว่าว่างจริงไหม)
//  - เรียงคนที่สอนแทนเดือนนี้น้อยก่อน → กลุ่มสาระเดียวกัน → เคยสอนห้องนั้น → คาบวันนั้นน้อย
// ฟังก์ชันล้วน ไม่แตะฐานข้อมูล · ทดสอบ: node --test supabase/functions/_shared/subpick.test.ts
import { roomsOfLabel } from './teacher.ts';

export type Slot = { day: number; period: number; subject?: string | null; class?: string | null };
export type Teacher = { code_id: string; schedule: unknown };
export type PickOpts = {
  dow: number;                              // 1 = จันทร์ … 5 = ศุกร์
  absent: Iterable<string>;                 // ครูที่ไม่อยู่ทั้งวัน
  away?: Iterable<string>;                  // 'รหัสครู|คาบ' ที่ไม่ว่างเฉพาะคาบ (ขอคนสอนแทนไว้ หรือปฏิเสธคำขอนี้แล้ว)
  doubtful?: Iterable<string>;              // ครูที่อาจไม่อยู่ (ขอคนสอนแทนคาบอื่นวันนั้น) ยังเลือกได้แต่เรียงไว้ท้ายสุด
  taken?: { taker_id: string; period: number }[];   // คาบสอนแทนที่มีคนรับแล้วของวันนั้น
  monthCount?: Map<string, number>;         // จำนวนคาบสอนแทนของแต่ละคนในเดือนนี้
  maxSubPerDay?: number;
  maxLoadPerDay?: number;
};
export type Need = { period: number; subject?: string | null; class?: string | null };

const NOT_TEACHING = new Set(['พักกลางวัน']);
const slots = (s: unknown): Slot[] => (Array.isArray(s) ? s as Slot[] : []).filter((x) => x && Number.isInteger(Number(x.day)) && Number.isInteger(Number(x.period)) && !NOT_TEACHING.has(String(x.subject ?? '')));
// กลุ่มสาระจากรหัสวิชา เช่น ค31101 → ค (ไม่ใช่รหัส = ไม่มีกลุ่ม)
const group = (subject: unknown) => /^\s*([ก-ฮ])\d{5}/.exec(String(subject ?? ''))?.[1] ?? '';
const room = (label: unknown) => roomsOfLabel(label, new Set<string>())[0] ?? '';

/** คาบสอนของครูคนนั้นในวันที่ dow เรียงตามคาบ (คาบเดียวกันหลายแถว เช่น สอนรวมห้อง นับเป็นคาบเดียว) */
export function periodsOf(schedule: unknown, dow: number): Need[] {
  const by = new Map<number, Need>();
  for (const s of slots(schedule)) if (Number(s.day) === dow && !by.has(Number(s.period))) by.set(Number(s.period), { period: Number(s.period), subject: s.subject, class: s.class });
  return [...by.values()].sort((a, b) => a.period - b.period);
}

// สถานะของครูแต่ละคนในวันนั้น
function dayState(teachers: Teacher[], o: PickOpts) {
  const absent = new Set(o.absent);
  return teachers.filter((t) => !absent.has(t.code_id) && slots(t.schedule).length > 0).map((t) => {
    const all = slots(t.schedule);
    const own = new Set(all.filter((s) => Number(s.day) === o.dow).map((s) => Number(s.period)));
    return {
      code_id: t.code_id,
      own,
      sub: new Set((o.taken ?? []).filter((x) => x.taker_id === t.code_id).map((x) => x.period)),
      month: o.monthCount?.get(t.code_id) ?? 0,
      groups: new Set(all.map((s) => group(s.subject)).filter(Boolean)),
      rooms: new Set(all.map((s) => room(s.class)).filter(Boolean)),
    };
  });
}
type State = ReturnType<typeof dayState>[number];

function ranked(states: State[], need: Need, o: PickOpts): State[] {
  const away = new Set(o.away ?? []);
  const maxSub = o.maxSubPerDay ?? 2, maxLoad = o.maxLoadPerDay ?? 6;
  const g = group(need.subject), r = room(need.class);
  const doubt = new Set(o.doubtful ?? []);
  return states
    .filter((s) => !s.own.has(need.period) && !s.sub.has(need.period) && !away.has(s.code_id + '|' + need.period)
      && s.sub.size < maxSub && s.own.size + s.sub.size + 1 <= maxLoad)
    .sort((a, b) => Number(doubt.has(a.code_id)) - Number(doubt.has(b.code_id))
      || a.month - b.month
      || Number(b.groups.has(g)) - Number(a.groups.has(g))
      || Number(b.rooms.has(r)) - Number(a.rooms.has(r))
      || (a.own.size + a.sub.size) - (b.own.size + b.sub.size)
      || a.code_id.localeCompare(b.code_id));
}

/** ครูที่รับคาบเดียวได้ เรียงจากเหมาะที่สุด */
export function candidates(teachers: Teacher[], need: Need, o: PickOpts): string[] {
  return ranked(dayState(teachers, o), need, o).map((s) => s.code_id);
}

/**
 * จัดครูให้ทุกคาบที่ต้องการในวันเดียว โดยนับเพดานสะสมระหว่างจัด
 * คาบที่มีคนเลือกได้น้อยสุดจัดก่อน · คาบที่ไม่มีใครว่างได้ code_id = null
 */
export function assign(teachers: Teacher[], needs: Need[], o: PickOpts): { period: number; code_id: string | null }[] {
  const states = dayState(teachers, o);
  const out = new Map<number, string | null>();
  const left = [...needs];
  while (left.length) {
    const opts = left.map((n) => ({ n, list: ranked(states, n, o) })).sort((a, b) => a.list.length - b.list.length || a.n.period - b.n.period);
    const { n, list } = opts[0];
    const pick = list[0] ?? null;
    if (pick) { pick.sub.add(n.period); pick.month++; }
    out.set(n.period, pick?.code_id ?? null);
    left.splice(left.indexOf(n), 1);
  }
  return needs.map((n) => ({ period: n.period, code_id: out.get(n.period) ?? null }));
}
