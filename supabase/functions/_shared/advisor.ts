// กติกาของหน้าครูที่ปรึกษา (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล ทดสอบด้วย node ได้)

// ห้องตามทะเบียน: กลุ่มภาษา ม.4/9(JAP) อยู่ห้องเดียวกับ ม.4/9
export const baseRoom = (c: string) => c.replace(/\([A-Z]{2,4}\)$/, '');

// ภาคเรียนตามปฏิทิน (เวลาไทย): ภาค 1 = พ.ค.–ต.ค. · ภาค 2 = พ.ย.–เม.ย.
export function termOf(now: Date): string {
  const d = new Date(now.getTime() + 7 * 3600_000), y = d.getUTCFullYear() + 543, m = d.getUTCMonth() + 1;
  return m >= 5 && m <= 10 ? `${y}/1` : m >= 11 ? `${y}/2` : `${y - 1}/2`;
}

export type Homeroom = { class_id: string; code_id: string; term: string; source: string };
// ครูที่ปรึกษาที่ใช้อยู่: ปีการศึกษาเดียวกัน เอาภาคล่าสุดที่มีข้อมูลของแต่ละห้อง (ขึ้นภาค 2 แล้วยังไม่ได้ตั้งใหม่ ใช้ของภาค 1 ต่อ)
export function activeHomerooms(rows: Homeroom[], term: string): Homeroom[] {
  const year = term.slice(0, 4), last = new Map<string, string>();
  const ok = rows.filter((r) => r.term.slice(0, 4) === year && r.term <= term);
  for (const r of ok) if (r.term > (last.get(r.class_id) ?? '')) last.set(r.class_id, r.term);
  return ok.filter((r) => r.term === last.get(r.class_id));
}

export type Hw = { id: number; class_id: string; title: string; subject: string | null; due_at: string };
// งานค้างต่อคน: เลยกำหนดแล้ว ไม่ได้ส่งในแอป และครูไม่ได้ติ๊กว่าส่งแล้ว/ส่งช้า
// งานที่สั่งเฉพาะกลุ่มภาษา นับเฉพาะนักเรียนในกลุ่มนั้น (groupOf = ห้องจริงในตาราง students)
export function missingWork(hw: Hw[], students: string[], groupOf: Map<string, string>, done: Set<string>): Map<string, Hw[]> {
  const out = new Map<string, Hw[]>();
  for (const s of students) {
    const g = groupOf.get(s);
    out.set(s, hw.filter((h) => (h.class_id === baseRoom(h.class_id) || h.class_id === g) && !done.has(h.id + '|' + s)));
  }
  return out;
}
