import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { pushToPerson } from '../_shared/push.ts';
import { notifyClass } from '../_shared/notify.ts';

// นัดหมายของครู (ฟีดแบ็กข้อ 13): ครูนัดนักเรียนรายคน (ใส่เลขประจำตัว) หรือทั้งห้อง มาพบที่ "สถานที่ในโรงเรียน" ภายในเวลาเรียน
// {action:'create'|'mine'|'cancel', ttoken, tname?, ...}  ครู | {action:'list', token, sid?}  นักเรียน (โทเค็นห้อง; เห็นนัดของห้อง + นัดที่ระบุตัวเขาเอง)
// ป้องกัน: สถานที่เลือกจากรายการ (ไม่มีช่องพิมพ์เอง) · เฉพาะวันจันทร์–ศุกร์ 07:00–17:00 เวลาไทย ล่วงหน้าไม่เกิน 30 วัน · หมายเหตุผ่านตัวกรองลิงก์/เบอร์/คำหยาบ
// ครูสร้างได้ไม่เกิน 20 นัดต่อวัน · เก็บรหัสครูกับเลขประจำตัวให้แอดมินดูย้อนหลังได้ (หน้าแอดมิน) · นักเรียนไม่เห็นเลขประจำตัวของนักเรียนคนอื่น
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PLACES = ['ห้องพักครู', 'ห้องเรียน', 'ห้องสมุด', 'โรงอาหาร', 'ห้องประชุม', 'ห้องแนะแนว', 'สนามกีฬา'];
const MAX_PER_DAY = 20, MAX_AHEAD_MS = 30 * 86_400_000, MAX_NOTE = 80;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const thaiWhen = (ms: number) => new Date(ms).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // ---------- นักเรียน: ดูนัดหมาย ----------
  if (b.action === 'list') {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    const sid = await studentOf(db, b.sid, classId);
    const { data, error } = await db.from('appointments').select('id, teacher_name, place, note, at, student_id')
      .eq('class_id', classId).eq('cancelled', false).gte('at', new Date(Date.now() - 2 * 3600_000).toISOString()).order('at', { ascending: true }).limit(30);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const items = (data ?? []).filter((r) => !r.student_id || r.student_id === sid)
      .map((r) => ({ id: r.id, teacher: r.teacher_name, place: r.place, note: r.note, at: r.at, mine: !!r.student_id }));
    return json({ ok: true, items });
  }

  // ---------- ครู ----------
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  if (!tid) return json({ ok: false, error: 'auth' }, 401);
  const { data: t } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  const full = String(t.name).replace(/\s+/g, ' ').trim();
  const tn = clean(b.tname, 20);
  const teacherName = teacherDisplayName(full, tn, checkText);

  if (b.action === 'mine') {
    const { data } = await db.from('appointments').select('id, class_id, student_id, place, note, at, cancelled')
      .eq('teacher_id', tid).gte('at', new Date(Date.now() - 86_400_000).toISOString()).order('at', { ascending: true }).limit(40);
    return json({ ok: true, items: data ?? [] });
  }

  if (b.action === 'cancel') {
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    await db.from('appointments').update({ cancelled: true }).eq('id', id).eq('teacher_id', tid);
    return json({ ok: true });
  }

  if (b.action === 'create') {
    const base = PLACES.includes(b.place) ? b.place : '';
    if (!base) return json({ ok: false, error: 'place' }, 422);
    const where = clean(b.where, 30);   // ครูพิมพ์ชื่อห้อง/จุดนัดเพิ่มได้ (ผ่านตัวกรองเหมือนหมายเหตุ)
    if (where) { const bw = checkText(where); if (bw) return json({ ok: false, error: 'filter_' + bw }, 422); }
    const place = where ? `${base} · ${where}` : base;
    const when = new Date(String(b.at ?? '')).getTime();
    const now = Date.now();
    if (!Number.isFinite(when) || when < now - 300_000 || when > now + MAX_AHEAD_MS) return json({ ok: false, error: 'time' }, 422);
    const bkk = new Date(when + 7 * 3600_000), dow = bkk.getUTCDay(), hr = bkk.getUTCHours() + bkk.getUTCMinutes() / 60;
    if (dow === 0 || dow === 6 || hr < 7 || hr > 17) return json({ ok: false, error: 'hours' }, 422);   // วันจันทร์–ศุกร์ 07:00–17:00 เท่านั้น
    const note = clean(b.note, MAX_NOTE);
    if (note) { const bad = checkText(note); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }

    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('teacher_id', tid).gte('created_at', new Date(now - 86_400_000).toISOString());
    if ((count ?? 0) >= MAX_PER_DAY) return json({ ok: false, error: 'rate' }, 429);

    let classId = '', studentId: string | null = null;
    if (b.kind === 'room') {
      const { data: c } = await db.from('classes').select('id').eq('id', String(b.room ?? '')).maybeSingle();
      if (!c) return json({ ok: false, error: 'room' }, 422);
      classId = c.id;
    } else {
      const sid = String(b.student ?? '').trim();
      if (!/^\d{4,8}$/.test(sid)) return json({ ok: false, error: 'student' }, 422);
      const { data: s } = await db.from('students').select('class_id').eq('student_id', sid).maybeSingle();
      if (!s) return json({ ok: false, error: 'student_not_found' }, 404);
      classId = s.class_id; studentId = sid;
    }

    const { data: row, error } = await db.from('appointments')
      .insert({ teacher_id: tid, teacher_name: teacherName, class_id: classId, student_id: studentId, place, note: note || null, at: new Date(when).toISOString() }).select('id').single();
    if (error) { console.error(error); return json({ ok: false }, 500); }

    // แจ้งเตือนทันที: รายคน → อุปกรณ์ของนักเรียนคนนั้น (ถ้าเปิดแจ้งเตือนและล็อกอินอีเมลไว้) / ทั้งห้อง → อุปกรณ์ทั้งห้อง
    const payload = { title: studentId ? `${teacherName} นัดคุณ` : `${teacherName} นัดห้อง ${classId}`, body: `${place} · ${thaiWhen(when)}${note ? ' · ' + note : ''}`, url: './', tag: 'appt-' + row.id };
    // ทั้งสองแบบลงรายการแจ้งเตือนในแอปด้วย (รายคน: pushToPerson เขียนให้ตาม tag appt- · ทั้งห้อง: notifyClass)
    if (studentId) await pushToPerson(db, studentId, payload);
    else await notifyClass(db, classId, { kind: 'appt', ...payload });
    return json({ ok: true, id: row.id });
  }

  return json({ ok: false }, 400);
});
