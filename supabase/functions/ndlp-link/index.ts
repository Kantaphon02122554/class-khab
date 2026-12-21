import { createClient } from 'npm:@supabase/supabase-js@2';
import { genCode, hashCode, linkedMailContent, linkMailContent, parseNdlpEmail, safeEqual } from '../_shared/otp.ts';
import { sendMail } from '../_shared/mail.ts';
import { verifyStudentToken, verifyToken } from '../_shared/token.ts';
import { nameKeys, similarity } from '../_shared/thainame.ts';

// ผูกอีเมล @ndlp.go.th กับเลขประจำตัว สำหรับนักเรียนที่จับคู่อัตโนมัติไม่ได้ (21 ธ.ค. 2569)
//  ก. ผูกเอง (เชื่อได้ เพราะยืนยันทั้งสองอีเมล): ต้องมีโทเค็นนักเรียน sid (S:เลข) ที่ได้จากล็อกอินอีเมลโรงเรียน
//     {action:'send', sid, email}            → ส่งรหัส 6 หลักไปอีเมล ndlp (ต่อคน 5 ครั้ง/ชม. เหมือน OTP เดิม)
//     {action:'confirm', sid, email, code}   → รหัสถูก เพิ่มแถวใน student_emails (ห้ามทับแถวเดิม)
//  ข. ส่งคำขอจากเซสชันรหัสห้อง (รหัสห้องรู้กันทั้งห้อง จึงต้องให้แอดมินตรวจ)
//     {action:'ask', token, student_id, name, email} → เข้าคิวรออนุมัติ ห้องละ 3 คำขอ/วัน
//  แอดมิน (รหัสแอดมินเดียวกับ admin-status)
//     {action:'admin_list', password}                  → คำขอที่รอ + ชื่อในทะเบียน + คะแนนความใกล้ + จำนวนอีเมล ndlp ที่ติดอยู่
//     {action:'admin_decide', password, id, approve}   → อนุมัติ = เพิ่มแถว + ส่งอีเมลแจ้ง / ปฏิเสธ
// ห้ามพิมพ์อีเมล ชื่อ หรือเลขประจำตัวลง log
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const dailyMailCap = () => 500;   // เพดานเดียวกับ otp-request (นับรวมในกุญแจ oall)
const MAX_ATTEMPTS = 5;
const ASKS_PER_CLASS_DAY = 3;
const enc = new TextEncoder();

const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
async function passwordOk(pw: unknown): Promise<boolean> {   // เหมือน admin-status
  const stored = Deno.env.get('ADMIN_HASH');
  if (!stored || typeof pw !== 'string' || pw.length > 200) return false;
  const [saltHex, hashHex] = stored.split(':');
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const got = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: 100_000 }, key, 256));
  const want = fromHex(hashHex);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0;
}

// เพิ่มแถวแบบ on conflict do nothing แล้วดูว่าอีเมลนี้เป็นของใคร: 'ok' = ของคนนี้ (ใหม่หรือมีอยู่แล้ว), 'taken' = ของคนอื่น
async function linkEmail(email: string, sid: string): Promise<'ok' | 'taken' | 'error'> {
  const { error } = await db.from('student_emails').upsert({ email, student_id: sid }, { onConflict: 'email', ignoreDuplicates: true });
  if (error) { console.error('link upsert', error.code); return 'error'; }
  const { data } = await db.from('student_emails').select('student_id').eq('email', email).maybeSingle();
  return data?.student_id === sid ? 'ok' : 'taken';
}
async function ownerOf(email: string): Promise<string | null> {
  const { data } = await db.from('student_emails').select('student_id').eq('email', email).maybeSingle();
  return data?.student_id ?? null;
}
const clean = (s: unknown, n: number) => (typeof s === 'string' ? s.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const secret = Deno.env.get('TOKEN_SECRET');
  if (!secret) { console.error('missing TOKEN_SECRET'); return json({ ok: false }, 500); }

  // ---------- ก. ผูกเองด้วยโทเค็นนักเรียน ----------
  if (b?.action === 'send' || b?.action === 'confirm') {
    const sid = await verifyStudentToken(b.sid);
    if (!sid) return json({ ok: false, error: 'auth' }, 401);
    const email = parseNdlpEmail(b.email);
    if (!email) return json({ ok: false, error: 'format' }, 400);
    const owner = await ownerOf(email);
    if (owner === sid) return json({ ok: false, error: 'already' });
    if (owner) return json({ ok: false, error: 'taken' });

    if (b.action === 'send') {
      const { data: st } = await db.from('students').select('class_id').eq('student_id', sid).maybeSingle();
      if (!st) return json({ ok: false, error: 'auth' }, 401);
      const { data: gate, error: gateErr } = await db.rpc('otp_gate', { p_ip: ip, p_id: 'nl:' + sid, p_cap: dailyMailCap() });
      if (gateErr) { console.error('otp_gate', gateErr.code); return json({ ok: false }, 500); }
      if (gate === 'rate') return json({ ok: false, error: 'rate' }, 429);
      if (gate === 'quota') return json({ ok: false, error: 'quota' }, 429);
      const { data: prev } = await db.from('ndlp_link_otp').select('sent_at').eq('student_id', sid).maybeSingle();
      if (prev && Date.now() - Date.parse(prev.sent_at) < 60_000) return json({ ok: false, error: 'wait' }, 429);
      const code = genCode();
      const { error } = await db.from('ndlp_link_otp').upsert({
        student_id: sid, email, code_hash: await hashCode(code, `nl:${sid}:${email}`, secret), expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, sent_at: new Date().toISOString(),
      }, { onConflict: 'student_id' });
      if (error) { console.error('link otp upsert', error.code); return json({ ok: false }, 500); }
      await db.rpc('auth_fail', { p_key: 'oall', p_window_secs: 86400 });
      const m = linkMailContent(code);
      if (!(await sendMail(email, m.subject, m.text, m.html))) {
        await db.from('ndlp_link_otp').delete().eq('student_id', sid);
        return json({ ok: false, error: 'mail' }, 502);
      }
      return json({ ok: true });
    }

    // confirm
    const code = typeof b.code === 'string' ? b.code.replace(/\s/g, '') : '';
    if (!/^\d{6}$/.test(code)) return json({ ok: false, error: 'format' }, 400);
    const vk = 'vs:nl:' + sid;
    const { data: blocked } = await db.rpc('auth_blocked', { p_key: vk, p_max: 15, p_window_secs: 3600 });
    if (blocked) return json({ ok: false, error: 'rate' }, 429);
    const failSelf = () => db.rpc('auth_fail', { p_key: vk, p_window_secs: 3600 });
    const { data: row } = await db.from('ndlp_link_otp').select('email, code_hash, expires_at, attempts').eq('student_id', sid).maybeSingle();
    if (!row || row.email !== email || Date.parse(row.expires_at) < Date.now() || row.attempts >= MAX_ATTEMPTS) { await failSelf(); return json({ ok: false, error: 'expired' }); }
    const { data: claimed } = await db.from('ndlp_link_otp').update({ attempts: row.attempts + 1 }).eq('student_id', sid).eq('attempts', row.attempts).select('student_id');
    if (!claimed?.length) { await failSelf(); return json({ ok: false, error: 'rate' }, 429); }
    if (!safeEqual(await hashCode(code, `nl:${sid}:${email}`, secret), row.code_hash)) {
      await failSelf();
      return json({ ok: false, error: 'wrong', left: Math.max(0, MAX_ATTEMPTS - row.attempts - 1) });
    }
    await db.from('ndlp_link_otp').delete().eq('student_id', sid);
    const r = await linkEmail(email, sid);
    if (r === 'error') return json({ ok: false }, 500);
    if (r === 'taken') return json({ ok: false, error: 'taken' });
    return json({ ok: true });
  }

  // ---------- ข. คำขอจากเซสชันรหัสห้อง ----------
  if (b?.action === 'ask') {
    const classId = await verifyToken(b.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    const studentId = typeof b.student_id === 'string' ? b.student_id.trim() : '';
    const name = clean(b.name, 80);
    const email = parseNdlpEmail(b.email);
    if (!/^\d{4,8}$/.test(studentId) || [...name].length < 3 || !email) return json({ ok: false, error: 'format' }, 400);
    const { data: st } = await db.from('students').select('class_id').eq('student_id', studentId).maybeSingle();
    if (!st || st.class_id !== classId) return json({ ok: false, error: 'not_in_class' });
    const owner = await ownerOf(email);
    if (owner === studentId) return json({ ok: false, error: 'already' });
    if (owner) return json({ ok: false, error: 'taken' });
    const { count: dup } = await db.from('ndlp_link_requests').select('id', { count: 'exact', head: true }).eq('email', email).eq('status', 'pending');
    if (dup) return json({ ok: false, error: 'pending' });
    const since = new Date(Date.now() - 86400_000).toISOString();
    const { count } = await db.from('ndlp_link_requests').select('id', { count: 'exact', head: true }).eq('class_id', classId).gte('created_at', since);
    if ((count ?? 0) >= ASKS_PER_CLASS_DAY) return json({ ok: false, error: 'rate' }, 429);
    const { error } = await db.from('ndlp_link_requests').insert({ class_id: classId, student_id: studentId, name_given: name, email });
    if (error) { console.error('ask insert', error.code); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  // ---------- แอดมิน ----------
  if (b?.action === 'admin_list' || b?.action === 'admin_decide') {
    const ak = 'nla:' + ip;
    const { data: blocked } = await db.rpc('auth_blocked', { p_key: ak, p_max: 10, p_window_secs: 600 });
    if (blocked) return json({ ok: false, error: 'rate' }, 429);
    if (!(await passwordOk(b.password))) {
      await db.rpc('auth_fail', { p_key: ak, p_window_secs: 600 });
      await new Promise((r) => setTimeout(r, 800));
      return json({ ok: false, error: 'admin' }, 401);
    }

    if (b.action === 'admin_list') {
      const { data: reqs } = await db.from('ndlp_link_requests').select('id, class_id, student_id, name_given, email, created_at').eq('status', 'pending').order('created_at').limit(200);
      const ids = [...new Set((reqs ?? []).map((x) => x.student_id))];
      const { data: ros } = ids.length ? await db.from('student_roster').select('student_id, name, class_id').in('student_id', ids) : { data: [] };
      const { data: have } = ids.length ? await db.from('student_emails').select('student_id').in('student_id', ids) : { data: [] };
      const rmap = new Map((ros ?? []).map((x) => [x.student_id, x]));
      const hset = new Set((have ?? []).map((x) => x.student_id));
      const items = (reqs ?? []).map((x) => {
        const ro = rmap.get(x.student_id);
        let score = 0;
        if (ro) for (const a of nameKeys(ro.name, 'roster')) for (const g of nameKeys(x.name_given, 'roster')) score = Math.max(score, similarity(a, g));
        return { ...x, roster_name: ro?.name ?? null, roster_class: ro?.class_id ?? null, score: Math.round(score * 100) / 100, has_ndlp: hset.has(x.student_id) };
      });
      const day = new Date(Date.now() - 86400_000).toISOString();
      const [{ count: stuck }, { count: stuck24 }] = await Promise.all([
        db.from('ndlp_unlinked_hits').select('email_hash', { count: 'exact', head: true }),
        db.from('ndlp_unlinked_hits').select('email_hash', { count: 'exact', head: true }).gte('last_seen', day),
      ]);
      return json({ ok: true, items, unlinked: { total: stuck ?? 0, last24h: stuck24 ?? 0 } });
    }

    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false, error: 'format' }, 400);
    const { data: x } = await db.from('ndlp_link_requests').select('student_id, email, status').eq('id', id).maybeSingle();
    if (!x || x.status !== 'pending') return json({ ok: false, error: 'gone' });
    if (!b.approve) {
      await db.from('ndlp_link_requests').update({ status: 'rejected', decided_at: new Date().toISOString(), note: clean(b.note, 200) || null }).eq('id', id).eq('status', 'pending');
      return json({ ok: true });
    }
    const r = await linkEmail(x.email, x.student_id);
    if (r === 'error') return json({ ok: false }, 500);
    if (r === 'taken') {
      await db.from('ndlp_link_requests').update({ status: 'rejected', decided_at: new Date().toISOString(), note: 'อีเมลนี้ผูกกับคนอื่นแล้ว' }).eq('id', id);
      return json({ ok: false, error: 'taken' });
    }
    await db.from('ndlp_link_requests').update({ status: 'approved', decided_at: new Date().toISOString() }).eq('id', id);
    const m = linkedMailContent();
    const mailed = await sendMail(x.email, m.subject, m.text, m.html);
    return json({ ok: true, mailed });
  }

  return json({ ok: false }, 400);
});
