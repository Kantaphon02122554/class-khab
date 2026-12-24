import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken, refreshCuts } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { reserve, safe } from '../_shared/limit.ts';

// subscribe web push: {action:'subscribe'|'subscribe_teacher'|'unsubscribe'|'unbind', class_id, subscription:{endpoint, keys:{p256dh, auth}}}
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

const MAX_DEVICES_PER_CLASS = 150;
const MAX_DEVICES_PER_TEACHER = 5;
const MAX_DEVICES_PER_STUDENT = 15;   // เกินแล้วเครื่องเก่าสุดของคนนั้นถูกถอด
const NEW_GUEST_PER_IP_DAY = 60;      // เครื่องใหม่ที่ไม่ได้ล็อกอินรายคน ต่อ IP ต่อห้องต่อวัน

const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;

// p256dh = 65 bytes (base64url 87 chars), auth = 16 bytes (22 chars); endpoint must be a real browser push service
const B64U = /^[A-Za-z0-9_-]+$/;
const keysOk = (p256dh: unknown, auth: unknown) =>
  typeof p256dh === 'string' && p256dh.length === 87 && B64U.test(p256dh) &&
  typeof auth === 'string' && auth.length === 22 && B64U.test(auth);
function endpointOk(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const h = u.hostname, p = u.pathname;
  if (h === 'fcm.googleapis.com') return /^\/(fcm\/send|wp)\/[A-Za-z0-9_:-]{20,}$/.test(p);
  if (h === 'web.push.apple.com') return /^\/[A-Za-z0-9_-]{20,}$/.test(p);
  if (h.endsWith('.push.services.mozilla.com') || h === 'push.services.mozilla.com') return /^\/wpush\/v\d\/[A-Za-z0-9_-]{20,}$/.test(p);
  // Windows/Edge (WNS): https://wns2-xxx.notify.windows.com/w/?token=<long>  (identifier is in the query, path is only "/w/")
  if (h.endsWith('.notify.windows.com')) {
    return /^\/w\/?$/.test(p) ? /^\?token=[A-Za-z0-9_%.~+=\/-]{20,}$/.test(u.search) : p.length >= 10;
  }
  return false;
}
// diagnostic (10 Dec): log WHY a subscribe was rejected, only shapes (host, lengths), never the endpoint/keys themselves
function shape(endpoint: unknown, p256dh: unknown, auth: unknown) {
  let host = '?', pl = -1, sl = -1;
  try { const u = new URL(String(endpoint)); host = u.hostname.replace(/^[^.]*\./, '*.'); pl = u.pathname.length; sl = u.search.length; } catch { /* ignore */ }
  return { host, pathLen: pl, searchLen: sl, p256dhLen: typeof p256dh === 'string' ? p256dh.length : -1, authLen: typeof auth === 'string' ? auth.length : -1 };
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { console.error('ps reject: bad json'); return json({ ok: false }, 400); }

  const endpoint = b?.subscription?.endpoint;
  if (!str(endpoint, 1000) || !endpoint.startsWith('https://')) {
    console.error('ps reject: endpoint missing/long/not https', { action: b?.action, type: typeof endpoint, len: typeof endpoint === 'string' ? endpoint.length : -1 });
    return json({ ok: false }, 400);
  }

  if (b.action === 'unsubscribe') {
    await db.from('push_subscriptions').delete().eq('endpoint', endpoint);
    await db.from('teacher_push').delete().eq('endpoint', endpoint);
    return json({ ok: true });
  }

  // ออกจากระบบ: เครื่องยังรับแจ้งเตือนของห้องต่อ แต่ไม่ใช่ของบัญชีรายคนเดิมแล้ว (ใช้ endpoint เป็นสิทธิ์แบบเดียวกับ unsubscribe)
  if (b.action === 'unbind') {
    const { error } = await db.from('push_subscriptions').update({ student_id: null }).eq('endpoint', endpoint);
    if (error) { console.error('unbind', error.code); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  const p256dh = b.subscription?.keys?.p256dh;
  const auth = b.subscription?.keys?.auth;
  // teacher: subscribe to own teaching schedule (teacher token from verify-class)
  if (b.action === 'subscribe_teacher') {
    let codeId = await verifyTeacherToken(b.token);
    if (!codeId) return json({ ok: false, error: 'auth' }, 401);
    if (!keysOk(p256dh, auth) || !endpointOk(endpoint)) { console.error('ps reject teacher: keys/endpoint', shape(endpoint, p256dh, auth)); return json({ ok: false, error: 'host' }, 400); }
    const { data: tch } = await db.from('teachers').select('code_id').eq('code_id', codeId).maybeSingle();
    if (!tch) return json({ ok: false, error: 'auth' }, 401);
    const { data: have } = await db.from('teacher_push').select('endpoint, code_id').eq('endpoint', endpoint).maybeSingle();
    if (have?.code_id !== codeId) {   // ผูกเครื่องใหม่กับบัญชี: อ่านสถานะบัญชีล่าสุดก่อน
      await refreshCuts();
      codeId = await verifyTeacherToken(b.token);
      if (!codeId) return json({ ok: false, error: 'auth' }, 401);
    }
    if (!have) {
      const { count } = await db.from('teacher_push').select('endpoint', { count: 'exact', head: true }).eq('code_id', codeId);
      if ((count ?? 0) >= MAX_DEVICES_PER_TEACHER) return json({ ok: false, error: 'full' }, 429);
    }
    const { error: e2 } = await db.from('teacher_push').upsert({ endpoint, p256dh, auth, code_id: codeId }, { onConflict: 'endpoint' });
    if (e2) { console.error(e2); return json({ ok: false }, 500); }
    // one device (endpoint) is either teacher or student, latest login wins
    const { error: e3 } = await db.from('push_subscriptions').delete().eq('endpoint', endpoint);
    if (e3) console.error('clear student sub', e3);
    return json({ ok: true });
  }
  if (b.action !== 'subscribe' || !keysOk(p256dh, auth) || !str(b.class_id, 20)) {
    console.error('ps reject student: action/keys/class_id', { action: b.action, classIdType: typeof b.class_id, ...shape(endpoint, p256dh, auth) });
    return json({ ok: false }, 400);
  }
  // must hold the room token (issued on login with the room code)
  const tokenClass = await verifyToken(b.token);
  if (!tokenClass || tokenClass !== b.class_id) return json({ ok: false, error: 'auth' }, 401);

  // only real browser push services
  if (!endpointOk(endpoint)) { console.error('ps reject student: endpoint host/path', shape(endpoint, p256dh, auth)); return json({ ok: false, error: 'host' }, 400); }

  const { data: cls } = await db.from('classes').select('id').eq('id', b.class_id).maybeSingle();
  if (!cls) { console.error('ps reject student: unknown class_id'); return json({ ok: false }, 400); }

  // email login (valid sid in same room): bind device to student id for per-person notifications
  // nobody = หน้าเว็บบอกว่าไม่มีบัญชีรายคนในเครื่อง → เลิกผูก · ไม่มีทั้ง sid และ nobody = คงเดิม (หน้าเว็บรุ่นเก่า)
  let studentId = await studentOf(db, b.sid, b.class_id);

  // per-room device cap (a renewing device does not count twice)
  const { data: existing } = await db.from('push_subscriptions').select('class_id, student_id').eq('endpoint', endpoint).maybeSingle();
  if (studentId && existing?.student_id !== studentId) {   // ผูกเครื่องใหม่กับบัญชี: อ่านสถานะบัญชีล่าสุดก่อน
    await refreshCuts();
    studentId = await studentOf(db, b.sid, b.class_id);
  }
  if (!existing) {
    if (!studentId) {
      const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
      const q = await reserve(db, `psa:${ip}:${b.class_id}`, NEW_GUEST_PER_IP_DAY, 86400);
      if (!q.ok) return json({ ok: false, error: 'full' }, 429);
      await q.fail();   // นับไว้
    }
    const { count } = await db.from('push_subscriptions').select('endpoint', { count: 'exact', head: true }).eq('class_id', b.class_id);
    if ((count ?? 0) >= MAX_DEVICES_PER_CLASS) {
      // ห้องเต็ม: คนที่ล็อกอินรายคนแทนที่เครื่องที่ไม่ระบุตัวซึ่งเก่าสุดได้
      const { data: old } = studentId
        ? await db.from('push_subscriptions').select('endpoint').eq('class_id', b.class_id).is('student_id', null).order('created_at', { ascending: true }).limit(1)
        : { data: null };
      if (!old?.length) return json({ ok: false, error: 'full' }, 429);
      await db.from('push_subscriptions').delete().eq('endpoint', old[0].endpoint);
    }
  }
  const { error } = await db.from('push_subscriptions')
    .upsert({ endpoint, p256dh, auth, class_id: b.class_id, ...(studentId ? { student_id: studentId } : b.nobody === true && !b.sid ? { student_id: null } : {}) }, { onConflict: 'endpoint' });
  if (error) { console.error(error); return json({ ok: false }, 500); }
  if (studentId) {
    const { data: mine } = await db.from('push_subscriptions').select('endpoint').eq('student_id', studentId).order('created_at', { ascending: false }).limit(200);
    const extra = (mine ?? []).slice(MAX_DEVICES_PER_STUDENT).map((x) => x.endpoint);
    if (extra.length) await db.from('push_subscriptions').delete().in('endpoint', extra);
  }
  // one device (endpoint) is either teacher or student, latest login wins
  const { error: e4 } = await db.from('teacher_push').delete().eq('endpoint', endpoint);
  if (e4) console.error('clear teacher sub', e4);
  return json({ ok: true });
}));
