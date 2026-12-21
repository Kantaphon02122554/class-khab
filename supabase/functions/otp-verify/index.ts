import { createClient } from 'npm:@supabase/supabase-js@2';
import { hashCode, routeLogin, safeEqual, teacherHash } from '../_shared/otp.ts';
import { signToken } from '../_shared/token.ts';

// ตรวจรหัส OTP: {email, code}
//  นักเรียน → ถ้าถูก ตอบ {ok, class_id, token(โทเค็นห้อง), sid(โทเค็นนักเรียน), student_id}
//  อีเมล @ndlp.go.th ที่อยู่ในตารางจับคู่ student_emails ถือเป็นนักเรียนคนนั้น (18 ธ.ค.)
//   ที่ยังไม่ผูก → {ok:false, error:'ndlp_unlinked'} ไม่ไหลไปทางครู ตรงกับ otp-request (21 ธ.ค.)
//  ครู (อีเมลที่อยู่ใน teacher_emails) → ถ้าถูก ตอบ {ok, teacher:{name, schedule, token}} รูปแบบเดียวกับล็อกอินด้วยรหัสครู
//   ล็อกอินครั้งแรกสร้างบัญชีครูให้ (ตาราง teachers ไม่มีรหัสผ่านที่ใช้ได้ ล็อกอินได้ทางอีเมลเท่านั้นจนกว่าแอดมินออกรหัสครูให้)
// โทเค็นห้องเป็นชนิดเดียวกับที่ verify-class ออกให้ ประกาศ/แชต/ชีท/แจ้งเตือนจึงใช้ต่อได้ทันที
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const DOMAIN = Deno.env.get('OTP_DOMAIN') ?? 'thaboschool.ac.th';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const MAX_ATTEMPTS = 5;
const NO_PASSWORD = '00:' + '0'.repeat(64);   // รูปแบบ hash ที่ถูกต้องแต่ไม่มีรหัสผ่านไหนตรง ครูกลุ่มนี้เข้าด้วยรหัสครูไม่ได้
const findNdlp = async (e: string) => {
  const { data } = await db.from('student_emails').select('student_id').eq('email', e).maybeSingle();
  return data?.student_id ?? null;
};
const isTeacher = async (e: string) => {
  const { data } = await db.from('teacher_emails').select('email_hash').eq('email_hash', await teacherHash(e)).maybeSingle();
  return !!data;
};

// หา/สร้างบัญชีครูของอีเมลนี้: code_id 4 ตัว [A-Z0-9] (รูปแบบเดียวกับรหัสครู) สุ่มจากแฮช ชนก็ขยับไปค่าถัดไป
async function teacherAccount(h: string): Promise<{ id: string; name: string; schedule: unknown } | null> {
  const { data: te } = await db.from('teacher_emails').select('code_id, name').eq('email_hash', h).maybeSingle();
  if (!te) return null;
  let codeId: string | null = te.code_id;
  if (!codeId) {
    for (let i = 0; i < 20 && !codeId; i++) {
      const cand = (parseInt(h.slice(i * 2, i * 2 + 8), 16) % 1_679_616).toString(36).toUpperCase().padStart(4, '0');
      const { error } = await db.from('teachers').insert({ code_id: cand, name: te.name || 'ครู', password_hash: NO_PASSWORD, schedule: [] });
      if (!error) codeId = cand;
      else if (error.code !== '23505') { console.error('teacher create', error); return null; }
    }
    if (!codeId) return null;
    await db.from('teacher_emails').update({ code_id: codeId }).eq('email_hash', h);
  }
  const { data: t } = await db.from('teachers').select('name, schedule').eq('code_id', codeId).maybeSingle();
  return t ? { id: codeId, name: t.name, schedule: t.schedule } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const r = await routeLogin(b?.email, DOMAIN, findNdlp, isTeacher);
  if (r.kind === 'ndlp_unlinked') return json({ ok: false, error: 'ndlp_unlinked' });
  const sid = r.kind === 'student' ? r.sid : null;
  const temail = r.kind === 'teacher' ? r.email : null;
  const code = typeof b?.code === 'string' ? b.code.replace(/\s/g, '') : '';
  if ((!sid && !temail) || !/^\d{6}$/.test(code)) return json({ ok: false, error: 'format' }, 400);
  const th = temail ? await teacherHash(temail) : null;
  const id = sid ?? 't:' + th!.slice(0, 16);

  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  // ต่อ IP 3000 ครั้งผิด/15 นาที (16 ธ.ค.: จาก 300 — ประชุมให้นักเรียน 800–900 คนลงแอปพร้อมกันจาก Wi-Fi โรงเรียน IP เดียว ถ้าชนเพดานทั้งโรงเรียนเข้าไม่ได้แม้รหัสถูก)
  // กำแพงกันเดารหัสจริงคือ ต่อรหัส 5 ครั้ง + ต่อคน 15 ครั้ง/ชม. (ไม่ได้ผ่อน)
  const keys: [string, number, number][] = [[`vip:${ip}`, 3000, 900], [`vs:${id}`, 15, 3600]];
  for (const [k, max, win] of keys) {
    const { data: blocked } = await db.rpc('auth_blocked', { p_key: k, p_max: max, p_window_secs: win });
    if (blocked) return json({ ok: false, error: 'rate' }, 429);
  }
  const fail = async () => { for (const [k, , win] of keys) await db.rpc('auth_fail', { p_key: k, p_window_secs: win }); };
  // รหัสหมดอายุ/ไม่มีรหัส/ชนกันพร้อมกัน: ไม่ได้ตรวจรหัสจริง เดาไม่ได้อยู่แล้ว → นับเฉพาะต่อคน ไม่นับเข้า IP ร่วมของโรงเรียน
  const failSelf = async () => { await db.rpc('auth_fail', { p_key: keys[1][0], p_window_secs: keys[1][2] }); };

  const key = Deno.env.get('TOKEN_SECRET');
  if (!key) { console.error('missing TOKEN_SECRET'); return json({ ok: false }, 500); }

  if (th) {   // ---- ครู ----
    const { data: row } = await db.from('teacher_otp').select('code_hash, expires_at, attempts').eq('email_hash', th).maybeSingle();
    if (!row || Date.parse(row.expires_at) < Date.now() || row.attempts >= MAX_ATTEMPTS) { await failSelf(); return json({ ok: false, error: 'expired' }); }
    // จองครั้งที่ลองแบบอะตอมิกก่อนตรวจรหัส: คำขอพร้อมกันที่อ่านค่า attempts เดียวกัน จะผ่านได้แค่คำขอเดียว ที่เหลือโดนปฏิเสธโดยไม่ได้ตรวจรหัส (กันยิงเดารหัสพร้อมกันหลายคำขอ)
    const { data: claimed } = await db.from('teacher_otp').update({ attempts: row.attempts + 1 }).eq('email_hash', th).eq('attempts', row.attempts).select('email_hash');
    if (!claimed?.length) { await failSelf(); return json({ ok: false, error: 'rate' }, 429); }
    if (!safeEqual(await hashCode(code, 't:' + th, key), row.code_hash)) {
      await fail();
      return json({ ok: false, error: 'wrong', left: Math.max(0, MAX_ATTEMPTS - row.attempts - 1) });
    }
    await db.from('teacher_otp').delete().eq('email_hash', th);   // ใช้ได้ครั้งเดียว
    const t = await teacherAccount(th);
    if (!t) return json({ ok: false, error: 'expired' });
    let token: string | undefined;
    try { token = await signToken('T:' + t.id); } catch (e) { console.error('teacher token', e); }
    return json({ ok: true, teacher: { name: t.name, schedule: t.schedule, token } });
  }

  const { data: row } = await db.from('otp_codes').select('code_hash, expires_at, attempts').eq('student_id', sid!).maybeSingle();
  if (!row || Date.parse(row.expires_at) < Date.now() || row.attempts >= MAX_ATTEMPTS) { await failSelf(); return json({ ok: false, error: 'expired' }); }

  // จองครั้งที่ลองแบบอะตอมิกก่อนตรวจรหัส (เหมือนฝั่งครู)
  const { data: claimed } = await db.from('otp_codes').update({ attempts: row.attempts + 1 }).eq('student_id', sid!).eq('attempts', row.attempts).select('student_id');
  if (!claimed?.length) { await failSelf(); return json({ ok: false, error: 'rate' }, 429); }
  const good = safeEqual(await hashCode(code, sid!, key), row.code_hash);
  if (!good) {
    await fail();
    return json({ ok: false, error: 'wrong', left: Math.max(0, MAX_ATTEMPTS - row.attempts - 1) });
  }
  await db.from('otp_codes').delete().eq('student_id', sid!);   // ใช้ได้ครั้งเดียว

  const { data: st } = await db.from('students').select('class_id').eq('student_id', sid!).maybeSingle();
  if (!st) return json({ ok: false, error: 'expired' });
  return json({ ok: true, class_id: st.class_id, student_id: sid, token: await signToken(st.class_id), sid: await signToken('S:' + sid) });
});
