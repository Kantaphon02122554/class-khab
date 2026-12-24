import { createClient } from 'npm:@supabase/supabase-js@2';
import { genCode, hashCode, mailContent, ndlpHash, routeLogin, teacherHash } from '../_shared/otp.ts';
import { sendMail } from '../_shared/mail.ts';
import { reserve, safe } from '../_shared/limit.ts';

// ขอรหัส OTP ทางอีเมล: {email}
//  นักเรียน: อีเมลโรงเรียน (หรือเลขประจำตัวล้วน) → ส่งรหัส 6 หลักไปอีเมลโรงเรียน อายุ 10 นาที
//  นักเรียนที่ใช้อีเมล @ndlp.go.th: ถ้าอีเมลอยู่ในตารางจับคู่ student_emails ใช้เลขนั้น แล้วส่งรหัสไปที่อีเมล ndlp นั้น (18 ธ.ค.)
//   ถ้ายังไม่ได้ผูก ตอบ {ok:false, error:'ndlp_unlinked'} ไม่ส่งอีเมล ไม่นับเพดาน oall แล้วนับครั้งไว้ใน ndlp_unlinked_hits (แฮช ไม่เก็บอีเมลจริง) (21 ธ.ค.)
//   เดิมอีเมลกลุ่มนี้ไหลไปทางครูแล้วตอบ ok ทั้งที่ไม่ส่งอีเมล นักเรียนเลยรอแล้วกดซ้ำ
//  ครู: อีเมลของครู (อะไรก็ได้) → เทียบแฮชกับ teacher_emails แล้วส่งรหัสไปอีเมลที่พิมพ์ (ไม่เก็บอีเมลจริงในฐานข้อมูล)
// นอกจากกรณี ndlp ที่ยังไม่ผูก ตอบ {ok:true} เสมอเมื่อรูปแบบถูก (ไม่บอกว่าอยู่ในระบบหรือไม่ กันคนไล่เดา)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const DOMAIN = Deno.env.get('OTP_DOMAIN') ?? 'thaboschool.ac.th';
// ถึงสิ้นวันที่ 18 ธ.ค. 2569 (ประชุมให้นักเรียนลงแอป) ได้ 2,500 ฉบับ/วัน หลังจากนั้น 500 พอสำหรับคนล็อกอินใหม่ตามปกติ
const dailyMailCap = () => (Date.now() < Date.parse('2026-12-19T00:00:00+07:00') ? 2500 : 500);
// เครือข่ายของโรงเรียน (env SCHOOL_IPS คั่นด้วย , · ค่าที่ลงท้ายด้วย . หรือ : = ขึ้นต้นด้วย)
// ตั้งแล้ว: คนนอกเครือข่ายนี้ขอได้ไม่เกิน OUTSIDE_PER_HOUR ครั้ง/ชม./IP และใช้เพดานอีเมลรวมได้ไม่เกิน 70% (เหลือไว้ให้ที่โรงเรียน) · ไม่ตั้ง = เหมือนเดิม
const SCHOOL_IPS = (Deno.env.get('SCHOOL_IPS') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const atSchool = (ip: string) => SCHOOL_IPS.some((p) => (p.endsWith('.') || p.endsWith(':') ? ip.startsWith(p) : ip === p));
const OUTSIDE_PER_HOUR = 40;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const findNdlp = async (e: string) => {
  const { data } = await db.from('student_emails').select('student_id').eq('email', e).maybeSingle();
  return data?.student_id ?? null;
};
const isTeacher = async (e: string) => {
  const { data } = await db.from('teacher_emails').select('email_hash').eq('email_hash', await teacherHash(e)).maybeSingle();
  return !!data;
};

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const r = await routeLogin(b?.email, DOMAIN, findNdlp, isTeacher);
  if (r.kind === 'format') return json({ ok: false, error: 'format' }, 400);
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();

  if (r.kind === 'ndlp_unlinked') {
    // นับเข้าเพดานต่อ IP เดิม (กันยิงเติมตาราง) แต่ไม่แตะ oall และไม่ส่งอีเมล
    const { data: blocked } = await db.rpc('auth_blocked', { p_key: 'oip:' + ip, p_max: 6000, p_window_secs: 900 });
    if (blocked) return json({ ok: false, error: 'rate' }, 429);
    await db.rpc('auth_fail', { p_key: 'oip:' + ip, p_window_secs: 900 });
    const { error } = await db.rpc('ndlp_hit', { p_hash: await ndlpHash(r.email) });
    if (error) console.error('ndlp_hit', error.code);
    return json({ ok: false, error: 'ndlp_unlinked' });
  }

  const sid = r.kind === 'student' ? r.sid : null;
  const mailTo = r.kind === 'student' ? r.mailTo : null;   // ปลายทางส่งรหัสถ้าไม่ใช่อีเมลโรงเรียน (ndlp)
  const temail = r.kind === 'teacher' ? r.email : null;
  const th = temail ? await teacherHash(temail) : null;
  const id = sid ?? 't:' + th!.slice(0, 16);   // ใช้เป็นกุญแจจำกัดอัตราเท่านั้น

  // จำกัดการขอ (กันสแปมอีเมลคนอื่น): ต่อ IP 6000 ครั้ง/15 นาที · ต่อเลข/ต่ออีเมล 5 ครั้ง/ชม. · เพดานรวม 'oall' = อีเมลที่ส่งจริงต่อวันไทย รีเซ็ตเที่ยงคืน (migration 20261223_mail_cap_thai_day)
  // 18 ธ.ค.: ประชุมลงแอปแล้วล็อกอินพร้อมกันจนฐานข้อมูลตัน → รวมเช็กเพดาน+นับเป็นคำขอเดียว (otp_gate) จากเดิม ~9 คำขอ/ครั้งเหลือ ~5 เพดานเท่าเดิม
  const allKey: [string, number] = ['oall', 86400];
  if (SCHOOL_IPS.length && !atSchool(ip)) {
    const { data: full } = await db.rpc('auth_blocked', { p_key: allKey[0], p_max: Math.floor(dailyMailCap() * 0.7), p_window_secs: allKey[1] });
    if (full) return json({ ok: false, error: 'quota' }, 429);
    if (!(await reserve(db, 'om:' + ip, OUTSIDE_PER_HOUR, 3600)).ok) return json({ ok: false, error: 'rate' }, 429);
  }
  const { data: gate, error: gateErr } = await db.rpc('otp_gate', { p_ip: ip, p_id: id, p_cap: dailyMailCap() });
  if (gateErr) { console.error('otp_gate', gateErr); return json({ ok: false }, 500); }
  if (gate === 'rate') return json({ ok: false, error: 'rate' }, 429);
  if (gate === 'quota') { console.error('otp daily mail cap reached'); return json({ ok: false, error: 'quota' }, 429); }

  const key = Deno.env.get('TOKEN_SECRET');
  if (!key) { console.error('missing TOKEN_SECRET'); return json({ ok: false }, 500); }

  if (th && temail) {   // ---- ครู ----
    const { data: te } = await db.from('teacher_emails').select('email_hash').eq('email_hash', th).maybeSingle();
    if (!te) return json({ ok: true });   // ไม่อยู่ในรายชื่อครู: ตอบเหมือนส่งแล้ว แต่ไม่ส่งอีเมลจริง
    const { data: prev } = await db.from('teacher_otp').select('sent_at').eq('email_hash', th).maybeSingle();
    if (prev && Date.now() - Date.parse(prev.sent_at) < 60_000) return json({ ok: true });   // ตอบเหมือนกรณีอื่นทุกประการ
    const code = genCode();
    const { error } = await db.from('teacher_otp').upsert({
      email_hash: th, code_hash: await hashCode(code, 't:' + th, key), expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, sent_at: new Date().toISOString(),
    }, { onConflict: 'email_hash' });
    if (error) { console.error('teacher otp upsert', error); return json({ ok: false }, 500); }
    const m = mailContent(code);
    await db.rpc('auth_fail', { p_key: allKey[0], p_window_secs: allKey[1] });
    if (!(await sendMail(temail, m.subject, m.text, m.html))) {
      await db.from('teacher_otp').delete().eq('email_hash', th);
      return json({ ok: false, error: 'mail' }, 502);
    }
    return json({ ok: true });
  }

  const { data: st } = await db.from('students').select('class_id').eq('student_id', sid!).maybeSingle();
  if (!st) return json({ ok: true });   // ไม่มีในรายชื่อ: ตอบเหมือนส่งแล้ว แต่ไม่ส่งอีเมลจริง

  const { data: prev } = await db.from('otp_codes').select('sent_at').eq('student_id', sid!).maybeSingle();
  if (prev && Date.now() - Date.parse(prev.sent_at) < 60_000) return json({ ok: true });   // ขอถี่เกินไป: ไม่ส่งซ้ำ ตอบเหมือนกรณีอื่น

  const code = genCode();
  const { error } = await db.from('otp_codes').upsert({
    student_id: sid!, code_hash: await hashCode(code, sid!, key), expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, sent_at: new Date().toISOString(),
  }, { onConflict: 'student_id' });
  if (error) { console.error('otp upsert', error); return json({ ok: false }, 500); }

  const m = mailContent(code);
  await db.rpc('auth_fail', { p_key: allKey[0], p_window_secs: allKey[1] });
  if (!(await sendMail(mailTo ?? `${sid}@${DOMAIN}`, m.subject, m.text, m.html))) {
    await db.from('otp_codes').delete().eq('student_id', sid!);
    return json({ ok: false, error: 'mail' }, 502);
  }
  return json({ ok: true });
}));
