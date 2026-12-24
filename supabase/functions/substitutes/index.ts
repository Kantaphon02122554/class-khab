import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { pushToPerson } from '../_shared/push.ts';
import { notifyClass } from '../_shared/notify.ts';
import { syncSub } from '../_shared/smartschool.ts';
import { assign, candidates, periodsOf } from '../_shared/subpick.ts';
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// กระดานสอนแทน: ครูที่ไม่อยู่ประกาศ "ต้องการคนสอนแทน" (ห้อง/วัน/คาบ) ครูท่านอื่นกดรับ นักเรียนห้องนั้นเห็นและได้แจ้งเตือน
// ครู: {action:'create'|'board'|'take'|'release'|'cancel', ttoken, tname?, ...}   นักเรียน: {action:'list', token}
// ป้องกัน: วันจันทร์–ศุกร์ ตั้งแต่วันนี้ถึง 14 วันข้างหน้า · คาบ 1–10 และคาบที่จบแล้วขอไม่ได้ · ห้อง+วัน+คาบ ขอซ้ำไม่ได้ (unique index)
// ขอได้ไม่เกิน 12 รายการ/24 ชม. · รับสอนแทนได้ไม่เกิน 6 คาบ/วัน · รับคาบที่ชนกับตารางสอนตัวเองหรือคาบที่รับไว้แล้วไม่ได้ · รับของตัวเองไม่ได้
// ไม่เก็บเหตุผลการลา · หมายเหตุ/วิชาผ่านตัวกรองลิงก์/เบอร์/คำหยาบ · เก็บรหัสครูให้แอดมินดูย้อนหลัง · การรับใช้ UPDATE ... WHERE taker_id IS NULL (กันรับพร้อมกัน)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PERIOD_END = ['09:10', '10:05', '11:10', '12:05', '13:00', '13:55', '14:50', '15:45', '16:40', '17:35'];   // ต้องตรงกับตารางคาบในหน้าเว็บ
const MAX_AHEAD_DAYS = 14, MAX_CREATE_PER_DAY = 12, MAX_TAKE_PER_DAY = 6;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const bkkNow = () => new Date(Date.now() + 7 * 3600_000);
const bkkToday = () => bkkNow().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const dowOf = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const thaiDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('th-TH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
function periodOver(day: string, period: number): boolean {   // วันนี้และคาบนั้นจบแล้ว
  if (day !== bkkToday()) return day < bkkToday();
  const [h, m] = PERIOD_END[period - 1].split(':').map(Number), n = bkkNow();
  return n.getUTCHours() * 60 + n.getUTCMinutes() >= h * 60 + m;
}

// คาบที่มีคนรับ/ยกเลิก/คืน → ส่ง Smart School เป็นตารางเปลี่ยนเฉพาะวัน (ทีหลัง ไม่ให้ครูรอ) ผลอยู่ที่ ss_status · ส่งซ้ำทุกคืนใน smartschool-push
function ssSub(id: number) {
  const job = syncSub(db, id).catch((e) => console.error('ss sub', String(e).slice(0, 120)));
  try { EdgeRuntime.waitUntil(job); } catch { /* รันนอก Supabase */ }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // ---------- นักเรียน: ดูคาบสอนแทนของห้องตัวเอง (วันนี้–7 วันข้างหน้า) ----------
  if (b.action === 'list') {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    const today = bkkToday();
    const { data, error } = await db.from('substitutes').select('id, day, period, subject, taker_name')
      .eq('class_id', classId).eq('cancelled', false).gte('day', today).lte('day', addDays(today, 7)).order('day').order('period').limit(30);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const items = (data ?? []).filter((r) => !periodOver(r.day, r.period)).map((r) => ({ id: r.id, day: r.day, period: r.period, subject: r.subject, teacher: r.taker_name }));
    return json({ ok: true, items });
  }

  // ---------- ครู ----------
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  if (!tid) return json({ ok: false, error: 'auth' }, 401);
  const { data: t } = await db.from('teachers').select('name, schedule').eq('code_id', tid).maybeSingle();
  if (!t) return json({ ok: false, error: 'auth' }, 401);
  const full = String(t.name).replace(/\s+/g, ' ').trim();
  const tn = clean(b.tname, 20);
  const teacherName = teacherDisplayName(full, tn, checkText);
  const today = bkkToday();

  if (b.action === 'board') {
    const { data, error } = await db.from('substitutes').select('id, requester_id, requester_name, class_id, day, period, subject, note, taker_id, taker_name')
      .eq('cancelled', false).gte('day', today).lte('day', addDays(today, MAX_AHEAD_DAYS)).order('day').order('period').limit(120);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const items = (data ?? []).filter((r) => !periodOver(r.day, r.period)).map((r) => ({
      id: r.id, requester: r.requester_name, room: r.class_id, day: r.day, period: r.period, subject: r.subject, note: r.note,
      taker: r.taker_name, mine: r.requester_id === tid, takenByMe: r.taker_id === tid,
    }));
    return json({ ok: true, items });
  }

  if (b.action === 'create') {
    const day = String(b.day ?? ''), period = Number(b.period);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) return json({ ok: false, error: 'day' }, 422);
    if (day < today || day > addDays(today, MAX_AHEAD_DAYS) || dowOf(day) === 0 || dowOf(day) === 6) return json({ ok: false, error: 'day' }, 422);
    if (!Number.isInteger(period) || period < 1 || period > 10 || periodOver(day, period)) return json({ ok: false, error: 'period' }, 422);
    const subject = clean(b.subject, 30), note = clean(b.note, 80);
    for (const s of [subject, note]) if (s) { const bad = checkText(s); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }
    const { data: c } = await db.from('classes').select('id').eq('id', String(b.room ?? '')).maybeSingle();
    if (!c) return json({ ok: false, error: 'room' }, 422);
    // ขอได้เฉพาะห้องที่ตัวเองมีสอน (เทียบระดับห้อง ไม่เทียบคาบ เพราะมีวันสลับตาราง) · ครูที่ยังไม่มีตารางในระบบไม่ตรวจ
    const baseRoom = (v: unknown) => String(v ?? '').match(/^ม\.\d+\/\d+/)?.[0] ?? '';
    const myRooms = new Set((Array.isArray(t.schedule) ? t.schedule : []).map((s: { class?: unknown }) => baseRoom(s?.class)).filter(Boolean));
    if (myRooms.size && !myRooms.has(baseRoom(c.id))) return json({ ok: false, error: 'not_your_room' }, 422);
    const { count } = await db.from('substitutes').select('id', { count: 'exact', head: true }).eq('requester_id', tid).gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
    if ((count ?? 0) >= MAX_CREATE_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
    const { data: row, error } = await db.from('substitutes')
      .insert({ requester_id: tid, requester_name: teacherName, class_id: c.id, day, period, subject: subject || null, note: note || null }).select('id').single();
    if (error) { if ((error as { code?: string }).code === '23505') return json({ ok: false, error: 'dup' }, 409); console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, id: row.id });
  }

  const id = Number(b.id);
  if (!Number.isInteger(id)) return json({ ok: false }, 400);

  if (b.action === 'cancel') {   // เจ้าของคำขอยกเลิก (ถ้ามีคนรับไว้แล้วแจ้งเขา)
    const { data: row } = await db.from('substitutes').update({ cancelled: true }).eq('id', id).eq('requester_id', tid).eq('cancelled', false).select('taker_id, class_id, day, period').maybeSingle();
    if (row?.taker_id) ssSub(id);
    if (row?.taker_id) await pushToPerson(db, 'T:' + row.taker_id, { title: 'ยกเลิกสอนแทน', body: `${row.class_id} คาบ ${row.period} · ${thaiDay(row.day)} ไม่ต้องสอนแล้ว`, url: './', tag: 'sub-' + id }, 'sub-c-' + id, 60);
    return json({ ok: true });
  }

  if (b.action === 'release') {   // ผู้รับขอคืนคาบ (คำขอกลับไปรอคนรับใหม่)
    const { data: row } = await db.from('substitutes').update({ taker_id: null, taker_name: null, taken_at: null }).eq('id', id).eq('taker_id', tid).eq('cancelled', false).select('requester_id, class_id, day, period').maybeSingle();
    if (row) ssSub(id);
    if (row) await pushToPerson(db, 'T:' + row.requester_id, { title: 'คืนคาบสอนแทน', body: `${row.class_id} คาบ ${row.period} · ${thaiDay(row.day)} กลับมารอคนรับอีกครั้ง`, url: './', tag: 'sub-' + id }, 'sub-r-' + id, 60);
    return json({ ok: true });
  }

  // แนะนำครูที่ว่าง สำหรับคาบสอนของตัวเองในวันที่เลือก (แนะนำอย่างเดียว ไม่มอบหมายและไม่แจ้งเตือนใคร) เพดานดู subpick.ts
  if (b.action === 'suggest') {
    const day = clean(b.day, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || day < today || day > addDays(today, MAX_AHEAD_DAYS) || dowOf(day) === 0 || dowOf(day) === 6) return json({ ok: false, error: 'day' }, 422);
    let needs = periodsOf(t.schedule, dowOf(day)).filter((n) => !periodOver(day, n.period));
    if (!needs.length) return json({ ok: true, items: [] });
    const from = day.slice(0, 8) + '01', to = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const [{ data: all, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
      db.from('teachers').select('code_id, name, schedule').limit(1000),
      db.from('substitutes').select('requester_id, taker_id, day, period').eq('cancelled', false).gte('day', from).lte('day', to).limit(1000),
    ]);
    if (e1 || e2) { console.error('suggest', (e1 || e2)!.message); return json({ ok: false }, 500); }
    const onDay = (rows ?? []).filter((r) => r.day === day);
    // คาบของตัวเองที่มีคนรับแล้ว ไม่ต้องหาใหม่ (และไม่กินเพดานของครูคนอื่น)
    const covered = new Set(onDay.filter((r) => r.requester_id === tid && r.taker_id).map((r) => r.period));
    needs = needs.filter((n) => !covered.has(n.period));
    const monthCount = new Map<string, number>();
    for (const r of rows ?? []) if (r.taker_id) monthCount.set(r.taker_id, (monthCount.get(r.taker_id) ?? 0) + 1);
    const opts = {
      dow: dowOf(day), absent: [tid], monthCount,
      away: onDay.map((r) => r.requester_id + '|' + r.period),
      doubtful: onDay.map((r) => r.requester_id as string),
      taken: onDay.filter((r) => r.taker_id).map((r) => ({ taker_id: r.taker_id as string, period: r.period as number })),
    };
    const name = new Map((all ?? []).map((x) => [x.code_id as string, teacherDisplayName(String(x.name).replace(/\s+/g, ' ').trim(), '', checkText)]));
    const plan = new Map(assign(all ?? [], needs, opts).map((x) => [x.period, x.code_id]));
    return json({
      ok: true,
      items: needs.map((n) => ({
        period: n.period, room: n.class ?? '', subject: n.subject ?? '',
        pick: plan.get(n.period) ? name.get(plan.get(n.period)!) : null,
        teachers: candidates(all ?? [], n, opts).slice(0, 3).map((c) => name.get(c)),
      })),
    });
  }

  if (b.action === 'take') {
    const { data: r } = await db.from('substitutes').select('id, requester_id, class_id, day, period, subject, taker_id, cancelled').eq('id', id).maybeSingle();
    if (!r || r.cancelled) return json({ ok: false, error: 'gone' }, 404);
    if (r.taker_id) return json({ ok: false, error: 'taken' }, 409);
    if (r.requester_id === tid) return json({ ok: false, error: 'own' }, 422);
    if (periodOver(r.day, r.period)) return json({ ok: false, error: 'period' }, 422);
    // ตารางสอนของตัวเองชนไหม (ถ้ามีตารางในระบบ)
    const dow = dowOf(r.day);
    // deno-lint-ignore no-explicit-any
    const own = Array.isArray(t.schedule) ? (t.schedule as any[]).some((s) => Number(s?.day) === dow && Number(s?.period) === r.period) : false;
    if (own) return json({ ok: false, error: 'busy' }, 422);
    const { data: mine } = await db.from('substitutes').select('period').eq('taker_id', tid).eq('cancelled', false).eq('day', r.day);
    if ((mine ?? []).some((m) => m.period === r.period)) return json({ ok: false, error: 'busy' }, 422);
    if ((mine ?? []).length >= MAX_TAKE_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
    const { data: got } = await db.from('substitutes').update({ taker_id: tid, taker_name: teacherName, taken_at: new Date().toISOString() })
      .eq('id', id).is('taker_id', null).eq('cancelled', false).select('id').maybeSingle();
    if (!got) return json({ ok: false, error: 'taken' }, 409);

    // แจ้งเตือน: ครูผู้ขอ + นักเรียนในห้อง (ผ่านอุปกรณ์ที่เปิดแจ้งเตือนของห้อง)
    const what = `ห้อง ${r.class_id} คาบ ${r.period} · ${thaiDay(r.day)}${r.subject ? ' · วิชา ' + r.subject : ''}`;
    await pushToPerson(db, 'T:' + r.requester_id, { title: `${teacherName} รับสอนแทนแล้ว`, body: what, url: './', tag: 'sub-' + id }, 'sub-t-' + id, 60);
    await notifyClass(db, r.class_id, { kind: 'sub', title: `${teacherName} สอนแทน${r.subject ? ' วิชา ' + r.subject : ''}`, body: `คาบ ${r.period} · ${thaiDay(r.day)}`, url: './', tag: 'sub-' + id });
    ssSub(id);
    return json({ ok: true });
  }

  return json({ ok: false }, 400);
});
