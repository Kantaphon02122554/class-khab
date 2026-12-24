import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from '../_shared/push.ts';
import { isServiceRole } from '../_shared/auth.ts';
import { bangkok } from '../_shared/schedule.ts';
import { notifyClass, teacherPostNote } from '../_shared/notify.ts';
import { addDays, examNotes } from '../_shared/examremind.ts';

// cron เรียกวันละครั้ง 18:00 เวลาไทย: เตือนการบ้าน/สอบที่ครบกำหนด "พรุ่งนี้" ถึงอุปกรณ์ของห้องนั้น
// (เตือนทุกเครื่องในห้อง ระบบไม่รู้ว่าใครทำแล้ว เพราะปุ่ม "ทำแล้ว" เก็บในเครื่องนักเรียน)
// ?dry=1 ไม่ส่งจริง  ?at=2026-11-02T18:00:00+07:00 จำลองเวลา  ปิดไว้ถ้าไม่ได้ตั้ง ANNOUNCE_PUSH=1 (เนื้อหามาจากนักเรียน)
// ?mode=start (cron homework-start ทุก 10 นาที): ส่ง "การบ้านใหม่" ของครูที่ตั้งเวลาเริ่มแจ้งไว้ล่วงหน้า เมื่อถึงเวลา (ไม่ขึ้นกับ ANNOUNCE_PUSH เพราะเนื้อหามาจากครู)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const REPORT_HIDE = 3;      // ต้องตรงกับ announcements/index.ts
const LOG_PERIOD = 90;      // ช่อง period ใน notification_log ที่ใช้เป็นตัวกันส่งซ้ำของงานนี้
const EXAM_PERIOD = 92;     // ตัวกันส่งซ้ำของเตือนก่อนสอบ 3 วัน

// เตือนก่อนสอบ 3 วัน: สอบในปฏิทินโรงเรียน (ทุกห้องที่เปิดแจ้งเตือน) + โพสต์แจ้งสอบของห้อง
// โพสต์จากนักเรียนส่งเฉพาะเมื่อ ANNOUNCE_PUSH=1 (เนื้อหามาจากนักเรียน) สอบในปฏิทินและของครูส่งเสมอ
async function remindExams(date: string, now: Date, dry: boolean) {
  const target = addDays(date, 3);
  const [{ data: ev, error: e1 }, { data: posts, error: e2 }] = await Promise.all([
    db.from('events').select('title').eq('kind', 'exam').eq('date', target),
    db.from('announcements').select('id, class_id, title, subject, teacher_id, start_at').eq('kind', 'exam').eq('due_date', target).limit(1000),
  ]);
  if (e1 || e2) { console.error('exam3', (e1 || e2)!.message); return { error: (e1 || e2)!.message }; }
  if (!ev?.length && !posts?.length) return { target, skipped: 'no exam' };
  const hidden = new Map<number, number>();
  if (posts?.length) {
    const { data: reps } = await db.from('announcement_reports').select('announcement_id').in('announcement_id', posts.map((p) => p.id));
    for (const r of reps ?? []) hidden.set(r.announcement_id, (hidden.get(r.announcement_id) ?? 0) + 1);
  }
  const open = Deno.env.get('ANNOUNCE_PUSH') === '1';
  const live = (posts ?? []).filter((p) => (p.teacher_id || open) && (hidden.get(p.id) ?? 0) < REPORT_HIDE && !(p.start_at && p.start_at > now.toISOString()));
  const rooms = new Set<string>();
  if (ev?.length) {
    for (let i = 0; ; i += 1000) {
      const { data: part } = await db.from('push_subscriptions').select('class_id').order('endpoint').range(i, i + 999);
      for (const s of part ?? []) if (s.class_id) rooms.add(s.class_id);
      if (!part || part.length < 1000) break;
    }
  }
  const notes = examNotes((ev ?? []).map((e) => e.title), live, rooms);
  const results: unknown[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, notes.length) }, async () => {
    while (next < notes.length) {
      const n = notes[next++];
      if (dry) { results.push(n); continue; }
      const { data: claimed, error } = await db.from('notification_log')
        .upsert({ class_id: n.class_id, day: date, period: EXAM_PERIOD }, { onConflict: 'class_id,day,period', ignoreDuplicates: true }).select('period');
      if (error) { console.error('exam3 log', error.message); continue; }
      if (!claimed?.length) continue;
      const sent = await notifyClass(db, n.class_id, { kind: 'exam', title: n.title, body: n.body, url: './', tag: 'exam3-' + target });
      // ส่งไม่สำเร็จให้ปล่อยสิทธิ์ รันซ้ำวันเดียวกันจะส่งห้องนี้อีกครั้ง
      if (!sent) await db.from('notification_log').delete().eq('class_id', n.class_id).eq('day', date).eq('period', EXAM_PERIOD);
      results.push({ class: n.class_id, result: sent });
    }
  }));
  return { target, classes: notes.length, results: results.slice(0, 60) };
}

Deno.serve(async (req) => {
  if (!(await isServiceRole(req))) return new Response('unauthorized', { status: 401 });

  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const at = url.searchParams.get('at');
  const now = at ? new Date(at) : new Date();
  if (Number.isNaN(now.getTime())) return new Response('bad at', { status: 400 });

  // ?mode=purge (cron homework-files-purge ทุกคืน 00:35 น.): ลบใบงานแนบของงานที่ถูกลบไปแล้ว หรือเก่ากว่า 150 วัน (migration 0070_homework_files)
  if (url.searchParams.get('mode') === 'purge') {
    const { data: stale, error } = await db.rpc('homework_files_stale', { lim: 200 });
    if (error) return new Response(error.message, { status: 500 });
    const list = (stale ?? []) as { id: number; path: string }[];
    if (!dry && list.length) {
      await db.storage.from('homework').remove(list.map((f) => f.path));
      await db.from('homework_files').delete().in('id', list.map((f) => f.id));
    }
    // งานที่นักเรียนส่งในแอป (migration 0075_homework_submit)
    const { data: subs, error: e2 } = await db.rpc('homework_sub_files_stale', { lim: 300 });
    if (e2) console.error('sub purge', e2.message);
    const sl = (subs ?? []) as { id: number; path: string }[];
    if (!dry && sl.length) {
      await db.storage.from('homework').remove(sl.map((f) => f.path));
      await db.from('homework_sub_files').delete().in('id', sl.map((f) => f.id));
    }
    return Response.json({ mode: 'purge', dry, removed: list.length, removed_subs: sl.length });
  }

  // ?mode=weekly (cron weekly-summary ศุกร์ 16:30 น.): สรุปสัปดาห์หน้า (เสาร์–ศุกร์ถัดไป) ส่งรายเครื่อง บอกแค่จำนวน (ขึ้นจอล็อก ห้ามมีรายละเอียดส่วนตัว)
  // การบ้าน (ตัดงานที่นักเรียนคนนั้นส่งในแอปแล้ว ถ้าเครื่องผูกเลขประจำตัว) · สอบ/ทดสอบ · ครูนัด (ทั้งห้อง หรือเฉพาะคนนั้น) · ไม่มีอะไรเลย = ไม่ส่ง
  if (url.searchParams.get('mode') === 'weekly') {
    const { date } = bangkok(now);
    const add = (n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
    const from = add(1), to = add(7);
    const { data: posts, error } = await db.from('announcements').select('id, class_id, kind, start_at')
      .gte('due_date', from).lte('due_date', to).in('kind', ['homework', 'exam']).limit(5000);
    if (error) return new Response(error.message, { status: 500 });
    const ids = (posts ?? []).map((r) => r.id);
    const hidden = new Set<number>();
    if (ids.length) {
      const { data: reps } = await db.from('announcement_reports').select('announcement_id').in('announcement_id', ids);
      const n = new Map<number, number>(); for (const r of reps ?? []) n.set(r.announcement_id, (n.get(r.announcement_id) ?? 0) + 1);
      for (const [k, v] of n) if (v >= REPORT_HIDE) hidden.add(k);
    }
    const live = (posts ?? []).filter((r) => !hidden.has(r.id) && !(r.start_at && r.start_at > now.toISOString()));
    const hwByClass = new Map<string, number[]>(), exByClass = new Map<string, number>();
    for (const r of live) {
      if (r.kind === 'homework') { if (!hwByClass.has(r.class_id)) hwByClass.set(r.class_id, []); hwByClass.get(r.class_id)!.push(r.id); }
      else exByClass.set(r.class_id, (exByClass.get(r.class_id) ?? 0) + 1);
    }
    const hwIds = live.filter((r) => r.kind === 'homework').map((r) => r.id);
    const done = new Set<string>();   // `${announcement_id}:${student_id}`
    for (let i = 0; i < hwIds.length; i += 200) {
      const { data: subsDone } = await db.from('homework_submissions').select('announcement_id, student_id').in('announcement_id', hwIds.slice(i, i + 200));
      for (const d of subsDone ?? []) done.add(`${d.announcement_id}:${d.student_id}`);
    }
    const { data: appts } = await db.from('appointments').select('class_id, student_id, at').eq('cancelled', false)
      .gte('at', from + 'T00:00:00+07:00').lte('at', to + 'T23:59:59+07:00').limit(5000);
    const apClass = new Map<string, number>(), apStu = new Map<string, number>();
    for (const a of appts ?? []) {
      if (a.student_id) apStu.set(a.student_id, (apStu.get(a.student_id) ?? 0) + 1);
      else if (a.class_id) apClass.set(a.class_id, (apClass.get(a.class_id) ?? 0) + 1);
    }
    const subs: { endpoint: string; p256dh: string; auth: string; class_id: string; student_id: string | null }[] = [];
    for (let i = 0; ; i += 1000) {
      const { data: part } = await db.from('push_subscriptions').select('endpoint, p256dh, auth, class_id, student_id').range(i, i + 999);
      subs.push(...(part ?? [])); if (!part || part.length < 1000) break;
    }
    // ข้อความเดียวกันรวมเป็นกลุ่มเดียว แล้วส่งทีละกลุ่ม
    const groups = new Map<string, { title: string; body: string; list: typeof subs }>();
    for (const s of subs) {
      const hw = (hwByClass.get(s.class_id) ?? []).filter((id) => !(s.student_id && done.has(`${id}:${s.student_id}`))).length;
      const ex = exByClass.get(s.class_id) ?? 0;
      const ap = (apClass.get(s.class_id) ?? 0) + (s.student_id ? apStu.get(s.student_id) ?? 0 : 0);
      if (!hw && !ex && !ap) continue;
      const parts = [hw ? `การบ้าน ${hw} งาน` : '', ex ? `สอบ/ทดสอบ ${ex} รายการ` : '', ap ? `ครูนัด ${ap} ครั้ง` : ''].filter(Boolean);
      const body = parts.join(' · ') + ' · กดดูรายละเอียดในแอป';
      const key = s.class_id + '|' + body;
      if (!groups.has(key)) groups.set(key, { title: `สัปดาห์หน้าของ ${s.class_id}`, body, list: [] });
      groups.get(key)!.list.push(s);
    }
    if (!dry) {   // กันส่งซ้ำทั้งรอบ (cron ซ้ำ/กดรันซ้ำวันเดียวกัน)
      const { data: claimed, error: logErr } = await db.from('notification_log')
        .upsert({ class_id: '__weekly__', day: date, period: 91 }, { onConflict: 'class_id,day,period', ignoreDuplicates: true }).select('period');
      if (logErr) return Response.json({ mode: 'weekly', skipped: logErr.message });
      if (!claimed?.length) return Response.json({ mode: 'weekly', skipped: 'already sent today' });
    }
    const out: unknown[] = []; let devices = 0;
    for (const g of groups.values()) {
      devices += g.list.length;
      const row: Record<string, unknown> = { title: g.title, body: g.body, devices: g.list.length };
      if (!dry) { try { row.result = await sendPush(db, g.list, { title: g.title, body: g.body, url: './', tag: 'weekly-' + date }); } catch (e) { row.error = String(e).slice(0, 120); } }
      out.push(row);
    }
    return Response.json({ mode: 'weekly', dry, from, to, subscriptions: subs.length, devices, groups: out.length, sample: out.slice(0, 15) });
  }

  if (url.searchParams.get('mode') === 'start') {
    const { data: due } = await db.from('announcements').select('id, class_id, kind, title, teacher_name, subject, start_at, due_at')
      .not('teacher_id', 'is', null).eq('start_pushed', false).lte('start_at', now.toISOString()).limit(100);
    const out: unknown[] = [];
    for (const a of due ?? []) {
      if (dry) { out.push({ id: a.id, class: a.class_id, note: teacherPostNote(a) }); continue; }
      // จองก่อนส่ง (อัปเดตแบบมีเงื่อนไข) กัน cron สองรอบส่งซ้ำ
      const { data: claimed } = await db.from('announcements').update({ start_pushed: true }).eq('id', a.id).eq('start_pushed', false).select('id').maybeSingle();
      if (!claimed) continue;
      out.push({ id: a.id, class: a.class_id, result: await notifyClass(db, a.class_id, teacherPostNote(a)) });
    }
    return Response.json({ mode: 'start', dry, results: out });
  }

  const { date } = bangkok(now);
  // เตือนก่อนสอบ 3 วัน รันทุกวันพร้อมงานนี้ รันคู่ขนาน (พังหรือช้าก็ไม่ขวางเตือนการบ้านพรุ่งนี้)
  const exams = remindExams(date, now, dry).catch((e) => { console.error('exam3', String(e).slice(0, 120)); return { error: 'exam3' }; });
  if (Deno.env.get('ANNOUNCE_PUSH') !== '1') return Response.json({ skipped: 'announce push off', exams: await exams });

  const tomorrow = new Date(Date.parse(date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);

  const { data: rows, error } = await db.from('announcements')
    .select('id, class_id, kind, title, teacher_name, subject, due_at, start_at').eq('due_date', tomorrow).in('kind', ['homework', 'exam']);
  if (error) { await exams; return new Response(error.message, { status: 500 }); }
  if (!rows?.length) return Response.json({ date, tomorrow, skipped: 'nothing due', exams: await exams });

  // ข้ามโพสต์ที่ถูกรายงานจนซ่อนแล้ว
  const { data: reps } = await db.from('announcement_reports').select('announcement_id').in('announcement_id', rows.map((r) => r.id));
  const n = new Map<number, number>();
  for (const r of reps ?? []) n.set(r.announcement_id, (n.get(r.announcement_id) ?? 0) + 1);

  type Row = { id: number; kind: string; title: string; teacher_name: string | null; subject: string | null; due_at: string | null; start_at: string | null };
  const byClass = new Map<string, Row[]>();
  for (const r of rows) {
    if ((n.get(r.id) ?? 0) >= REPORT_HIDE) continue;
    if (r.start_at && r.start_at > now.toISOString()) continue;   // งานครูที่ยังไม่ถึงเวลาเริ่มแจ้ง
    if (!byClass.has(r.class_id)) byClass.set(r.class_id, []);
    byClass.get(r.class_id)!.push(r);
  }

  const results: unknown[] = [];
  for (const [classId, items] of byClass) {
    if (!dry) {
      const { data: claimed, error: logErr } = await db.from('notification_log')
        .upsert({ class_id: classId, day: date, period: LOG_PERIOD }, { onConflict: 'class_id,day,period', ignoreDuplicates: true }).select('period');
      if (logErr) { console.error('log insert', logErr); continue; }
      if (!claimed?.length) continue;   // ส่งไปแล้ววันนี้
    }
    const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').eq('class_id', classId);
    const list = subs ?? [];
    const hasExam = items.some((i) => i.kind === 'exam');
    const title = `พรุ่งนี้${hasExam ? 'มีสอบ/ส่งงาน' : 'ครบกำหนดส่ง'} (${classId})`;
    // บอกเนื้อหาจริง: งานของครูใส่ชื่อครู/วิชา/เวลาส่ง เช่น "ครูสมชาย ไ31101: ใบงานบทที่ 1 (ส่ง 08:00 น.)"
    const line = (i: Row) => {
      if (!i.teacher_name) return i.title;
      const hm = i.due_at ? new Date(Date.parse(i.due_at) + 7 * 3_600_000).toISOString().slice(11, 16) : '';
      return `${i.teacher_name}${i.subject ? ' ' + i.subject.split(' ')[0] : ''}: ${i.title}${hm && hm !== '23:59' ? ` (ส่ง ${hm} น.)` : ''}`;
    };
    const shown = items.slice(0, 3).map(line).join(' · ');
    const body = shown + (items.length > 3 ? ` และอีก ${items.length - 3} รายการ` : '');
    const row: Record<string, unknown> = { class: classId, devices: list.length, title, body };
    if (!dry && list.length) {
      try { row.result = await sendPush(db, list, { title, body: body.length > 160 ? body.slice(0, 159) + '…' : body, url: items.length === 1 ? `./?hw=${items[0].id}` : './' }); }
      catch (e) { console.error('push failed', classId, e); row.error = String(e); await db.from('notification_log').delete().eq('class_id', classId).eq('day', date).eq('period', LOG_PERIOD); }
    }
    results.push(row);
  }
  return Response.json({ date, tomorrow, dry, results, exams: await exams });
});
