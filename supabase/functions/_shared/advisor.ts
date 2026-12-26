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

// ผลจาก GET /classes/homerooms ของ Smart School → แถว homeroom_teachers
// จับคู่ครูด้วย teacher_code ก่อน แล้วค่อย email_hash · keep = ห้องที่แอดมินตั้งเองของภาคนี้ (ห้ามทับ) · รูปแบบไม่ตรงเอกสาร = null (ไม่เขียนอะไรเลย)
// deno-lint-ignore no-explicit-any
// missing = ครูที่จับคู่ไม่ได้ บอกแค่ห้องกับสาเหตุ: no_link = Smart School ไม่ส่งรหัสครูหรืออีเมลมา · no_code = รู้จักอีเมลแต่ยังไม่ผูกรหัสครู (unlinked) · unknown = ไม่มีครูคนนี้ใน ClassKhab
// total = ห้องทั้งหมดที่ Smart School ส่งมา · empty = ห้องที่ยังไม่ได้ตั้งที่ปรึกษา · skipped = ชื่อห้องไม่ใช่แบบ ม.1/1
export function parseHomerooms(body: any, codes: Set<string>, byHash: Map<string, string>, keep: (term: string) => Set<string>, unlinked: Set<string> = new Set()) {
  const b = body?.data && !Array.isArray(body.data) ? body.data : body, year = Number(b?.academic_year), t = Number(b?.term);
  if (!Number.isInteger(year) || ![1, 2, 3].includes(t) || !Array.isArray(b?.items)) return null;
  const y = year < 2400 ? year + 543 : year;
  if (y < 2560 || y > 2599) return null;
  const term = `${y}/${t}`, skip = keep(term), rows = new Map<string, Homeroom>(), rooms = new Set<string>();
  const missing: { class_id: string; why: 'no_link' | 'no_code' | 'unknown' }[] = [];
  let unmatched = 0, kept = 0, empty = 0, skipped = 0;
  for (const it of b.items) {
    const c = baseRoom(typeof it?.class === 'string' ? it.class.trim() : '');
    if (!/^ม\.[1-6]\/\d{1,2}$/.test(c) || !Array.isArray(it.teachers)) { skipped++; continue; }
    if (!it.teachers.length) { empty++; continue; }
    if (skip.has(c)) { kept++; continue; }
    for (const x of it.teachers.slice(0, 6)) {
      const code = codes.has(x?.teacher_code) ? x.teacher_code as string : byHash.get(String(x?.email_hash ?? ''));
      if (!code) {
        unmatched++;
        missing.push({ class_id: c, why: unlinked.has(String(x?.email_hash ?? '')) ? 'no_code' : x?.teacher_code || x?.email_hash ? 'unknown' : 'no_link' });
        continue;
      }
      rooms.add(c); rows.set(c + '|' + code, { class_id: c, code_id: code, term, source: 'ss' });
    }
  }
  return { term, rooms: [...rooms], rows: [...rows.values()], unmatched, kept, missing, total: b.items.length, empty, skipped };
}

export type DayAtt = { status: string; late: number; absent30: number; pending: boolean; leave: string | null; early: string | null };   // leave = ใบลาทั้งวันที่อนุมัติแล้ว · early = เวลาขอกลับก่อนที่อนุมัติแล้ว
const DAY = ['PRESENT', 'LATE', 'ABSENT', 'SICK_LEAVE', 'PERSONAL_LEAVE', 'SCHOOL_ACTIVITY', 'EXCUSED'];   // API.md 7.2 (v1.24.0)
// ห้ามเข้ารหัสเครื่องหมาย / ในชื่อห้อง: Apache ตอบ 404 เมื่อ URL มี %2F
export const roomPath = (room: string) => room.split('/').map(encodeURIComponent).join('/');
// ผลจาก GET /classes/{room}/attendance → เลขประจำตัว → สถานะวันนี้ · รูปแบบไม่ตรงเอกสาร = null · สถานะที่ไม่รู้จัก = NO_DATA
// deno-lint-ignore no-explicit-any
export function parseDay(body: any, date: string): Map<string, DayAtt> | null {
  const b = body?.data && !Array.isArray(body.data) ? body.data : body;
  if (!Array.isArray(b?.students) || b.date !== date) return null;
  const num = (v: unknown) => Math.min(999, Math.max(0, Math.trunc(Number(v)) || 0));
  const out = new Map<string, DayAtt>();
  for (const x of b.students) if (x?.student_code != null) out.set(String(x.student_code), { status: DAY.includes(x.status) ? x.status : 'NO_DATA', late: num(x.late_minutes), absent30: num(x.absent_30d), pending: x.leave_pending === true, leave: ['SICK_LEAVE', 'PERSONAL_LEAVE'].includes(x.approved_leave) ? x.approved_leave : null, early: /^\d{2}:\d{2}$/.test(x.early_leave_time ?? '') ? x.early_leave_time : null });
  return out;
}

export type Hw = { id: number; class_id: string; title: string; subject: string | null; due_at: string };
// งานค้างต่อคน: เลยกำหนดแล้ว ไม่ได้ส่งในแอป และครูไม่ได้ติ๊กว่าส่งแล้ว/ส่งช้า
// นับเฉพาะงานที่นักเรียนเห็นและส่งได้ คือของห้องตัวเอง (groupOf = ห้องจริงในแอป เช่น ม.6/9(JAP)) · คนที่ยังไม่มีในแอปนับงานห้องตามทะเบียน
export function missingWork(hw: Hw[], students: string[], groupOf: Map<string, string>, done: Set<string>): Map<string, Hw[]> {
  const out = new Map<string, Hw[]>();
  for (const s of students) {
    const g = groupOf.get(s);
    out.set(s, hw.filter((h) => {
      const base = baseRoom(h.class_id), own = g && baseRoom(g) === base ? g : base;
      return h.class_id === own && !done.has(h.id + '|' + s);
    }));
  }
  return out;
}
