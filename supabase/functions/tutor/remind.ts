// ตั้งเตือนของนักเรียนและเวลาสรุปเช้า · สั่งผ่านแชท (เครื่องมือ) หรือกดจากหน้าแอป · ผูกกับเลขประจำตัวจากโทเค็นเท่านั้น
import { checkText } from '../_shared/chatfilter.ts';
import { redact, strip } from './prompt.ts';

export const TITLE_MAX = 80, PENDING_MAX = 10, AHEAD_DAYS = 60, STEP_MS = 5 * 60_000;
export const SUMMARY_DEFAULT = '06:30', SUMMARY_FROM = '05:30', SUMMARY_TO = '08:30';

export type Reminder = { id: number; title: string; at: string };
export type Summary = { on: boolean; time: string };
export type Card =
  | ({ type: 'reminder' } & Reminder)
  | { type: 'reminder_cancelled'; id: number; title: string }
  | ({ type: 'summary' } & Summary);

export const REMINDER_TOOLS = [
  {
    name: 'set_reminder',
    description: 'ตั้งแจ้งเตือนให้นักเรียนคนนี้ ใช้เมื่อนักเรียนขอให้เตือน ตั้งได้เลยไม่ต้องถามยืนยัน ถ้านักเรียนไม่ได้บอกเวลาให้ถามก่อน',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: `เรื่องที่จะเตือน ไม่เกิน ${TITLE_MAX} ตัวอักษร` },
        date: { type: 'string', description: 'YYYY-MM-DD ตามเวลาไทย' },
        time: { type: 'string', description: 'HH:MM แบบ 24 ชั่วโมง ตามเวลาไทย' },
      },
      required: ['title', 'date', 'time'],
    },
  },
  { name: 'cancel_reminder', description: 'ยกเลิกเตือนตามเลขที่อยู่ใน <reminders>', input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
  {
    name: 'set_summary',
    description: `ตั้งสรุปเช้าที่แจ้งเตือนทุกวันเรียน: เปิดหรือปิด และเวลาส่งระหว่าง ${SUMMARY_FROM} ถึง ${SUMMARY_TO}`,
    input_schema: { type: 'object', properties: { on: { type: 'boolean' }, time: { type: 'string', description: 'HH:MM (ไม่ใส่ = ใช้เวลาเดิม)' } }, required: ['on'] },
  },
];

const two = (n: number) => String(n).padStart(2, '0');
// เวลาไทยแบบ YYYY-MM-DD HH:MM
export const localTime = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');

// ปัดขึ้นเป็นช่วง 5 นาที (ตัวส่งรันทุก 5 นาที) · ต้องเป็นเวลาข้างหน้าและไม่เกิน AHEAD_DAYS วัน
export function parseWhen(date: unknown, time: unknown, now = new Date()): string | null {
  if (typeof date !== 'string' || typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const day = Date.parse(date + 'T00:00:00Z');
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== date) return null;   // กันวันที่ที่ไม่มีจริง
  const [h, m] = time.split(':').map(Number);
  const ms = Math.ceil((day + (h - 7) * 3600_000 + m * 60_000) / STEP_MS) * STEP_MS;
  return ms > now.getTime() && ms <= now.getTime() + AHEAD_DAYS * 86_400_000 ? new Date(ms).toISOString() : null;
}

// เวลาสรุปเช้า: อยู่ในช่วงที่รับ ปัดเป็นช่วง 5 นาที
export function summaryTime(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{1,2}:\d{2}$/.test(v)) return null;
  const [h, m] = v.split(':').map(Number);
  if (m > 59) return null;
  const t = `${two(h)}:${two(m - (m % 5))}`;
  return t >= SUMMARY_FROM && t <= SUMMARY_TO ? t : null;
}

// deno-lint-ignore no-explicit-any
export async function reminderState(db: any, sid: string): Promise<{ reminders: Reminder[]; summary: Summary }> {
  const [r, p] = await Promise.all([
    db.from('tutor_reminders').select('id, title, at').eq('student_id', sid).is('sent_at', null).order('at').limit(PENDING_MAX),
    db.from('tutor_summary_pref').select('enabled, send_at').eq('student_id', sid).maybeSingle(),
  ]);
  if (r.error || p.error) throw new Error('reminders ' + (r.error?.code ?? p.error?.code));   // อ่านไม่ได้ ≠ ไม่มีเตือน
  return { reminders: r.data ?? [], summary: { on: p.data?.enabled ?? true, time: p.data?.send_at ?? SUMMARY_DEFAULT } };
}

export function reminderBlock(s: { reminders: Reminder[]; summary: Summary }): string {
  const lines = s.reminders.map((r) => `#${r.id} ${localTime(r.at)} ${strip(r.title)}`);
  return `<reminders>\n${lines.join('\n') || 'ไม่มีเตือนที่ตั้งไว้'}\n</reminders>\nสรุปเช้า: ${s.summary.on ? 'เปิด ' + s.summary.time : 'ปิดอยู่'}`;
}

// เครื่องที่ผูกกับบัญชีนี้และเปิดรับแจ้งเตือนไว้ (อ่านไม่ได้ = ถือว่ามี จะได้ไม่บอกผิด)
// deno-lint-ignore no-explicit-any
export async function hasDevice(db: any, sid: string): Promise<boolean> {
  const { data, error } = await db.from('push_subscriptions').select('endpoint').eq('student_id', sid).limit(1);
  return error ? true : !!data?.length;
}

// deno-lint-ignore no-explicit-any
export async function cancelReminder(db: any, sid: string, id: number): Promise<{ id: number; title: string } | null> {
  const { data, error } = await db.from('tutor_reminders').delete().eq('student_id', sid).eq('id', id).select('id, title').maybeSingle();
  if (error) throw new Error('cancel ' + error.code);
  return data ?? null;
}

// deno-lint-ignore no-explicit-any
export async function saveSummary(db: any, sid: string, on: boolean, time?: string): Promise<Summary> {
  const { error } = await db.from('tutor_summary_pref').upsert({ student_id: sid, enabled: on, ...(time ? { send_at: time } : {}), updated_at: new Date().toISOString() }, { onConflict: 'student_id' });
  if (error) throw new Error('summary ' + error.code);
  return (await reminderState(db, sid)).summary;
}

type Done = { content: string; is_error?: boolean; card?: Card };
const no = (content: string): Done => ({ content, is_error: true });

// บันทึกทันทีแล้วบอกผลจริง น้องคาบจะได้ไม่บอกว่า "ตั้งแล้ว" ทั้งที่ไม่สำเร็จ
// deno-lint-ignore no-explicit-any
export async function runReminderTool(db: any, sid: string, name: string, input: unknown, known?: Set<string>, now = new Date()): Promise<Done> {
  const i = (input ?? {}) as { title?: unknown; date?: unknown; time?: unknown; id?: unknown; on?: unknown };
  try {
    if (name === 'set_reminder') {
      const raw = typeof i.title === 'string' ? i.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) : '';
      const title = strip(redact(raw, { ids: true, sid, known })).slice(0, TITLE_MAX).trim();
      if (!title || checkText(title)) return no('ข้อความเตือนนี้ใช้ไม่ได้ ให้ขอข้อความใหม่');
      const at = parseWhen(i.date, i.time, now);
      if (!at) return no(`ตั้งไม่ได้: ต้องเป็นวันเวลาข้างหน้า ไม่เกิน ${AHEAD_DAYS} วัน`);
      const { count, error: cerr } = await db.from('tutor_reminders').select('id', { count: 'exact', head: true }).eq('student_id', sid).is('sent_at', null);
      if (cerr) throw new Error('count ' + cerr.code);
      if ((count ?? 0) >= PENDING_MAX) return no(`มีเตือนค้างครบ ${PENDING_MAX} รายการแล้ว ให้ยกเลิกบางอันก่อน`);
      const { data, error } = await db.from('tutor_reminders').upsert({ student_id: sid, title, at, sent_at: null }, { onConflict: 'student_id,at,title' }).select('id').maybeSingle();
      if (error || !data) throw new Error('save ' + error?.code);
      const warn = (await hasDevice(db, sid)) ? '' : ' · แต่ยังไม่มีเครื่องที่เปิดรับแจ้งเตือนของบัญชีนี้ บอกนักเรียนให้เปิดแจ้งเตือนก่อน ไม่งั้นจะไม่ได้รับ';
      return { content: `ตั้งแล้ว #${data.id} เวลา ${localTime(at)}: ${title}${warn}`, card: { type: 'reminder', id: data.id, title, at } };
    }
    if (name === 'cancel_reminder') {
      if (!Number.isInteger(i.id) || (i.id as number) <= 0) return no('ไม่พบเตือนเลขนี้');
      const gone = await cancelReminder(db, sid, i.id as number);
      return gone ? { content: `ยกเลิกแล้ว: ${gone.title}`, card: { type: 'reminder_cancelled', ...gone } } : no('ไม่พบเตือนเลขนี้');
    }
    if (typeof i.on !== 'boolean') return no('ต้องบอกว่าเปิดหรือปิด');
    const time = i.time === undefined || i.time === null ? undefined : summaryTime(i.time);
    if (time === null) return no(`เวลาสรุปเช้าต้องอยู่ระหว่าง ${SUMMARY_FROM} ถึง ${SUMMARY_TO}`);
    const s = await saveSummary(db, sid, i.on, time);
    let content = s.on ? `ตั้งแล้ว ส่งสรุปทุกวันเรียนเวลา ${s.time}` : 'ปิดสรุปเช้าแล้ว';
    // เครื่องที่ยังไม่ผูกกับบัญชี (เข้าด้วยรหัสห้อง) ได้สรุปตามค่าเริ่มต้นเสมอ ตั้งจากบัญชีนี้ไม่มีผลกับเครื่องนั้น
    if (!(await hasDevice(db, sid))) content += s.on ? ' · แต่ยังไม่มีเครื่องที่เปิดรับแจ้งเตือนของบัญชีนี้ บอกนักเรียนให้เปิดแจ้งเตือนก่อน' : ' สำหรับบัญชีนี้ แต่เครื่องที่ยังไม่ผูกกับบัญชีอาจยังได้รับอยู่';
    return { content, card: { type: 'summary', ...s } };
  } catch (e) {
    console.error('reminder', name, (e as Error).message.slice(0, 40));
    return no('บันทึกไม่สำเร็จ ให้บอกนักเรียนว่ายังไม่ได้ตั้ง และลองใหม่ภายหลัง');
  }
}

// คำสั่งจากหน้าแอป (รายการเตือน ปุ่มยกเลิก สลับสรุปเช้า) · คืน null = คำขอผิดรูปแบบ
// deno-lint-ignore no-explicit-any
export async function reminderAction(db: any, sid: string, b: any): Promise<Record<string, unknown> | null> {
  try {
    if (b.action === 'reminder_cancel') {
      if (!Number.isInteger(b.id) || b.id <= 0) return null;
      await cancelReminder(db, sid, b.id);
    } else if (b.action === 'summary_set') {
      const time = b.time === undefined ? undefined : summaryTime(b.time);
      if (typeof b.on !== 'boolean' || time === null) return null;
      await saveSummary(db, sid, b.on, time);
    } else if (b.action !== 'reminders') return null;
    return { ok: true, ...(await reminderState(db, sid)), device: await hasDevice(db, sid) };
  } catch (e) {
    console.error('reminder action', (e as Error).message.slice(0, 40));
    return { ok: false, error: 'unavailable' };
  }
}
