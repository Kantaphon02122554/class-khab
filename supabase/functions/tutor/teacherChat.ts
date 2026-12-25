// น้องคาบฝั่งครู: แชทที่อ่านข้อมูลของครูคนนี้เอง และร่างข้อความให้ครูตรวจแล้วกดส่งเอง (ไม่เขียนอะไรลงระบบ)
// ชื่อห้องไม่ถูกส่งให้ AI: ใช้รหัส "ห้อง#1" แทนแล้วแปลงกลับก่อนคืนหน้าเว็บ
// เลขประจำตัว ชื่อคน และหมายเหตุ อยู่ในการ์ดที่หน้าเว็บแสดงให้ครู ไม่เข้า AI
import { bangkok, DAY_TH, periodTimes } from '../_shared/schedule.ts';
import { knownRooms, roomsOfLabel, teacherRooms } from '../_shared/teacher.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { arabic, scrub } from './prompt.ts';

// คีย์ → ชื่อปุ่ม · หน้าเว็บเป็นคนแปลงคีย์เป็นการเปิดหน้า (TT_PAGES_T ใน index.html)
export const TEACHER_PAGES: Record<string, string> = {
  t_home: 'ตารางสอน', t_homework: 'การบ้านและประกาศ', t_missing: 'ใครยังไม่ส่งงาน', t_subs: 'สอนแทน', t_appts: 'นัดนักเรียน',
  t_quiz: 'ควิซ', t_sheets: 'แนวข้อสอบและชีท', t_fix: 'แก้ 0 ร มส.', t_messages: 'ข้อความ', t_free_rooms: 'ห้องว่างตอนนี้', t_help: 'วิธีใช้',
};

const KINDS = ['announce', 'homework', 'exam'];
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });

export const TEACHER_TOOLS = [
  { name: 'get_schedule', description: 'คาบสอนของครูในวันที่ระบุ รวมสอนแทนที่รับหรือให้คนอื่นแล้ว และวันหยุด', input_schema: obj({ date: { type: 'string', description: 'YYYY-MM-DD' } }, ['date']) },
  { name: 'get_missing', description: 'งานที่ครูสั่งใน 60 วันล่าสุดและจำนวนคนที่ยังไม่ส่ง (แอปแสดงเลขประจำตัวให้ครูในการ์ดเอง)', input_schema: obj({}) },
  { name: 'get_posts', description: 'การบ้าน ประกาศ และแจ้งสอบที่ครูคนนี้ลงไว้ใน 30 วันล่าสุด', input_schema: obj({}) },
  { name: 'get_substitutes', description: 'กระดานสอนแทน 14 วันข้างหน้า: คำขอที่ยังว่าง คำขอของครู และคาบที่ครูรับไว้', input_schema: obj({}) },
  { name: 'get_appointments', description: 'นัดนักเรียนของครูที่ยังไม่ผ่านไป', input_schema: obj({}) },
  {
    name: 'draft_post',
    description: 'แสดงร่างประกาศ การบ้าน หรือแจ้งสอบ พร้อมปุ่มเติมลงฟอร์มให้ครูตรวจและกดส่งเอง ใช้เมื่อครูขอให้ร่างหรือสั่งให้ประกาศ',
    input_schema: obj({
      kind: { type: 'string', enum: KINDS },
      title: { type: 'string', description: 'หัวข้อ ไม่เกิน 80 ตัวอักษร' },
      body: { type: 'string', description: 'รายละเอียด ไม่เกิน 1000 ตัวอักษร' },
      rooms: { type: 'array', items: { type: 'string' }, description: 'รหัสห้อง เช่น ห้อง#1 · เว้นว่างถ้าครูไม่ได้บอก' },
    }, ['kind', 'title', 'body']),
  },
  { name: 'open_page', description: 'แสดงปุ่มให้ครูกดเปิดหน้าในแอป', input_schema: obj({ page: { type: 'string', enum: Object.keys(TEACHER_PAGES) } }, ['page']) },
];

// ควิซ: โมเดลแชทส่งแค่หัวข้อกับการตั้งค่า ข้อสอบออกด้วยการเรียกอีกครั้ง (index.ts) แล้วครูกดสร้างเองในการ์ด
export const QUIZ_TOOL = {
  name: 'draft_quiz',
  description: 'ออกข้อสอบปรนัยแล้วแสดงการ์ดให้ครูตรวจเฉลยและกดสร้างควิซเอง ใช้เมื่อครูขอให้สร้างหรือออกควิซหรือแบบทดสอบ ไม่ต้องเขียนคำถามเอง ระบบออกข้อให้จากหัวข้อ',
  input_schema: obj({
    topic: { type: 'string', description: 'เรื่องที่จะออกข้อสอบ ระดับชั้น และรายละเอียดหรือเนื้อหาที่ครูให้มา ไม่เกิน 600 ตัวอักษร' },
    title: { type: 'string', description: 'ชื่อควิซ ไม่เกิน 60 ตัวอักษร' },
    subject: { type: 'string', description: 'วิชา ไม่เกิน 30 ตัวอักษร' },
    n: { type: 'integer', description: 'จำนวนข้อ 1-20 ถ้าครูไม่บอกใช้ 5' },
    rooms: { type: 'array', items: { type: 'string' }, description: 'รหัสห้อง เช่น ห้อง#1 เว้นว่างถ้าครูไม่ได้บอก' },
    per_q_secs: { type: 'integer', description: 'วินาทีต่อข้อ 10-60 ใส่เมื่อครูบอก' },
    open_until: { type: 'string', description: 'วันปิดรับ YYYY-MM-DD ใส่เมื่อครูบอก' },
    mode: { type: 'string', enum: ['normal', 'walk'], description: 'walk = เดินในแผนที่ ใส่เมื่อครูขอ' },
  }, ['topic', 'title']),
};

export type QuizMeta = { topic: string; title: string; subject: string; n: number; rooms: string[]; per_q_secs: number; open_until: string | null; mode: 'normal' | 'walk' };
// ค่าต้องผ่านกติกาเดียวกับฟังก์ชัน quiz action 'create' · topic ที่ส่งให้ AI ออกข้อสอบไม่มีรหัสห้อง
export function quizMeta(input: unknown, al: Aliases, now = new Date()): QuizMeta | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const line = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const int = (v: unknown, lo: number, hi: number, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.trunc(Number(v)))) : d);
  const topic = line(line(i.topic, 700).replace(/ห้อง\s*#\s*\d+/g, ''), 600);
  const title = line(al.show(line(i.title, 80)), 60);
  const subject = line(al.show(line(i.subject, 40)), 30);
  if (topic.length < 2 || title.length < 2 || checkText(title) || checkText(topic)) return null;
  const until = line(i.open_until, 10);
  const open = /^\d{4}-\d{2}-\d{2}$/.test(until) && !Number.isNaN(Date.parse(until)) && until >= day(now) && until <= day(now, 60) ? until : null;
  return { topic, title, subject: subject && !checkText(subject) ? subject : '', n: int(i.n, 1, 20, 5), rooms: al.rooms(i.rooms).slice(0, 30), per_q_secs: int(i.per_q_secs, 10, 60, 20), open_until: open, mode: i.mode === 'walk' ? 'walk' : 'normal' };
}

// AI บอกว่าสร้างควิซแล้ว ทั้งที่การสร้างเกิดจากปุ่มของครูเท่านั้น
const QUIZ_CLAIM = /(?<!(?:ยังไม่ได้|ไม่ได้|ยังไม่|ถ้า|หาก|เมื่อ|พอ|กด|หลังจาก|หลัง|ปุ่ม)(?:ครู)?\s*)(?:สร้าง|ส่ง)(?:ควิซ|แบบทดสอบ)[^\n]{0,40}?(?:แล้ว|เรียบร้อย)|(?:ควิซ|แบบทดสอบ)[^\n]{0,30}?(?:ถูกสร้าง|สร้าง(?:ให้)?(?:เสร็จ|เรียบร้อย)?แล้ว)/;
export const falseQuizClaim = (answer: string, history: string) => QUIZ_CLAIM.test(answer) && !history.includes('ควิซ สร้างแล้ว');
export const QUIZ_NOT_DONE = 'ยังไม่ได้สร้างควิซนะครับ บอกหัวข้อกับจำนวนข้อมาได้เลย จะออกข้อให้ตรวจก่อน แล้วครูกดสร้างเองในการ์ด';

export const teacherPage = (input: unknown): { key: string; label: string } | null => {
  const key = (input as { page?: unknown } | null)?.page;
  return typeof key === 'string' && Object.hasOwn(TEACHER_PAGES, key) ? { key, label: TEACHER_PAGES[key] } : null;
};

// "ม.3/1" "ม3/1" "ห้อง 3/1" "ชั้น ม.3/1" "ม.4/9(JAP)"
const ROOM = /(?:(?:ห้อง|ชั้น)\s*(?:ม\.?\s*)?|ม\.\s*|(?<![ก-๙])ม\s*)([1-6])\s*\/\s*(\d{1,2})(?!\d)(?:\s*\(\s*(JAP|KOR|CHI)\s*\))?/gi;
// ชื่อที่ตามหลังคำนำหน้าชัดๆ ตัดทิ้งก่อนส่ง (ชื่อเล่นที่พิมพ์ลอยๆ ตัดไม่ได้)
const NAMED = /(?:เด็กชาย|เด็กหญิง|ด\.\s*ช\.|ด\.\s*ญ\.|นางสาว|น\.\s*ส\.)\s*(?!ห้อง)[ก-๙]+(?:\s+(?!ห้อง)[ก-๙]+)?/g;
// เลขห้องที่พิมพ์โดยไม่มี ม. ("3/1 ส่งครบยัง") · ไม่แตะวันที่ ข้อ หน้า หรือจำนวนคน
const BARE = /(?<![\d/.#])(?<!(?:วันที่|ข้อ|หน้า)\s*)([1-6])\s*\/\s*(\d{1,2})(?![\d/])(?!\s*คน)(?:\s*\(\s*(JAP|KOR|CHI)\s*\))?/gi;

export type Aliases = { list: string[]; code: (room: string) => string; hide: (s: string) => string; show: (s: string) => string; rooms: (codes: unknown) => string[] };
export function aliases(all: string[]): Aliases {
  const list = [...new Set(all)].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  const code = (room: string) => (list.includes(room) ? `ห้อง#${list.indexOf(room) + 1}` : 'ห้องอื่น');
  const own = (g: string, n: string, lang?: string) => {
    const base = `ม.${g}/${Number(n)}`;
    return list.filter((r) => (lang ? r === `${base}(${lang.toUpperCase()})` : r === base || r.startsWith(base + '(')));
  };
  return {
    list,
    code,
    // ห้องก่อนชื่อ: ถ้าตัดชื่อก่อน คำนำหน้าชื่อจะกิน "ม" ของเลขห้องที่ตามมา
    hide: (s) => arabic(s)
      .replace(ROOM, (_m, g: string, n: string, lang?: string) => own(g, n, lang).map(code).join(' ') || 'ห้องที่ครูไม่ได้สอน')
      .replace(BARE, (m, g: string, n: string, lang?: string) => own(g, n, lang).map(code).join(' ') || m)
      .replace(NAMED, '…'),
    show: (s) => s.replace(/(?:ห้อง\s*|(?<!(?:ข้อ|ที่)\s*))#\s*(\d+)/g, (m, n: string) => list[Number(n) - 1] ?? m),
    rooms: (codes) => (Array.isArray(codes) ? [...new Set(codes.map((c) => list[Number(/#\s*(\d+)/.exec(String(c))?.[1]) - 1]).filter(Boolean))] : []),
  };
}

export type Teacher = { name: string; schedule: unknown };
export async function teacherAliases(db: unknown, tid: string, t: Teacher): Promise<Aliases> {
  const r = await teacherRooms(db, tid, t.schedule);
  return aliases([...r.rooms, ...r.extra]);
}

export type Card = Record<string, unknown> & { type: 'missing' | 'subs' | 'appts' | 'draft' | 'quiz' };
type Slot = { day?: number; period?: number; subject?: string; class?: string; room?: string };
export type ToolOut = { content: string; is_error?: boolean; card?: Card };

const day = (now: Date, offset = 0) => new Date(now.getTime() + 7 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const clip = (lines: string[], empty: string) => lines.join('\n').slice(0, 2500) || empty;

// อ่านข้อมูลของครูคนนี้เท่านั้น (tid มาจากโทเค็น ค่าที่ AI ส่งมาเลือกครูอื่นไม่ได้) · โยน error เมื่ออ่านฐานข้อมูลไม่ได้
// deno-lint-ignore no-explicit-any
export async function runTeacherTool(db: any, tid: string, t: Teacher, al: Aliases, name: string, input: unknown, now = new Date()): Promise<ToolOut> {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any): Promise<any[]> => { const { data, error } = await q; if (error) throw new Error('db ' + (error.code ?? '')); return data ?? []; };
  const tidy = (s: unknown, n: number) => scrub(al.hide(String(s ?? '')), [t.name]).slice(0, n);
  const fail = { content: 'ใช้เครื่องมือนี้กับค่าที่ส่งมาไม่ได้', is_error: true };
  const today = day(now);
  const i = (input ?? {}) as { date?: unknown; kind?: unknown; title?: unknown; body?: unknown; rooms?: unknown };

  if (name === 'get_schedule') {
    const date = typeof i.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.date) ? i.date : '';
    if (!date || Number.isNaN(Date.parse(date)) || date < day(now, -30) || date > day(now, 120)) return fail;
    const dow = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    const off = await rows(db.from('holidays').select('note').eq('date', date).limit(1));
    if (off.length) return { content: `${date} วัน${DAY_TH[dow]}: วันหยุด ${tidy(off[0].note, 60)}`.trim() };
    const subs = await rows(db.from('substitutes').select('period, class_id, subject, requester_id, taker_id').eq('day', date).eq('cancelled', false).or(`requester_id.eq.${tid},taker_id.eq.${tid}`).limit(40));
    const known = await knownRooms(db), times = await periodTimes(db, date);
    const gone = new Set(subs.filter((s) => s.requester_id === tid && s.taker_id && s.taker_id !== tid).map((s) => s.period));
    const slots = (Array.isArray(t.schedule) ? t.schedule as Slot[] : []).filter((s) => s.day === dow && !gone.has(s.period));
    const line = (period: number, subject: unknown, rooms: string, note = '') => `คาบ ${period}${times.label[period] ? ` (${times.label[period]})` : ''} ${tidy(subject, 60)} ${rooms}${note}`.trim();
    const out = slots.map((s) => ({ p: Number(s.period), s: line(Number(s.period), s.subject, roomsOfLabel(s.class, known).map(al.code).join(' ')) }))
      .concat(subs.filter((s) => s.taker_id === tid).map((s) => ({ p: s.period, s: line(s.period, s.subject, al.code(s.class_id), ' (สอนแทน)') })))
      .sort((a, b) => a.p - b.p);
    const left = subs.filter((s) => gone.has(s.period)).map((s) => `คาบ ${s.period} มีครูรับสอนแทนแล้ว`);
    return { content: `${date} วัน${DAY_TH[dow]}:\n` + clip([...out.map((x) => x.s), ...left], 'ไม่มีคาบสอน') };
  }

  if (name === 'get_missing') {
    const { data, error } = await db.rpc('teacher_missing', { p_tid: tid });
    if (error) throw new Error('db ' + (error.code ?? ''));
    const all = (data ?? []) as { title: string; class_id: string; due_at: string | null; total: number; missing: string[] }[];
    const lines = all.slice(0, 30).map((x) => `${tidy(x.title, 80)} · ${al.code(x.class_id)}${x.due_at ? ` · กำหนด ${day(new Date(x.due_at))}` : ''} · ยังไม่ส่ง ${x.missing.length}/${x.total} คน`);
    const items = all.filter((x) => x.missing.length).slice(0, 8).map((x) => ({ title: x.title, room: x.class_id, total: x.total, missing: x.missing }));
    return { content: clip(lines, 'ไม่มีงานที่เก็บสถานะหรือคะแนนใน 60 วันล่าสุด'), ...(items.length ? { card: { type: 'missing', items } } : {}) };
  }

  if (name === 'get_posts') {
    const list = await rows(db.from('announcements').select('kind, title, class_id, due_date').eq('teacher_id', tid)
      .gte('created_at', new Date(now.getTime() - 30 * 86_400_000).toISOString()).order('id', { ascending: false }).limit(60));
    const kind: Record<string, string> = { homework: 'การบ้าน', exam: 'แจ้งสอบ', announce: 'ประกาศ' };
    return { content: clip(list.map((a) => `${kind[a.kind] ?? a.kind}: ${tidy(a.title, 80)} · ${al.code(a.class_id)}${a.due_date ? ` · วันที่ ${a.due_date}` : ''}`), 'ยังไม่มีรายการใน 30 วันล่าสุด') };
  }

  if (name === 'get_substitutes') {
    const list = await rows(db.from('substitutes').select('day, period, class_id, subject, requester_id, requester_name, taker_id, taker_name')
      .eq('cancelled', false).gte('day', today).lte('day', day(now, 14)).order('day').order('period').limit(120));
    const mine = list.filter((r) => !r.taker_id || r.requester_id === tid || r.taker_id === tid).slice(0, 20);
    const state = (r: { requester_id: string; taker_id: string | null }) => (r.taker_id === tid ? 'ครูรับสอนแทนไว้' : r.requester_id === tid ? (r.taker_id ? 'คำขอของครู มีคนรับแล้ว' : 'คำขอของครู ยังไม่มีคนรับ') : 'ยังไม่มีคนรับ');
    const items = mine.map((r) => ({ day: r.day, period: r.period, room: r.class_id, subject: r.subject, state: state(r), who: r.requester_id === tid ? r.taker_name : r.requester_name }));
    return {
      content: clip(mine.map((r) => `${r.day} คาบ ${r.period} ${al.list.includes(r.class_id) ? al.code(r.class_id) : 'ห้องอื่น (ชื่อห้องอยู่ในการ์ด)'} ${tidy(r.subject, 40)} · ${state(r)}`), 'ไม่มีรายการสอนแทนในช่วง 14 วัน'),
      ...(items.length ? { card: { type: 'subs', items } } : {}),
    };
  }

  if (name === 'get_appointments') {
    const list = await rows(db.from('appointments').select('class_id, student_id, place, note, at').eq('teacher_id', tid).eq('cancelled', false)
      .gte('at', new Date(now.getTime() - 2 * 3_600_000).toISOString()).order('at', { ascending: true }).limit(20));
    const items = list.map((a) => ({ at: a.at, room: a.class_id, student_id: a.student_id, place: a.place, note: a.note }));
    const lines = list.map((a) => { const b = bangkok(new Date(a.at)); return `${b.date} ${String(Math.floor(b.minutes / 60)).padStart(2, '0')}:${String(b.minutes % 60).padStart(2, '0')} · ${a.student_id ? 'นักเรียน 1 คน' : al.code(a.class_id)} · ${tidy(a.place, 60)}`; });
    return { content: clip(lines, 'ไม่มีนัดที่กำลังจะถึง'), ...(items.length ? { card: { type: 'appts', items } } : {}) };
  }

  if (name === 'draft_post') {
    const kind = KINDS.includes(String(i.kind)) ? String(i.kind) : 'announce';
    const title = al.show(String(i.title ?? '')).replace(/\s+/g, ' ').trim().slice(0, 80);
    const body = al.show(String(i.body ?? '')).replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, 1000);
    if (title.length < 2 || checkText(title) || (body && checkText(body))) return fail;
    return { content: 'แสดงร่างพร้อมปุ่มเติมลงฟอร์มแล้ว ครูต้องตรวจและกดส่งเอง', card: { type: 'draft', kind, title, body, rooms: al.rooms(i.rooms) } };
  }

  return fail;
}
