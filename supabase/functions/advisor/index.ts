import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyTeacherToken, verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { sendPush } from '../_shared/push.ts';
import { noRoute, ssConfigured, ssFetch, unwrapList } from '../_shared/smartschool.ts';
import { activeHomerooms, baseRoom, type DayAtt, type Homeroom, type Hw, missingWork, parseDay, parseHomerooms, roomPath, termOf } from '../_shared/advisor.ts';
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// หน้าครูที่ปรึกษา (22 ธ.ค. 2569) · ข้อความเป็นทางเดียว ครู → นักเรียน มีแค่ปุ่มรับทราบ
//  ครู {ttoken}: my-classes · overview {class_id} · student {class_id, student_id} · send {class_id, student_id?, body} · messages {class_id}
//    ทุกคำขอตรวจว่าเป็นที่ปรึกษาห้องนั้นใน homeroom_teachers · เห็นแค่ส่ง/ยังไม่ส่ง ไม่ส่งคะแนนงานออกไป
//  นักเรียน {token, sid}: inbox · ack {message_id}
//  แอดมิน {password}: admin_list · admin_set {class_id, code_id, on} · admin_hide {id, hidden} · admin_sync
// ครูที่ปรึกษาจาก Smart School: ดึงไม่เกินทุก 12 ชม. ตอนครูเปิดแอป หรือเมื่อแอดมินกดดึง · ห้องที่แอดมินตั้งเองไม่ถูกทับ
// ห้ามพิมพ์ชื่อ เลขประจำตัว หรือเนื้อความลง log
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const BODY_MAX = 500, SEND_PER_DAY = 30, INBOX_DAYS = 150;
const enc = new TextEncoder();
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const byRoom = (a: string, b: string) => a.localeCompare(b, 'th', { numeric: true });
// อ่านฐานข้อมูลไม่ได้ต้องตอบ 500 ห้ามตอบเป็นรายการว่าง (ครูจะเข้าใจว่าไม่มีงานค้าง)
// deno-lint-ignore no-explicit-any
async function rows(q: PromiseLike<{ data: any; error: any }>, what: string): Promise<any[]> {
  const { data, error } = await q;
  if (error) throw new Error(what + ' ' + (error.code ?? ''));
  return data ?? [];
}

const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
async function passwordOk(pw: unknown): Promise<boolean> {   // เหมือน admin-status
  const stored = Deno.env.get('ADMIN_HASH');
  if (!stored || typeof pw !== 'string' || pw.length > 200) return false;
  const [saltHex, hashHex] = stored.split(':');
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const got = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: 100_000 }, key, 256));
  const want = fromHex(hashHex);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0;
}

type Stu = { student_id: string; name: string; no: number | null };
const roster = (c: string): Promise<Stu[]> => rows(db.from('student_roster').select('student_id, name, no').eq('class_id', c).order('no').limit(100), 'roster');

// การบ้านที่ครูสั่งในแอปและเลยกำหนดแล้ว + คู่ 'งาน|นักเรียน' ที่ส่งแล้ว (งานที่ไม่เก็บงาน grading = none ไม่นับ)
async function homework(room: string, ids: string[]) {
  const rooms = await roomsOf(room);
  const all = await rows(db.from('announcements').select('id, class_id, title, subject, due_at').in('class_id', rooms.length ? rooms : [room])
    .eq('kind', 'homework').not('teacher_id', 'is', null).neq('grading', 'none').order('due_at', { ascending: false }).limit(300), 'homework') as Hw[];
  const past = all.filter((h) => h.due_at && Date.parse(h.due_at) < Date.now());
  const done = new Set<string>(), groupOf = new Map<string, string>();
  if (past.length && ids.length) {
    const hid = past.map((h) => h.id);
    const page = async (t: string, cols: string, marks: boolean) => {
      for (let from = 0; ; from += 1000) {
        let q = db.from(t).select(cols).in('announcement_id', hid).in('student_id', ids);
        if (marks) q = q.in('status', ['submitted', 'late']);
        const r = await rows(q.order('announcement_id').order('student_id').range(from, from + 999), t);
        for (const x of r) done.add(x.announcement_id + '|' + x.student_id);
        if (r.length < 1000) return;
      }
    };
    const [st] = await Promise.all([
      rows(db.from('students').select('student_id, class_id').in('student_id', ids), 'students'),
      page('homework_submissions', 'announcement_id, student_id', false), page('homework_marks', 'announcement_id, student_id', true),
    ]);
    for (const s of st) groupOf.set(s.student_id, s.class_id);
  }
  return { assigned: all.length, miss: missingWork(past, ids, groupOf, done) };
}
const requests = async (ids: string[]) => ids.length ? await Promise.all([
  rows(db.from('transcript_requests').select('student_id, status, status_label, queue_no, created_at').in('student_id', ids).not('status', 'in', '(ready,cancelled)').limit(500), 'transcripts'),
  rows(db.from('grade_fix_petitions').select('student_id, status, status_label, subject_code, subject_name, grade, created_at').in('student_id', ids).in('status', ['pending', 'sending']).limit(500), 'petitions'),
]) : [[], []];

const roomsOf = async (room: string) => (await rows(db.from('classes').select('id').like('id', room + '%').limit(50), 'classes')).map((x) => x.id as string).filter((c) => baseRoom(c) === room);

// ครูที่ปรึกษาจาก Smart School (GET /classes/homerooms)
async function syncHomerooms() {
  if (!ssConfigured()) return { status: 'off' };
  const r = await ssFetch('/classes/homerooms', { timeoutMs: 8000 });
  if (r.status !== 200) return { status: noRoute(r) ? 'not_live' : r.status === 403 ? 'no_permission' : 'error' };
  const [ts, hs, adm] = await Promise.all([
    rows(db.from('teachers').select('code_id').limit(1000), 'teachers'),
    rows(db.from('teacher_emails').select('email_hash, code_id').not('code_id', 'is', null).limit(1000), 'teacher_emails'),
    rows(db.from('homeroom_teachers').select('class_id, term').eq('source', 'admin').limit(1000), 'homerooms'),
  ]);
  const codes = new Set(ts.map((t) => t.code_id as string));
  const p = parseHomerooms(r.body, codes, new Map(hs.filter((h) => codes.has(h.code_id)).map((h) => [h.email_hash, h.code_id])), (term) => new Set(adm.filter((a) => a.term === term).map((a) => a.class_id)));
  if (!p) { console.error('advisor homerooms: รูปแบบไม่ตรงเอกสาร'); return { status: 'bad_format' }; }
  if (p.rows.length) {
    const at = new Date().toISOString();
    const { error } = await db.from('homeroom_teachers').upsert(p.rows.map((x) => ({ ...x, updated_at: at })), { onConflict: 'class_id,code_id,term' });
    if (error) throw new Error('sync ' + error.code);
    // ครูที่ไม่ได้อยู่ในผลรอบนี้แล้ว (เฉพาะห้องที่ได้ข้อมูลมา และเฉพาะแถวที่มาจากการซิงก์)
    const { error: e } = await db.from('homeroom_teachers').delete().eq('source', 'ss').eq('term', p.term).in('class_id', p.rooms).lt('updated_at', at);
    if (e) throw new Error('sync del ' + e.code);
  }
  return { status: 'ok', term: p.term, rooms: p.rooms.length, unmatched: p.unmatched, kept: p.kept };
}

// การมาเรียนวันนี้ทั้งห้อง: เก็บในหน่วยความจำ 5 นาที ไม่เขียนลงฐานข้อมูล · ห้องที่แยกกลุ่มภาษาถามทุกกลุ่มแล้วรวมกัน
const dayCache = new Map<string, { at: number; v: Map<string, DayAtt> }>();
async function roomDay(room: string): Promise<{ status: string; by?: Map<string, DayAtt> }> {
  if (!ssConfigured()) return { status: 'off' };
  const date = today(), key = room + '|' + date, hit = dayCache.get(key);
  if (hit && Date.now() - hit.at < 300_000) return { status: 'ok', by: hit.v };
  const list = [...new Set([room, ...await roomsOf(room)])];
  const res = await Promise.all(list.map((c) => ssFetch(`/classes/${roomPath(c)}/attendance?date=${date}`, { timeoutMs: 8000 })));
  const got = res.filter((r) => r.status === 200).map((r) => parseDay(r.body, date));
  // กลุ่มใดกลุ่มหนึ่งล่ม = ไม่แสดงเลย ดีกว่าแสดงครึ่งห้อง · 404 บางกลุ่มได้ (Smart School อาจไม่มีห้องกลุ่มนั้น)
  if (!got.length || got.includes(null) || res.some((r) => r.status !== 200 && r.status !== 404)) {
    if (got.includes(null)) console.error('advisor day: รูปแบบไม่ตรงเอกสาร');
    return { status: res.every((r) => r.status === 404) && res.some((r) => r.body?.error === 'class_not_found') ? 'no_class' : res.every((r) => noRoute(r)) ? 'not_live' : res.some((r) => r.status === 403) ? 'no_permission' : 'error' };
  }
  const by = new Map<string, DayAtt>();
  for (const m of got) for (const [k, v] of m!) if (!by.has(k) || by.get(k)!.status === 'NO_DATA') by.set(k, v);
  for (const [k, v] of dayCache) if (Date.now() - v.at >= 300_000) dayCache.delete(k);
  dayCache.set(key, { at: Date.now(), v: by });
  return { status: 'ok', by };
}

// การมาเรียนรายคน 30 วัน (เส้นเดิมที่ smartschool-student ใช้อยู่) ดึงสด ไม่เก็บ
async function attendance(sid: string) {
  if (!ssConfigured()) return { status: 'off' };
  const base = `/students/${encodeURIComponent(sid)}`;
  const [a, l] = await Promise.all([ssFetch(`${base}/attendance?from=${daysAgo(30).slice(0, 10)}`, { timeoutMs: 8000 }), ssFetch(`${base}/leave-requests`, { timeoutMs: 8000 })]);
  if (a.status !== 200) return { status: noRoute(a) ? 'not_live' : a.status === 404 ? 'not_found' : 'error' };
  // deno-lint-ignore no-explicit-any
  const daily = (Array.isArray(a.body?.daily) ? a.body.daily : []).map((x: any) => ({ date: clean(x?.date, 10), status: clean(x?.status, 20), status_label: clean(x?.status_label, 40), is_late: !!x?.is_late }));
  const n = (k: string[]) => daily.filter((x: { status: string }) => k.includes(x.status)).length;
  return {
    status: 'ok',
    summary: { present: Number(a.body?.summary?.days_present) || 0, late: Number(a.body?.summary?.days_late) || 0, absent: n(['ABSENT']), leave: n(['SICK_LEAVE', 'PERSONAL_LEAVE']) },
    days: daily.filter((x: { status: string; is_late: boolean }) => x.is_late || ['ABSENT', 'SICK_LEAVE', 'PERSONAL_LEAVE'].includes(x.status)).slice(0, 30),
    // deno-lint-ignore no-explicit-any
    leaves_pending: l.status === 200 ? unwrapList(l.body?.items ?? l.body).filter((x: any) => x?.status === 'pending').length : null,
  };
}

// แจ้งเตือน: หน้าจอล็อกไม่มีเนื้อความหรือชื่อ · หนึ่งข้อความแจ้งครั้งเดียว
async function notify(id: number, ids: string[]) {
  const { data: ok } = await db.rpc('push_allow', { p_key: 'adv:' + id, p_secs: 86400 });
  if (!ok || !ids.length) return;
  const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').in('student_id', ids).limit(300);
  if (subs?.length) await sendPush(db, subs, { title: 'ClassKhab', body: 'ครูที่ปรึกษาส่งข้อความถึงคุณ', url: './?adv=1', tag: 'advisor' });
}

// deno-lint-ignore no-explicit-any
async function teacher(b: any, tid: string) {
  const { data: t, error } = await db.from('teachers').select('code_id').eq('code_id', tid).maybeSingle();
  if (error) throw new Error('teacher ' + error.code);
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  const load = async () => [...new Set((await rows(db.from('homeroom_teachers').select('class_id').eq('code_id', tid).limit(50), 'homerooms')).map((x) => x.class_id as string))];
  let mineRooms = await load();
  if (b.action === 'my-classes' && ssConfigured() && (await db.rpc('push_allow', { p_key: 'hr-sync', p_secs: 43200 })).data) {
    const job = syncHomerooms().catch((e) => console.error('advisor sync', String(e).slice(0, 120)));
    if (mineRooms.length) EdgeRuntime.waitUntil(job); else { await job; mineRooms = await load(); }   // ยังไม่มีห้อง: รอผลเพื่อให้เมนูขึ้นรอบนี้เลย
  }
  const all = mineRooms.length ? await rows(db.from('homeroom_teachers').select('class_id, code_id, term, source').in('class_id', mineRooms).limit(500), 'homerooms') as Homeroom[] : [];
  const mine = activeHomerooms(all, termOf(new Date())).filter((r) => r.code_id === tid).map((r) => r.class_id).sort(byRoom);
  if (b.action === 'my-classes') return json({ ok: true, classes: mine });

  const room = typeof b.class_id === 'string' ? b.class_id : '';
  if (!mine.includes(room)) return json({ ok: false, error: 'not_advisor' }, 403);

  if (b.action === 'overview') {
    const list = await roster(room), ids = list.map((s) => s.student_id);
    const [hw, [tr, pe], day] = await Promise.all([homework(room, ids), requests(ids), roomDay(room)]);
    const at = (s: string) => day.by?.get(s) ?? { status: 'NO_DATA', late: 0, absent30: 0, pending: false };
    // deno-lint-ignore no-explicit-any
    const cnt = (r: any[], s: string) => r.filter((x) => x.student_id === s).length;
    return json({
      ok: true, class_id: room, hw_assigned: hw.assigned, attendance: day.status,
      items: list.map((s) => ({ id: s.student_id, no: s.no, name: s.name, hw: hw.miss.get(s.student_id)?.length ?? 0, tr: cnt(tr, s.student_id), pe: cnt(pe, s.student_id), ...(day.by ? { att: at(s.student_id) } : {}) })),
    });
  }

  const target = typeof b.student_id === 'string' && /^\d{4,8}$/.test(b.student_id) ? b.student_id : null;
  if (b.student_id != null && !target) return json({ ok: false }, 400);
  let stu: Stu | null = null;
  if (target) {   // นักเรียนต้องอยู่ในทะเบียนของห้องที่ตัวเองเป็นที่ปรึกษา
    const { data, error: e } = await db.from('student_roster').select('student_id, name, no').eq('student_id', target).eq('class_id', room).maybeSingle();
    if (e) throw new Error('roster ' + e.code);
    if (!data) return json({ ok: false, error: 'not_in_class' }, 404);
    stu = data as Stu;
  }

  if (b.action === 'student') {
    if (!stu) return json({ ok: false }, 400);
    const id = stu.student_id;
    const [hw, [tr, pe], att, msgs] = await Promise.all([
      homework(room, [id]), requests([id]), attendance(id),
      rows(db.from('advisor_messages').select('id, body, created_at').eq('class_id', room).eq('student_id', id).eq('hidden', false).order('id', { ascending: false }).limit(20), 'messages'),
    ]);
    const acks = msgs.length ? await rows(db.from('advisor_message_acks').select('message_id, acked_at').eq('student_id', id).in('message_id', msgs.map((m) => m.id)), 'acks') : [];
    return json({
      ok: true, student: { id, no: stu.no, name: stu.name }, hw_assigned: hw.assigned,
      hw: (hw.miss.get(id) ?? []).slice(0, 50).map((h) => ({ title: h.title, subject: h.subject, due_at: h.due_at })),
      transcripts: tr.map(({ student_id: _s, ...x }) => x), petitions: pe.map(({ student_id: _s, ...x }) => x), attendance: att,
      messages: msgs.map((m) => ({ ...m, acked_at: acks.find((a) => a.message_id === m.id)?.acked_at ?? null })),
    });
  }

  if (b.action === 'messages') {
    const [msgs, list] = await Promise.all([
      rows(db.from('advisor_messages').select('id, student_id, body, created_at').eq('class_id', room).eq('hidden', false).order('id', { ascending: false }).limit(30), 'messages'), roster(room),
    ]);
    const ids = new Set(list.map((s) => s.student_id));
    const acks = new Map<number, number>();
    for (let from = 0; msgs.length; from += 1000) {
      const r = await rows(db.from('advisor_message_acks').select('message_id, student_id').in('message_id', msgs.map((m) => m.id)).order('message_id').order('student_id').range(from, from + 999), 'acks');
      for (const a of r) if (ids.has(a.student_id)) acks.set(a.message_id, (acks.get(a.message_id) ?? 0) + 1);
      if (r.length < 1000) break;
    }
    return json({ ok: true, items: msgs.map((m) => ({ id: m.id, body: m.body, created_at: m.created_at, to: m.student_id ? list.find((s) => s.student_id === m.student_id)?.name ?? 'นักเรียนที่ย้ายห้องแล้ว' : null, acked: acks.get(m.id) ?? 0, total: m.student_id ? 1 : list.length })) });
  }

  if (b.action === 'send') {
    const body = typeof b.body === 'string' ? b.body.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : '';
    if (!body || [...body].length > BODY_MAX) return json({ ok: false, error: 'length' }, 400);
    const bad = checkText(body);
    if (bad) return json({ ok: false, error: 'words', why: bad }, 422);
    // กดซ้ำ/เน็ตหลุดแล้วส่งใหม่ภายใน 2 นาที: ข้อความเดิมถึงคนเดิม = ถือว่าส่งแล้ว
    const recent = await rows(db.from('advisor_messages').select('id, class_id, student_id, body, created_at').eq('code_id', tid).gte('created_at', new Date(today() + 'T00:00:00+07:00').toISOString()).order('id', { ascending: false }).limit(SEND_PER_DAY), 'recent');
    const same = recent.find((m) => m.body === body && m.class_id === room && (m.student_id ?? null) === target && Date.now() - Date.parse(m.created_at) < 120_000);
    if (same) return json({ ok: true, id: same.id, dup: true });
    if (recent.length >= SEND_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
    const ids = target ? [target] : (await roster(room)).map((s) => s.student_id);
    const { data: m, error: e } = await db.from('advisor_messages').insert({ class_id: room, code_id: tid, student_id: target, body }).select('id').single();
    if (e) throw new Error('send ' + e.code);
    EdgeRuntime.waitUntil(notify(m.id, ids).catch((x) => console.error('advisor push', String(x).slice(0, 120))));
    return json({ ok: true, id: m.id });
  }
  return json({ ok: false }, 400);
}

// deno-lint-ignore no-explicit-any
async function student(b: any, sid: string, classId: string) {
  const room = baseRoom(classId);
  if (b.action === 'inbox') {
    // แยกสองคำขอแทน .or() ไม่ต้องต่อสตริงชื่อห้องลงในตัวกรอง
    const q = () => db.from('advisor_messages').select('id, code_id, student_id, body, created_at').eq('hidden', false).gte('created_at', daysAgo(INBOX_DAYS)).order('id', { ascending: false }).limit(30);
    const [cls, own] = await Promise.all([rows(q().eq('class_id', room).is('student_id', null), 'inbox'), rows(q().eq('student_id', sid), 'inbox')]);
    const items = [...cls, ...own].sort((x, y) => y.id - x.id).slice(0, 30);
    if (!items.length) return json({ ok: true, items: [], unread: 0 });
    const [acks, ts] = await Promise.all([
      rows(db.from('advisor_message_acks').select('message_id').eq('student_id', sid).in('message_id', items.map((m) => m.id)), 'acks'),
      rows(db.from('teachers').select('code_id, name').in('code_id', [...new Set(items.map((m) => m.code_id))]), 'teachers'),
    ]);
    const done = new Set(acks.map((a) => a.message_id)), name = new Map(ts.map((t) => [t.code_id, clean(t.name, 80)]));
    const out = items.map((m) => ({ id: m.id, from: name.get(m.code_id) ?? 'ครูที่ปรึกษา', personal: !!m.student_id, body: m.body, created_at: m.created_at, acked: done.has(m.id) }));
    return json({ ok: true, items: out, unread: out.filter((m) => !m.acked).length });
  }
  if (b.action === 'ack') {
    const id = Number(b.message_id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false }, 400);
    const { data: m, error } = await db.from('advisor_messages').select('id, class_id, student_id').eq('id', id).eq('hidden', false).maybeSingle();
    if (error) throw new Error('ack ' + error.code);
    if (!m || (m.student_id ? m.student_id !== sid : m.class_id !== room)) return json({ ok: false, error: 'gone' }, 404);
    const { error: e } = await db.from('advisor_message_acks').upsert({ message_id: id, student_id: sid }, { onConflict: 'message_id,student_id', ignoreDuplicates: true });
    if (e) throw new Error('ack ' + e.code);
    return json({ ok: true });
  }
  return json({ ok: false }, 400);
}

// deno-lint-ignore no-explicit-any
async function admin(b: any, ip: string) {
  const ak = 'adv:' + ip;
  const { data: blocked, error } = await db.rpc('auth_blocked', { p_key: ak, p_max: 10, p_window_secs: 600 });
  if (error) throw new Error('auth_blocked ' + error.code);
  if (blocked) return json({ ok: false, error: 'rate' }, 429);
  if (!(await passwordOk(b.password))) {
    await db.rpc('auth_fail', { p_key: ak, p_window_secs: 600 });
    await new Promise((r) => setTimeout(r, 800));
    return json({ ok: false, error: 'admin' }, 401);
  }
  const term = termOf(new Date());
  if (b.action === 'admin_list') {
    const [cls, ts, hr, msgs] = await Promise.all([
      rows(db.from('classes').select('id').limit(500), 'classes'), rows(db.from('teachers').select('code_id, name').order('name').limit(1000), 'teachers'),
      rows(db.from('homeroom_teachers').select('class_id, code_id, term, source').gte('term', term.slice(0, 4)).limit(1000), 'homerooms'),
      rows(db.from('advisor_messages').select('id, class_id, code_id, student_id, body, hidden, created_at').order('id', { ascending: false }).limit(30), 'messages'),
    ]);
    const classes = [...new Set(cls.map((c) => baseRoom(c.id)))].filter((c) => /^ม\.[1-6]\/\d{1,2}$/.test(c)).sort(byRoom);
    return json({ ok: true, term, classes, teachers: ts, homerooms: activeHomerooms(hr as Homeroom[], term), messages: msgs.map(({ student_id, ...m }) => ({ ...m, personal: !!student_id })) });
  }
  if (b.action === 'admin_set') {
    const c = typeof b.class_id === 'string' ? b.class_id : '', code = typeof b.code_id === 'string' ? b.code_id : '';
    if (!/^ม\.[1-6]\/\d{1,2}$/.test(c) || !/^[A-Z0-9]{4}$/.test(code)) return json({ ok: false }, 400);
    // แก้ห้องไหน = ห้องนั้นใช้รายชื่อที่แอดมินตั้งของภาคนี้ทั้งชุด (คนเดิมที่เหลือถูกยกมาด้วย)
    const cur = activeHomerooms(await rows(db.from('homeroom_teachers').select('class_id, code_id, term, source').eq('class_id', c), 'homerooms') as Homeroom[], term).map((r) => r.code_id);
    const next = b.on === true ? [...new Set([...cur, code])] : cur.filter((x) => x !== code);
    if (next.length > 4) return json({ ok: false, error: 'max' }, 400);
    const at = new Date().toISOString();
    if (next.length) {
      const { error: e } = await db.from('homeroom_teachers').upsert(next.map((code_id) => ({ class_id: c, code_id, term, source: 'admin', updated_at: at })), { onConflict: 'class_id,code_id,term' });
      if (e) throw new Error('set ' + e.code);
    }
    if (b.on !== true) {   // เอาออก: ลบทั้งปีการศึกษา ไม่งั้นแถวของภาคก่อนจะกลับมามีผล
      const { error: e } = await db.from('homeroom_teachers').delete().eq('class_id', c).eq('code_id', code).gte('term', term.slice(0, 4));
      if (e) throw new Error('unset ' + e.code);
    }
    return json({ ok: true });
  }
  if (b.action === 'admin_sync') { const r = await syncHomerooms(); return json({ ok: true, sync: r }); }
  if (b.action === 'admin_hide') {
    const id = Number(b.id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false }, 400);
    const { error: e } = await db.from('advisor_messages').update({ hidden: b.hidden === true }).eq('id', id);
    if (e) throw new Error('hide ' + e.code);
    return json({ ok: true });
  }
  return json({ ok: false }, 400);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  try {
    if (typeof b?.action !== 'string') return json({ ok: false }, 400);
    if (b.action.startsWith('admin_')) return await admin(b, (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim());
    if (b.ttoken) {
      const tid = await verifyTeacherToken(b.ttoken);
      return tid ? await teacher(b, tid) : json({ ok: false, error: 'auth' }, 401);
    }
    const classId = await verifyToken(b.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    const sid = await studentOf(db, b.sid, classId);
    if (!sid) return json({ ok: false, error: 'email' }, 403);
    return await student(b, sid, classId);
  } catch (e) {
    console.error('advisor', b?.action, String((e as Error)?.message ?? e).slice(0, 160));
    return json({ ok: false, error: 'server' }, 500);
  }
});
