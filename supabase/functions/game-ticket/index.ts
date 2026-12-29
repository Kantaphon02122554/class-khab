// ออกตั๋วเข้าเล่นออนไลน์อายุ 2 นาที · ใครเข้าได้ = กติกาเดียวกับโซเชียล: นักเรียนที่ล็อกอินด้วยอีเมลโรงเรียน และครู
// ต้องตั้ง secret GAME_SECRET (ค่าเดียวกับบนเครื่อง DigitalOcean) · TOKEN_SECRET ไม่ออกจาก Supabase
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { anonId, sealPerson } from '../_shared/mapref.ts';
import { checkNick, checkText } from '../_shared/chatfilter.ts';

const CORS = {
  'Access-Control-Allow-Origin': 'https://classkhab.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const secret = Deno.env.get('GAME_SECRET') || '';
  if (secret.length < 32) return json({ ok: false, error: 'off' }, 503);
  const b = await req.json().catch(() => null);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 20) : '');

  let who = '', name = '', friend = '';   // friend = รหัสคนที่เข้ารหัสแล้ว ให้เพื่อนแตะตัวละครแล้วแอดได้ (เฉพาะนักเรียน)
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  if (tid) {
    const { data: t } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    const tn = clean(b.tname), full = String(t.name).replace(/\s+/g, ' ').trim();
    who = 'T:' + tid;
    name = tn && checkText(tn) === null ? tn : (full === 'ครู' ? 'ครู' : 'ครู' + (full.split(' ')[0] ?? ''));
  } else {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    const student = await studentOf(db, b.sid, classId);
    if (!student) return json({ ok: false, error: 'login' }, 401);
    const nick = clean(b.nick);
    who = student;
    friend = await sealPerson(await anonId(`${classId}|s:${student}`));
    name = nick && !checkNick(nick) ? nick : 'เพื่อน';   // ชื่อไม่ผ่านตัวกรอง (รวมชื่อที่แอบอ้างเป็นครู) ใช้ "เพื่อน"
  }

  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sign = async (s: string) => b64u(await crypto.subtle.sign('HMAC', key, enc.encode(s)));
  // u = รหัสแทนตัว ย้อนกลับเป็นเลขประจำตัวไม่ได้ถ้าไม่มี secret
  const body = b64u(enc.encode(JSON.stringify({
    u: (await sign('u:' + who)).slice(0, 22),
    n: name,
    ...(friend ? { f: friend } : {}),
    e: Math.floor(Date.now() / 1000) + 120,
  })));
  return json({ ok: true, ticket: `${body}.${await sign(body)}` });
});
