import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from '../_shared/push.ts';
import { isServiceRole } from '../_shared/auth.ts';
import { type PeriodTimes, bangkok, holidayNote, periodTimes } from '../_shared/schedule.ts';
import { teacherDue, type TDue, type TSubs } from '../_shared/teacher.ts';

// cron เรียกทุกนาที (ส่ง Authorization: Bearer <service role key>; ต้องเปิด verify_jwt ตอน deploy)
// แจ้งเตือนทาง Web Push เท่านั้น
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// โหมดเวลาแจ้งเตือน (ตั้งด้วย secret NOTIFY_MODE):
//   prev_end (ค่าเริ่มต้น) = แจ้งตอน "คาบก่อนหน้าจบ" (ถ้าไม่มีคาบก่อนหน้า เช่น คาบแรกของวัน แจ้งก่อนเริ่ม FIRST_LEAD_MINUTES นาที)
//   fixed                  = แจ้งก่อนเริ่มคาบ LEAD_MINUTES นาทีเสมอ
const MODE = Deno.env.get('NOTIFY_MODE') === 'fixed' ? 'fixed' : 'prev_end';
const LEAD_MINUTES = clamp(Number(Deno.env.get('LEAD_MINUTES')) || 5, 1, 60);
const FIRST_LEAD_MINUTES = clamp(Number(Deno.env.get('FIRST_LEAD_MINUTES')) || 15, 1, 60);

// วิชาที่ไม่ส่งแจ้งเตือน: พักกลางวันข้ามเสมอ ตั้งเพิ่มได้ด้วย SKIP_SUBJECTS เช่น "กิจกรรม,ชุมนุม,ค้นคว้า"
const SKIP = new Set([
  'พักกลางวัน',
  ...(Deno.env.get('SKIP_SUBJECTS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
]);

const CATCHUP = 2;       // นาทีที่ยอมส่งย้อนหลังถ้ารอบก่อนพลาด
const CONCURRENCY = 6;   // จำนวนห้องที่ส่งพร้อมกัน

type Row = { class_id: string; period: number; subject: string; subject_name: string | null; room: string | null; teacher: string | null };

// นาทีของวันที่ควรแจ้งเตือนคาบนี้
function notifyAt(it: Row, day: Row[], T: PeriodTimes): number {
  if (MODE === 'fixed') return T.start[it.period] - LEAD_MINUTES;
  const hasPrev = day.some((x) => x.period === it.period - 1);
  return hasPrev ? T.end[it.period - 1] : T.start[it.period] - FIRST_LEAD_MINUTES;
}

Deno.serve(async (req) => {
  if (!(await isServiceRole(req))) return new Response('unauthorized', { status: 401 });

  // รองรับ ?at=2026-11-02T08:15:00+07:00 จำลองเวลา, ?dry=1 ไม่ส่งจริง, ?only=ม.3/4 เฉพาะห้องเดียว (ไว้ทดสอบ)
  const url = new URL(req.url);
  const only = url.searchParams.get('only');
  const at = url.searchParams.get('at');
  const dry = url.searchParams.get('dry') === '1';
  const now = at ? new Date(at) : new Date();
  if (Number.isNaN(now.getTime())) return new Response('bad at', { status: 400 });

  const { dow, date, minutes } = bangkok(now);
  if (dow > 5) return Response.json({ skipped: 'weekend' });

  const holiday = await holidayNote(db, date);
  if (holiday !== null) return Response.json({ skipped: 'holiday', note: holiday });

  // ช่วงสอบ (ปฏิทินโรงเรียนชนิด exam) ไม่เตือนคาบ เพราะไม่ได้เรียนตามตารางปกติ · สอบวันเดียว end_date เป็นค่าว่าง
  // อ่านปฏิทินไม่สำเร็จให้ส่งตามปกติ ดีกว่าวันเรียนธรรมดาเงียบทั้งวัน
  const { data: exams, error: examErr } = await db.from('events').select('title')
    .eq('kind', 'exam').lte('date', date).or(`date.eq.${date},end_date.gte.${date}`).limit(1);
  if (examErr) console.error('exam check', examErr.message);
  else if (exams?.length) return Response.json({ skipped: 'exam', note: exams[0].title });

  const T = await periodTimes(db, date);   // เวลาคาบของวันนี้ (ปกติ หรือตารางชั่วคราวที่โรงเรียนประกาศ)
  const { data: all, error } = await db
    .from('schedule_items').select('class_id, period, subject, subject_name, room, teacher').eq('day', dow);
  if (error) return new Response(error.message, { status: 500 });

  // สอนแทนที่มีครูรับแล้ววันนี้: นักเรียนเห็นชื่อครูที่มาสอนแทน · ครูผู้รับได้แจ้งเตือนคาบนั้น ครูที่ขอไม่ถูกแจ้ง
  const { data: sb } = await db.from('substitutes').select('class_id, period, requester_id, taker_id, taker_name').eq('day', date).eq('cancelled', false).not('taker_id', 'is', null);
  const subAt = new Map<string, string>();
  const subs: TSubs = { gone: new Set(), add: new Map() };
  for (const s of sb ?? []) {
    subAt.set(s.class_id + '|' + s.period, s.taker_name || 'ครูสอนแทน');
    subs.gone.add(s.requester_id + '|' + s.period);
    const raw = ((all ?? []) as Row[]).find((x) => x.class_id === s.class_id && x.period === s.period);
    if (raw) subs.add.set(s.taker_id, [...(subs.add.get(s.taker_id) ?? []), { day: dow, period: s.period, subject: raw.subject, class: s.class_id, room: raw.room ?? undefined }]);
  }
  const byClass = new Map<string, Row[]>();
  for (const raw of (all ?? []) as Row[]) {
    const who = subAt.get(raw.class_id + '|' + raw.period);
    const it: Row = who ? { ...raw, teacher: who + ' (สอนแทน)' } : raw;
    if (!byClass.has(it.class_id)) byClass.set(it.class_id, []);
    byClass.get(it.class_id)!.push(it);
  }

  const due: Row[] = [];
  for (const [classId, day] of byClass) {
    if (only && classId !== only) continue;
    for (const it of day) {
      if (SKIP.has(it.subject) || !T.start[it.period]) continue;
      // ย้อนหลังได้ CATCHUP นาที เผื่อรอบก่อนหน้าล่ม/ช้า (log กันส่งซ้ำ)
      const lag = minutes - notifyAt(it, day, T);
      if (lag >= 0 && lag <= CATCHUP) due.push(it);
    }
  }
  // ครู: คาบสอนที่ถึงเวลาแจ้ง (ข้ามถ้าระบุ ?only= เพื่อทดสอบห้องเดียว)
  const dueT: TDue[] = only ? [] : await teacherDue(db, dow, minutes, { times: T, mode: MODE, lead: LEAD_MINUTES, firstLead: FIRST_LEAD_MINUTES, catchup: CATCHUP, skip: SKIP, subs });
  if (due.length === 0 && dueT.length === 0) return Response.json({ skipped: 'nothing due', mode: MODE });

  const results: unknown[] = [];
  const unlog = (it: Row) =>
    db.from('notification_log').delete().eq('class_id', it.class_id).eq('day', date).eq('period', it.period);

  // บันทึกจำนวนเครื่องที่ส่งถึงจริงลง log (เพื่อแสดงในหน้าแอดมิน) พลาดได้ ห้ามกระทบการส่ง
  const recordSent = async (classKey: string, period: number, devices: number, delivered: number) => {
    try {
      await db.from('notification_log').update({ devices, delivered }).eq('class_id', classKey).eq('day', date).eq('period', period);
    } catch (e) {
      console.error('record delivered', e);
    }
  };

  async function handle(it: Row) {
    // เขียน log ก่อนส่ง: ถ้า cron ยิงซ้อน รอบที่สองได้แถวกลับมาว่าง แล้วข้าม (upsert ignoreDuplicates ไม่ตอบ 409)
    if (!dry) {
      const { data: claimed, error: logErr } = await db
        .from('notification_log')
        .upsert({ class_id: it.class_id, day: date, period: it.period }, { onConflict: 'class_id,day,period', ignoreDuplicates: true })
        .select('period');
      if (logErr) { console.error('log insert', logErr); return; }
      if (!claimed?.length) return;
    }

    const { data: subs, error: subErr } = await db
      .from('push_subscriptions').select('endpoint, p256dh, auth').eq('class_id', it.class_id);
    if (subErr) { console.error('subs', subErr); if (!dry) await unlog(it); return; }   // ลบ log เพื่อให้รอบถัดไปลองใหม่
    const list = subs ?? [];
    if (list.length === 0) { if (!dry) await recordSent(it.class_id, it.period, 0, 0); return; }

    const title = `คาบต่อไป: ${it.subject_name ?? it.subject}`;
    const body = [
      `เริ่ม ${T.label[it.period]}`,
      it.subject_name ? it.subject : '',
      it.room && it.room !== '-' ? `ห้อง ${it.room}` : '',
      it.teacher && it.teacher !== '-' ? it.teacher : '',
    ].filter(Boolean).join(' | ');

    const row: Record<string, unknown> = { class: it.class_id, period: it.period, devices: list.length, title, body };
    try {
      if (!dry) {
        const r = await sendPush(db, list, { title, body, url: './' });
        row.result = r;
        if (r.sent === 0 && r.failed > 0) await unlog(it);   // ส่งไม่ออกเลย → ลองใหม่รอบหน้า (ภายในช่วง catch-up)
        else await recordSent(it.class_id, it.period, list.length, r.sent);
      }
    } catch (e) {
      console.error('push failed', it.class_id, e);
      row.error = String(e);
      if (!dry) await unlog(it);
    }
    results.push(row);
  }

  // ส่งให้ครู (กันซ้ำด้วย notification_log โดย class_id = 'T:<code_id>')
  async function handleTeacher(d: TDue) {
    const key = 'T:' + d.code_id;
    const unlogT = () => db.from('notification_log').delete().eq('class_id', key).eq('day', date).eq('period', d.it.period);
    if (!dry) {
      const { data: claimed, error: logErr } = await db.from('notification_log')
        .upsert({ class_id: key, day: date, period: d.it.period }, { onConflict: 'class_id,day,period', ignoreDuplicates: true }).select('period');
      if (logErr) { console.error('teacher log insert', logErr); return; }
      if (!claimed?.length) return;
    }
    const title = `คาบต่อไป: ${d.it.subject}`;
    const body = [`เริ่ม ${T.label[d.it.period]}`, d.it.class ? `ชั้น ${d.it.class}` : '', d.it.room ? `ห้อง ${d.it.room}` : ''].filter(Boolean).join(' | ');
    const row: Record<string, unknown> = { teacher: d.code_id, period: d.it.period, devices: d.subs.length, title, body };
    try {
      if (!dry) {
        const r = await sendPush(db, d.subs, { title, body, url: './' }, 'teacher_push');
        row.result = r;
        if (r.sent === 0 && r.failed > 0) await unlogT();
        else await recordSent(key, d.it.period, d.subs.length, r.sent);
      }
    } catch (e) {
      console.error('teacher push failed', d.code_id, e);
      row.error = String(e);
      if (!dry) await unlogT();
    }
    results.push(row);
  }

  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, due.length) }, async () => {
    while (next < due.length) await handle(due[next++]);
  }));
  for (const d of dueT) await handleTeacher(d);
  return Response.json({ date, mode: MODE, dry, results });
});
