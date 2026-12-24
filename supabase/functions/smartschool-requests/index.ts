import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { noRoute, petitionCols, ssConfigured, ssFetch, ssWrite, transcriptCols, unwrapOne } from '../_shared/smartschool.ts';

// นักเรียนขอ ปพ.1 และยื่นคำร้องแก้ 0 / ร / มส. ถึงกลุ่มวิชาการใน Smart School (API.md ข้อ 5) · สถานะกลับมาทาง smartschool-webhook
// เลขประจำตัวมาจากโทเค็นนักเรียน (sid) เท่านั้น ห้ามรับจาก body · ผู้ที่เข้าด้วยรหัสห้องอย่างเดียวใช้ไม่ได้ (ไม่รู้ว่าเป็นใคร)
// {token, sid, action: 'list' | 'transcript-submit' | 'transcript-cancel' | 'petition-submit' | 'petition-cancel', ...}
// เก็บสำเนาใน transcript_requests / grade_fix_petitions (external_id = ck-t-<id> / ck-p-<id>) หน้าเว็บอ่านจากสำเนา ไม่ยิง Smart School ทุกครั้งที่เปิด
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const PURPOSES = ['FURTHER_STUDY', 'JOB', 'SCHOLARSHIP', 'OTHER'];
const GRADES = ['0', 'ร', 'มส'];
const T_COLS = 'id, purpose, purpose_label, purpose_note, copies, request_date, queue_no, status, status_label, photo_note, note, created_at';
const P_COLS = 'id, entry_id, academic_year, term, subject_code, subject_name, teacher_name, grade, reason, status, status_label, note, reviewed_at, created_at';
const PER_DAY_T = 5, PER_DAY_P = 10;

// ข้อความจาก Smart School (422) เป็นภาษาไทยอยู่แล้ว ส่งต่อให้หน้าเว็บ (ตัดให้สั้น)
// deno-lint-ignore no-explicit-any
const upstreamMsg = (b: any) => {
  const errs = b?.errors && typeof b.errors === 'object' ? Object.values(b.errors).flat().filter((x) => typeof x === 'string').slice(0, 3) as string[] : [];
  return clean(errs.length ? errs.join(' · ') : b?.message, 300) || 'ข้อมูลไม่ถูกต้อง';
};
// 401/403 = ฝั่ง Smart School ไม่ให้สิทธิ์ (token ผิด/สิทธิ์ไม่ได้ติ๊ก/แอปปิด) เก็บเฉพาะรหัส error สั้น ๆ ไว้ดู ไม่ส่งข้อความเต็ม
// deno-lint-ignore no-explicit-any
const upstreamCode = (b: any) => {
  const c = typeof b?.error === 'string' ? b.error : typeof b?.code === 'string' ? b.code : '';
  const out = /^[a-z0-9_.:-]{1,40}$/i.test(c) ? c : null;
  console.error('smartschool-requests auth', out ?? 'no_code', clean(b?.message, 120).replace(/\d{4,}/g, '*'));
  return out;
};
// ssWrite / noRoute อยู่ใน _shared/smartschool.ts (ครูส่งผลแก้ 0 ร มส. จาก gradefix ใช้ด้วย)
async function ssTranscript(sid: string, suffix: string, body: unknown) {
  const base = `/students/${encodeURIComponent(sid)}`;
  const r = await ssWrite(`${base}/pp1-requests${suffix}`, body);
  if (!noRoute(r)) return r;
  console.error('smartschool pp1-requests', r.status, 'fallback transcript-requests (Smart School ต่ำกว่า v1.17.6?)');
  return await ssWrite(`${base}/transcript-requests${suffix}`, body);
}
const startOfTodayBkk = () => new Date(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00+07:00').toISOString();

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

  try {
    if (b.action === 'list') {
      const [t, p, s] = await Promise.all([
        db.from('transcript_requests').select(T_COLS).eq('student_id', sid).neq('status', 'sending').order('id', { ascending: false }).limit(20),
        db.from('grade_fix_petitions').select(P_COLS).eq('student_id', sid).neq('status', 'sending').order('id', { ascending: false }).limit(50),
        db.from('schedule_items').select('subject, subject_name, teacher').eq('class_id', classId).limit(200),
      ]);
      // รายวิชาของห้อง (ไม่ซ้ำ) ให้เลือกแทนพิมพ์เอง
      const subj = new Map<string, { code: string; name: string | null; teacher: string | null }>();
      for (const r of s.data ?? []) {
        if (!r.subject || r.subject === '-' || r.subject === 'พักกลางวัน' || subj.has(r.subject)) continue;
        subj.set(r.subject, { code: r.subject, name: r.subject_name ?? null, teacher: r.teacher && r.teacher !== '-' ? r.teacher : null });
      }
      return json({ ok: true, enabled: ssConfigured(), transcripts: t.data ?? [], petitions: p.data ?? [], subjects: [...subj.values()].sort((x, y) => x.code.localeCompare(y.code, 'th')) });
    }

    if (!ssConfigured()) return json({ ok: false, error: 'off' }, 503);

    // ---------- ปพ.1 ----------
    if (b.action === 'transcript-submit') {
      const purpose = PURPOSES.includes(b.purpose) ? b.purpose : '';
      const note = clean(b.purpose_note, 200);
      const copies = Number(b.copies ?? 1);
      if (!purpose || !Number.isInteger(copies) || copies < 1 || copies > 5) return json({ ok: false, error: 'form' }, 400);
      if (purpose === 'OTHER' && note.length < 2) return json({ ok: false, error: 'purpose_note' }, 400);
      if (note && checkText(note) !== null) return json({ ok: false, error: 'words' }, 422);
      const { count } = await db.from('transcript_requests').select('id', { count: 'exact', head: true }).eq('student_id', sid).gte('created_at', startOfTodayBkk());
      if ((count ?? 0) >= PER_DAY_T) return json({ ok: false, error: 'rate' }, 429);

      const { data: row, error } = await db.from('transcript_requests').insert({ student_id: sid, purpose, purpose_note: purpose === 'OTHER' ? note : null, copies }).select('id').single();
      if (error) throw error;
      const r = await ssTranscript(sid, '', { purpose, ...(purpose === 'OTHER' ? { purpose_note: note } : {}), copies, external_id: `ck-t-${row.id}` });
      if (r.status !== 200 && r.status !== 201) {
        await db.from('transcript_requests').delete().eq('id', row.id);
        if (r.status === 422) return json({ ok: false, error: 'invalid', message: upstreamMsg(r.body) }, 422);
        if (r.status === 404) return json({ ok: false, error: 'not_found' }, 404);   // ไม่พบนักเรียนใน Smart School
        if (r.status === 401 || r.status === 403) return json({ ok: false, error: 'ss_auth', http: r.status, code: upstreamCode(r.body) }, 502);
        return json({ ok: false, error: 'upstream' }, 502);
      }
      const item = unwrapOne(r.body);
      const cols = transcriptCols(item);
      if (typeof cols.status !== 'string') cols.status = 'waiting';
      // ยื่นซ้ำวันเดียวกัน → Smart School คืนคำขอเดิม (200) ถ้าเรามีสำเนาของคำขอนั้นแล้ว ให้ใช้แถวเดิม
      let id = row.id;
      if (cols.ss_id) {
        const { data: dup } = await db.from('transcript_requests').select('id').eq('ss_id', cols.ss_id).neq('id', row.id).maybeSingle();
        if (dup) { await db.from('transcript_requests').delete().eq('id', row.id); id = dup.id; }
      }
      await db.from('transcript_requests').update(cols).eq('id', id);
      const { data: out } = await db.from('transcript_requests').select(T_COLS).eq('id', id).single();
      return json({ ok: true, existing: r.status === 200, item: out });
    }

    if (b.action === 'transcript-cancel' || b.action === 'petition-cancel') {
      const t = b.action === 'transcript-cancel';
      const table = t ? 'transcript_requests' : 'grade_fix_petitions';
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false }, 400);
      const { data: row } = await db.from(table).select('id, ss_id, status').eq('id', id).eq('student_id', sid).maybeSingle();
      if (!row || !row.ss_id) return json({ ok: false, error: 'not_found' }, 404);
      if (row.status !== (t ? 'waiting' : 'pending')) return json({ ok: false, error: 'state' }, 409);
      const r = t ? await ssTranscript(sid, `/${row.ss_id}/cancel`, {}) : await ssWrite(`/students/${encodeURIComponent(sid)}/grade-petitions/${row.ss_id}/cancel`, {});
      if (r.status === 422 || r.status === 409) return json({ ok: false, error: 'invalid', message: upstreamMsg(r.body) }, 422);
      if (r.status === 401 || r.status === 403) return json({ ok: false, error: 'ss_auth', http: r.status, code: upstreamCode(r.body) }, 502);
      if (r.status < 200 || r.status >= 300) return json({ ok: false, error: 'upstream' }, 502);
      const item = unwrapOne(r.body);
      const cols = t ? transcriptCols(item) : petitionCols(item);
      if (typeof cols.status !== 'string') cols.status = 'cancelled';
      delete cols.ss_id;
      await db.from(table).update(cols).eq('id', id);
      return json({ ok: true });
    }

    // ---------- คำร้องแก้ 0 / ร / มส. ----------
    if (b.action === 'petition-submit') {
      const year = clean(b.academic_year, 4), term = Number(b.term), code = clean(b.subject_code, 20), grade = GRADES.includes(b.grade) ? b.grade : '';
      const name = clean(b.subject_name, 120), teacher = clean(b.teacher_name, 120), reason = typeof b.reason === 'string' ? b.reason.replace(/[ \t]+/g, ' ').trim().slice(0, 500) : '';
      if (!/^25\d{2}$/.test(year) || ![1, 2, 3].includes(term) || !code || !grade) return json({ ok: false, error: 'form' }, 400);
      if (!/^[\u0E00-\u0E7FA-Za-z0-9.\- ]{1,20}$/.test(code)) return json({ ok: false, error: 'form' }, 400);
      for (const x of [name, teacher, reason]) if (x && checkText(x) !== null) return json({ ok: false, error: 'words' }, 422);
      const entry = Number(b.entry_id);
      let entryId: number | null = null;
      if (Number.isSafeInteger(entry) && entry > 0) {   // ผูกกับรายการคู่มือ "แก้ 0 ร มส." เดิม (ถ้ามีและอนุมัติแล้ว)
        const { data: e } = await db.from('grade_fix').select('id').eq('id', entry).eq('status', 'approved').maybeSingle();
        entryId = e?.id ?? null;
      }
      const { count } = await db.from('grade_fix_petitions').select('id', { count: 'exact', head: true }).eq('student_id', sid).gte('created_at', startOfTodayBkk());
      if ((count ?? 0) >= PER_DAY_P) return json({ ok: false, error: 'rate' }, 429);

      const { data: row, error } = await db.from('grade_fix_petitions').insert({
        student_id: sid, entry_id: entryId, academic_year: year, term, subject_code: code, subject_name: name || null, teacher_name: teacher || null, grade, reason: reason || null,
      }).select('id').single();
      if (error) throw error;
      const r = await ssWrite(`/students/${encodeURIComponent(sid)}/grade-petitions`,
        { academic_year: year, term, subject_code: code, ...(name ? { subject_name: name } : {}), ...(teacher ? { teacher_name: teacher } : {}), grade, ...(reason ? { reason } : {}), external_id: `ck-p-${row.id}` });
      if (r.status !== 200 && r.status !== 201) {
        await db.from('grade_fix_petitions').delete().eq('id', row.id);
        if (r.status === 422) return json({ ok: false, error: 'invalid', message: upstreamMsg(r.body) }, 422);
        if (r.status === 404) return json({ ok: false, error: 'not_found' }, 404);
        if (r.status === 401 || r.status === 403) return json({ ok: false, error: 'ss_auth', http: r.status, code: upstreamCode(r.body) }, 502);
        return json({ ok: false, error: 'upstream' }, 502);
      }
      const cols = petitionCols(unwrapOne(r.body));
      if (typeof cols.status !== 'string') cols.status = 'pending';
      let id = row.id;
      if (cols.ss_id) {   // มีคำร้องวิชาเดียวกันภาคเดียวกันที่ยังรออยู่ → Smart School คืนอันเดิม (200)
        const { data: dup } = await db.from('grade_fix_petitions').select('id').eq('ss_id', cols.ss_id).neq('id', row.id).maybeSingle();
        if (dup) { await db.from('grade_fix_petitions').delete().eq('id', row.id); id = dup.id; }
      }
      await db.from('grade_fix_petitions').update(cols).eq('id', id);
      const { data: out } = await db.from('grade_fix_petitions').select(P_COLS).eq('id', id).single();
      return json({ ok: true, existing: r.status === 200, item: out });
    }

    return json({ ok: false }, 400);
  } catch (e) {
    console.error('smartschool-requests', b?.action, String((e as Error)?.message ?? e).slice(0, 160));
    return json({ ok: false, error: 'server' }, 500);
  }
});
