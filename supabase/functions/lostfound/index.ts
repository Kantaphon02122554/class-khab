// ของหายได้คืน
//  ทุกคนที่ล็อกอิน (ห้อง/นักเรียน/ครู) ดูรายการได้ · โพสต์ได้เฉพาะครูและสภานักเรียน (grade_fix_helpers)
//  คนโพสต์หรือครูคนไหนก็ได้ กด "คืนแล้ว" หรือลบได้ · ไม่ส่งตัวตนคนโพสต์ออกไปหน้าเว็บ
//  รูปเก็บใน bucket ส่วนตัว ส่งเป็นลิงก์ชั่วคราว 1 ชม. · แสดง 30 วัน (คืนแล้วแสดงอีก 3 วัน) · ลบทั้งแถวและรูปหลัง 45 วัน
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const BUCKET = 'lost-found';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const DAY = 86_400_000;

async function purgeOld() {
  const { data } = await db.from('lost_items').select('id, photo_path').lt('created_at', new Date(Date.now() - 45 * DAY).toISOString()).limit(200);
  if (!data?.length) return;
  const files = data.map((r) => r.photo_path).filter(Boolean) as string[];
  if (files.length) await db.storage.from(BUCKET).remove(files);
  await db.from('lost_items').delete().in('id', data.map((r) => r.id));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  let me: string | null = null, teacher = false;
  if (typeof b?.ttoken === 'string') {
    const tid = await verifyTeacherToken(b.ttoken);
    if (!tid || !(await db.from('teachers').select('code_id').eq('code_id', tid).maybeSingle()).data) return json({ ok: false, error: 'auth' }, 401);
    me = 'T:' + tid; teacher = true;
  } else {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    me = await studentOf(db, b.sid, classId);   // null = ล็อกอินด้วยรหัสห้อง (ดูได้อย่างเดียว)
  }
  const council = !teacher && !!me && !!(await db.from('grade_fix_helpers').select('student_id').eq('student_id', me).maybeSingle()).data;
  const canPost = teacher || council;

  if (b.action === 'list') {
    const since = new Date(Date.now() - 30 * DAY).toISOString(), retCut = new Date(Date.now() - 3 * DAY).toISOString();
    const { data } = await db.from('lost_items').select('id, title, place, pickup, found_on, photo_path, poster, status, returned_at, created_at')
      .gte('created_at', since).or(`status.eq.open,returned_at.gte.${retCut}`).order('created_at', { ascending: false }).limit(100);
    const rows = data ?? [];
    const paths = rows.map((r) => r.photo_path).filter(Boolean) as string[];
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: s } = await db.storage.from(BUCKET).createSignedUrls(paths, 3600);
      (s ?? []).forEach((x) => { if (x.path && x.signedUrl) urls.set(x.path, x.signedUrl); });
    }
    return json({ ok: true, canPost, items: rows.map((r) => ({
      id: r.id, title: r.title, place: r.place, pickup: r.pickup, found: r.found_on, photo: r.photo_path ? urls.get(r.photo_path) ?? null : null,
      returned: r.status === 'returned', mine: r.poster === me, canEdit: teacher || r.poster === me,
    })) });
  }

  if (!canPost) return json({ ok: false, error: 'role' }, 403);

  if (b.action === 'post') {
    const title = clean(b.title, 80), place = clean(b.place, 80), pickup = clean(b.pickup, 80);
    const found = typeof b.found === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.found) ? b.found : '';
    const fd = Date.parse(found + 'T00:00:00+07:00');
    if (title.length < 2 || place.length < 2 || pickup.length < 2 || !fd || fd > Date.now() + DAY || fd < Date.now() - 60 * DAY) return json({ ok: false, error: 'form' }, 400);
    for (const t of [title, place, pickup]) if (checkText(t) !== null) return json({ ok: false, error: 'words' }, 422);
    const { count } = await db.from('lost_items').select('id', { count: 'exact', head: true }).eq('poster', me).gte('created_at', new Date(Date.now() - DAY).toISOString());
    if ((count ?? 0) >= 30) return json({ ok: false, error: 'rate' }, 429);
    let photo: string | null = null;
    if (b.image != null) {
      const m = typeof b.image === 'string' ? b.image.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/) : null;
      if (!m || m[1].length > 1_900_000) return json({ ok: false, error: 'img' }, 422);
      const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
      if (bin[0] !== 0xff || bin[1] !== 0xd8) return json({ ok: false, error: 'img' }, 422);
      photo = crypto.randomUUID() + '.jpg';
      const { error } = await db.storage.from(BUCKET).upload(photo, bin, { contentType: 'image/jpeg' });
      if (error) { console.error('lf upload', error); return json({ ok: false }, 500); }
    }
    const { error } = await db.from('lost_items').insert({ title, place, pickup, found_on: found, photo_path: photo, poster: me });
    if (error) { console.error('lf insert', error); if (photo) await db.storage.from(BUCKET).remove([photo]); return json({ ok: false }, 500); }
    await purgeOld();
    return json({ ok: true });
  }

  if (b.action === 'returned' || b.action === 'delete') {
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: r } = await db.from('lost_items').select('id, poster, photo_path').eq('id', id).maybeSingle();
    if (!r || (!teacher && r.poster !== me)) return json({ ok: false, error: 'gone' }, 404);
    if (b.action === 'returned') await db.from('lost_items').update({ status: 'returned', returned_at: new Date().toISOString() }).eq('id', id);
    else {
      if (r.photo_path) await db.storage.from(BUCKET).remove([r.photo_path]);
      await db.from('lost_items').delete().eq('id', id);
    }
    return json({ ok: true });
  }
  return json({ ok: false }, 400);
});
