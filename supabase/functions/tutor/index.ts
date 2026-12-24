import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyTeacherToken, verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { bkkMonth, capMicro, charge, overBudget, type Role, type Usage } from '../_shared/aiPrice.ts';
import { studentContext } from './context.ts';
import { parseDraft, parseQuiz } from './parse.ts';
import { budgetFacts, gapFacts, healthFacts, roomFacts, statsFacts } from './adminfacts.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { reserve, safe } from '../_shared/limit.ts';
import { type AiMode, type Homework, imageError, strip, studentSystem, type SystemBlock, teacherDraft, teacherQuiz, adminSystem, redact, arabic } from './prompt.ts';

// "น้องคาบ" AI ตัวเดียว (Claude Haiku) · เว็บเรียกด้วย anon key + โทเค็น · บทบาทตัดสินฝั่งเซิร์ฟเวอร์จากโทเค็นที่ตรวจผ่านเท่านั้น
// นักเรียน: {action:'quota'|'ask'|'report', token, sid, hw_id?, subject?, exam?, question, image?, history?:[{r:'u'|'a', t}]}
//  hw_id = ถามจากหน้าการบ้าน: งานต้องเป็นของห้องนักเรียนและครูไม่ได้ปิด AI (announcements.ai_mode) · image = JPEG base64 ข้อความละ 1 รูป
// ครู: {action:'quota'|'draft'|'quiz'|'missing'|'report', ttoken, ...} · ผลเป็นร่างเติมลงฟอร์ม ครูกดส่ง/บันทึกเอง
//  draft: {kind, subject?, points} · quiz: {subject?, n, material} · missing: สรุปคนยังไม่ส่งงานด้วย SQL ล้วน ไม่ส่งอะไรให้ AI
// แอดมิน: {action:'quota'|'ask'|'report'|'reports'|'done', password, question|id} · ถามสถานะระบบ AI เรียกได้แค่เครื่องมืออ่านอย่างเดียว ผลเป็นตัวเลขรวม
// ความปลอดภัยด้านเงิน: คีย์ Anthropic อยู่ใน secret ANTHROPIC_API_KEY ฝั่งเซิร์ฟเวอร์เท่านั้น · จำกัดต่อคนต่อวัน (ถามทั่วไป PER_STUDENT, การบ้าน PER_HOMEWORK นับแยกกัน) · ทั้งระบบต่อวัน (DAILY_CAP รวมสองแบบ)
// · งบรายเดือนแยกตามบทบาท (_shared/aiPrice.ts) · สวิตช์ปิดฉุกเฉิน tutor_switch · จองสิทธิ์ใน SQL (tutor_reserve) กันยิงพร้อมกัน
// ไม่เก็บและไม่ log ข้อความหรือรูป ไม่ส่งชื่อ/เลขประจำตัว/ห้องไปให้ AI · ไม่บันทึกว่าใครถามงานไหน · ประวัติสนทนาอยู่ในเครื่องผู้ใช้ ส่งมาเฉพาะ 4 รายการล่าสุด
// "รายงานคำตอบนี้" เท่านั้นที่เก็บข้อความ (ai_reports ไม่เก็บว่าใครรายงาน ลบเมื่อเกิน 90 วัน)
// แนวข้อสอบ (A-Level/TGAT/TPAT/O-NET ฯลฯ): AI แต่งโจทย์ฝึกใหม่ในสไตล์นั้นเท่านั้น ไม่พิมพ์ข้อสอบจริง (ลิขสิทธิ์) และชี้ไปแหล่งทางการ
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MODEL = 'claude-haiku-5-5';
const MAX_TOKENS = 600;
const PER_STUDENT = Number(Deno.env.get('TUTOR_PER_STUDENT') ?? 4);   // คำถามทั่วไปต่อคนต่อวัน
const PER_HOMEWORK = Number(Deno.env.get('TUTOR_PER_HOMEWORK') ?? 10);   // ข้อความเรื่องการบ้านต่อคนต่อวัน (รวมทุกงาน)
const DAILY_CAP = Number(Deno.env.get('TUTOR_DAILY_CAP') ?? 300);     // คำถามนักเรียนต่อวันทั้งระบบ
const PER_TEACHER = 15, TEACHER_DAILY = 100;   // คำขอ AI ต่อครูต่อวัน / ครูรวมต่อวัน
const ADMIN_DAILY = 10, ADMIN_ROUNDS = 3;   // คำถามต่อวัน / รอบเรียกเครื่องมือต่อคำถาม
const NO_TOTAL_CAP = 1_000_000_000_000;     // งบเช็กตามบทบาทก่อนจอง ยอดรวมทุกบทบาทไม่ใช้ตัดสินใน tutor_reserve
const REQ_MAX = 500_000;                    // รูป 300 KB เป็น base64 ราว 410 KB + ข้อความ
const REPORTS_PER_DAY = 100;                // ทั้งระบบ (ไม่เก็บตัวผู้ใช้ จึงจำกัดรวม)
const SUBJECTS = ['ทั่วไป', 'คณิตศาสตร์', 'วิทยาศาสตร์', 'ฟิสิกส์', 'เคมี', 'ชีววิทยา', 'ภาษาไทย', 'ภาษาอังกฤษ', 'สังคมศึกษา', 'ประวัติศาสตร์'];
const EXAMS = ['', 'A-Level', 'TGAT', 'TPAT', 'O-NET', 'สอบกลางภาค/ปลายภาค'];

const bkkDay = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
// นับรวมต่อวันว่าโดนกรอง/AI ปฏิเสธกี่ครั้ง (พลาดได้ ไม่กระทบคำตอบ)
const flag = async (kind: 'refused' | 'filtered') => { const { error } = await db.rpc('ai_flag', { p_day: bkkDay(), p_kind: kind }); if (error) console.error('ai_flag', error.code); };

async function left(key: string, per: number): Promise<number> {
  const { data } = await db.from('tutor_usage').select('n').eq('day', bkkDay()).eq('student_id', key).maybeSingle();
  return Math.max(0, per - (data?.n ?? 0));
}

type Msg = { role: 'user' | 'assistant'; content: unknown };
// ประวัติจากเครื่องผู้ใช้: ไม่เกิน 4 รายการ สลับ u/a เริ่มที่ u ตัดความยาว (ไม่เชื่อ role อื่น)
// เลขประจำตัวจริงที่ปนอยู่ในข้อความ (เทียบทะเบียน) · อ่านทะเบียนไม่ได้ = undefined ให้ตัดเลขยาวทั้งหมดแทน
async function knownIds(...texts: string[]): Promise<Set<string> | undefined> {
  const found = [...new Set(arabic(texts.join('\n')).match(/(?<!\d)\d{4,8}(?!\d)/g) ?? [])].slice(0, 200);
  if (!found.length) return new Set();
  const { data, error } = await db.from('students').select('student_id').in('student_id', found);
  if (error || !Array.isArray(data)) { console.error('ids', error?.code); return undefined; }
  return new Set(data.map((r: { student_id: string }) => String(r.student_id)));
}

function history(raw: unknown, sid: string, known?: Set<string>): Msg[] {
  const hist: Msg[] = [];
  if (!Array.isArray(raw)) return hist;
  for (const h of raw.slice(-4)) {
    const role = h?.r === 'a' ? 'assistant' : h?.r === 'u' ? 'user' : null, t = strip(redact(clean(h?.t, role === 'assistant' ? 1500 : 600), { ids: true, sid, known }));
    if (!role || !t) continue;
    if (hist.length === 0 ? role !== 'user' : hist[hist.length - 1].role === role) continue;
    hist.push({ role, content: role === 'user' ? `<q>${t}</q>` : t });
  }
  if (hist.length && hist[hist.length - 1].role === 'user') hist.pop();   // รอบล่าสุดต้องเป็นคำตอบของ AI แล้วตามด้วยคำถามใหม่
  return hist;
}

// เรียก Claude หนึ่งครั้งและหักงบตามบทบาทจากจำนวนโทเค็นจริง · โยน error เมื่อ API ตอบผิดปกติ
async function claude(apiKey: string, role: Role, body: Record<string, unknown>, timeout: number) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, thinking: { type: 'disabled' }, output_config: { effort: 'low' }, ...body }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error('anthropic ' + res.status);
  const j = await res.json() as { content?: { type: string; text?: string; id?: string; name?: string; input?: unknown }[]; stop_reason?: string; usage?: Usage };
  await charge(db, role, j.usage);
  return j;
}
const textOf = (j: { content?: { type: string; text?: string }[] }) => (j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();

// "รายงานคำตอบนี้" (หน้าเว็บให้ยืนยันก่อน) · ไม่เก็บว่าใครรายงาน
// deno-lint-ignore no-explicit-any
async function report(role: 'student' | 'teacher' | 'admin', b: any, who = ''): Promise<Response> {
  if (who) {   // รายงานได้คนละ 5 ครั้งต่อวัน (ตัวนับไม่ผูกกับเนื้อหารายงาน)
    const q = await reserve(db, 'airep:' + who, 5, 86400);
    if (!q.ok) return json({ ok: false, error: 'rate' }, 429);
    await q.fail();   // นับไว้
  }
  const answer = clean(b.answer, 1500);
  if (!answer) return json({ ok: false, error: 'empty' }, 400);
  await db.from('ai_reports').delete().lt('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString());
  const { count, error: cerr } = await db.from('ai_reports').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
  if (cerr) return json({ ok: false, error: 'unavailable' }, 503);
  if ((count ?? 0) >= REPORTS_PER_DAY) return json({ ok: false, error: 'busy' }, 429);
  const { error } = await db.from('ai_reports').insert({ role, question: clean(b.question, 600), answer, reason: clean(b.reason, 200) });
  if (error) { console.error('report', error.code); return json({ ok: false, error: 'unavailable' }, 503); }
  return json({ ok: true });
}

// การบ้านของห้องนี้ที่ถึงเวลาแจ้งแล้วและครูไม่ได้ปิด AI ไม่งั้นคืนรหัสผิดพลาด
async function homework(id: number, classId: string): Promise<{ hw: Homework; mode: AiMode } | { error: string; status: number }> {
  const { data: a, error } = await db.from('announcements').select('kind, title, body, subject, start_at, ai_mode').eq('id', id).eq('class_id', classId).maybeSingle();
  if (error) { console.error('homework', error.code); return { error: 'unavailable', status: 503 }; }
  if (!a || a.kind !== 'homework' || (a.start_at && Date.parse(a.start_at) > Date.now())) return { error: 'hw_gone', status: 404 };
  if (a.ai_mode !== 'hint' && a.ai_mode !== 'explain') return { error: 'hw_off', status: 403 };
  return { hw: { title: a.title, body: a.body, subject: a.subject }, mode: a.ai_mode };
}

// deno-lint-ignore no-explicit-any
async function student(b: any): Promise<Response> {
  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'login' }, 401);   // ต้องล็อกอินด้วยอีเมลโรงเรียน (ระบุตัวนักเรียนเพื่อนับสิทธิ์)
  if (b.action === 'report') return report('student', b, sid);
  if (b.action !== 'quota' && b.action !== 'ask') return json({ ok: false }, 400);

  let hw: Homework | null = null, mode: AiMode = 'explain';
  if (b.hw_id !== undefined && b.hw_id !== null) {
    if (!Number.isInteger(b.hw_id) || b.hw_id <= 0) return json({ ok: false, error: 'hw_gone' }, 400);
    const h = await homework(b.hw_id, classId);
    if ('error' in h) return json({ ok: false, error: h.error }, h.status);
    hw = h.hw; mode = h.mode;
  }
  // สิทธิ์การบ้านนับแยกด้วยคีย์ 'hw:<เลขประจำตัว>' ในตารางเดิม (บอกแค่จำนวนครั้ง ไม่บอกว่างานไหน)
  const key = hw ? 'hw:' + sid : sid, per = hw ? PER_HOMEWORK : PER_STUDENT;

  if (b.action === 'quota') {
    const { data: sw } = await db.from('tutor_switch').select('enabled').eq('id', 1).maybeSingle();
    return json({ ok: true, enabled: sw?.enabled ?? true, left: await left(key, per), per, ...(hw ? { mode } : {}) });
  }

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ ok: false, error: 'unavailable' }, 503);

  const image = b.image === undefined || b.image === null ? null : b.image;
  if (image !== null) { const e = imageError(image); if (e) return json({ ok: false, error: e }, 422); }
  let question = clean(b.question, 600);
  if (!question && image) question = 'ช่วยดูรูปนี้ให้หน่อย';
  if (question.length < 2) return json({ ok: false, error: 'empty' }, 400);
  const bad = checkText(question);
  if (bad) { await flag('filtered'); return json({ ok: false, error: 'filter_' + bad }, 422); }
  const subject = SUBJECTS.includes(b.subject) ? b.subject : 'ทั่วไป';
  const exam = EXAMS.includes(b.exam) ? b.exam : '';
  // เลขประจำตัว (ของคนถามและของเพื่อน) รหัสห้อง เบอร์ อีเมล ไม่ต้องไปถึง AI · เลขในโจทย์ที่ไม่ตรงทะเบียนยังอยู่
  const asked = Array.isArray(b.history) ? b.history.slice(-4).map((h: { t?: unknown }) => clean(h?.t, 1500)) : [];
  const mine = await knownIds(question, ...asked);
  const hist = history(b.history, sid, mine);
  question = redact(question, { ids: true, sid, known: mine });

  const day = bkkDay();
  if (await overBudget(db, 'student', bkkMonth())) return json({ ok: false, error: 'budget' }, 503);
  const { data: rsv, error: rerr } = await db.rpc('tutor_reserve', { p_student: key, p_day: day, p_per: per, p_daily: DAILY_CAP, p_budget: NO_TOTAL_CAP });
  if (rerr) { console.error('reserve', rerr.message); return json({ ok: false, error: 'unavailable' }, 503); }
  if (rsv !== 'ok') return json({ ok: false, error: rsv, left: rsv === 'limit' ? 0 : undefined }, rsv === 'limit' ? 429 : 503);
  const refund = () => db.rpc('tutor_refund', { p_student: key, p_day: day });

  try {
    const context = hw ? '' : await studentContext(db, classId).catch((e) => { console.error('context', (e as Error).message.slice(0, 40)); return 'ระบบอ่านตาราง การบ้าน และประกาศไม่ได้ในตอนนี้ (ไม่ได้แปลว่าไม่มี) ให้บอกนักเรียนดูในแอป'; });
    const known = hw ? await knownIds(hw.title, hw.body ?? '', hw.subject ?? '') : undefined;
    const system: SystemBlock[] = studentSystem({ subject, exam, hw, mode, context, known });
    const text = `<q>${strip(question)}</q>`;
    const j = await claude(apiKey, 'student', {
      max_tokens: MAX_TOKENS, system,
      messages: [...hist, { role: 'user', content: image ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } }, { type: 'text', text }] : text }],
    }, image ? 40_000 : 25_000);
    // AI ปฏิเสธคำขอ: มีค่าใช้จ่ายแล้ว จึงไม่คืนสิทธิ์
    if (j.stop_reason === 'refusal') { await flag('refused'); return json({ ok: false, error: 'refused', left: await left(key, per) }, 422); }
    const answer = textOf(j).slice(0, 4000);
    if (!answer) { await refund(); return json({ ok: false, error: 'unavailable' }, 503); }
    return json({ ok: true, answer, cut: j.stop_reason === 'max_tokens', left: await left(key, per) });
  } catch (e) {
    console.error('tutor', (e as Error).message.slice(0, 60));
    await refund();
    return json({ ok: false, error: 'unavailable' }, 503);
  }
}

// สรุปคนยังไม่ส่งงานของครูคนนี้ จากฐานข้อมูลล้วน (teacher_missing) คืนเฉพาะเลขประจำตัวเหมือนหน้ากรอกคะแนน
async function missing(tid: string): Promise<Response> {
  const { data, error } = await db.rpc('teacher_missing', { p_tid: tid });
  if (error) { console.error('missing', error.code); return json({ ok: false, error: 'unavailable' }, 503); }
  return json({ ok: true, items: data ?? [] });
}

// deno-lint-ignore no-explicit-any
async function teacher(b: any): Promise<Response> {
  const tid = await verifyTeacherToken(b.ttoken);
  if (!tid) return json({ ok: false, error: 'auth' }, 401);
  const { data: t, error: terr } = await db.from('teachers').select('code_id').eq('code_id', tid).maybeSingle();
  if (terr) return json({ ok: false, error: 'unavailable' }, 503);
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  if (b.action === 'report') return report('teacher', b, 'T:' + tid);
  if (b.action === 'missing') return missing(tid);
  const key = 'T:' + tid;
  if (b.action === 'quota') return json({ ok: true, left: await left(key, PER_TEACHER), per: PER_TEACHER });
  if (b.action !== 'draft' && b.action !== 'quiz') return json({ ok: false }, 400);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ ok: false, error: 'unavailable' }, 503);
  const subject = clean(b.subject, 60);
  const raw = b.action === 'draft' ? b.points : b.material;
  const material = typeof raw === 'string' ? raw.replace(/\r/g, '').trim().slice(0, b.action === 'draft' ? 600 : 3000) : '';
  if (material.length < (b.action === 'draft' ? 5 : 40)) return json({ ok: false, error: 'short' }, 400);
  const bad = checkText(material) ?? (subject ? checkText(subject) : null);
  if (bad) { await flag('filtered'); return json({ ok: false, error: 'filter_' + bad }, 422); }
  const n = Math.min(20, Math.max(1, Math.trunc(Number(b.n)) || 5));
  const kind = ['announce', 'homework', 'exam'].includes(b.kind) ? b.kind : 'announce';
  const known = await knownIds(subject, material);
  const safe = (s: string) => redact(s, { ids: true, known });
  const p = b.action === 'draft' ? teacherDraft(kind, safe(subject), safe(material)) : teacherQuiz(safe(subject), n, safe(material));

  const day = bkkDay();
  if (await overBudget(db, 'teacher', bkkMonth())) return json({ ok: false, error: 'budget' }, 503);
  const { data: rsv, error: rerr } = await db.rpc('tutor_reserve', { p_student: key, p_day: day, p_per: PER_TEACHER, p_daily: TEACHER_DAILY, p_budget: NO_TOTAL_CAP });
  if (rerr) { console.error('reserve', rerr.message); return json({ ok: false, error: 'unavailable' }, 503); }
  if (rsv !== 'ok') return json({ ok: false, error: rsv }, rsv === 'limit' ? 429 : 503);
  const refund = () => db.rpc('tutor_refund', { p_student: key, p_day: day });
  // คืนโควตาเฉพาะเมื่อเรียก AI ไม่สำเร็จ ได้คำตอบกลับมาแล้ว = เสียค่าเรียกแล้ว ไม่คืน
  try {
    const j = await claude(apiKey, 'teacher', { max_tokens: b.action === 'quiz' ? 3000 : MAX_TOKENS, system: p.system, messages: [{ role: 'user', content: p.user }] }, b.action === 'quiz' ? 60_000 : 25_000);
    if (j.stop_reason === 'refusal') { await flag('refused'); return json({ ok: false, error: 'refused' }, 422); }
    const text = textOf(j);
    if (b.action === 'draft') {
      const draft = parseDraft(text);
      if (!draft) return json({ ok: false, error: 'bad_output' }, 502);
      return json({ ok: true, draft, left: await left(key, PER_TEACHER) });
    }
    const questions = parseQuiz(text, n);
    if (!questions.length) return json({ ok: false, error: 'bad_output' }, 502);
    return json({ ok: true, questions, left: await left(key, PER_TEACHER) });
  } catch (e) {
    console.error('tutor teacher', (e as Error).message.slice(0, 60));
    await refund();
    return json({ ok: false, error: 'unavailable' }, 503);
  }
}

const ADMIN_TOOLS = ([
  ['admin_health', 'สุขภาพระบบตอนนี้: งานแจ้งเตือนอัตโนมัติ คำตอบ HTTP การแจ้งเตือนที่ส่ง เครื่องที่รับแจ้งเตือน จำนวนเนื้อหา'],
  ['admin_stats', 'สถิติ 30 วัน: ผู้ใช้ต่อวัน เครื่องแจ้งเตือนใหม่ จำนวนบัญชีที่เคยล็อกอิน'],
  ['admin_login_gaps', 'นักเรียนที่ยังเข้าระบบไม่ได้ (ตัวเลขรวม)'],
  ['admin_rooms', 'ภาพรวมห้องเรียน: กี่ห้องยังไม่มีเครื่องรับแจ้งเตือน ตาราง หรือรหัสห้อง'],
  ['ai_budget', 'งบ AI เดือนนี้ที่ใช้ไปแยกตามบทบาท และเพดาน'],
] as const).map(([name, description]) => ({ name, description, input_schema: { type: 'object', properties: {} } }));

// เรียกเครื่องมือหนึ่งตัว · คืนเฉพาะตัวเลขรวมจาก adminfacts ห้ามส่งข้อความ error ดิบให้ AI
async function adminTool(name: string): Promise<unknown> {
  if (name === 'ai_budget') {
    const month = bkkMonth();
    const [a, r] = await Promise.all([
      db.from('ai_budget').select('micro_usd').eq('month', month).maybeSingle(),
      db.from('ai_budget_role').select('role, micro_usd').eq('month', month),
    ]);
    if (a.error || r.error) throw new Error('budget');
    return budgetFacts(month, a.data?.micro_usd, r.data, (role) => capMicro(role as Role));
  }
  if (!ADMIN_TOOLS.some((t) => t.name === name)) throw new Error('unknown');
  const { data, error } = await db.rpc(name, name === 'admin_stats' ? { p_days: 30 } : {});
  if (error) { console.error('admin tool', name, error.code); throw new Error('rpc'); }
  if (name === 'admin_health') return healthFacts(data);
  if (name === 'admin_stats') return statsFacts(data);
  if (name === 'admin_login_gaps') return gapFacts(data);
  return roomFacts(data);
}

// deno-lint-ignore no-explicit-any
async function admin(b: any, req: Request): Promise<Response> {
  let gate: 'ok' | 'rate' | 'admin';
  try { gate = await adminGate(db, ipOf(req), b.password); }
  catch (e) { console.error('gate', (e as Error).message.slice(0, 40)); return json({ ok: false, error: 'unavailable' }, 503); }
  if (gate !== 'ok') return json({ ok: false, error: gate === 'rate' ? 'rate' : 'auth' }, gate === 'rate' ? 429 : 401);
  if (b.action === 'report') return report('admin', b);
  if (b.action === 'reports') {   // คำตอบที่ถูกรายงานและยังไม่จัดการ
    const { data, error } = await db.from('ai_reports').select('id, created_at, role, question, answer').eq('status', 'open').order('id', { ascending: false }).limit(30);
    if (error) { console.error('reports', error.code); return json({ ok: false, error: 'unavailable' }, 503); }
    return json({ ok: true, items: data ?? [] });
  }
  if (b.action === 'done') {
    if (!Number.isInteger(b.id) || b.id <= 0) return json({ ok: false }, 400);
    const { error } = await db.from('ai_reports').update({ status: 'done' }).eq('id', b.id);
    return error ? json({ ok: false, error: 'unavailable' }, 503) : json({ ok: true });
  }
  const key = 'A:admin';
  if (b.action === 'quota') return json({ ok: true, left: await left(key, ADMIN_DAILY), per: ADMIN_DAILY });
  if (b.action !== 'ask') return json({ ok: false }, 400);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ ok: false, error: 'unavailable' }, 503);
  const raw = clean(b.question, 500);
  const question = redact(raw, { ids: true, known: await knownIds(raw) });   // อีเมล รหัสห้อง เบอร์ เลขประจำตัว ตัดทิ้งก่อนส่ง
  if (question.length < 2) return json({ ok: false, error: 'empty' }, 400);

  const day = bkkDay();
  if (await overBudget(db, 'admin', bkkMonth())) return json({ ok: false, error: 'budget' }, 503);
  const { data: rsv, error: rerr } = await db.rpc('tutor_reserve', { p_student: key, p_day: day, p_per: ADMIN_DAILY, p_daily: ADMIN_DAILY, p_budget: NO_TOTAL_CAP });
  if (rerr) { console.error('reserve', rerr.message); return json({ ok: false, error: 'unavailable' }, 503); }
  if (rsv !== 'ok') return json({ ok: false, error: rsv }, rsv === 'limit' || rsv === 'busy' ? 429 : 503);
  let charged = false;
  try {
    const messages: { role: 'user' | 'assistant'; content: unknown }[] = [{ role: 'user', content: question }];
    for (let round = 0; ; round++) {
      const last = round >= ADMIN_ROUNDS;
      const j = await claude(apiKey, 'admin', { max_tokens: 800, system: adminSystem(day), tools: ADMIN_TOOLS, messages, ...(last ? { tool_choice: { type: 'none' } } : {}) }, 25_000);
      charged = true;
      if (j.stop_reason === 'refusal') { await flag('refused'); return json({ ok: false, error: 'refused' }, 422); }
      const uses = (j.content ?? []).filter((c) => c.type === 'tool_use');
      if (last || j.stop_reason !== 'tool_use' || !uses.length) {
        const answer = textOf(j).slice(0, 4000);
        if (!answer) return json({ ok: false, error: 'unavailable' }, 503);
        return json({ ok: true, answer, left: await left(key, ADMIN_DAILY) });
      }
      messages.push({ role: 'assistant', content: j.content });
      messages.push({ role: 'user', content: await Promise.all(uses.map(async (u) => {
        try { return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(await adminTool(String(u.name))) }; }
        catch { return { type: 'tool_result', tool_use_id: u.id, content: 'อ่านข้อมูลนี้ไม่ได้', is_error: true }; }
      })) });
    }
  } catch (e) {
    console.error('tutor admin', (e as Error).message.slice(0, 60));
    if (!charged) await db.rpc('tutor_refund', { p_student: key, p_day: day });
    return json({ ok: false, error: 'unavailable' }, 503);
  }
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  if (Number(req.headers.get('content-length') ?? 0) > REQ_MAX) return json({ ok: false, error: 'image_big' }, 413);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (!b || typeof b !== 'object') return json({ ok: false }, 400);
  // บทบาทตัดสินจากโทเค็นที่ตรวจผ่านในแต่ละฟังก์ชัน ค่าที่ส่งมาอย่างอื่นไม่มีผล
  if (typeof b.password === 'string') return admin(b, req);
  return typeof b.ttoken === 'string' ? teacher(b) : student(b);
}));
