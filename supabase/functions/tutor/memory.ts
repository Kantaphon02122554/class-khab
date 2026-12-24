// ความจำของน้องคาบ: จดเฉพาะเรื่องการเรียนตามหมวดตายตัว (สไตล์คำตอบ วิชาที่ถนัด/ยังไม่ถนัด เป้าหมาย) หมวดอื่นไม่รับ
// ผูกกับเลขประจำตัวจากโทเค็นที่ตรวจผ่านแล้วเท่านั้น นักเรียนดู ลบ และปิดเองได้ ไม่มีทางอ่านจากฝั่งครูหรือแอดมิน
import { checkText } from '../_shared/chatfilter.ts';
import { redact, strip } from './prompt.ts';

export const STYLES: Record<string, string> = {
  short: 'ชอบคำตอบสั้นกระชับ', detailed: 'ชอบคำตอบละเอียด', casual: 'ชอบคุยแบบเป็นกันเอง', polite: 'ชอบภาษาสุภาพ',
  examples: 'ชอบให้ยกตัวอย่าง', steps: 'ชอบให้อธิบายทีละขั้น',
};
const OPPOSITE: Record<string, string> = { short: 'detailed', detailed: 'short', casual: 'polite', polite: 'casual' };
export const GOAL_MAX = 80;

export type Kind = 'style' | 'weak' | 'strong' | 'goal';
export type Note = { kind: Kind; value: string };
export type Memory = { enabled: boolean; noticed: boolean; items: (Note & { id: number })[] };

export const noteText = (n: Note): string =>
  n.kind === 'style' ? STYLES[n.value] ?? '' : n.kind === 'weak' ? `ยังไม่ถนัด${n.value}` : n.kind === 'strong' ? `ถนัด${n.value}` : `เป้าหมาย: ${n.value}`;

// รายชื่อวิชาต้องอยู่ในคำอธิบาย ไม่งั้น AI ส่งชื่อย่อมาแล้วถูกปฏิเสธเงียบๆ
export const rememberTool = (subjects: string[]) => ({
  name: 'remember',
  description: 'จดเรื่องการเรียนของนักเรียนคนนี้ไว้ปรับคำตอบครั้งหน้า ใช้เมื่อนักเรียนบอกหรือแสดงชัดว่าชอบคำตอบแบบไหน ถนัดหรือไม่ถนัดวิชาใด หรือมีเป้าหมายการเรียนอะไร ไม่ต้องจดซ้ำของที่อยู่ใน <memory> แล้ว ห้ามจดเรื่องส่วนตัว ความรู้สึก นิสัย สุขภาพ ครอบครัว ความสัมพันธ์ หรือชื่อคน',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['style', 'weak', 'strong', 'goal'] },
      value: { type: 'string', description: 'style: short, detailed, casual, polite, examples หรือ steps · weak/strong: ต้องเป็นหนึ่งใน ' + subjects.filter((s) => s !== 'ทั่วไป').join(', ') + ' · goal: เป้าหมายการเรียนสั้นๆ' },
    },
    required: ['kind', 'value'],
  },
});

// ค่าที่ AI ส่งมาไม่เชื่อ: ตรวจหมวดและค่าเอง ข้อความเป้าหมายผ่านตัวกรองคำและตัดสิ่งระบุตัวคนก่อน
export function parseNote(input: unknown, subjects: string[], known?: Set<string>): Note | null {
  const { kind, value } = (input ?? {}) as { kind?: unknown; value?: unknown };
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s+/g, ' ').trim();
  if (kind === 'style') return Object.hasOwn(STYLES, v) ? { kind, value: v } : null;
  if (kind === 'weak' || kind === 'strong') return subjects.includes(v) && v !== 'ทั่วไป' ? { kind, value: v } : null;
  if (kind !== 'goal' || v.length < 3 || v.length > GOAL_MAX || checkText(v)) return null;
  const safe = strip(redact(v, { ids: true, known })).trim();
  return safe === v ? { kind, value: safe } : null;   // มีอีเมล เบอร์ เลขประจำตัว หรือแท็กปน = ไม่จด
}

export function memoryBlock(items: Note[]): string {
  if (!items.length) return '';
  const pick = (k: Kind) => items.filter((n) => n.kind === k).map((n) => (k === 'style' ? STYLES[n.value] : strip(n.value))).filter(Boolean).join(', ');
  const lines = ([['style', 'สไตล์คำตอบ'], ['weak', 'วิชาที่ยังไม่ถนัด'], ['strong', 'วิชาที่ถนัด'], ['goal', 'เป้าหมาย']] as const)
    .map(([k, label]) => [label, pick(k)]).filter(([, v]) => v).map(([label, v]) => `${label}: ${v}`);
  return lines.length ? `<memory>\n${lines.join('\n')}\n</memory>` : '';
}

const OFF: Memory = { enabled: false, noticed: false, items: [] };

// อ่านไม่ได้ (เช่นยังไม่ได้สร้างตาราง) = ถือว่าปิด จะได้ไม่จดหรือใช้อะไรโดยที่นักเรียนคุมไม่ได้
// deno-lint-ignore no-explicit-any
export async function memoryState(db: any, sid: string): Promise<Memory> {
  const [p, m] = await Promise.all([
    db.from('tutor_memory_pref').select('enabled, noticed').eq('student_id', sid).maybeSingle(),
    db.from('tutor_memory').select('id, kind, value').eq('student_id', sid).order('id').limit(40),
  ]);
  if (p.error || m.error) { console.error('memory', p.error?.code ?? m.error?.code); return OFF; }
  return { enabled: p.data?.enabled ?? true, noticed: p.data?.noticed ?? false, items: m.data ?? [] };
}

// จดหนึ่งเรื่อง: ของที่ขัดกันลบออกก่อน (สั้น/ละเอียด, ถนัด/ไม่ถนัดวิชาเดียวกัน, เป้าหมายมีได้อันเดียว)
// deno-lint-ignore no-explicit-any
export async function saveNote(db: any, sid: string, n: Note): Promise<{ id: number; text: string } | null> {
  const drop = () => db.from('tutor_memory').delete().eq('student_id', sid);
  if (n.kind === 'style' && OPPOSITE[n.value]) await drop().eq('kind', 'style').eq('value', OPPOSITE[n.value]);
  if (n.kind === 'weak' || n.kind === 'strong') await drop().eq('kind', n.kind === 'weak' ? 'strong' : 'weak').eq('value', n.value);
  if (n.kind === 'goal') await drop().eq('kind', 'goal');
  const { data, error } = await db.from('tutor_memory').upsert({ student_id: sid, kind: n.kind, value: n.value }, { onConflict: 'student_id,kind,value' }).select('id').maybeSingle();
  if (error || !data) { console.error('memory save', error?.code); return null; }
  return { id: data.id, text: noteText(n) };
}

// คำสั่งจากหน้า "ความจำ" ของนักเรียน · คืน null = คำขอผิดรูปแบบ
// deno-lint-ignore no-explicit-any
export async function memoryAction(db: any, sid: string, b: any): Promise<Record<string, unknown> | null> {
  let error: { code?: string } | null = null;
  if (b.action === 'memory_delete') {
    if (!Number.isInteger(b.id) || b.id <= 0) return null;
    ({ error } = await db.from('tutor_memory').delete().eq('student_id', sid).eq('id', b.id));
  } else if (b.action === 'memory_clear') {
    ({ error } = await db.from('tutor_memory').delete().eq('student_id', sid));
  } else if (b.action === 'memory_set') {
    const patch: Record<string, boolean> = {};
    if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
    if (b.noticed === true) patch.noticed = true;
    if (!Object.keys(patch).length) return null;
    ({ error } = await db.from('tutor_memory_pref').upsert({ student_id: sid, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'student_id' }));
  } else if (b.action !== 'memory') return null;
  if (error) { console.error('memory action', error.code); return { ok: false, error: 'unavailable' }; }
  const s = await memoryState(db, sid);
  return { ok: true, enabled: s.enabled, noticed: s.noticed, items: s.items.map((n) => ({ id: n.id, kind: n.kind, text: noteText(n) })) };
}
