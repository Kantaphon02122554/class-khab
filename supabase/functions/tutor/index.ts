import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { type AiMode, type Homework, imageError, strip, systemPrompt } from './prompt.ts';

// แชตบอท "เพื่อนติว" (Claude Haiku) — เว็บเรียกด้วย anon key + โทเค็นห้อง + โทเค็นนักเรียน (sid, ล็อกอินด้วยอีเมลโรงเรียน)
// {action:'quota'|'ask', token, sid, hw_id?, subject?, exam?, question, image?, history?:[{r:'u'|'a', t}]}
//  hw_id = ถามจากหน้าการบ้าน: งานต้องเป็นของห้องนักเรียนและครูไม่ได้ปิด AI (announcements.ai_mode) · image = JPEG base64 ข้อความละ 1 รูป
// ความปลอดภัยด้านเงิน: คีย์ Anthropic อยู่ใน secret ANTHROPIC_API_KEY ฝั่งเซิร์ฟเวอร์เท่านั้น · จำกัดต่อคนต่อวัน (ถามทั่วไป PER_STUDENT, การบ้าน PER_HOMEWORK นับแยกกัน) · ทั้งระบบต่อวัน (DAILY_CAP รวมสองแบบ)
// · ใช้ได้ไม่เกิน TUTOR_SHARE ของงบรายเดือน (ai_budget ใช้ร่วมกับการตรวจข้อความ ที่เหลือกันไว้ให้ตรวจ) · สวิตช์ปิดฉุกเฉิน tutor_switch · จองสิทธิ์ใน SQL (tutor_reserve) กันยิงพร้อมกัน
// ไม่เก็บและไม่ log ข้อความหรือรูป ไม่ส่งชื่อ/เลขประจำตัว/ห้องไปให้ AI · ไม่บันทึกว่าใครถามงานไหน (tutor_usage มีแค่จำนวนครั้งต่อวัน) · ประวัติสนทนาอยู่ในเครื่องนักเรียน ส่งมาเฉพาะ 4 รายการล่าสุด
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
const PRICE_IN = 0.10, PRICE_OUT = 0.50;    // ดอลลาร์ต่อล้านโทเค็น (ตรงกับฟังก์ชัน AI อื่น) — ตรวจราคาล่าสุดก่อนเปลี่ยนโมเดล
const PER_STUDENT = Number(Deno.env.get('TUTOR_PER_STUDENT') ?? 4);   // คำถามทั่วไปต่อคนต่อวัน
const PER_HOMEWORK = Number(Deno.env.get('TUTOR_PER_HOMEWORK') ?? 10);   // ข้อความเรื่องการบ้านต่อคนต่อวัน (รวมทุกงาน)
const DAILY_CAP = Number(Deno.env.get('TUTOR_DAILY_CAP') ?? 300);     // คำถามต่อวันทั้งระบบ
const MONTHLY_USD = Number(Deno.env.get('AI_MONTHLY_USD') ?? 4);      // งบ AI รวมต่อเดือน (ai_budget)
const TUTOR_SHARE = Number(Deno.env.get('TUTOR_SHARE') ?? 0.5);       // สัดส่วนของงบที่แชตบอทใช้ได้
const REQ_MAX = 500_000;                    // รูป 300 KB เป็น base64 ราว 410 KB + ข้อความ
const SUBJECTS = ['ทั่วไป', 'คณิตศาสตร์', 'วิทยาศาสตร์', 'ฟิสิกส์', 'เคมี', 'ชีววิทยา', 'ภาษาไทย', 'ภาษาอังกฤษ', 'สังคมศึกษา', 'ประวัติศาสตร์'];
const EXAMS = ['', 'A-Level', 'TGAT', 'TPAT', 'O-NET', 'สอบกลางภาค/ปลายภาค'];

const bkkNow = () => new Date(Date.now() + 7 * 3600_000);
const bkkDay = () => bkkNow().toISOString().slice(0, 10);
const bkkMonth = () => bkkNow().toISOString().slice(0, 7);
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

async function left(key: string, per: number): Promise<number> {
  const { data } = await db.from('tutor_usage').select('n').eq('day', bkkDay()).eq('student_id', key).maybeSingle();
  return Math.max(0, per - (data?.n ?? 0));
}

// การบ้านของห้องนี้ที่ถึงเวลาแจ้งแล้วและครูไม่ได้ปิด AI ไม่งั้นคืนรหัสผิดพลาด
async function homework(id: number, classId: string): Promise<{ hw: Homework; mode: AiMode } | { error: string; status: number }> {
  const { data: a, error } = await db.from('announcements').select('kind, title, body, subject, start_at, ai_mode').eq('id', id).eq('class_id', classId).maybeSingle();
  if (error) { console.error('homework', error.code); return { error: 'unavailable', status: 503 }; }
  if (!a || a.kind !== 'homework' || (a.start_at && Date.parse(a.start_at) > Date.now())) return { error: 'hw_gone', status: 404 };
  if (a.ai_mode !== 'hint' && a.ai_mode !== 'explain') return { error: 'hw_off', status: 403 };
  return { hw: { title: a.title, body: a.body, subject: a.subject }, mode: a.ai_mode };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  if (Number(req.headers.get('content-length') ?? 0) > REQ_MAX) return json({ ok: false, error: 'image_big' }, 413);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'login' }, 401);   // ต้องล็อกอินด้วยอีเมลโรงเรียน (ระบุตัวนักเรียนเพื่อนับสิทธิ์)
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
  if (bad) return json({ ok: false, error: 'filter_' + bad }, 422);
  const subject = SUBJECTS.includes(b.subject) ? b.subject : 'ทั่วไป';
  const exam = EXAMS.includes(b.exam) ? b.exam : '';

  // ประวัติสนทนาจากเครื่องนักเรียน: ไม่เกิน 4 รายการ สลับ u/a เริ่มที่ u ตัดความยาว (ไม่เชื่อ role อื่น)
  const hist: { role: 'user' | 'assistant'; content: string }[] = [];
  if (Array.isArray(b.history)) {
    for (const h of b.history.slice(-4)) {
      const role = h?.r === 'a' ? 'assistant' : h?.r === 'u' ? 'user' : null, t = clean(h?.t, role === 'assistant' ? 1500 : 600);
      if (!role || !t) continue;
      if (hist.length === 0 ? role !== 'user' : hist[hist.length - 1].role === role) continue;
      hist.push({ role, content: role === 'user' ? `<q>${strip(t)}</q>` : t });
    }
    if (hist.length && hist[hist.length - 1].role === 'user') hist.pop();   // รอบล่าสุดต้องเป็นคำตอบของ AI แล้วตามด้วยคำถามใหม่
  }

  const day = bkkDay(), month = bkkMonth();
  const { data: rsv, error: rerr } = await db.rpc('tutor_reserve', { p_student: key, p_day: day, p_per: per, p_daily: DAILY_CAP, p_budget: Math.round(MONTHLY_USD * TUTOR_SHARE * 1_000_000) });
  if (rerr) { console.error('reserve', rerr.message); return json({ ok: false, error: 'unavailable' }, 503); }
  if (rsv !== 'ok') return json({ ok: false, error: rsv, left: rsv === 'limit' ? 0 : undefined }, rsv === 'limit' ? 429 : 503);
  const refund = () => db.rpc('tutor_refund', { p_student: key, p_day: day });

  try {
    const text = `<q>${strip(question)}</q>`;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 800, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
        system: systemPrompt({ subject, exam, hw, mode }),
        messages: [...hist, { role: 'user', content: image ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } }, { type: 'text', text }] : text }],
      }),
      signal: AbortSignal.timeout(image ? 40_000 : 25_000),
    });
    if (!res.ok) { console.error('tutor http', res.status); await refund(); return json({ ok: false, error: 'unavailable' }, 503); }
    const j = await res.json();
    const micro = Math.round((j.usage?.input_tokens ?? 0) * PRICE_IN + (j.usage?.output_tokens ?? 0) * PRICE_OUT);
    await db.rpc('ai_charge', { p_month: month, p_micro: micro });
    // AI ปฏิเสธคำขอ: มีค่าใช้จ่ายแล้ว จึงไม่คืนสิทธิ์
    if (j.stop_reason === 'refusal') return json({ ok: false, error: 'refused', left: await left(key, per) }, 422);
    // deno-lint-ignore no-explicit-any
    const answer = (j.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('').trim().slice(0, 4000);
    if (!answer) { await refund(); return json({ ok: false, error: 'unavailable' }, 503); }
    return json({ ok: true, answer, cut: j.stop_reason === 'max_tokens', left: await left(key, per) });
  } catch (e) {
    console.error('tutor', (e as Error).name);
    await refund();
    return json({ ok: false, error: 'unavailable' }, 503);
  }
});
