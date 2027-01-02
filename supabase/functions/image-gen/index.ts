import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyTeacherToken, verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { reserve, safe } from '../_shared/limit.ts';
import { arabic, redact } from '../tutor/prompt.ts';
import { CHECK_SYSTEM, finalPrompt, generate, GPT_MODEL, haiku, haikuMicro, HOLD_MICRO, moderate, MUSE_MODEL, rewriteSystem, TEACHER_PROVIDER, templateOf, TEMPLATES } from './gen.ts';

// Khabind สร้างรูป · เว็บเรียกด้วย anon key + โทเค็น (verify_jwt เปิด) · บทบาทและห้องตัดสินจากโทเค็นที่ตรวจผ่านเท่านั้น
// นักเรียน {action, token, sid} · ครู {action, ttoken}: quota | make {req, template, text} | get {req} | report {req, text?, reason?}
// แอดมิน {password}: admin_get | admin_set {...} | admin_done {who, req} | admin_test {req, template, text}
// admin_test = ลองสร้างจริงโดยไม่ต้องเปิดสวิตช์ (GPT เท่านั้น ยังติดเพดานเงินและตรวจเนื้อหาเหมือนกัน)
// นักเรียนใช้ GPT Image (OpenAI) · ครูเลือกผู้ให้บริการที่ TEACHER_PROVIDER ใน gen.ts (ตอนนี้ GPT ชั่วคราว) · ม.1 ใช้ไม่ได้ · สวิตช์ปิดทั้งคู่จนกว่าแอดมินจะเปิด
// ลำดับ: กรองข้อความ → จองโควตาและเงิน → Haiku เรียบเรียง → ตรวจคำสั่ง → สร้าง → ตรวจรูป → ส่ง · ตรวจไม่สำเร็จ = ไม่แสดงรูป
// ไม่ส่งชื่อ เลขประจำตัว รหัสห้อง อีเมลให้ AI · ไม่เก็บข้อความคำสั่งนอกจากตอนรายงาน · ห้าม log ข้อความ รูป หรือเลขประจำตัว
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const BUCKET = 'ai-images';
const KEEP_MS = 86_400_000, REPORT_KEEP_MS = 30 * 86_400_000, ROWS_KEEP_DAYS = 62;
const TEXT_MAX = 400, DEADLINE = 135_000;   // แผนฟรีของ Supabase ตัดที่ 150 วินาที
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const bkkDay = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const resetAt = (day: string) => new Date(Date.parse(day + 'T00:00:00+07:00') + 86_400_000).toISOString();

// deno-lint-ignore no-explicit-any
async function one(q: PromiseLike<{ data: any; error: any }>, what: string): Promise<any> {
  const { data, error } = await q;
  if (error) throw new Error(what + ' ' + (error.code ?? ''));
  return data;
}
type Settings = { student_on: boolean; teacher_on: boolean; student_quality: 'low' | 'medium'; student_per_day: number; teacher_per_day: number; cap_usd: number };
const OFF: Settings = { student_on: false, teacher_on: false, student_quality: 'low', student_per_day: 0, teacher_per_day: 0, cap_usd: 0 };
const settings = async (): Promise<Settings> => (await one(db.from('image_settings').select('student_on, teacher_on, student_quality, student_per_day, teacher_per_day, cap_usd').eq('id', 1).maybeSingle(), 'settings')) ?? OFF;

type Job = { who: string; req_id: string; role: string; status: string; path: string | null; expires_at: string | null; created_at: string };
const jobOf = async (who: string, req: string): Promise<Job | null> => await one(db.from('image_jobs').select('who, req_id, role, status, path, expires_at, created_at').eq('who', who).eq('req_id', req).maybeSingle(), 'job');

// ลบไฟล์ที่หมดอายุ (เรียกตอนเปิดดูโควตา ไม่ต้องตั้ง cron) และลบประวัติเก่า · พลาดได้ รอบหน้าค่อยลบ
async function sweep() {
  try {
    const old = await one(db.from('image_jobs').select('who, req_id, path').not('path', 'is', null).lt('expires_at', new Date().toISOString()).limit(40), 'sweep') as { who: string; req_id: string; path: string }[] | null;
    if (old?.length) {
      const { error } = await db.storage.from(BUCKET).remove(old.map((r) => r.path));
      if (error) { console.error('sweep files'); return; }
      for (const r of old) await db.from('image_jobs').update({ path: null }).eq('who', r.who).eq('req_id', r.req_id);
    }
    await db.from('image_jobs').delete().lt('day', new Date(Date.now() - ROWS_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)).is('path', null);
  } catch (e) { console.error('sweep', (e as Error).message.slice(0, 40)); }
}

const toB64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

// รหัสผู้ใช้ที่ส่งให้ผู้ให้บริการตามที่เขาแนะนำ: แฮชกับความลับฝั่งเรา ย้อนกลับเป็นเลขประจำตัวไม่ได้
async function safetyId(who: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('image|' + Deno.env.get('TOKEN_SECRET') + '|' + who));
  return [...new Uint8Array(h)].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('');
}

// เลขที่ตรงกับทะเบียนนักเรียนถูกตัด · อ่านไม่ได้ = ตัดเลขยาวทั้งหมด
async function hideIds(text: string, who: string): Promise<string> {
  const found = [...new Set(arabic(text).match(/(?<!\d)\d{4,8}(?!\d)/g) ?? [])].slice(0, 50);
  let known: Set<string> | undefined = new Set();
  if (found.length) {
    const { data, error } = await db.from('students').select('student_id').in('student_id', found);
    known = error || !Array.isArray(data) ? undefined : new Set(data.map((r: { student_id: string }) => String(r.student_id)));
  }
  return redact(text, { ids: true, sid: /^\d+$/.test(who) ? who : undefined, known });
}

type User = { who: string; role: 'student' | 'teacher' | 'admin' };
const ADMIN_PER_DAY = 20;   // ตรงกับ image_hold ใน SQL

async function quota(u: User) {
  const s = await settings(), day = bkkDay();
  const per = u.role === 'student' ? s.student_per_day : u.role === 'teacher' ? s.teacher_per_day : ADMIN_PER_DAY;
  const rows = await one(db.from('image_jobs').select('status').eq('day', day).eq('who', u.who).limit(200), 'used') as { status: string }[] | null;
  const used = (rows ?? []).filter((r) => r.status !== 'failed').length;
  return { enabled: u.role === 'student' ? s.student_on : u.role === 'teacher' ? s.teacher_on : true, per, left: Math.max(0, per - used), reset_at: resetAt(day) };
}

async function stored(j: Job): Promise<string | null> {
  if (!j.path || !j.expires_at || Date.parse(j.expires_at) < Date.now()) return null;
  const { data, error } = await db.storage.from(BUCKET).download(j.path);
  if (error || !data) return null;
  return toB64(new Uint8Array(await data.arrayBuffer()));
}

// deno-lint-ignore no-explicit-any
async function make(b: any, u: User): Promise<Response> {
  const req = String(b.req ?? '');
  if (!UUID.test(req)) return json({ ok: false, error: 'req' }, 400);
  const openai = Deno.env.get('OPENAI_API_KEY'), anthropic = Deno.env.get('ANTHROPIC_API_KEY');
  const provider = u.role === 'teacher' ? TEACHER_PROVIDER : 'gpt';
  const genKey = provider === 'gpt' ? openai : Deno.env.get('META_MODEL_API_KEY');
  if (!openai || !anthropic || !genKey) return json({ ok: false, error: 'unavailable' }, 503);

  const raw = clean(b.text, TEXT_MAX);
  if (raw.length < 4) return json({ ok: false, error: 'empty' }, 400);
  const bad = checkText(raw);
  if (bad) return json({ ok: false, error: 'filter_' + bad }, 422);
  const text = (await hideIds(raw, u.who)).replace(/[<>]/g, ' ');
  const template = templateOf(b.template);

  const s = await settings(), day = bkkDay();
  const quality = s.student_quality === 'medium' ? 'medium' : 'low';
  const hold = provider === 'muse' ? HOLD_MICRO.muse : HOLD_MICRO[quality];
  const held = await one(db.rpc('image_hold', { p_who: u.who, p_req: req, p_role: u.role, p_day: day, p_micro: hold }), 'hold') as string;
  if (held === 'dup') {   // เครื่องส่งซ้ำ (เน็ตหลุด): คืนรูปเดิม ไม่สร้างและไม่คิดเงินใหม่
    const j = await jobOf(u.who, req);
    if (j?.status === 'held') return json({ ok: false, error: 'working' }, 409);
    const image = j ? await stored(j) : null;
    if (image) return json({ ok: true, req, image, ...(await quota(u)) });
    return json({ ok: false, error: j?.status === 'blocked' ? 'refused' : 'failed', ...(await quota(u)) }, 422);
  }
  if (held !== 'ok') return json({ ok: false, error: held, ...(await quota(u)) }, held === 'limit' || held === 'rate' ? 429 : 503);

  const model = provider === 'gpt' ? GPT_MODEL : MUSE_MODEL;
  let spent = 0, generated = false, calling = false;
  const settle = async (status: 'done' | 'blocked' | 'failed', extra: Record<string, unknown> = {}) => {
    const { error } = await db.from('image_jobs').update({ status, model, micro_usd: spent, ...extra }).eq('who', u.who).eq('req_id', req);
    if (error) console.error('settle', error.code);
  };
  // ถูกปฏิเสธก่อนสร้าง = ไม่นับโควตา (เพดานจำนวนครั้งที่ลองยังกันยิงรัว) · สร้างแล้วไม่ผ่านตรวจ = นับ เพราะจ่ายเงินแล้ว
  const refuse = async () => { await settle(generated ? 'blocked' : 'failed'); return json({ ok: false, error: 'refused', ...(await quota(u)) }, 422); };
  const deadline = Date.now() + DEADLINE;
  try {
    // คำที่ผู้ใช้ให้ใส่ในรูปถูกคัดลอกมาด้วย ตัดกลางคัน = JSON เสีย จึงให้เพดานสูงกว่าตัวตรวจ
    const plan = await haiku(fetch, anthropic, rewriteSystem(template), `<req>${text}</req>`, 15_000, 1_200);
    spent += haikuMicro(plan.usage);
    const draft = plan.json?.ok === true ? clean(plan.json.prompt, 2500) : '';
    if (plan.refused || !draft) return await refuse();
    const prompt = finalPrompt(draft, plan.json?.english === true);
    if (await moderate(fetch, openai, [text, prompt])) return await refuse();

    calling = true;
    const made = await generate(fetch, { provider, key: genKey, prompt, size: TEMPLATES[template].size, quality, user: await safetyId(u.who), ms: Math.max(1_000, Math.min(95_000, deadline - Date.now() - 25_000)) });
    calling = false;
    if ('refused' in made) return await refuse();
    generated = true;
    spent += made.micro;

    if (await moderate(fetch, openai, [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + made.image } }])) return await refuse();
    const look = await haiku(fetch, anthropic, CHECK_SYSTEM, [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: made.image } }, { type: 'text', text: 'Check this image.' }]);
    spent += haikuMicro(look.usage);
    if (look.refused || look.json?.ok !== true) return await refuse();

    // เก็บไว้ 24 ชั่วโมง เผื่อเน็ตหลุดและให้แอดมินดูได้ถ้าถูกรายงาน · เก็บไม่สำเร็จก็ยังส่งรูปให้
    let path: string | null = `${day}/${req}.jpg`;
    const { error: up } = await db.storage.from(BUCKET).upload(path, fromB64(made.image), { contentType: 'image/jpeg', upsert: true });
    if (up) { console.error('upload'); path = null; }
    await settle('done', { path, expires_at: path ? new Date(Date.now() + KEEP_MS).toISOString() : null });
    return json({ ok: true, req, image: made.image, ...(u.role === 'admin' ? { micro: spent } : {}), ...(await quota(u)) });
  } catch (e) {
    console.error('image', (e as Error).message.slice(0, 60));
    // หมดเวลาระหว่างสร้าง ผู้ให้บริการอาจคิดเงินแล้ว จึงนับยอดจองไว้ · ไม่นับโควตาผู้ใช้
    if (calling && (e as Error).name === 'TimeoutError') spent += hold;
    await settle('failed');
    return json({ ok: false, error: 'unavailable', ...(await quota(u)) }, 503);
  }
}

// deno-lint-ignore no-explicit-any
async function user(b: any, u: User): Promise<Response> {
  if (b.action === 'quota') {
    await sweep();
    return json({ ok: true, ...(await quota(u)) });
  }
  if (b.action === 'make') return make(b, u);
  const req = String(b.req ?? '');
  if (!UUID.test(req) || (b.action !== 'get' && b.action !== 'report')) return json({ ok: false }, 400);
  const j = await jobOf(u.who, req);   // ค้นด้วยเจ้าของจากโทเค็น: รูปของคนอื่นดูหรือรายงานไม่ได้
  // ยังสร้างอยู่ (เกิน 5 นาทีถือว่าค้าง) แยกจากหมดอายุ หน้าเว็บจะได้ไม่ทิ้งรหัสคำขอ
  if (b.action === 'get' && j?.status === 'held' && Date.now() - Date.parse(j.created_at) < 300_000) return json({ ok: false, error: 'working' }, 409);
  if (!j || j.status !== 'done') return json({ ok: false, error: 'gone' }, 404);
  if (b.action === 'get') {
    const image = await stored(j);
    return image ? json({ ok: true, req, image }) : json({ ok: false, error: 'gone' }, 404);
  }
  if (!(await reserve(db, 'imgrep:' + u.who, 10, 86400)).ok) return json({ ok: false, error: 'rate' }, 429);
  await one(db.from('image_jobs').update({
    reported_at: new Date().toISOString(), report_text: clean(b.text, TEXT_MAX), report_reason: clean(b.reason, 200), report_done: false,
    ...(j.path ? { expires_at: new Date(Date.now() + REPORT_KEEP_MS).toISOString() } : {}),
  }).eq('who', u.who).eq('req_id', req), 'report');
  return json({ ok: true });
}

// deno-lint-ignore no-explicit-any
async function admin(b: any, ip: string): Promise<Response> {
  const gate = await adminGate(db, ip, b.password);
  if (gate !== 'ok') return json({ ok: false, error: gate }, gate === 'rate' ? 429 : 401);
  if (b.action === 'admin_test') return make(b, { who: 'ADMIN', role: 'admin' });
  if (b.action === 'admin_set') {
    const patch: Record<string, unknown> = {};
    for (const k of ['student_on', 'teacher_on']) if (typeof b[k] === 'boolean') patch[k] = b[k];
    if (b.student_quality === 'low' || b.student_quality === 'medium') patch.student_quality = b.student_quality;
    for (const [k, hi, whole] of [['student_per_day', 20, true], ['teacher_per_day', 50, true], ['cap_usd', 100, false]] as [string, number, boolean][]) {
      if (b[k] === undefined) continue;
      const v = Number(b[k]);
      if (b[k] === '' || b[k] === null || !Number.isFinite(v) || v < 0 || v > hi) return json({ ok: false, error: k }, 400);
      patch[k] = whole ? Math.round(v) : v;
    }
    await one(db.from('image_settings').update(patch).eq('id', 1), 'set');
  } else if (b.action === 'admin_done') {
    if (!UUID.test(String(b.req ?? ''))) return json({ ok: false }, 400);
    await one(db.from('image_jobs').update({ report_done: true }).eq('who', clean(b.who, 12)).eq('req_id', b.req), 'done');
  } else if (b.action !== 'admin_get') return json({ ok: false }, 400);

  await sweep();
  const s = await settings();
  const totals = await one(db.rpc('image_totals', { p_day: bkkDay() }), 'totals') ?? [];
  const open = await one(db.from('image_jobs').select('who, req_id, role, created_at, model, path, report_text, report_reason')
    .not('reported_at', 'is', null).eq('report_done', false).order('reported_at', { ascending: false }).limit(20), 'reports') as Record<string, string>[] | null;
  const reports = [];
  for (const r of open ?? []) {
    const { path, ...rest } = r;
    const { data } = path ? await db.storage.from(BUCKET).createSignedUrl(path, 600) : { data: null };
    reports.push({ ...rest, url: data?.signedUrl ?? null });
  }
  // บอกแค่ว่ามีคีย์ตามชื่อนี้ไหม ไม่ส่งค่าคีย์
  const keys = { OPENAI_API_KEY: !!Deno.env.get('OPENAI_API_KEY'), META_MODEL_API_KEY: !!Deno.env.get('META_MODEL_API_KEY') };
  return json({ ok: true, settings: s, totals, reports, keys, models: { student: GPT_MODEL, teacher: TEACHER_PROVIDER === 'muse' ? MUSE_MODEL : GPT_MODEL } });
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  if (Number(req.headers.get('content-length') ?? 0) > 8_000) return json({ ok: false, error: 'big' }, 413);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (!b || typeof b !== 'object') return json({ ok: false }, 400);
  if (typeof b.password === 'string') return admin(b, ipOf(req));
  if (typeof b.ttoken === 'string') {
    const tid = await verifyTeacherToken(b.ttoken);
    return tid ? user(b, { who: 'T:' + tid, role: 'teacher' }) : json({ ok: false, error: 'auth' }, 401);
  }
  const classId = await verifyToken(b.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'login' }, 401);
  if (classId.startsWith('ม.1/')) return json({ ok: false, error: 'grade' }, 403);
  return user(b, { who: sid, role: 'student' });
}));
