import { createClient } from 'npm:@supabase/supabase-js@2';
import { signToken } from '../_shared/token.ts';
import { reserve, safe } from '../_shared/limit.ts';

// เว็บเรียกด้วย anon key (verify_jwt เปิดตามปกติ) ตอบ {ok} และถ้ารหัสถูกจะแนบ token ของห้อง (ใช้กับประกาศ/การบ้าน)
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)));

async function pbkdf2(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256),
  );
}

const hashMatches = async (password: string, stored: string | undefined) => {
  const [saltHex, hashHex] = (stored ?? '00:00').split(':');
  const got = await pbkdf2(password, fromHex(saltHex.length % 2 ? '00' : saltHex));
  const want = fromHex(hashHex);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return !!stored && diff === 0;
};

// ครูล็อกอินด้วยรหัสอย่างเดียว (KRU-XXXX-XXXXXXXX): XXXX = ตัวค้นหาแถว, 8 ตัวหลังเป็นความลับ (เก็บ hash)
// ตอบตารางของครูกลับไปตรงๆ (ไม่มีโทเค็น/ไม่มีตารางที่ anon อ่านได้) จึงไม่เปิดประกาศ/แชตของห้องให้ครู
async function teacherLogin(req: Request, rawCode: string) {
  const m = rawCode.toUpperCase().replace(/\s/g, '').match(/^KRU-?([A-Z0-9]{4})-?([A-Z0-9]{8})$/);
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const id = m ? m[1] : '';
  // บล็อกตาม IP และ IP+ตัวรหัส · ตัวนับรวม 'tdall' ใช้แจ้งเตือนแอดมินเท่านั้น (ไม่บล็อกครูคนอื่น)
  const { data: blocked } = await db.rpc('auth_blocked', { p_key: `tip:${ip}`, p_max: 300, p_window_secs: 900 });
  if (blocked) return json({ ok: false, error: 'rate' }, 429);
  const own = await reserve(db, `thi:${id || 'bad'}:${ip}`, 20, 3600);
  if (!own.ok) return json({ ok: false, error: 'rate' }, 429);
  const { data } = m
    ? await db.from('teachers').select('name,password_hash,schedule').eq('code_id', id).maybeSingle()
    : { data: null };
  const ok = (await hashMatches(m ? m[2] : '', data?.password_hash)) && !!m;
  if (!ok) {
    await own.fail();
    await db.rpc('auth_fail', { p_key: `tip:${ip}`, p_window_secs: 900 });
    await db.rpc('auth_fail', { p_key: 'tdall', p_window_secs: 86400 });
    return json({ ok: false });
  }
  await own.pass();
  let token: string | undefined;
  try { token = await signToken('T:' + id); } catch (e) { console.error('teacher token', e); }   // ใช้สมัครแจ้งเตือนของครู
  return json({ ok: true, teacher: { name: data!.name, schedule: data!.schedule, token } });
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  let classId = '', password = '';
  try {
    ({ class_id: classId, password } = await req.json());
  } catch {
    return json({ ok: false }, 400);
  }
  if (typeof classId !== 'string' || typeof password !== 'string' || password.length > 200 || classId.length > 20) {
    return json({ ok: false }, 400);
  }

  // ตัวตรวจสุขภาพของหน้าแอดมินใช้ id นี้: ตอบ ok:false ทันที ไม่นับโควตาและไม่เปลืองการคำนวณ (ห้ามใช้ห้องจริง ไม่งั้นโควตาห้องเต็ม)
  if (classId === '__healthcheck__') return json({ ok: false });
  if (classId === '__teacher__') return await teacherLogin(req, password);

  // จำกัดการเดารหัส: ต่อ IP (3000/15 นาที — ไวไฟโรงเรียนใช้ IP ร่วมกัน · 16 ธ.ค. จาก 300) และต่อห้อง (200/ชม., 600/วัน — 16 ธ.ค. จาก 60/200 กันทั้งห้องโดนล็อกตอนพิมพ์ผิดพร้อมกัน รหัสห้องยาว 13 ตัวขึ้นไป)
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  // บล็อกตาม IP และ IP+ห้อง · ตัวนับรวมต่อห้อง 'ch:' ใช้แจ้งเตือนแอดมินเท่านั้น (คนนอกล็อกทั้งห้องไม่ได้)
  const { data: blocked } = await db.rpc('auth_blocked', { p_key: `ip:${ip}`, p_max: 3000, p_window_secs: 900 });
  if (blocked) return json({ ok: false, error: 'rate' }, 429);
  const hour = await reserve(db, `chi:${classId}:${ip}`, 200, 3600);
  if (!hour.ok) return json({ ok: false, error: 'rate' }, 429);
  const day = await reserve(db, `cdi:${classId}:${ip}`, 600, 86400);
  if (!day.ok) return json({ ok: false, error: 'rate' }, 429);

  const { data } = await db.from('class_access').select('password_hash').eq('class_id', classId).maybeSingle();
  // ห้องไม่มีรหัส = ปฏิเสธ (ยังคำนวณ hash หลอกเพื่อให้เวลาตอบใกล้เคียงกัน)
  const [saltHex, hashHex] = (data?.password_hash ?? '00:00').split(':');
  const got = await pbkdf2(password, fromHex(saltHex.length % 2 ? '00' : saltHex));
  const want = fromHex(hashHex);

  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  const ok = !!data && diff === 0;
  if (ok) { await hour.pass(); await day.pass(); }
  else {
    await hour.fail(); await day.fail();
    await db.rpc('auth_fail', { p_key: `ip:${ip}`, p_window_secs: 900 });
    await db.rpc('auth_fail', { p_key: `ch:${classId}`, p_window_secs: 3600 });
  }
  let token: string | undefined;
  if (ok) { try { token = await signToken(classId); } catch (e) { console.error('token', e); } }
  return json({ ok, token });
}));
