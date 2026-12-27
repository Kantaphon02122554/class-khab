import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { scrub } from '../tutor/prompt.ts';

// ลิงก์สมัครรับปฏิทินการบ้านของห้อง (อ่านอย่างเดียว)
// POST {token: โทเค็นห้อง} → {key} · GET .../cal-feed/<key>.ics → ไฟล์ปฏิทิน (แอปปฏิทินส่งหัวล็อกอินไม่ได้ จึงต้อง verify_jwt=false)
// key ใช้เปิดอ่านปฏิทินของห้องเดียวเท่านั้น ใช้แทนโทเค็นห้องไม่ได้
// ใส่แค่ชื่องาน วิชา และเวลา · ตัดชื่อครูที่ระบบรู้จัก อีเมล เบอร์ และเลขประจำตัวที่พิมพ์ไว้ในชื่องานออก (ชื่อคนอื่นที่พิมพ์เองตัดไม่ได้)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const VERSION = 'v1';   // เปลี่ยนเลขนี้ = ลิงก์เดิมของทุกห้องใช้ไม่ได้
const REPORT_HIDE = 3;   // เกณฑ์ซ่อนเดียวกับหน้าประกาศ (announcements action 'list')
const PAST_DAYS = 30, CACHE_MS = 300_000, CACHE_MAX = 300;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
// ข้อความที่เซ็นมี ':' ซึ่งไม่มีใน base64url จึงไม่มีทางตรงกับเนื้อในของโทเค็นล็อกอิน
const signed = (classId: string) => enc.encode(`cal:${VERSION}:${classId}`);
async function secretKey() {
  const secret = Deno.env.get('TOKEN_SECRET');
  if (!secret) throw new Error('missing TOKEN_SECRET');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const feedKey = async (classId: string) => `${b64u(enc.encode(classId))}.${b64u(await crypto.subtle.sign('HMAC', await secretKey(), signed(classId)))}`;
async function classOf(key: string): Promise<string | null> {
  try {
    const [c, sig, more] = key.split('.');
    if (!c || !sig || more !== undefined || key.length > 200) return null;
    const classId = new TextDecoder().decode(unb64u(c));
    return await crypto.subtle.verify('HMAC', await secretKey(), unb64u(sig), signed(classId)) ? classId : null;
  } catch {
    return null;
  }
}

// กติกาวันเวลาและรูปแบบไฟล์เดียวกับปุ่ม "เพิ่มลงปฏิทิน" ใน index.html (ส่วน [cal]) · มีเทสต์เทียบกันใน handler.test.ts
type Post = { id: number; kind: string; title: string; subject: string | null; due_date: string; due_at: string | null; start_at: string | null; created_at: string; teacher_name?: string | null };
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
function span(p: Post) {
  const at = p.due_at ? Date.parse(p.due_at) : NaN;
  if (!Number.isNaN(at)) {   // การบ้านจบที่เวลาส่ง (30 นาที) สอบเริ่มที่เวลานั้น (1 ชั่วโมง)
    const hw = p.kind === 'homework', len = (hw ? 30 : 60) * 60_000, from = hw ? at - len : at;
    return { day: false, from: stamp(from), to: stamp(from + len) };
  }
  const t = /^\d{4}-\d\d-\d\d$/.test(p.due_date ?? '') ? Date.parse(p.due_date + 'T00:00:00Z') : NaN;
  if (Number.isNaN(t)) return null;
  const d = (x: number) => new Date(x).toISOString().slice(0, 10).replace(/-/g, '');
  return { day: true, from: d(t), to: d(t + 86_400_000) };
}
// deno-lint-ignore no-control-regex
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 200);
const esc = (v: string) => v.replace(/[\\;,]/g, '\\$&');
// บรรทัดยาวเกิน 75 ไบต์ต้องขึ้นบรรทัดต่อ (นำด้วยเว้นวรรค) โดยไม่ตัดกลางตัวอักษร
function fold(line: string) {
  let out = '', n = 0;
  for (const ch of line) { const b = enc.encode(ch).length; if (n + b > 74) { out += '\r\n '; n = 1; } out += ch; n += b; }
  return out;
}
function calendar(classId: string, posts: Post[], teachers: string[]) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ClassKhab//TH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + esc(clean('ClassKhab ' + classId)), 'X-WR-TIMEZONE:Asia/Bangkok', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const p of posts) {
    const s = span(p);
    if (!s) continue;
    const name = scrub(p.title, teachers) || 'งาน', subject = p.subject ? scrub(p.subject, teachers) : '';
    const title = (p.kind === 'exam' ? 'สอบ: ' : 'ส่งงาน: ') + name + (subject ? ' (' + subject + ')' : ''), kind = s.day ? ';VALUE=DATE' : '';
    lines.push('BEGIN:VEVENT', `UID:post-${p.id}@classkhab.com`, 'DTSTAMP:' + stamp(Date.parse(p.created_at) || 0),
      `DTSTART${kind}:${s.from}`, `DTEND${kind}:${s.to}`, 'SUMMARY:' + esc(clean(title)), 'DESCRIPTION:' + esc('จาก ClassKhab https://classkhab.com/'), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// อ่านไม่ได้ต้องโยน error: ถ้าตอบปฏิทินว่าง แอปปฏิทินจะลบนัดของนักเรียนทิ้งหมด
async function load(classId: string, now: number): Promise<string> {
  const since = new Date(now + 7 * 3_600_000 - PAST_DAYS * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await db.from('announcements')
    .select('id, kind, title, subject, due_date, due_at, start_at, created_at, teacher_name')
    .eq('class_id', classId).in('kind', ['homework', 'exam']).gte('due_date', since).order('due_date', { ascending: false }).limit(200);
  if (error) throw new Error('announcements ' + error.code);
  const rows = (data ?? []) as Post[];
  const count = new Map<number, number>();
  if (rows.length) {
    const { data: reps, error: re } = await db.from('announcement_reports').select('announcement_id').in('announcement_id', rows.map((r) => r.id));
    if (re) throw new Error('reports ' + re.code);
    for (const r of reps ?? []) count.set(r.announcement_id, (count.get(r.announcement_id) ?? 0) + 1);
  }
  // ชื่อครูใช้เพื่อตัดออกจากชื่องานเท่านั้น: ครูที่สั่งงาน และครูที่สอนห้องนี้
  const { data: own, error: te } = await db.from('schedule_items').select('teacher').eq('class_id', classId);
  if (te) throw new Error('teachers ' + te.code);
  const teachers = [...rows.map((r) => r.teacher_name), ...(own ?? []).map((r: { teacher: string | null }) => r.teacher)].filter((t): t is string => !!t);
  return calendar(classId, rows.filter((r) => (count.get(r.id) ?? 0) < REPORT_HIDE && (!r.start_at || Date.parse(r.start_at) <= now)), teachers);
}

const cache = new Map<string, { at: number; text: string }>();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

  if (req.method === 'POST') {
    // deno-lint-ignore no-explicit-any
    let b: any;
    try { b = await req.json(); } catch { return json({ ok: false }, 400); }
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    return json({ ok: true, key: await feedKey(classId) });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: CORS });
  const last = new URL(req.url).pathname.split('/').pop() ?? '';
  const classId = last.endsWith('.ics') ? await classOf(last.slice(0, -4)) : null;
  if (!classId) return new Response('not found', { status: 404, headers: CORS });

  const now = Date.now();
  let hit = cache.get(classId);
  if (!hit || now - hit.at >= CACHE_MS) {
    try {
      hit = { at: now, text: await load(classId, now) };
    } catch (e) {
      console.error('cal-feed', (e as Error).message.slice(0, 60));
      return new Response('unavailable', { status: 503, headers: { ...CORS, 'Retry-After': '3600' } });
    }
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(classId, hit);
  }
  return new Response(req.method === 'HEAD' ? null : hit.text, {
    headers: { ...CORS, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="classkhab.ics"', 'Cache-Control': 'private, max-age=3600' },
  });
});
