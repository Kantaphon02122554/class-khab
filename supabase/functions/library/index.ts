import { safe } from '../_shared/limit.ts';
// คลังชีทกลางตามวิชา: ครู/รุ่นพี่ส่งลิงก์ แอดมินตรวจก่อนขึ้น ทุกห้องเห็น (ลิงก์อย่างเดียว ไม่กินพื้นที่)
// ผู้ใช้: {action:'list'|'submit'|'delete', sid | ttoken, ...}  ต้องเป็นครู หรือนักเรียนที่เข้าด้วยอีเมลโรงเรียน (รหัสห้องอย่างเดียวไม่พอ)
// แอดมิน: {action:'queue'|'review', password, id, ok}
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyStudentToken, verifyTeacherToken } from '../_shared/token.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { okLink, SUBJECTS } from './rules.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MAX_PENDING = 5;       // รอตรวจพร้อมกันต่อคน
const MAX_PER_DAY = 10;      // ส่งต่อคนต่อวัน (รวมที่ถูกปฏิเสธ)
const MAX_QUEUE = 200;       // คิวรวมทั้งโรงเรียน

// deno-lint-ignore no-explicit-any
const fail = (where: string, error: any) => { console.error(where, error?.code); return json({ ok: false, error: 'unavailable' }, 503); };

// deno-lint-ignore no-explicit-any
async function admin(b: any, req: Request) {
  const gate = await adminGate(db, ipOf(req), b.password);
  if (gate !== 'ok') return json({ ok: false, error: gate === 'rate' ? 'rate' : 'auth' }, gate === 'rate' ? 429 : 401);
  if (b.action === 'queue') {
    const cols = 'id, created_at, subject, level, title, link_url, by_name, status';
    const [{ data: pending, error }, { data: live, error: e2 }] = await Promise.all([
      db.from('library_sheets').select(cols).eq('status', 'pending').order('id').limit(50),
      db.from('library_sheets').select(cols).eq('status', 'approved').order('id', { ascending: false }).limit(50),
    ]);
    if (error || e2) return fail('queue', error ?? e2);
    return json({ ok: true, pending: pending ?? [], live: live ?? [] });
  }
  if (b.action === 'review') {   // ok = ขึ้นคลัง · ไม่ ok = ไม่ผ่าน (ใช้ถอนของที่ขึ้นแล้วได้ด้วย)
    if (!Number.isInteger(b.id) || b.id <= 0 || typeof b.ok !== 'boolean') return json({ ok: false }, 400);
    const { error } = await db.from('library_sheets').update({ status: b.ok ? 'approved' : 'rejected', reviewed_at: new Date().toISOString() }).eq('id', b.id);
    return error ? fail('review', error) : json({ ok: true });
  }
  return json({ ok: false }, 400);
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (!b || typeof b !== 'object') return json({ ok: false }, 400);
  if (typeof b.password === 'string') return admin(b, req);

  // ใครกำลังใช้: owner เก็บในฐานข้อมูลเพื่อจำกัดจำนวน/ลบของตัวเอง ไม่ส่งกลับให้ใคร
  let owner: string, byName: string, byRole: 'teacher' | 'student';
  const tid = typeof b.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  if (tid) {
    const { data: t, error } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (error) return fail('teacher', error);
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    owner = 'T:' + tid; byRole = 'teacher';
    byName = teacherDisplayName(String(t.name).replace(/\s+/g, ' ').trim(), typeof b.tname === 'string' ? b.tname.trim().slice(0, 20) : '', checkText);
  } else {
    const sid = await verifyStudentToken(b.sid);
    if (!sid) return json({ ok: false, error: 'login' }, 401);
    const { data: s, error } = await db.from('students').select('class_id').eq('student_id', sid).maybeSingle();
    if (error) return fail('student', error);
    if (!s) return json({ ok: false, error: 'login' }, 401);
    owner = 'S:' + sid; byRole = 'student'; byName = 'รุ่นพี่/นักเรียน';
  }

  if (b.action === 'list') {
    const [{ data: items, error }, { data: mine, error: e2 }] = await Promise.all([
      db.from('library_sheets').select('id, created_at, subject, level, title, link_url, by_role, by_name').eq('status', 'approved').order('id', { ascending: false }).limit(300),
      db.from('library_sheets').select('id, title, subject, status').eq('owner', owner).order('id', { ascending: false }).limit(20),
    ]);
    if (error || e2) return fail('list', error ?? e2);
    return json({ ok: true, subjects: SUBJECTS, items: items ?? [], mine: mine ?? [] });
  }

  if (b.action === 'submit') {
    const subject = typeof b.subject === 'string' && SUBJECTS.includes(b.subject) ? b.subject : null;
    if (!subject) return json({ ok: false, error: 'subject' }, 400);
    const level = Number.isInteger(b.level) && b.level >= 0 && b.level <= 6 ? b.level : null;   // 0 = ทุกชั้น
    if (level === null) return json({ ok: false, error: 'level' }, 400);
    const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (title.length < 3) return json({ ok: false, error: 'title' }, 400);
    const bad = checkText(title);
    if (bad) return json({ ok: false, error: 'filter' }, 422);
    const link = okLink(b.link);
    if (!link) return json({ ok: false, error: 'link' }, 422);

    const day = new Date(Date.now() - 86_400_000).toISOString();
    const head = { count: 'exact' as const, head: true };
    const [mineP, mineD, all, dup] = await Promise.all([
      db.from('library_sheets').select('id', head).eq('owner', owner).eq('status', 'pending'),
      db.from('library_sheets').select('id', head).eq('owner', owner).gte('created_at', day),
      db.from('library_sheets').select('id', head).eq('status', 'pending'),
      db.from('library_sheets').select('id', head).eq('link_url', link).neq('status', 'rejected'),
    ]);
    const broken = [mineP, mineD, all, dup].find((r) => r.error);
    if (broken) return fail('limits', broken.error);
    if ((mineP.count ?? 0) >= MAX_PENDING || (mineD.count ?? 0) >= MAX_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
    if ((all.count ?? 0) >= MAX_QUEUE) return json({ ok: false, error: 'busy' }, 429);
    if (dup.count) return json({ ok: false, error: 'dup' }, 409);
    const { error } = await db.from('library_sheets').insert({ subject, level, title, link_url: link, by_role: byRole, by_name: byName, owner });
    return error ? fail('insert', error) : json({ ok: true });
  }

  if (b.action === 'delete') {   // ลบได้เฉพาะของตัวเอง
    if (!Number.isInteger(b.id) || b.id <= 0) return json({ ok: false }, 400);
    const { error } = await db.from('library_sheets').delete().eq('id', b.id).eq('owner', owner);
    return error ? fail('delete', error) : json({ ok: true });
  }
  return json({ ok: false }, 400);
}));
