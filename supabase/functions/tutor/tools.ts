// เครื่องมือที่น้องคาบเรียกเองได้ฝั่งนักเรียน: อ่านอย่างเดียว (ตาราง งาน ประกาศ วันหยุด) และปุ่มเปิดหน้าในแอป
// ห้องมาจากโทเค็นเท่านั้น (AI เลือกห้องไม่ได้) ค่าที่ AI ส่งมาตรวจซ้ำทุกตัว · การบ้านคืนแค่หัวข้อ ไม่คืนรายละเอียด (กันเลี่ยงการตั้ง "ใบ้เท่านั้น" ของครู)
import { bangkok, DAY_TH } from '../_shared/schedule.ts';
import { addDays, chain, COLS, dayInfo, visibleRows } from './context.ts';
import { dayText, dueText, scrub } from './prompt.ts';
import { checkText } from '../_shared/chatfilter.ts';

// คีย์ → ชื่อปุ่ม · หน้าเว็บเป็นคนแปลงคีย์เป็นการเปิดหน้า (หน้าที่ซ่อนอยู่ไม่อยู่ในรายการ)
export const PAGES: Record<string, string> = {
  home: 'หน้าแรก (ตารางเรียน)', homework: 'การบ้าน', announce: 'ประกาศ', quiz: 'ควิซจากครู', scan: 'สแกนเช็กชื่อ',
  advisor: 'ข้อความจากครูที่ปรึกษา', fix_grade: 'แก้ 0 ร มส.', transcript: 'ขอ ปพ.1', attendance: 'การมาเรียนและใบลา',
  market: 'ร้านนักเรียน', games: 'เกม', music: 'ฟังเพลง', free_rooms: 'ห้องว่างตอนนี้', lost_found: 'ของหายได้คืน',
  map: 'แผนที่โรงเรียน', messages: 'ข้อความ', social: 'โซเชียล', contact: 'ติดต่อแอดมิน', help: 'วิธีใช้',
};

const days = (description: string) => ({ type: 'object', properties: { days: { type: 'integer', description } }, required: ['days'] });

export const READ_TOOLS = [
  { name: 'get_timetable', description: 'ตารางเรียนของห้องในวันที่ระบุ ใช้เมื่อถามถึงวันอื่นที่ไม่ใช่วันนี้หรือพรุ่งนี้ (สองวันนั้นมีใน <timetable> แล้ว)', input_schema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['date'] } },
  { name: 'get_work', description: 'การบ้านและสอบของห้องตั้งแต่วันนี้ไปข้างหน้า ใช้เมื่อถามไกลกว่า 7 วันที่มีใน <due> แล้ว', input_schema: days('จำนวนวันข้างหน้า 1-90') },
  { name: 'get_news', description: 'หัวข้อประกาศของห้องย้อนหลัง ใช้เมื่อหาประกาศที่ไม่มีใน <news>', input_schema: days('ย้อนหลังกี่วัน 1-90') },
  { name: 'get_holidays', description: 'วันหยุดตั้งแต่วันนี้ไปข้างหน้า ใช้เมื่อถามไกลกว่า 14 วันที่มีใน <news> แล้ว', input_schema: days('จำนวนวันข้างหน้า 1-180') },
];

export const OPEN_PAGE_TOOL = {
  name: 'open_page',
  description: `แสดงปุ่มให้นักเรียนกดเปิดหน้าในแอป ใช้เมื่อนักเรียนอยากไปหรืออยากทำอะไรในหน้านั้น หน้าที่มี: ${Object.entries(PAGES).map(([k, v]) => `${k}=${v}`).join(', ')}`,
  input_schema: { type: 'object', properties: { page: { type: 'string', enum: Object.keys(PAGES) } }, required: ['page'] },
};

export const pageOf = (input: unknown): { key: string; label: string } | null => {
  const key = (input as { page?: unknown } | null)?.page;
  return typeof key === 'string' && Object.hasOwn(PAGES, key) ? { key, label: PAGES[key] } : null;
};

const span = (v: unknown, max: number) => Math.min(max, Math.max(1, Math.trunc(Number(v)) || 14));
const MAX_TEXT = 1500;

// คืนข้อความผลลัพธ์ หรือ null เมื่อชื่อเครื่องมือ/ค่าที่ส่งมาใช้ไม่ได้ · อ่านฐานข้อมูลไม่ได้ = โยน error
// deno-lint-ignore no-explicit-any
export async function runRead(raw: any, classId: string, name: string, input: unknown, now = new Date()): Promise<string | null> {
  if (!READ_TOOLS.some((t) => t.name === name)) return null;
  const db = { from: (table: string) => chain(raw.from(table)) };
  const i = (input ?? {}) as { date?: unknown; days?: unknown };
  const today = bangkok(now).date;
  const { data: own } = await db.from('schedule_items').select('teacher').eq('class_id', classId);
  // deno-lint-ignore no-explicit-any
  const teachers: string[] = (own ?? []).map((r: any) => r.teacher).filter(Boolean);

  if (name === 'get_timetable') {
    const date = typeof i.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.date) ? i.date : '';
    if (!date || Number.isNaN(Date.parse(date)) || addDays(date, 0) !== date || date < addDays(today, -30) || date > addDays(today, 120)) return null;
    const { data: subs } = await db.from('substitutes').select('day, period, taker_id').eq('class_id', classId).eq('cancelled', false).in('day', [date]);
    const dow = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    const d = await dayInfo(db, classId, date, `วัน${DAY_TH[dow]}`, subs ?? [], teachers);
    return `<timetable>\n${dayText(d, teachers).slice(0, MAX_TEXT)}\n</timetable>`;
  }

  if (name === 'get_holidays') {
    const { data } = await db.from('holidays').select('date, note').gte('date', today).lte('date', addDays(today, span(i.days, 180))).order('date').limit(30);
    // deno-lint-ignore no-explicit-any
    const lines = (data ?? []).map((h: any) => `หยุด ${h.date} ${scrub(String(h.note ?? ''), teachers).slice(0, 60)}`.trim());
    return `<news>\n${lines.join('\n').slice(0, MAX_TEXT) || 'ไม่มีวันหยุดในช่วงนี้'}\n</news>`;
  }

  const n = span(i.days, 90);
  const q = db.from('announcements').select(COLS).eq('class_id', classId);
  const { data: rows } = name === 'get_work'
    ? await q.in('kind', ['homework', 'exam']).gte('due_date', today).lte('due_date', addDays(today, n)).order('due_date').limit(30)
    : await q.eq('kind', 'announce').gte('created_at', new Date(now.getTime() - n * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(20);
  const list = await visibleRows(db, rows ?? [], now);
  // deno-lint-ignore no-explicit-any
  for (const a of list as any[]) if (a.teacher_name) teachers.push(a.teacher_name);
  // deno-lint-ignore no-explicit-any
  const lines = (list as any[]).map((a) => name === 'get_work'
    ? dueText({ kind: a.kind, title: a.title, subject: a.subject, date: a.due_date, mode: a.ai_mode }, teachers)
    : '- ' + scrub(String(a.title ?? ''), teachers).slice(0, 90));
  const tag = name === 'get_work' ? 'due' : 'news';
  return `<${tag}>\n${lines.join('\n').slice(0, MAX_TEXT) || (name === 'get_work' ? 'ไม่มีงานหรือสอบในช่วงนี้' : 'ไม่มีประกาศในช่วงนี้')}\n</${tag}>`;
}

// สร้างเกม: เครื่องมือนี้แค่ขึ้นการ์ดให้กด ตัวสร้างจริงคือ game-ai (กรง ตัวตรวจ โควตา และงบของระบบเกมเดิม)
export const MAKE_GAME_TOOL = {
  name: 'make_game',
  description: 'ขึ้นการ์ดให้นักเรียนกดสร้างเกมด้วยช่างเกมของแอป ใช้เมื่อนักเรียนขอให้สร้างเกมไว้เล่น ยังไม่ได้สร้างจนกว่านักเรียนจะกดปุ่มเอง',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'ชื่อเกมสั้นๆ ไม่เกิน 40 ตัวอักษร' },
      kind: { type: 'string', enum: ['2d', 'map'], description: '2d = เกมหน้าจอเดียว (ปกติใช้อันนี้) · map = เกมเดินในแผนที่โรงเรียน 3 มิติ' },
      brief: { type: 'string', description: 'คำสั่งถึงช่างเกมเป็นภาษาไทย: แนวเกม วิธีเล่น ปุ่มบนมือถือ การนับคะแนน ไม่เกิน 500 ตัวอักษร ห้ามใส่ชื่อคนหรือข้อมูลส่วนตัว' },
    },
    required: ['title', 'kind', 'brief'],
  },
};

export type GameCard = { type: 'game'; title: string; kind: '2d' | 'map'; brief: string };

export function gameOf(input: unknown): GameCard | null {
  const i = (input ?? {}) as { title?: unknown; kind?: unknown; brief?: unknown };
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const title = text(i.title, 40).replace(/[{}"<>`]/g, '').trim(), brief = text(i.brief, 600);
  if (!title || brief.length < 2 || checkText(title) || checkText(brief)) return null;
  return { type: 'game', title, kind: i.kind === 'map' ? 'map' : '2d', brief };
}

// สร้างรูป: เครื่องมือนี้แค่ขึ้นการ์ดให้กด ตัวสร้างจริงคือฟังก์ชัน image-gen (สวิตช์ โควตา เพดานเงิน ตัวตรวจ)
export const MAKE_IMAGE_TOOL = {
  name: 'make_image',
  description: 'ขึ้นการ์ดให้ผู้ใช้กดสร้างรูปด้วย AI (โปสเตอร์ ใบงาน ภาพประกอบบทเรียน) ใช้เมื่อผู้ใช้ขอให้สร้าง วาด หรือทำรูปใหม่ ยังไม่ได้สร้างจนกว่าผู้ใช้จะกดปุ่มเอง',
  input_schema: {
    type: 'object',
    properties: {
      template: { type: 'string', enum: ['poster', 'worksheet', 'illustration'], description: 'poster = โปสเตอร์ · worksheet = ใบงาน · illustration = ภาพประกอบบทเรียน' },
      text: { type: 'string', description: 'สิ่งที่อยากได้ในรูปเป็นภาษาไทย รวมข้อความที่ต้องมีในรูป ไม่เกิน 300 ตัวอักษร ห้ามใส่ชื่อคนหรือข้อมูลส่วนตัว' },
    },
    required: ['template', 'text'],
  },
};
export type ImageCard = { type: 'image'; template: 'poster' | 'worksheet' | 'illustration'; text: string };
export function imageCardOf(input: unknown): ImageCard | null {
  const i = (input ?? {}) as { template?: unknown; text?: unknown };
  const text = typeof i.text === 'string' ? i.text.replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  if (text.length < 4 || checkText(text)) return null;
  return { type: 'image', template: i.template === 'worksheet' || i.template === 'illustration' ? i.template : 'poster', text };
}
export const IMAGE_NOTE = 'ขึ้นการ์ดให้แล้ว ยังไม่ได้สร้างรูป ผู้ใช้ต้องกดปุ่ม "สร้างรูป" บนการ์ดเอง บอกสั้นๆ ให้กด ห้ามบอกว่าสร้างแล้ว';
// เสนอการ์ดเฉพาะเมื่อแอดมินเปิดสวิตช์ของบทบาทนั้น · อ่านไม่ได้หรือยังไม่มีตาราง = ปิด · ม.1 ปิดเสมอ
// deno-lint-ignore no-explicit-any
export async function imageOn(db: any, role: 'student' | 'teacher', classId = ''): Promise<boolean> {
  if (classId.startsWith('ม.1/')) return false;
  try {
    const { data, error } = await db.from('image_settings').select('student_on, teacher_on').eq('id', 1).maybeSingle();
    return !error && data?.[role === 'student' ? 'student_on' : 'teacher_on'] === true;
  } catch { return false; }
}
