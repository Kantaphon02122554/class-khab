// ข้อมูลเพิ่มที่ Khabind เช็กให้นักเรียนได้ · อ่านอย่างเดียว
// ห้องว่างกับควิซเป็นข้อความให้ AI อ่าน · ของหาย นัดครู และคำขอ ปพ.1/แก้ 0 ร มส. มีชื่อคนหรือผลการเรียนได้
// จึงส่งเป็นการ์ดให้เครื่องนักเรียนเท่านั้น AI เห็นแค่จำนวน · เลขประจำตัวและห้องมาจากโทเค็น AI เลือกไม่ได้
import { bangkok, DAY_TH, type PeriodTimes, periodTimes } from '../_shared/schedule.ts';
import { chain } from './context.ts';
import { scrub } from './prompt.ts';

export type InfoCard = { type: 'info'; kind: string; items: { at?: string; date?: string; text: string }[] };
export type Info = { content: string; card?: InfoCard };

const KINDS = ['free_rooms', 'quizzes', 'lost_found', 'appointments', 'requests'];

export const INFO_TOOL = {
  name: 'get_info',
  description: 'เช็กข้อมูลในแอปให้นักเรียน · free_rooms=ห้องว่าง หรือห้องที่ระบุว่างคาบไหน · quizzes=ควิซจากครูที่ยังไม่ได้ทำ · lost_found=ของหายที่มีคนเก็บได้ · appointments=นัดกับครู · requests=สถานะคำขอ ปพ.1 และแก้ 0 ร มส. ของตัวเอง',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: KINDS },
      day: { type: 'integer', description: 'free_rooms: 1=จันทร์ ถึง 5=ศุกร์ ไม่ใส่ = ตอนนี้' },
      period: { type: 'integer', description: 'free_rooms: คาบ 1-9 ไม่ใส่ = ตอนนี้' },
      building: { type: 'integer', description: 'free_rooms: เฉพาะอาคาร 1-6' },
      room: { type: 'string', description: 'free_rooms: ถามถึงห้องเดียว ใส่เลขหรือชื่อห้อง เช่น 222 ได้คาบที่ห้องนั้นว่างทั้งสัปดาห์' },
      q: { type: 'string', description: 'lost_found: ชื่อสิ่งของสั้นๆ เช่น กระเป๋า ขวดน้ำ' },
    },
    required: ['kind'],
  },
};

const DAY = 86_400_000;
const int = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max ? v as number : 0);
const line = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const shown = (n: number, total: number, rest = '') => (total > n ? `${n} จาก ${total} รายการ${rest}` : `${n} รายการ`);
const join = (...parts: unknown[]) => parts.map((p) => line(p)).filter(Boolean).join(' · ');
// count = ข้อความบอกจำนวนให้ AI (การ์ดตัดเหลือบางรายการได้ ห้ามให้ AI เข้าใจว่านั่นคือทั้งหมด)
const carded = (kind: string, items: InfoCard['items'], what: string, count = `${items.length} รายการ`): Info => (items.length
  ? { content: `แสดงการ์ด${what}ให้นักเรียนแล้ว ${count} รายละเอียดอยู่ในการ์ดซึ่งคุณไม่เห็น ห้ามเดา ให้บอกสั้นๆ ว่าดูในการ์ดด้านล่าง`, card: { type: 'info', kind, items } }
  : { content: `ไม่มี${what}ในระบบตอนนี้` });

// ตารางของทั้งโรงเรียนอ่านทีละ 1,000 แถว · เก็บไว้ 10 นาทีจะได้ไม่อ่านซ้ำทุกคำถาม
// deno-lint-ignore no-explicit-any
const cache = new WeakMap<object, { at: number; rows: any[] }>();
// deno-lint-ignore no-explicit-any
async function allSlots(raw: any, db: any, now: number) {
  const hit = cache.get(raw);
  if (hit && now - hit.at >= 0 && now - hit.at < 600_000) return hit.rows;
  const rows = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data } = await db.from('schedule_items').select('room, day, period').order('id').range(from, from + 999);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  cache.set(raw, { at: now, rows });
  return rows;
}

// ถามถึงห้องเดียว: บอกแค่ว่างหรือไม่ว่างรายคาบ (เท่ากับที่หน้าห้องว่างให้กดดูได้) ไม่บอกว่าใครเรียนหรือครูคนไหนใช้
// deno-lint-ignore no-explicit-any
function oneRoom(asked: string, rooms: string[], slots: any[], times: PeriodTimes, day: number, live: { day: number; period: number; soon: boolean } | null, pick: { day: number; period: number } | null): Info {
  // เทียบชื่อตามที่พิมพ์ก่อน (ห้องสมุด ห้องพละ) แล้วค่อยตัดคำว่า ห้อง ออก (ห้อง 222) · ไม่สนเว้นวรรค
  const norm = (v: string) => v.toLowerCase().replace(/\s+/g, '');
  const short = norm(asked).replace(/^ห้อง/, '');
  const room = rooms.find((r) => norm(r) === norm(asked)) ?? rooms.find((r) => norm(r) === short);
  if (!room) {
    const sorted = [...rooms].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
    const near = short ? sorted.filter((r) => norm(r).includes(short)).slice(0, 6) : [];
    const special = near.length || /^\d+$/.test(short) ? [] : sorted.filter((r) => !/^\d{3,4}$/.test(r)).slice(0, 30);
    return { content: `<rooms>\nไม่พบห้อง ${asked} ในตารางเรียน จึงบอกไม่ได้ว่าว่างหรือไม่${near.length ? ' · ชื่อใกล้เคียง: ' + near.join(', ') : ''}${special.length ? ' · ชื่อห้องที่ไม่ใช่ตัวเลขในตาราง: ' + special.join(', ') : ''}\n</rooms>` };
  }
  const used = new Set(slots.filter((s) => line(s.room, 30) === room).map((s) => s.day + ':' + s.period));
  const free = (d: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((p) => !used.has(d + ':' + p));
  const state = (x: { day: number; period: number }) => `วัน${DAY_TH[x.day]} คาบ ${x.period} (${times.label[x.period]} น.): ${used.has(x.day + ':' + x.period) ? 'ไม่ว่าง' : 'ว่าง'}`;
  const lines = [`ห้อง ${room} ตามตารางเรียน`];
  if (live) lines.push((live.soon ? 'คาบถัดไป ' : 'ตอนนี้ ') + state(live));
  if (pick && !(live && live.day === pick.day && live.period === pick.period)) lines.push('ที่ถาม ' + state(pick));
  lines.push(`คาบที่ว่างวัน${DAY_TH[day]}: ${free(day).map((p) => `${p} (${times.label[p]})`).join(', ') || 'ไม่มี'}`);
  lines.push('คาบที่ว่างทั้งสัปดาห์: ' + [1, 2, 3, 4, 5].map((d) => `${DAY_TH[d]} ${free(d).join(',') || 'ไม่มี'}`).join(' · '));
  return { content: `<rooms>\n${lines.join('\n')}\n</rooms>` };
}

// deno-lint-ignore no-explicit-any
async function freeRooms(raw: any, db: any, i: Record<string, unknown>, now: Date): Promise<Info> {
  const bkk = bangkok(now);
  const times = await periodTimes(db, bkk.date);
  // ตอนนี้ = คาบที่ยังไม่จบ · นอกเวลาเรียนใช้คาบ 1 ของวันเรียนถัดไป (แบบเดียวกับหน้าห้องว่าง)
  let next = 1;
  while (next <= 9 && times.end[next] <= bkk.minutes) next++;
  const inSchool = bkk.dow <= 5 && next <= 9;
  const day = int(i.day, 5) || (inSchool ? bkk.dow : bkk.dow >= 5 ? 1 : bkk.dow + 1);
  const period = int(i.period, 9) || (day === bkk.dow && inSchool ? next : 1);

  const slots = await allSlots(raw, db, now.getTime());
  const all = new Set<string>(), used = new Set<string>();
  for (const r of slots) {
    const room = line(r.room, 30);
    if (!room || room === '-' || room === 'IS') continue;
    all.add(room);
    if (r.day === day && r.period === period) used.add(room);
  }
  if (!all.size) return { content: 'ไม่มีข้อมูลตารางห้องในระบบ' };
  const asked = typeof i.room === 'string' || typeof i.room === 'number' ? String(i.room).replace(/[<>]/g, '').trim().slice(0, 30) : '';
  if (asked) {
    const live = inSchool ? { day: bkk.dow, period: next, soon: bkk.minutes < times.start[next] } : null;
    const pick = int(i.period, 9) ? { day, period } : null;   // ถามแค่วัน ไม่ต้องตอบคาบใดคาบหนึ่ง
    return oneRoom(asked, [...all], slots, times, day, live, pick);
  }
  const building = int(i.building, 6);
  const free = [...all].filter((r) => !used.has(r)).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  const groups = new Map<string, string[]>();
  for (const r of free) {
    const k = /^[1-6]\d{2,3}$/.test(r) ? 'อาคาร ' + r[0] : 'ห้องพิเศษ สนาม และอื่นๆ';
    if (building && k !== 'อาคาร ' + building) continue;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const per = building ? 80 : 12;   // ถามทั้งโรงเรียนให้ตัวอย่างพอ ไม่เปลืองโทเค็น
  const lines = [...groups].sort(([a], [b]) => (a[0] === 'อ' ? 0 : 1) - (b[0] === 'อ' ? 0 : 1) || a.localeCompare(b, 'th', { numeric: true }))
    .map(([k, v]) => `${k} (ว่าง ${v.length}): ${v.slice(0, per).join(', ')}${v.length > per ? ' …' : ''}`);
  const head = `วัน${DAY_TH[day]} คาบ ${period} (${times.label[period]} น.) ${building ? 'อาคาร ' + building : 'ทั้งโรงเรียน'}`;
  return { content: `<rooms>\n${head}\n${lines.join('\n').slice(0, 1500) || 'ไม่มีห้องว่าง'}\n</rooms>` };
}

// deno-lint-ignore no-explicit-any
async function quizzes(db: any, classId: string, sid: string, now: Date): Promise<Info> {
  const today = bangkok(now).date;
  const { data } = await db.from('quizzes').select('id, title, subject, teacher_name, open_until').contains('classes', [classId]).eq('closed', false).order('id', { ascending: false }).limit(30);
  // deno-lint-ignore no-explicit-any
  const live = (data ?? []).filter((x: any) => !x.open_until || x.open_until >= today);
  // deno-lint-ignore no-explicit-any
  const { data: at } = live.length ? await db.from('quiz_attempts').select('quiz_id, finished_at').eq('student_id', sid).in('quiz_id', live.map((x: any) => x.id)) : { data: [] };
  // deno-lint-ignore no-explicit-any
  const teachers: string[] = live.map((x: any) => x.teacher_name).filter(Boolean);
  const lines: string[] = [];
  for (const x of live) {
    // deno-lint-ignore no-explicit-any
    const a = (at ?? []).find((y: any) => y.quiz_id === x.id);
    if (a?.finished_at) continue;
    lines.push(`- ${scrub(String(x.title ?? ''), teachers).slice(0, 90)}${x.subject ? ' (' + scrub(String(x.subject), teachers).slice(0, 30) + ')' : ''}${x.open_until ? ' เปิดถึง ' + x.open_until : ''}${a ? ' · ทำค้างอยู่' : ''}`);
  }
  return { content: `<quiz>\n${lines.join('\n').slice(0, 1200) || 'ไม่มีควิซที่ค้างทำ'}\n</quiz>` };
}

// deno-lint-ignore no-explicit-any
async function lostFound(db: any, q: string, now: Date): Promise<Info> {
  const { data } = await db.from('lost_items').select('title, place, pickup, found_on, created_at').eq('status', 'open')
    .gte('created_at', new Date(now.getTime() - 30 * DAY).toISOString()).order('created_at', { ascending: false }).limit(100);
  const rows = data ?? [];
  const word = q.toLowerCase();
  // deno-lint-ignore no-explicit-any
  const hit = word ? rows.filter((r: any) => `${r.title} ${r.place ?? ''}`.toLowerCase().includes(word)) : rows;
  if (word && !hit.length && rows.length) return { content: `ไม่พบรายการที่ชื่อตรงกับคำค้น แต่มีของที่ยังไม่มีคนรับ ${rows.length} รายการ แนะนำให้เปิดหน้าของหายได้คืนดูรูปเอง` };
  // deno-lint-ignore no-explicit-any
  return carded('lost_found', hit.slice(0, 8).map((r: any) => ({
    date: String(r.found_on ?? r.created_at ?? '').slice(0, 10),
    text: join(r.title, r.place && 'เจอที่ ' + r.place, r.pickup && 'รับที่ ' + r.pickup),
  })), 'ของที่มีคนเก็บได้', shown(Math.min(hit.length, 8), hit.length, ' (ที่เหลือดูได้ในหน้าของหายได้คืน)'));
}

// deno-lint-ignore no-explicit-any
async function appointments(db: any, classId: string, sid: string, now: Date): Promise<Info> {
  const { data } = await db.from('appointments').select('teacher_name, place, note, at, student_id').eq('class_id', classId).eq('cancelled', false)
    .gte('at', new Date(now.getTime() - 2 * 3_600_000).toISOString()).order('at', { ascending: true }).limit(30);
  // deno-lint-ignore no-explicit-any
  const own = (data ?? []).filter((r: any) => !r.student_id || r.student_id === sid);
  // deno-lint-ignore no-explicit-any
  return carded('appointments', own.slice(0, 8).map((r: any) => ({
    at: r.at, text: join(r.student_id ? 'นัดคุณ' : 'นัดทั้งห้อง', r.teacher_name, r.place, r.note),
  })), 'นัดกับครู', shown(Math.min(own.length, 8), own.length, ' (เรียงจากใกล้สุด)'));
}

// deno-lint-ignore no-explicit-any
async function requests(db: any, sid: string): Promise<Info> {
  const [t, p] = await Promise.all([
    db.from('transcript_requests').select('purpose_label, copies, request_date, status_label, note').eq('student_id', sid).neq('status', 'sending').order('id', { ascending: false }).limit(5),
    db.from('grade_fix_petitions').select('subject_code, subject_name, grade, status_label, note, created_at').eq('student_id', sid).neq('status', 'sending').order('id', { ascending: false }).limit(8),
  ]);
  const items = [
    // deno-lint-ignore no-explicit-any
    ...(t.data ?? []).map((r: any) => ({ date: String(r.request_date ?? '').slice(0, 10), text: join(`ปพ.1 ${r.copies ?? 1} ชุด`, r.purpose_label, r.status_label, r.note) })),
    // deno-lint-ignore no-explicit-any
    ...(p.data ?? []).map((r: any) => ({ date: r.created_at ? bangkok(new Date(r.created_at)).date : '', text: join(`แก้ ${r.grade} ${r.subject_code ?? ''} ${r.subject_name ?? ''}`, r.status_label, r.note) })),
  ];
  return carded('requests', items, 'คำขอ', `ล่าสุด ${items.length} รายการ (ดูทั้งหมดได้ในหน้าของคำขอ)`);
}

// คืน null เมื่อค่าที่ส่งมาใช้ไม่ได้ · อ่านฐานข้อมูลไม่ได้ = โยน error (ผู้เรียกบอก AI ว่าอ่านไม่ได้ ไม่ใช่ "ไม่มี")
// deno-lint-ignore no-explicit-any
export async function runInfo(raw: any, who: { classId: string; sid: string }, input: unknown, now = new Date()): Promise<Info | null> {
  const i = (input ?? {}) as Record<string, unknown>;
  const db = { from: (table: string) => chain(raw.from(table)) };
  if (i.kind === 'free_rooms') return await freeRooms(raw, db, i, now);
  if (i.kind === 'quizzes') return await quizzes(db, who.classId, who.sid, now);
  if (i.kind === 'lost_found') return await lostFound(db, typeof i.q === 'string' ? i.q.trim().slice(0, 30) : '', now);
  if (i.kind === 'appointments') return await appointments(db, who.classId, who.sid, now);
  if (i.kind === 'requests') return await requests(db, who.sid);
  return null;
}
