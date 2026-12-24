import { safe } from '../_shared/limit.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyTeacherToken } from '../_shared/token.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { bangkok, holidayNote, isReal, periodTimes } from '../_shared/schedule.ts';
import { knownRooms, roomsOfLabel } from '../_shared/teacher.ts';
import { noRoute, ssConfigured, ssFetch } from '../_shared/smartschool.ts';
import { roomsDay } from '../_shared/ssday.ts';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { attSecret, attTicket } from '../_shared/atticket.ts';

// เช็กชื่อรายคาบ (22 ธ.ค. 2569) · Smart School เป็นที่เก็บผล ที่นี่เก็บแค่จำนวนใน smartschool_sync_log (kind 'att') ไม่มีเลขประจำตัวหรือชื่อ
//  ครู {ttoken}: my-period → คาบของวันนี้ · roster {class_id, period} → รายชื่อ + ใบลาอนุมัติ · submit {class_id, period, items:[{id,status}]}
//  แอดมิน {password}: admin_get · admin_set {rooms, all} เลือกห้องทดลอง (smartschool_state 'att_rooms' · ค่าเริ่มต้น = ปิดทุกห้อง)
// เช็กได้เฉพาะคาบของวันนี้ที่ครูสอนเองหรือรับสอนแทน และเริ่มแล้ว (ก่อนเวลาได้ 5 นาที)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const ROOM = /^ม\.[1-6]\/\d{1,2}$/, STATUS = ['PRESENT', 'LATE', 'ABSENT', 'LEAVE'], EARLY_MIN = 5;
// ตั๋วเช็กชื่อ QR ให้เครื่อง play.classkhab.com · ไม่มี GAME_SECRET = ปิด QR (กดเช็กเองได้ตามเดิม)
async function qrTicket(payload: Record<string, unknown>, secs: number): Promise<string | null> {
  const gs = Deno.env.get('GAME_SECRET');
  return gs ? attTicket(await attSecret(gs), { ...payload, e: Math.floor(Date.now() / 1000) + secs }) : null;
}
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const refOf = (date: string, room: string, period: number) => `ck-att-${date}-${room}-${period}`;
// deno-lint-ignore no-explicit-any
async function rows(q: PromiseLike<{ data: any; error: any }>, what: string): Promise<any[]> {
  const { data, error } = await q;
  if (error) throw new Error(what + ' ' + (error.code ?? ''));
  return data ?? [];
}

async function pilot(): Promise<{ all: boolean; rooms: string[] }> {
  const [r] = await rows(db.from('smartschool_state').select('value').eq('key', 'att_rooms').limit(1), 'pilot');
  return { all: r?.value?.all === true, rooms: Array.isArray(r?.value?.rooms) ? r.value.rooms.filter((x: unknown) => typeof x === 'string') : [] };
}
// ห้องที่แยกกลุ่มภาษา (ม.4/9 ม.5/9 ม.6/9) ยังใช้ไม่ได้: Smart School มีคาบอยู่ที่ห้องกลุ่ม แต่นักเรียนอยู่ห้องรวม ผลจะจับคู่ไม่ได้
const plain = (c: string, known: Set<string>) => ROOM.test(c) && ![...known].some((k) => k.startsWith(c + '('));

type Slot = { class_id: string; period: number; subject: string; room: string; start: string; end: string; open: boolean; now: boolean; sub: boolean };
async function slots(tid: string, schedule: unknown) {
  const { date, dow, minutes } = bangkok(new Date());
  const [known, p, note, times, subs] = await Promise.all([knownRooms(db), pilot(), holidayNote(db, date), periodTimes(db, date),
    rows(db.from('substitutes').select('class_id, period, subject, requester_id, taker_id').eq('day', date).eq('cancelled', false).not('taker_id', 'is', null).limit(500), 'substitutes')]);
  const ok = (c: string) => plain(c, known) && (p.all || p.rooms.includes(c));
  const all = (Array.isArray(schedule) ? schedule : []) as { class?: string; day?: number; period?: number; subject?: string; room?: string }[];
  const open = all.some((s) => roomsOfLabel(s?.class, known).some(ok)) || subs.some((s) => s.taker_id === tid && ok(s.class_id));
  if (!open || note !== null) return { date, open, holiday: note, items: [] as Slot[] };
  const mine = new Map<string, { class_id: string; period: number; subject: string; room: string; sub: boolean }>();
  for (const s of all) if (Number(s?.day) === dow) for (const c of roomsOfLabel(s.class, known)) {
    const gone = subs.some((x) => x.requester_id === tid && x.class_id === c && x.period === Number(s.period));
    if (ok(c) && !gone) mine.set(c + '|' + s.period, { class_id: c, period: Number(s.period), subject: String(s.subject ?? '').trim(), room: String(s.room ?? ''), sub: false });
  }
  for (const s of subs) if (s.taker_id === tid && ok(s.class_id)) mine.set(s.class_id + '|' + s.period, { class_id: s.class_id, period: s.period, subject: String(s.subject ?? '').trim(), room: '', sub: true });
  // วิชาใช้ตามตารางเรียนของห้อง เพราะเป็นชุดเดียวกับที่ส่งให้ Smart School (ไม่ตรง = subject_mismatch)
  const list = [...mine.values()];
  const si = list.length ? await rows(db.from('schedule_items').select('class_id, period, subject, room').eq('day', dow).in('class_id', [...new Set(list.map((x) => x.class_id))]).limit(1000), 'schedule_items') : [];
  const items = list.flatMap((x): Slot[] => {
    const it = si.find((s) => s.class_id === x.class_id && s.period === x.period), a = times.start[x.period], z = times.end[x.period];
    if (!it || !isReal(it) || a == null || z == null) return [];
    return [{ ...x, subject: String(it.subject).trim().slice(0, 20), room: it.room && it.room !== '-' ? it.room : x.room, start: hhmm(a), end: hhmm(z), open: minutes >= a - EARLY_MIN, now: minutes >= a - EARLY_MIN && minutes < z }];
  }).sort((a, b) => a.period - b.period || a.class_id.localeCompare(b.class_id, 'th', { numeric: true }));
  return { date, open, holiday: null, items };
}

// ข้อความจากรหัสผิดพลาดของ Smart School (API.md 7.3)
const SS_ERR = ['class_not_found', 'teacher_not_found', 'session_not_found', 'subject_mismatch', 'session_cancelled', 'external_id_conflict', 'busy', 'missing_permission'];

// deno-lint-ignore no-explicit-any
async function teacher(b: any, tid: string) {
  const [t] = await rows(db.from('teachers').select('code_id, schedule').eq('code_id', tid).limit(1), 'teacher');
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  const s = await slots(tid, t.schedule);
  if (b.action === 'my-period') {
    const refs = s.items.map((x) => refOf(s.date, x.class_id, x.period));
    const sent = refs.length ? await rows(db.from('smartschool_sync_log').select('summary, created_at').eq('kind', 'att').eq('ok', true).in('summary->>ref', refs).order('id', { ascending: false }).limit(100), 'sent') : [];
    return json({ ok: true, date: s.date, enabled: s.open, holiday: s.holiday, items: s.items.map((x, i) => ({ ...x, sent_at: sent.find((l) => l.summary?.ref === refs[i])?.created_at ?? null })) });
  }
  const slot = s.items.find((x) => x.class_id === b.class_id && x.period === b.period);
  if (!slot) return json({ ok: false, error: 'not_yours' }, 403);
  if (!slot.open) return json({ ok: false, error: 'early' }, 409);
  const list = await rows(db.from('student_roster').select('student_id, name, no').eq('class_id', slot.class_id).order('no').limit(100), 'roster');

  if (b.action === 'roster') {
    const day = await roomsDay([slot.class_id], s.date);
    return json({
      ok: true, slot, leave: day.status,
      items: list.map((x) => {
        const d = day.by?.get(x.student_id);
        const lock = !!d && (d.leave !== null || (d.early !== null && d.early <= slot.start));
        return { id: x.student_id, no: x.no, name: x.name, lock, day: d?.status ?? null, pending: d?.pending ?? false };
      }),
    });
  }

  if (b.action === 'qr_ticket') {   // ครูเปิด QR ของคาบตัวเอง · เวลาเริ่มคาบใช้แยก มา/สาย ฝั่งหน้าเว็บ
    const ticket = await qrTicket({ k: 't', tid, c: slot.class_id, p: slot.period, d: s.date }, 5400);
    return ticket ? json({ ok: true, ticket, start: Date.parse(`${s.date}T${slot.start}:00+07:00`) }) : json({ ok: false, error: 'off' }, 503);
  }

  if (b.action === 'submit') {
    if (!ssConfigured()) return json({ ok: false, error: 'off' }, 503);
    const ids = new Set(list.map((x) => x.student_id)), got = new Map<string, string>();
    for (const x of Array.isArray(b.items) ? b.items.slice(0, 200) : []) {
      if (!ids.has(x?.id) || !STATUS.includes(x?.status)) return json({ ok: false, error: 'items' }, 400);
      got.set(x.id, x.status);
    }
    if (!got.size) return json({ ok: false, error: 'items' }, 400);
    const ref = refOf(s.date, slot.class_id, slot.period);
    const r = await ssFetch('/attendance/period-checks', {   // PUT อย่างเดียว: โฮสต์บล็อก POST
      method: 'PUT', timeoutMs: 25000,
      body: { external_id: ref, date: s.date, class: slot.class_id, period: slot.period, subject: slot.subject, teacher_code: tid, source: b.qr === true ? 'classkhab-qr' : 'classkhab-manual', items: [...got].map(([student_code, status]) => ({ student_code, status })), dry_run: false },
    });
    const ok = r.status === 200, n = (k: string) => [...got.values()].filter((v) => v === k).length, num = (v: unknown) => Number(v) || 0;
    // deno-lint-ignore no-explicit-any
    const codes = (v: any): string[] => (Array.isArray(v) ? v : []).map((x) => String(x?.student_code ?? x));
    const error = ok ? undefined : SS_ERR.includes(r.body?.error) ? r.body.error : noRoute(r) ? 'not_live' : r.status === 403 ? 'missing_permission' : r.status === 422 ? 'invalid' : 'ss';
    const { error: le } = await db.from('smartschool_sync_log').insert({ kind: 'att', dry_run: false, ok, http: r.status, summary: { ref, by: tid, present: n('PRESENT'), late: n('LATE'), absent: n('ABSENT'), leave: n('LEAVE'), saved: num(r.body?.saved), skipped_leave: codes(r.body?.skipped_leave).length, unmatched: codes(r.body?.unmatched).length, pending_approval: num(r.body?.pending_approval), error } });
    if (le) console.error('attend log', le.code);
    if (!ok) return json({ ok: false, error }, 502);
    const name = new Map(list.map((x) => [x.student_id, x.name])), names = (v: unknown) => codes(v).map((c) => name.get(c) ?? c).slice(0, 100);
    return json({ ok: true, saved: num(r.body?.saved), unchanged: num(r.body?.unchanged), pending_approval: num(r.body?.pending_approval), skipped_leave: names(r.body?.skipped_leave), unmatched: names(r.body?.unmatched), leave_unapproved: names(r.body?.leave_unapproved) });
  }
  return json({ ok: false }, 400);
}

// นักเรียน: scan_peek = ห้องนี้เปิดเช็กชื่อไหม · scan_ticket = ตั๋วส่งให้เครื่องเช็กชื่อพร้อมรหัสจาก QR
// deno-lint-ignore no-explicit-any
async function student(b: any) {
  const classId = await verifyToken(b.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const [known, p] = await Promise.all([knownRooms(db), pilot()]);
  const enabled = !!Deno.env.get('GAME_SECRET') && plain(classId, known) && (p.all || p.rooms.includes(classId));
  if (b.action === 'scan_peek') return json({ ok: true, enabled });
  if (!enabled) return json({ ok: false, error: 'off' }, 403);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'auth' }, 401);
  return json({ ok: true, ticket: await qrTicket({ k: 's', sid, c: classId }, 300) });
}

// deno-lint-ignore no-explicit-any
async function admin(b: any, ip: string) {
  const g = await adminGate(db, ip, b.password);
  if (g !== 'ok') return json({ ok: false, error: g }, g === 'rate' ? 429 : 401);
  const known = await knownRooms(db), can = [...known].filter((c) => plain(c, known)).sort((x, y) => x.localeCompare(y, 'th', { numeric: true }));
  if (b.action === 'admin_set') {
    const rooms = Array.isArray(b.rooms) ? [...new Set(b.rooms)] : null;
    if (!rooms || rooms.some((c) => !can.includes(c as string))) return json({ ok: false, error: 'rooms' }, 400);
    const { error } = await db.from('smartschool_state').upsert({ key: 'att_rooms', value: { all: b.all === true, rooms }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw new Error('set ' + error.code);
    return json({ ok: true });
  }
  if (b.action !== 'admin_get') return json({ ok: false }, 400);
  const log = await rows(db.from('smartschool_sync_log').select('ok, summary, created_at').eq('kind', 'att').order('id', { ascending: false }).limit(20), 'log');
  return json({ ok: true, ...await pilot(), classes: can, log });
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  try {
    if (typeof b?.action !== 'string') return json({ ok: false }, 400);
    if (b.action.startsWith('admin_')) return await admin(b, ipOf(req));
    if (b.action.startsWith('scan_')) return await student(b);
    const tid = await verifyTeacherToken(b.ttoken);
    return tid ? await teacher(b, tid) : json({ ok: false, error: 'auth' }, 401);
  } catch (e) {
    console.error('attend', b?.action, String((e as Error)?.message ?? e).slice(0, 160));
    return json({ ok: false, error: 'server' }, 500);
  }
}));
