import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { noRoute, ssConfigured, ssFetch, ssWrite, unwrapList, unwrapOne } from '../_shared/smartschool.ts';

// การมาเรียน + ใบลาของนักเรียน (API.md ข้อ 3) ดึงสดจาก Smart School ทุกครั้ง ไม่เก็บลงฐานข้อมูล
// เลขประจำตัวมาจากโทเค็นนักเรียน (sid) เท่านั้น ห้ามรับจาก body · ผู้ที่เข้าด้วยรหัสห้องอย่างเดียวใช้ไม่ได้
// {token, sid, action: 'attendance' | 'leaves' | 'leave-submit' | 'leave-cancel', ...}
// ใบลาเข้าขั้นตอนอนุมัติปกติของ Smart School (ครูที่ปรึกษาได้รับแจ้งเตือนและอนุมัติที่นั่น)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const TYPES = ['SICK_LEAVE', 'PERSONAL_LEAVE', 'EARLY_LEAVE'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PER_DAY = 5;   // ยื่นผ่านแอปได้ไม่เกิน 5 ใบ/วัน (นับจากรายการใน Smart School ไม่ต้องมีตารางเพิ่ม)
const todayBkk = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// deno-lint-ignore no-explicit-any
const upstreamMsg = (b: any) => {
  const errs = b?.errors && typeof b.errors === 'object' ? Object.values(b.errors).flat().filter((x) => typeof x === 'string').slice(0, 3) as string[] : [];
  return clean(errs.length ? errs.join(' · ') : b?.message, 300) || 'ข้อมูลไม่ถูกต้อง';
};
// deno-lint-ignore no-explicit-any
function fail(r: { status: number; body: any }) {
  if (r.status === 0) return json({ ok: false, error: 'off' }, 503);
  if (noRoute(r)) return json({ ok: false, error: 'not_live' }, 501);   // Smart School รุ่นเก่า ยังไม่มีเส้นนี้
  if (r.status === 404) return json({ ok: false, error: 'not_found' }, 404);
  if (r.status === 422 || r.status === 409) return json({ ok: false, error: 'invalid', message: upstreamMsg(r.body) }, 422);
  if (r.status === 401 || r.status === 403) {
    const c = typeof r.body?.error === 'string' ? r.body.error : '';
    // 403 ไม่ได้ติ๊กสิทธิ์ยื่นใบลา / ยกเลิกใบที่ไม่ได้ยื่นผ่านแอป → ข้อความไทยจาก Smart School ส่งต่อได้
    if (r.status === 403 && !c && typeof r.body?.message === 'string' && /[฀-๿]/.test(r.body.message)) return json({ ok: false, error: 'invalid', message: clean(r.body.message, 200) }, 403);
    console.error('smartschool-student auth', r.status, /^[a-z0-9_.:-]{1,40}$/i.test(c) ? c : 'no_code');
    return json({ ok: false, error: 'ss_auth', http: r.status, code: /^[a-z0-9_.:-]{1,40}$/i.test(c) ? c : null }, 502);
  }
  if (r.status === 429) return json({ ok: false, error: 'busy' }, 429);
  return json({ ok: false, error: 'upstream' }, 502);
}

// ส่งให้หน้าเว็บเฉพาะฟิลด์ที่ใช้ (ไม่ส่งข้อมูลนักเรียน/อีเมลต่อ)
// deno-lint-ignore no-explicit-any
const leaveOut = (l: any) => ({
  id: Number(l?.id), type: clean(l?.type, 20), type_label: clean(l?.type_label, 40), start_date: clean(l?.start_date, 10), end_date: clean(l?.end_date, 10),
  early_time: l?.early_time ? clean(l.early_time, 5) : null, reason: clean(l?.reason, 500), pickup_by: l?.pickup_by ? clean(l.pickup_by, 150) : null,
  status: clean(l?.status, 20), status_label: clean(l?.status_label, 40), review_note: l?.review_note ? clean(l.review_note, 300) : null,
  via_app: typeof l?.source === 'string' && l.source.startsWith('classkhab'), created_at: clean(l?.created_at, 40),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'email' }, 403);
  if (!ssConfigured()) return json({ ok: false, error: 'off' }, 503);
  const base = `/students/${encodeURIComponent(sid)}`;

  try {
    if (b.action === 'attendance') {
      const days = [7, 30, 60, 120].includes(Number(b.days)) ? Number(b.days) : 30;
      const r = await ssFetch(`${base}/attendance?from=${addDays(todayBkk(), -days)}`);
      if (r.status !== 200) return fail(r);
      const d = r.body ?? {};
      // deno-lint-ignore no-explicit-any
      const daily = (Array.isArray(d.daily) ? d.daily : []).slice(0, 130).map((x: any) => ({
        date: clean(x?.date, 10), first_in: x?.first_in ? clean(x.first_in, 25) : null, last_out: x?.last_out ? clean(x.last_out, 25) : null,
        status: clean(x?.status, 20), status_label: clean(x?.status_label, 40), is_late: !!x?.is_late, late_minutes: Number(x?.late_minutes) || 0, left_early: !!x?.left_early,
      }));
      // deno-lint-ignore no-explicit-any
      const periods = (Array.isArray(d.periods) ? d.periods : []).slice(0, 400).map((x: any) => ({
        date: clean(x?.date, 10), period: Number(x?.period) || 0, subject: clean(x?.subject, 20), subject_name: clean(x?.subject_name, 120),
        status: clean(x?.status, 20), status_label: clean(x?.status_label, 40),
      }));
      const p = d.summary?.periods && typeof d.summary.periods === 'object' && !Array.isArray(d.summary.periods) ? d.summary.periods : {};
      const pc: Record<string, number> = {};
      for (const [k, v] of Object.entries(p)) if (/^[A-Z_]{2,20}$/.test(k) && Number(v) > 0) pc[k] = Number(v);
      // Smart School ไม่ส่งจำนวนวันขาดมาตรงๆ → นับวันที่ครูตรวจแล้วว่า "ขาดเรียน" (review_status = ABSENT)
      const absent = daily.filter((x: { status: string }) => x.status === 'ABSENT').length;
      const leave = daily.filter((x: { status: string }) => x.status === 'SICK_LEAVE' || x.status === 'PERSONAL_LEAVE').length;
      return json({
        ok: true, from: clean(d.from, 10), days,
        summary: { days_present: Number(d.summary?.days_present) || 0, days_late: Number(d.summary?.days_late) || 0, days_absent: absent, days_leave: leave, periods: pc },
        daily, periods,
      });
    }

    if (b.action === 'leaves') {
      const r = await ssFetch(`${base}/leave-requests`);
      if (r.status !== 200) return fail(r);
      return json({ ok: true, items: unwrapList(r.body?.items ?? r.body).slice(0, 30).map(leaveOut) });
    }

    if (b.action === 'leave-submit') {
      const type = TYPES.includes(b.type) ? b.type : '';
      const start = clean(b.start_date, 10), end = clean(b.end_date, 10) || start;
      const early = clean(b.early_time, 5), pickup = clean(b.pickup_by, 150);
      const reason = typeof b.reason === 'string' ? b.reason.replace(/[ \t]+/g, ' ').trim().slice(0, 500) : '';
      if (!type || !DATE.test(start) || !DATE.test(end) || end < start || reason.length < 2) return json({ ok: false, error: 'form' }, 400);
      const today = todayBkk();
      if (start < addDays(today, -14) || end > addDays(today, 90)) return json({ ok: false, error: 'range' }, 400);
      if (type === 'EARLY_LEAVE' && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(early) || end !== start)) return json({ ok: false, error: 'early' }, 400);
      for (const x of [reason, pickup]) if (x && checkText(x) !== null) return json({ ok: false, error: 'words' }, 422);

      // กันกดรัว: นับใบที่ยื่นผ่านแอปวันนี้จาก Smart School เอง
      const l = await ssFetch(`${base}/leave-requests`);
      if (l.status === 200) {
        // deno-lint-ignore no-explicit-any
        const n = unwrapList(l.body?.items ?? l.body).filter((x: any) => typeof x?.source === 'string' && x.source.startsWith('classkhab')
          && typeof x?.created_at === 'string' && new Date(Date.parse(x.created_at) + 7 * 3600e3).toISOString().slice(0, 10) === today).length;
        if (n >= PER_DAY) return json({ ok: false, error: 'rate' }, 429);
      } else if (noRoute(l) || l.status === 401 || l.status === 403 || l.status === 404) return fail(l);

      const body: Record<string, unknown> = { type, start_date: start, end_date: end, reason };
      if (type === 'EARLY_LEAVE') { body.early_time = early; if (pickup) body.pickup_by = pickup; }
      const r = await ssWrite(`${base}/leave-requests`, body);
      if (r.status !== 200 && r.status !== 201) return fail(r);
      return json({ ok: true, message: clean(r.body?.message, 120) || 'ส่งใบลาแล้ว รอครูที่ปรึกษาอนุมัติ', item: leaveOut(unwrapOne(r.body)) });
    }

    if (b.action === 'leave-cancel') {
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false }, 400);
      // Smart School ตรวจเองว่าใบนี้เป็นของนักเรียนคนนี้ ยื่นผ่านแอปนี้ และยังรออนุมัติ
      const r = await ssWrite(`${base}/leave-requests/${id}/cancel`, {});
      if (r.status < 200 || r.status >= 300) return fail(r);
      return json({ ok: true, item: leaveOut(unwrapOne(r.body)) });
    }

    return json({ ok: false }, 400);
  } catch (e) {
    console.error('smartschool-student', b?.action, String((e as Error)?.message ?? e).slice(0, 160));
    return json({ ok: false, error: 'server' }, 500);
  }
});
