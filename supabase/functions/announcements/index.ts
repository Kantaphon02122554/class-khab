import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { sendPush } from '../_shared/push.ts';
import { hasBlockedWord } from '../_shared/chatfilter.ts';
import { recordStrike } from '../_shared/strikes.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { teacherRooms } from '../_shared/teacher.ts';
import { fileIn, randomId, signedFileUrl } from '../_shared/files.ts';

// ใบงานแนบ (migration 0071): bucket ส่วนตัว homework · ผูกกับ hw_group · สูงสุด 5 ไฟล์ต่องาน
const HW_BUCKET = 'homework', HW_MAX_FILES = 5;
// งานที่นักเรียนส่งในแอป (migration 0075): ข้อความไม่เกิน 1000 ตัว + ไฟล์ไม่เกิน 3 ไฟล์ (รูป/PDF/Word) · ส่งได้เฉพาะการบ้านจากครูที่เก็บงาน
const SUB_MAX_FILES = 3, SUB_BODY_MAX = 1000;
const multiline = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
// deno-lint-ignore no-explicit-any
const canSubmit = (a: any) => a.kind === 'homework' && !!a.teacher_name && a.grading !== 'none';
import { notifyClass, teacherHead, teacherPostNote, thDateTime, cut, PUSH_TITLE_MAX, PUSH_BODY_MAX } from '../_shared/notify.ts';

// ประกาศ/การบ้านรายห้อง — เว็บเรียกด้วย anon key + โทเค็นห้อง {action:'list'|'post'|'delete', token, ...}
// ใครมีโทเค็นห้อง (ล็อกอินด้วยรหัสห้องแล้ว) โพสต์/ลบได้ ป้องกันสแปมด้วยโควตาโพสต์ต่อชั่วโมง
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const KINDS: Record<string, string> = { announce: 'ประกาศ', homework: 'การบ้าน', exam: 'สอบ/ทดสอบ' };
const MAX_POSTS_PER_HOUR = 6;
const REPORT_HIDE = 3;
const anon = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).slice(0, 6)
    .map((x) => x.toString(16).padStart(2, '0')).join('');
const clean =(v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // ================= ครูสั่งการบ้าน (โทเค็นครู) =================
  if (typeof b?.ttoken === 'string') return teacherHomework(b);

  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);

  // ตัวระบุอุปกรณ์ (สุ่มในเครื่อง) → แฮชต่อห้อง ใช้รู้ว่า "โพสต์ของตัวเอง" และตามย้อนหลังโดยแอดมินได้ โดยไม่รู้ชื่อ
  const dev = typeof b.device === 'string' && /^[a-z0-9]{16,64}$/.test(b.device) ? b.device : null;
  const sid = await studentOf(db, b.sid, classId);   // ล็อกอินด้วยอีเมลโรงเรียน = ผูกโพสต์กับเลขประจำตัว (แอดมินเห็น เพื่อนไม่เห็น)
  const me = sid ? await anon(`${classId}|s:${sid}`) : dev ? await anon(`${classId}|${dev}`) : null;

  if (b.action === 'list') {
    // โพสต์ 30 วันล่าสุด + การบ้าน/สอบที่ยังไม่ถึงกำหนด (โพสต์ล่วงหน้านานแค่ไหนก็ต้องยังเห็น)
    // แยกสองคำค้น เพื่อไม่ให้เพดาน 40 โพสต์ใหม่สุดตัดงานที่ค้างส่งทิ้ง
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const cols = 'id, kind, title, body, due_date, created_at, poster, teacher_name, subject, start_at, due_at, submit_method, grading, max_score';
    const [recent, upcoming] = await Promise.all([
      db.from('announcements').select(cols).eq('class_id', classId).gte('created_at', since).order('created_at', { ascending: false }).limit(40),
      db.from('announcements').select(cols).eq('class_id', classId).in('kind', ['homework', 'exam']).gte('due_date', today).order('due_date').limit(40),
    ]);
    const failed = recent.error ?? upcoming.error;
    if (failed) { console.error(failed); return json({ ok: false }, 500); }
    const data = [...new Map([...(recent.data ?? []), ...(upcoming.data ?? [])].map((a) => [a.id, a])).values()]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const ids = data.map((a) => a.id);
    const { data: reps } = ids.length
      ? await db.from('announcement_reports').select('announcement_id, reporter').in('announcement_id', ids)
      : { data: [] };
    const count = new Map<number, number>(), mine = new Set<number>();
    for (const r of reps ?? []) {
      count.set(r.announcement_id, (count.get(r.announcement_id) ?? 0) + 1);
      if (r.reporter === me) mine.add(r.announcement_id);
    }
    // ถูกรายงานครบ REPORT_HIDE คนจะซ่อนจากทุกคนจนกว่าแอดมินตรวจ
    // การบ้านจากครูที่ตั้งเวลาเริ่มแจ้งไว้ล่วงหน้า ยังไม่แสดงจนถึงเวลา
    const nowIso = new Date().toISOString();
    const items = data.filter((a) => (count.get(a.id) ?? 0) < REPORT_HIDE && (!a.start_at || a.start_at <= nowIso)).map(({ poster, ...a }) => ({
      ...a, own: !!me && poster === me, reported: mine.has(a.id), teacher: !!a.teacher_name,
    }));
    return json({ ok: true, items });
  }

  // หน้ารายละเอียดการบ้าน (ลิงก์ ./?hw=ID จากแจ้งเตือน) + สถานะ/คะแนนของตัวเอง (ต้องล็อกอินอีเมลโรงเรียน)
  if (b.action === 'hw_get') {
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: a } = await db.from('announcements')
      .select('id, kind, title, body, due_date, created_at, teacher_name, subject, start_at, due_at, submit_method, grading, max_score, graded_at, hw_group, ai_mode')
      .eq('id', id).eq('class_id', classId).maybeSingle();
    if (!a || (a.start_at && a.start_at > new Date().toISOString())) return json({ ok: false, error: 'gone' }, 404);
    let mark: { status: string; score: number | null } | null = null;
    if (sid && a.grading !== 'none') {
      const { data: m } = await db.from('homework_marks').select('status, score').eq('announcement_id', id).eq('student_id', sid).maybeSingle();
      // คะแนนเห็นหลังครูกด "แจ้งผลตรวจ" เท่านั้น (ระหว่างครูกรอกยังไม่เปิด)
      if (m) mark = { status: m.status, score: a.graded_at && m.score !== null ? Number(m.score) : null };
    }
    const { data: files } = a.hw_group ? await db.from('homework_files').select('id, name, size').eq('hw_group', a.hw_group).order('id') : { data: [] };
    let sub: Record<string, unknown> | null = null;
    if (sid && canSubmit(a)) {
      const [{ data: sb }, { data: sf }] = await Promise.all([
        db.from('homework_submissions').select('body, late, submitted_at, updated_at').eq('announcement_id', id).eq('student_id', sid).maybeSingle(),
        db.from('homework_sub_files').select('id, name, size').eq('announcement_id', id).eq('student_id', sid).order('id'),
      ]);
      sub = { sent: !!sb, body: sb?.body ?? '', late: sb?.late ?? false, submitted_at: sb?.submitted_at ?? null, updated_at: sb?.updated_at ?? null, files: sf ?? [] };
    }
    const { graded_at, hw_group: _g, ...rest } = a;
    return json({ ok: true, item: { ...rest, graded: !!graded_at, max_score: a.max_score === null ? null : Number(a.max_score), files: files ?? [], submit_app: canSubmit(a) }, mark, sub, login: !!sid });
  }

  // เปิดใบงาน: เฉพาะห้องที่ได้รับงานนั้น และถึงเวลาเริ่มแจ้งแล้ว (ลิงก์ชั่วคราว 10 นาที)
  if (b.action === 'hw_file') {
    const fid = Number(b.fid);
    if (!Number.isInteger(fid) || fid <= 0) return json({ ok: false }, 400);
    const { data: f } = await db.from('homework_files').select('id, hw_group, path, name').eq('id', fid).maybeSingle();
    if (!f) return json({ ok: false, error: 'gone' }, 404);
    const { data: a } = await db.from('announcements').select('id').eq('hw_group', f.hw_group).eq('class_id', classId).lte('start_at', new Date().toISOString()).limit(1).maybeSingle();
    if (!a) return json({ ok: false, error: 'gone' }, 404);
    const url = await signedFileUrl(db, HW_BUCKET, f.path, f.name);
    return url ? json({ ok: true, url, name: f.name }) : json({ ok: false }, 500);
  }

  // ===== งานจากครู (หน้าห้องเรา) + ส่งงานในแอป =====
  // work_list: การบ้านจากครูของห้อง (120 วันล่าสุด ที่ถึงเวลาเริ่มแจ้งแล้ว) + สถานะของฉัน (ถ้าล็อกอินอีเมลโรงเรียน)
  if (b.action === 'work_list') {
    const nowIso = new Date().toISOString();
    const { data } = await db.from('announcements')
      .select('id, kind, title, teacher_name, subject, start_at, due_at, grading, max_score, graded_at, submit_method')
      .eq('class_id', classId).eq('kind', 'homework').not('teacher_id', 'is', null).lte('start_at', nowIso)
      .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString()).order('id', { ascending: false }).limit(80);
    const list = data ?? [], ids = list.map((a) => a.id);
    const [{ data: subs }, { data: marks }] = sid && ids.length ? await Promise.all([
      db.from('homework_submissions').select('announcement_id, late, updated_at').eq('student_id', sid).in('announcement_id', ids),
      db.from('homework_marks').select('announcement_id, status, score').eq('student_id', sid).in('announcement_id', ids),
    ]) : [{ data: [] }, { data: [] }];
    const sm = new Map((subs ?? []).map((x) => [x.announcement_id, x])), mm = new Map((marks ?? []).map((x) => [x.announcement_id, x]));
    const items = list.map(({ graded_at, ...a }) => {
      const m = mm.get(a.id), sb = sm.get(a.id);
      return { ...a, max_score: a.max_score === null ? null : Number(a.max_score), graded: !!graded_at, submit_app: canSubmit(a),
        sent: !!sb, late: sb?.late ?? false, status: m?.status ?? null, score: graded_at && m && m.score !== null ? Number(m.score) : null };
    });
    return json({ ok: true, items, login: !!sid });
  }

  if (['hw_submit', 'hw_sub_file_add', 'hw_sub_file_del', 'hw_sub_file'].includes(b.action)) {
    if (!sid) return json({ ok: false, error: 'login' }, 403);   // ต้องล็อกอินอีเมลโรงเรียน (รู้ว่าใครส่ง) · 403 ไม่ใช่ 401 (หน้าเว็บลบโทเค็นห้องเมื่อได้ 401)
    if (b.action === 'hw_sub_file' || b.action === 'hw_sub_file_del') {
      const fid = Number(b.fid);
      if (!Number.isInteger(fid) || fid <= 0) return json({ ok: false }, 400);
      const { data: f } = await db.from('homework_sub_files').select('id, announcement_id, path, name').eq('id', fid).eq('student_id', sid).maybeSingle();
      if (!f) return json({ ok: false, error: 'gone' }, 404);
      const { data: a } = await db.from('announcements').select('id, graded_at').eq('id', f.announcement_id).eq('class_id', classId).maybeSingle();
      if (!a) return json({ ok: false, error: 'gone' }, 404);
      if (b.action === 'hw_sub_file') {
        const url = await signedFileUrl(db, HW_BUCKET, f.path, f.name);
        return url ? json({ ok: true, url, name: f.name }) : json({ ok: false }, 500);
      }
      if (a.graded_at) return json({ ok: false, error: 'graded' }, 409);
      await db.storage.from(HW_BUCKET).remove([f.path]); await db.from('homework_sub_files').delete().eq('id', f.id);
      return json({ ok: true });
    }
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: a } = await db.from('announcements').select('id, kind, teacher_name, grading, start_at, due_at, graded_at')
      .eq('id', id).eq('class_id', classId).maybeSingle();
    if (!a || (a.start_at && a.start_at > new Date().toISOString())) return json({ ok: false, error: 'gone' }, 404);
    if (!canSubmit(a)) return json({ ok: false, error: 'no_submit' }, 400);
    if (a.graded_at) return json({ ok: false, error: 'graded' }, 409);   // ครูแจ้งผลตรวจแล้ว แก้งานไม่ได้

    if (b.action === 'hw_sub_file_add') {
      const { count } = await db.from('homework_sub_files').select('id', { count: 'exact', head: true }).eq('announcement_id', id).eq('student_id', sid);
      if ((count ?? 0) >= SUB_MAX_FILES) return json({ ok: false, error: 'max_files' }, 409);
      const fi = fileIn(b, true); if (typeof fi === 'string') return json({ ok: false, error: fi }, 422);
      const path = `sub/${id}/${sid}/${randomId()}.${fi.ext}`;
      const { error: up } = await db.storage.from(HW_BUCKET).upload(path, fi.bin, { contentType: fi.mime });
      if (up) { console.error('sub file up', up.message); return json({ ok: false }, 500); }
      const { data: row, error } = await db.from('homework_sub_files').insert({ announcement_id: id, student_id: sid, path, name: fi.name, mime: fi.mime, size: fi.bin.length }).select('id, name, size').single();
      if (error) { console.error(error); await db.storage.from(HW_BUCKET).remove([path]); return json({ ok: false }, 500); }
      return json({ ok: true, file: row });
    }

    // hw_submit: ส่ง/แก้งาน (ข้อความ และ/หรือ ไฟล์ที่แนบไว้) → สถานะ "ส่งแล้ว"/"ส่งช้า" (ส่งตรงเวลาครั้งแรกแล้ว แก้ทีหลังยังนับตรงเวลา)
    const body = multiline(b.body, SUB_BODY_MAX);
    if (body) { const bad = checkText(body); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }
    const { count: nf } = await db.from('homework_sub_files').select('id', { count: 'exact', head: true }).eq('announcement_id', id).eq('student_id', sid);
    if (!body && !(nf ?? 0)) return json({ ok: false, error: 'empty' }, 422);
    const nowIso = new Date().toISOString();
    const { data: old } = await db.from('homework_submissions').select('late').eq('announcement_id', id).eq('student_id', sid).maybeSingle();
    const late = old ? old.late : !!a.due_at && nowIso > a.due_at;
    const { error } = old
      ? await db.from('homework_submissions').update({ body: body || null, updated_at: nowIso }).eq('announcement_id', id).eq('student_id', sid)
      : await db.from('homework_submissions').insert({ announcement_id: id, student_id: sid, body: body || null, late, submitted_at: nowIso, updated_at: nowIso });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    // สถานะในหน้าเก็บงานของครู: เปลี่ยนเฉพาะคนที่ยัง "ยังไม่ส่ง" (ถ้าครูตั้งเองไว้แล้วไม่ทับ) · คะแนนคงไว้
    const { data: m } = await db.from('homework_marks').select('status').eq('announcement_id', id).eq('student_id', sid).maybeSingle();
    if (!m) await db.from('homework_marks').insert({ announcement_id: id, student_id: sid, status: late ? 'late' : 'submitted', score: null, updated_at: nowIso });
    else if (m.status === 'missing') await db.from('homework_marks').update({ status: late ? 'late' : 'submitted', updated_at: nowIso }).eq('announcement_id', id).eq('student_id', sid);
    return json({ ok: true, late, first: !old });
  }

  // แจ้งว่าคาบนี้ในตารางไม่ตรงความจริง (แอดมินดูในหน้า admin) 1 อุปกรณ์ต่อ 1 คาบ นับซ้ำไม่ได้
  if (b.action === 'schedule_report') {
    const day = Number(b.day), period = Number(b.period);
    if (!me || !Number.isInteger(day) || day < 1 || day > 5 || !Number.isInteger(period) || period < 1 || period > 10) {
      return json({ ok: false, error: 'invalid' }, 400);
    }
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await db.from('schedule_reports').select('id', { count: 'exact', head: true })
      .eq('class_id', classId).gte('created_at', hourAgo);
    if ((count ?? 0) >= 20) return json({ ok: false, error: 'rate' }, 429);
    const { error } = await db.from('schedule_reports').upsert(
      { class_id: classId, day, period, note: clean(b.note, 200) || null, reporter: me },
      { onConflict: 'class_id,day,period,reporter' },
    );
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  if (b.action === 'report') {
    const id = Number(b.id);
    if (!Number.isInteger(id) || !me) return json({ ok: false }, 400);
    const { data: a } = await db.from('announcements').select('id, poster, teacher_id').eq('id', id).eq('class_id', classId).maybeSingle();
    if (!a || a.poster === me) return json({ ok: false }, 400);
    // งานจากครูไม่รับรายงาน (นักเรียนคนเดียวสุ่มรหัสเครื่องรายงาน 3 ครั้งแล้วซ่อนงานครูจากทั้งห้องได้) · ปัญหาให้แจ้งแอดมิน · แก้ 14 ธ.ค. 2569
    if (a.teacher_id) return json({ ok: true });
    await db.from('announcement_reports').upsert({ announcement_id: id, reporter: me }, { onConflict: 'announcement_id,reporter', ignoreDuplicates: true });
    return json({ ok: true });
  }

  if (b.action === 'post') {
    const kind = String(b.kind);
    const title = clean(b.title, 80), body = clean(b.body, 500);
    const due = typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date) ? b.due_date : null;
    if (!KINDS[kind] || !title) return json({ ok: false, error: 'invalid' }, 400);

    // ต้องรู้ตัวตนผู้โพสต์ (เลขนักเรียนหรือตัวระบุเครื่อง) ไม่งั้นข้ามการตรวจแบน/นับครั้งได้ (เหมือนแชตที่บังคับ device)
    if (!me) return json({ ok: false, error: 'device' }, 400);
    // ผู้ที่ถูกระงับ (แอดมินหรือระบบอัตโนมัติ) โพสต์ไม่ได้ และถ้อยคำรุนแรงในหัวข้อ/รายละเอียดนับครั้งเพื่อระงับ
    {
      const { data: ban } = await db.from('chat_bans').select('until').eq('class_id', classId).eq('poster', me).maybeSingle();
      if (ban && new Date(ban.until).getTime() > Date.now()) return json({ ok: false, error: 'banned' }, 403);
    }
    if (hasBlockedWord(title) || hasBlockedWord(body)) {
      const st = await recordStrike(db, classId, me).catch((e) => { console.error(e); return null; });
      if (st?.ban) return json({ ok: false, error: 'banned', hours: st.hours, auto: true }, 403);
      return json({ ok: false, error: 'filter_word', left: st?.left }, 422);
    }

    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await db.from('announcements').select('id', { count: 'exact', head: true })
      .eq('class_id', classId).is('teacher_id', null).gte('created_at', hourAgo);   // งานที่ครูสั่งไม่นับรวมโควตาโพสต์ของนักเรียน
    if ((count ?? 0) >= MAX_POSTS_PER_HOUR) return json({ ok: false, error: 'rate' }, 429);

    const { data, error } = await db.from('announcements')
      .insert({ class_id: classId, kind, title, body: body || null, due_date: due, poster: me, student_id: sid }).select('id').single();
    if (error) { console.error(error); return json({ ok: false }, 500); }

    // แจ้งเตือนทุกเครื่องของห้อง (Web Push)
    // ปิดไว้ก่อนช่วงทดลอง (ยังไม่มีตัวระบุผู้โพสต์/ปุ่มรายงาน) เปิดด้วย secret ANNOUNCE_PUSH=1
    // ข้อความบอกเนื้อหา: "การบ้านจากเพื่อนในห้อง ม.3/1" / "หัวข้อ … ส่ง 14 ธ.ค. 2569" + ลงศูนย์แจ้งเตือนของทุกคนในห้อง
    if (Deno.env.get('ANNOUNCE_PUSH') === '1') try {
      const dueTxt = due ? ` · ${kind === 'exam' ? 'สอบ' : 'ส่ง'} ${thDateTime(due + 'T00:00:00+07:00', false)}` : '';
      await notifyClass(db, classId, { kind: kind === 'homework' ? 'homework' : kind === 'exam' ? 'exam' : 'announce', title: `${KINDS[kind]}จากเพื่อนในห้อง ${classId}`, body: `หัวข้อ ${title}${dueTxt}`, url: `./?hw=${data.id}`, tag: `ann-${data.id}` });
    } catch (e) { console.error('push failed', e); }
    return json({ ok: true, id: data.id });
  }

  if (b.action === 'delete') {
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    // ลบได้เฉพาะโพสต์ของตัวเอง (โพสต์เก่าที่ไม่มีเจ้าของลบได้ทุกคนในห้อง) คนอื่นกดรายงาน ส่วนแอดมินลบได้ทั้งหมด
    let q = db.from('announcements').delete().eq('id', id).eq('class_id', classId);
    q = me ? q.or(`poster.eq.${me},poster.is.null`) : q.is('poster', null);
    await q;
    return json({ ok: true });
  }

  return json({ ok: false }, 400);
});

// ================= การบ้านจากครู =================
// {ttoken, tname?, action:'hw_rooms'|'hw_create'|'hw_mine'|'hw_push'|'hw_file_add'|'hw_file_open'|'hw_file_del'|'hw_roster'|'hw_mark'|'hw_publish'|'hw_delete', ...}
// สั่งหลายห้องในครั้งเดียว = หนึ่งแถวต่อห้อง ผูกด้วย hw_group (id แถวแรก) · การกระทำทั้งหมดอ้างด้วย group
// เก็บงานได้ 2 แบบ: status (ส่งแล้ว/ส่งช้า/ยังไม่ส่ง) หรือ score (คะแนนเต็ม + ครูกรอกทีหลัง) · คะแนนรายคนเห็นเฉพาะเจ้าของ
const HW_MAX_CLASSES = 30, HW_PER_DAY = 20, HW_MAX_DAYS = 120;   // ครูบางคนสอน 21 ห้อง (เดิม 15) · นับโควตาเป็นจำนวนงาน ไม่ใช่จำนวนแถวต่อห้อง
const METHODS_MAX = 120;
// deno-lint-ignore no-explicit-any
async function teacherHomework(b: any): Promise<Response> {
  const tid = await verifyTeacherToken(b.ttoken);
  if (!tid) return json({ ok: false, error: 'auth' }, 401);
  const { data: t } = await db.from('teachers').select('name, schedule').eq('code_id', tid).maybeSingle();
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  const teacherName = teacherDisplayName(String(t.name).replace(/\s+/g, ' ').trim(), clean(b.tname, 20), checkText);
  const now = Date.now();

  // ห้องที่สั่งงานได้ (ห้องในตารางสอน + ห้องที่รับสอนแทนไว้) ให้หน้าเว็บแสดงเป็นตัวเลือก
  if (b.action === 'hw_rooms') {
    const { data: cls } = await db.from('classes').select('id');
    const ok = new Set((cls ?? []).map((c: { id: string }) => c.id));
    const r = await teacherRooms(db, tid, t.schedule);
    return json({ ok: true, rooms: r.rooms.filter((c) => ok.has(c)), extra: r.extra.filter((c) => ok.has(c)) });
  }

  if (b.action === 'hw_create') {
    const title = clean(b.title, 80), subject = clean(b.subject, 60), submit = clean(b.submit_method, METHODS_MAX);
    const body = typeof b.body === 'string' ? b.body.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000) : '';
    if (title.length < 2) return json({ ok: false, error: 'title' }, 422);
    // ชนิด: homework (มีกำหนดส่ง/เก็บงานได้) · announce (ประกาศ ไม่มีกำหนดส่ง) · exam (แจ้งสอบ: เวลาสอบอยู่ในช่องกำหนดส่ง) — สองแบบหลังไม่เก็บงาน
    const kind = ['homework', 'announce', 'exam'].includes(b.kind) ? b.kind : 'homework';
    const grading = kind !== 'homework' ? 'none' : ['none', 'status', 'score'].includes(b.grading) ? b.grading : 'status';
    const aiMode = ['hint', 'explain', 'off'].includes(b.ai_mode) ? b.ai_mode : 'hint';   // เพื่อนติว (AI) ช่วยงานนี้ได้แค่ไหน · ไม่ส่งมา = ใบ้เท่านั้น
    let maxScore: number | null = null;
    if (grading === 'score') {
      maxScore = Number(b.max_score);
      if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) return json({ ok: false, error: 'max_score' }, 422);
      maxScore = Math.round(maxScore * 100) / 100;
    }
    const noDue = kind === 'announce' && !b.due_at;
    const due = noDue ? now + HW_MAX_DAYS * 86_400_000 : Date.parse(String(b.due_at ?? ''));
    const start0 = b.start_at ? Date.parse(String(b.start_at)) : now;
    const start = Number.isFinite(start0) && start0 < now ? now : start0;   // เปิดฟอร์มค้างไว้นาน เวลาเริ่มย้อนหลัง = เริ่มตอนนี้
    if (!Number.isFinite(due) || due < now + 5 * 60_000 || due > now + HW_MAX_DAYS * 86_400_000) return json({ ok: false, error: 'due' }, 422);
    if (!Number.isFinite(start) || start < now - 3_600_000 || start > due - 5 * 60_000) return json({ ok: false, error: 'start' }, 422);
    const startAt = new Date(Math.max(start, now - 60_000)).toISOString(), dueAt = noDue ? null : new Date(due).toISOString();
    const dueDate = noDue ? null : new Date(due + 7 * 3_600_000).toISOString().slice(0, 10);   // วันที่ไทย ให้ระบบเดิม (นับถอยหลัง/การ์ด/เตือนเย็น) ใช้ต่อ
    for (const s of [title, subject, body, submit]) if (s) { const bad = checkText(s); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }
    const classes: string[] = Array.isArray(b.classes) ? [...new Set<string>(b.classes.map((c: unknown) => clean(c, 20)).filter(Boolean))] : [];
    if (!classes.length || classes.length > HW_MAX_CLASSES) return json({ ok: false, error: 'classes' }, 422);
    const { data: found } = await db.from('classes').select('id').in('id', classes);
    if ((found ?? []).length !== classes.length) return json({ ok: false, error: 'classes' }, 422);
    // สั่งได้เฉพาะห้องที่ตัวเองสอน และห้องที่รับสอนแทนไว้ (ปัน 13 ธ.ค. 2569)
    const allowed = new Set((await teacherRooms(db, tid, t.schedule)).rooms);
    const notMine = classes.filter((c) => !allowed.has(c));
    if (notMine.length) return json({ ok: false, error: 'not_your_room', rooms: notMine }, 403);
    const { data: groups } = await db.from('announcements').select('hw_group')
      .eq('teacher_id', tid).gte('created_at', new Date(now - 86_400_000).toISOString());
    if (new Set((groups ?? []).map((g) => g.hw_group)).size >= HW_PER_DAY) return json({ ok: false, error: 'rate' }, 429);

    const startNow = Date.parse(startAt) <= now + 60_000;
    // defer_push: หน้าเว็บจะอัปโหลดใบงานก่อนแล้วค่อยเรียก hw_push (ถ้าหน้าเว็บหลุด cron homework-start ส่งให้ภายใน 10 นาที)
    const defer = startNow && b.defer_push === true;
    const base = { kind, title, body: body || null, due_date: dueDate, poster: 'T:' + tid, teacher_id: tid, teacher_name: teacherName,
      subject: subject || null, start_at: startAt, due_at: dueAt, submit_method: submit || null, grading, max_score: maxScore, ai_mode: aiMode, start_pushed: startNow && !defer };
    const rows: { id: number; class_id: string }[] = [];
    for (const c of classes) {
      const { data: r, error } = await db.from('announcements').insert({ ...base, class_id: c, hw_group: rows[0]?.id ?? null }).select('id, class_id').single();
      if (error || !r) { console.error(error); if (rows.length) await db.from('announcements').delete().in('id', rows.map((x) => x.id)); return json({ ok: false }, 500); }
      rows.push(r);
    }
    const { error: ge } = await db.from('announcements').update({ hw_group: rows[0].id }).eq('id', rows[0].id);
    if (ge) { console.error(ge); await db.from('announcements').delete().in('id', rows.map((x) => x.id)); return json({ ok: false }, 500); }
    if (startNow && !defer) for (const r of rows) await notifyClass(db, r.class_id, teacherPostNote({ ...base, id: r.id }));
    return json({ ok: true, id: rows[0].id, scheduled: !startNow });
  }

  if (b.action === 'hw_mine') {
    // งานล่าสุด 40 งาน (งานหนึ่ง = หลายแถวตามห้อง) · เดิมดึง 200 แถวแล้วจับกลุ่ม ครูที่สอนหลายห้องเห็นงานแค่ ~10–25 งาน และนับคนส่งไม่ครบ (แก้ 14 ธ.ค. 2569)
    const since = new Date(now - 120 * 86_400_000).toISOString();
    const { data: heads } = await db.from('announcements').select('id, hw_group')
      .eq('teacher_id', tid).gte('created_at', since).order('id', { ascending: false }).limit(1000);
    const gids: number[] = [];
    for (const h of heads ?? []) { const g = h.hw_group ?? h.id; if (!gids.includes(g)) { gids.push(g); if (gids.length >= 40) break; } }
    if (!gids.length) return json({ ok: true, items: [] });
    const { data } = await db.from('announcements')
      .select('id, hw_group, class_id, kind, title, subject, start_at, due_at, grading, max_score, graded_at, created_at, submit_method, ai_mode')
      .eq('teacher_id', tid).or(`hw_group.in.(${gids.join(',')}),id.in.(${gids.join(',')})`).order('id', { ascending: false }).limit(1000);
    const groups = new Map<number, Record<string, unknown> & { classes: string[]; ids: number[]; submitted: number }>();
    for (const x of data ?? []) {
      const g = x.hw_group ?? x.id;
      if (!gids.includes(g)) continue;
      if (!groups.has(g)) groups.set(g, { id: g, kind: x.kind, title: x.title, subject: x.subject, start_at: x.start_at, due_at: x.due_at, grading: x.grading, max_score: x.max_score === null ? null : Number(x.max_score), graded: !!x.graded_at, submit_method: x.submit_method, ai_mode: x.ai_mode, classes: [], ids: [], submitted: 0 });
      const o = groups.get(g)!; if (!o.classes.includes(x.class_id)) o.classes.push(x.class_id); o.ids.push(x.id);
    }
    // นับคนที่ส่งแล้วด้วย count ต่องาน (select แถวทั้งหมดโดน API ตัดที่ 1,000 แถว)
    await Promise.all([...groups.values()].filter((o) => o.grading !== 'none').map(async (o) => {
      const { count } = await db.from('homework_marks').select('announcement_id', { count: 'exact', head: true }).in('announcement_id', o.ids).neq('status', 'missing');
      o.submitted = count ?? 0;
    }));
    const order = [...groups.keys()].sort((x, y) => gids.indexOf(x) - gids.indexOf(y));
    const { data: files } = await db.from('homework_files').select('id, hw_group, name, size').in('hw_group', order).order('id');
    const items = order.map((g) => groups.get(g)!).map(({ ids: _i, ...o }) => ({ ...o, classes: (o.classes as string[]).sort(), files: (files ?? []).filter((f) => f.hw_group === o.id).map(({ hw_group: _h, ...f }) => f) }));
    return json({ ok: true, items });
  }

  if (b.action === 'hw_file_open' || b.action === 'hw_file_del') {
    const fid = Number(b.fid);
    if (!Number.isInteger(fid) || fid <= 0) return json({ ok: false }, 400);
    const { data: f } = await db.from('homework_files').select('id, path, name').eq('id', fid).eq('teacher_id', tid).maybeSingle();
    if (!f) return json({ ok: false, error: 'gone' }, 404);
    if (b.action === 'hw_file_del') {
      await db.storage.from(HW_BUCKET).remove([f.path]); await db.from('homework_files').delete().eq('id', f.id);
      return json({ ok: true });
    }
    const url = await signedFileUrl(db, HW_BUCKET, f.path, f.name);
    return url ? json({ ok: true, url, name: f.name }) : json({ ok: false }, 500);
  }

  const gid = Number(b.id);
  if (!Number.isInteger(gid)) return json({ ok: false }, 400);
  const { data: rows } = await db.from('announcements')
    .select('id, class_id, title, subject, grading, max_score, graded_at, teacher_name, start_at, due_at, hw_group').eq('teacher_id', tid).or(`hw_group.eq.${gid},id.eq.${gid}`);
  if (!rows?.length) return json({ ok: false, error: 'gone' }, 404);
  const rowIds = rows.map((r) => r.id), group = rows[0].hw_group ?? rows[0].id;

  if (b.action === 'hw_delete') {
    const { data: fs } = await db.from('homework_files').select('id, path').eq('hw_group', group);
    if (fs?.length) { await db.storage.from(HW_BUCKET).remove(fs.map((f) => f.path)); await db.from('homework_files').delete().in('id', fs.map((f) => f.id)); }
    const { data: sfs } = await db.from('homework_sub_files').select('id, path').in('announcement_id', rowIds).limit(5000);
    for (let i = 0; i < (sfs ?? []).length; i += 500) {
      const part = sfs!.slice(i, i + 500);
      await db.storage.from(HW_BUCKET).remove(part.map((f) => f.path)); await db.from('homework_sub_files').delete().in('id', part.map((f) => f.id));
    }
    await db.from('announcements').delete().in('id', rowIds).eq('teacher_id', tid);   // homework_marks ลบตามด้วย cascade
    return json({ ok: true });
  }

  // ส่งแจ้งเตือนที่เลื่อนไว้ (defer_push) หลังแนบใบงานเสร็จ — จองแบบมีเงื่อนไขเหมือน cron กันส่งซ้ำ
  if (b.action === 'hw_push') {
    let sent = 0;
    for (const r of rows) {
      if (!r.start_at || r.start_at > new Date().toISOString()) continue;
      const { data: claimed } = await db.from('announcements').update({ start_pushed: true }).eq('id', r.id).eq('start_pushed', false).select('id, kind, title, teacher_name, subject, start_at, due_at').maybeSingle();
      if (!claimed) continue;
      await notifyClass(db, r.class_id, teacherPostNote(claimed)); sent++;
    }
    return json({ ok: true, sent });
  }

  if (b.action === 'hw_file_add') {   // แนบใบงาน (รูป/PDF/Word/PowerPoint/Excel ไม่เกิน 5 MB สูงสุด 5 ไฟล์ต่องาน)
    const { count } = await db.from('homework_files').select('id', { count: 'exact', head: true }).eq('hw_group', group);
    if ((count ?? 0) >= HW_MAX_FILES) return json({ ok: false, error: 'max_sheets' }, 409);
    const fi = fileIn(b, false); if (typeof fi === 'string') return json({ ok: false, error: fi }, 422);
    const path = `${group}/${randomId()}.${fi.ext}`;
    const { error: up } = await db.storage.from(HW_BUCKET).upload(path, fi.bin, { contentType: fi.mime });
    if (up) { console.error('hw file up', up.message); return json({ ok: false }, 500); }
    const { data: row, error } = await db.from('homework_files').insert({ hw_group: group, teacher_id: tid, path, name: fi.name, mime: fi.mime, size: fi.bin.length }).select('id').single();
    if (error) { console.error(error); await db.storage.from(HW_BUCKET).remove([path]); return json({ ok: false }, 500); }
    return json({ ok: true, id: row.id, name: fi.name });
  }

  if (b.action === 'hw_roster') {   // รายชื่อ (เลขประจำตัวเท่านั้น) ของทุกห้องในงานนี้ + สถานะ/คะแนนที่กรอกไว้
    const { data: st } = await db.from('students').select('student_id, class_id').in('class_id', rows.map((r) => r.class_id)).order('student_id').limit(1500);
    const { data: marks } = await db.from('homework_marks').select('announcement_id, student_id, status, score').in('announcement_id', rowIds).limit(5000);
    const mk = new Map((marks ?? []).map((m) => [`${m.announcement_id}|${m.student_id}`, m]));
    // งานที่ส่งในแอป: ครูกด "ดูงาน" เปิดอ่านได้ (hw_sub_get)
    const [{ data: subs }, { data: sfc }] = await Promise.all([
      db.from('homework_submissions').select('announcement_id, student_id, late, updated_at').in('announcement_id', rowIds).limit(5000),
      db.from('homework_sub_files').select('announcement_id, student_id').in('announcement_id', rowIds).limit(5000),
    ]);
    const nfile = new Map<string, number>();
    for (const f of sfc ?? []) { const k = `${f.announcement_id}|${f.student_id}`; nfile.set(k, (nfile.get(k) ?? 0) + 1); }
    const sk = new Map((subs ?? []).map((x) => [`${x.announcement_id}|${x.student_id}`, { late: x.late, at: x.updated_at, files: nfile.get(`${x.announcement_id}|${x.student_id}`) ?? 0 }]));
    const r0 = rows[0];
    return json({ ok: true, title: r0.title, subject: r0.subject, grading: r0.grading, max_score: r0.max_score === null ? null : Number(r0.max_score), graded: !!r0.graded_at,
      rooms: rows.map((r) => ({ id: r.id, class_id: r.class_id, students: (st ?? []).filter((s) => s.class_id === r.class_id).map((s) => {
        const m = mk.get(`${r.id}|${s.student_id}`);
        return { sid: s.student_id, status: m?.status ?? 'missing', score: m?.score === null || m?.score === undefined ? null : Number(m.score), sub: sk.get(`${r.id}|${s.student_id}`) ?? null };
      }) })).sort((a, c) => a.class_id.localeCompare(c.class_id, 'th')) });
  }

  if (b.action === 'hw_sub_get') {   // งานที่นักเรียนคนหนึ่งส่งในแอป (ข้อความ + รายชื่อไฟล์)
    const aid = Number(b.aid), sidq = String(b.sid ?? '');
    if (!rowIds.includes(aid) || !/^\d{4,8}$/.test(sidq)) return json({ ok: false }, 400);
    const [{ data: sb }, { data: sf }] = await Promise.all([
      db.from('homework_submissions').select('body, late, submitted_at, updated_at').eq('announcement_id', aid).eq('student_id', sidq).maybeSingle(),
      db.from('homework_sub_files').select('id, name, size').eq('announcement_id', aid).eq('student_id', sidq).order('id'),
    ]);
    if (!sb) return json({ ok: false, error: 'gone' }, 404);
    return json({ ok: true, sub: { ...sb, files: sf ?? [] } });
  }

  if (b.action === 'hw_sub_file_open') {
    const fid = Number(b.fid);
    if (!Number.isInteger(fid) || fid <= 0) return json({ ok: false }, 400);
    const { data: f } = await db.from('homework_sub_files').select('id, path, name').eq('id', fid).in('announcement_id', rowIds).maybeSingle();
    if (!f) return json({ ok: false, error: 'gone' }, 404);
    const url = await signedFileUrl(db, HW_BUCKET, f.path, f.name);
    return url ? json({ ok: true, url, name: f.name }) : json({ ok: false }, 500);
  }

  if (b.action === 'hw_mark') {   // บันทึกสถานะ/คะแนนทีละหลายคน (ยังไม่แจ้งนักเรียน จนกว่าจะกด hw_publish)
    const r0 = rows[0], max = r0.max_score === null ? null : Number(r0.max_score);
    if (r0.grading === 'none') return json({ ok: false, error: 'grading' }, 400);
    if (!Array.isArray(b.marks) || b.marks.length > 1500) return json({ ok: false }, 400);
    const byRow = new Map(rows.map((r) => [r.id, r.class_id]));
    const up: Record<string, unknown>[] = [];
    for (const m of b.marks) {
      const aid = Number(m?.aid), sidm = String(m?.sid ?? '');
      if (!byRow.has(aid) || !/^\d{4,8}$/.test(sidm)) return json({ ok: false, error: 'invalid' }, 422);
      const status = ['submitted', 'late', 'missing'].includes(m.status) ? m.status : 'missing';
      let score: number | null = null;
      if (r0.grading === 'score' && m.score !== null && m.score !== undefined && m.score !== '') {
        score = Number(m.score);
        if (!Number.isFinite(score) || score < 0 || (max !== null && score > max)) return json({ ok: false, error: 'score', sid: sidm }, 422);
        score = Math.round(score * 100) / 100;
      }
      up.push({ announcement_id: aid, student_id: sidm, status: score !== null && status === 'missing' ? 'submitted' : status, score, updated_at: new Date().toISOString() });
    }
    // ต้องเป็นนักเรียนของห้องนั้นจริง
    const { data: st } = await db.from('students').select('student_id, class_id').in('student_id', [...new Set(up.map((u) => u.student_id as string))]);
    const cls = new Map((st ?? []).map((s) => [s.student_id, s.class_id]));
    if (up.some((u) => cls.get(u.student_id as string) !== byRow.get(u.announcement_id as number))) return json({ ok: false, error: 'invalid' }, 422);
    for (let i = 0; i < up.length; i += 500) {
      const { error } = await db.from('homework_marks').upsert(up.slice(i, i + 500), { onConflict: 'announcement_id,student_id' });
      if (error) { console.error(error); return json({ ok: false }, 500); }
    }
    return json({ ok: true, saved: up.length });
  }

  if (b.action === 'hw_publish') {   // "แจ้งผลตรวจ": เปิดให้นักเรียนเห็นคะแนน + แจ้งเตือนทุกคนที่มีผลบันทึกไว้ (ไม่ใส่คะแนนในข้อความ)
    const r0 = rows[0];
    if (r0.grading === 'none') return json({ ok: false, error: 'grading' }, 400);
    const first = !r0.graded_at;
    await db.from('announcements').update({ graded_at: new Date().toISOString() }).in('id', rowIds);
    let notified = 0;
    if (first || b.renotify === true) {
      const { data: marks } = await db.from('homework_marks').select('announcement_id, student_id').in('announcement_id', rowIds).limit(5000);
      const head = teacherHead(r0.teacher_name ?? teacherName, r0.subject);
      // ทีละห้อง: push ถึงเครื่องที่ผูกเลขประจำตัว 1 ครั้ง (ไม่วนทีละคน กันฟังก์ชันหมดเวลา)
      for (const r of rows) {
        const who = (marks ?? []).filter((m) => m.announcement_id === r.id).map((m) => m.student_id);
        if (!who.length) continue;
        const note = { kind: 'graded' as const, title: head, body: `ตรวจการบ้าน หัวข้อ ${r0.title} แล้ว กดดูผลในแอป`, url: `./?hw=${r.id}`, tag: `hw-graded-${r.id}` };
        try {
          const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').in('student_id', who);
          if (subs?.length) await sendPush(db, subs, { title: cut(note.title, PUSH_TITLE_MAX), body: cut(note.body, PUSH_BODY_MAX), url: note.url, tag: note.tag });
        } catch (e) { console.error('graded push', String(e).slice(0, 120)); }
        notified += who.length;
      }
    }
    return json({ ok: true, notified });
  }

  return json({ ok: false }, 400);
}

