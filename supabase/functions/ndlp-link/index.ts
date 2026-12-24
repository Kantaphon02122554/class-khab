import { safe } from '../_shared/limit.ts';
import { adminGate } from '../_shared/admin.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { genCode, hashCode, linkedMailContent, linkMailContent, parseNdlpEmail, safeEqual } from '../_shared/otp.ts';
import { sendMail } from '../_shared/mail.ts';
import { verifyStudentToken } from '../_shared/token.ts';
import { nameKeys, similarity } from '../_shared/thainame.ts';

// ผูกอีเมล @ndlp.go.th กับเลขประจำตัว สำหรับนักเรียนที่จับคู่อัตโนมัติไม่ได้ (21 ธ.ค. 2569)
//  ก. ผูกเอง (เชื่อได้ เพราะยืนยันทั้งสองอีเมล): ต้องมีโทเค็นนักเรียน sid (S:เลข) ที่ได้จากล็อกอินอีเมลโรงเรียน
//     {action:'send', sid, email}            → ส่งรหัส 6 หลักไปอีเมล ndlp (ต่อคน 5 ครั้ง/ชม. เหมือน OTP เดิม)
//     {action:'confirm', sid, email, code}   → รหัสถูก เพิ่มแถวใน student_emails (ห้ามทับแถวเดิม)
//  ข. คำขอจากเซสชันรหัสห้อง (action 'ask') ปิดแล้ว · คำขอเก่าที่ค้างยังดู/ตัดสินได้จากหน้าแอดมิน
//  แอดมิน (รหัสแอดมินเดียวกับ admin-status)
//     {action:'admin_list', password}                  → คำขอที่รอ + ชื่อในทะเบียน + คะแนนความใกล้ + จำนวนอีเมล ndlp ที่ติดอยู่
//     {action:'admin_decide', password, id, approve}   → อนุมัติ = เพิ่มแถว + ส่งอีเมลแจ้ง / ปฏิเสธ
// ห้ามพิมพ์อีเมล ชื่อ หรือเลขประจำตัวลง log
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const dailyMailCap = () => 500;   // เพดานเดียวกับ otp-request (นับรวมในกุญแจ oall)
const MAX_ATTEMPTS = 5;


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

Deno.serve(safe(async (req) => {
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

  // ---------- ข. คำขอจากเซสชันรหัสห้อง: ปิดแล้ว (ยืนยันตัวผู้ขอไม่ได้) ----------
  if (b?.action === 'ask') return json({ ok: false, error: 'closed' }, 410);

  // ---------- แอดมิน ----------
  if (b?.action === 'admin_list' || b?.action === 'admin_decide') {
    const gate = await adminGate(db, ip, b.password);
    if (gate !== 'ok') return json({ ok: false, error: gate }, gate === 'rate' ? 429 : 401);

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
}));
