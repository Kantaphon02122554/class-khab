import { reserve, safe } from '../_shared/limit.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { pushToPerson } from '../_shared/push.ts';
import { isServiceRole } from '../_shared/auth.ts';
import { fileIn } from '../_shared/files.ts';
import { ssConfigured, ssFetch, ssTerm, ssWrite, unwrapList } from '../_shared/smartschool.ts';
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// หมวด "แก้ 0 ร มส." — คู่มือรายครูว่าต้องแก้อย่างไร + งานที่นักเรียนส่ง (เก็บถาวรตามที่เจ้าของระบบกำหนด)
// + ผลการแก้ที่ครูส่งให้ฝ่ายวิชาการ (เลขประจำตัว ห้อง ติดอะไร เกรดหลังแก้ เก็บถาวร ลบเฉพาะรายการที่ยกเลิกเกิน 30 วัน · migration 0063)
// นักเรียน: {action:'list', token, sid}  ·  ครู: {action:'list'|'save'|'approve'|'delete', ttoken, ...}
// สภานักเรียน (อยู่ในตาราง grade_fix_helpers): {action:'save', token, sid, teacher, ...} -> รอครูเจ้าของอนุมัติ
// ครูเจ้าของกรอกเอง = ขึ้นทันที · คนอื่นกรอก = pending จนกว่าครูเจ้าของอนุมัติ · ไม่ส่ง code_id / ผู้ส่ง ออกไปหน้าเว็บ
// ลิงก์แนบ (link): 1 ลิงก์ต่อรายการ ต้องเป็น https และอยู่ในรายชื่อเว็บที่อนุญาต (ช่องข้อความอื่นยังห้ามลิงก์เหมือนเดิม)
// ทุกโดเมนของ Google (*.google.com: Classroom, Drive, Docs, Forms, Sites, Meet ...) ใช้ได้เพราะใช้เป็นระบบส่งงาน ยกเว้นเส้นทางที่เป็นตัวเด้งไปเว็บอื่น (/url, /amp, /search)
// smart-submit-app.vercel.app = เว็บส่งงานของโรงเรียน (ใส่เฉพาะชื่อเต็ม ไม่ใช่ทั้ง vercel.app เพราะใครก็สร้างเว็บบน vercel.app ได้)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const MAX_PENDING = 20, MAX_PER_TEACHER = 12;
const MSG_MAX = 500, PER_MIN = 6, PER_DAY = 40;   // แชต: กันส่งรัว (ต่อคนส่ง)
const LINK_HOSTS = ['google.com', 'forms.gle', 'classroom.app.goo.gl', 'smart-submit-app.vercel.app', 'youtube.com', 'youtu.be', 'canva.com', 'notion.so', 'notion.site', 'quizlet.com', 'wordwall.net', 'niets.or.th', 'mytcas.com'];
// ใบงาน (ครูเจ้าของรายการแนบ) + งานที่นักเรียนส่ง: bucket ส่วนตัว grade-fix เปิดด้วยลิงก์ชั่วคราว 10 นาที (migration 0061)
const BUCKET = 'grade-fix', MAX_SHEETS = 5, MAX_WORKS = 5, WORK_PER_DAY = 20;   // ตรวจไฟล์ด้วย _shared/files.ts (ใช้ร่วมกับใบงานการบ้าน)
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
// ผลการแก้ที่ครูส่งให้วิชาการ (migration 0063) · ครูเลือกเกรดได้ทุกเกรด (ฝ่ายวิชาการตกลง)
// มผ. = ไม่ผ่านกิจกรรมพัฒนาผู้เรียน แก้แล้วได้ ผ เท่านั้น (migration 0082) · Smart School รับคำร้อง มผ. ตั้งแต่ v1.19.1
const FAIL_KINDS = ['0', 'ร', 'มส', 'มผ'], GRADES = ['1', '1.5', '2', '2.5', '3', '3.5', '4'];
const RESULT_CANCELLED_KEEP_DAYS = 30;
const rid = () =>[...crypto.getRandomValues(new Uint8Array(9))].map((x) => x.toString(16).padStart(2, '0')).join('');

function okLink(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!LINK_HOSTS.some((x) => h === x || h.endsWith('.' + x))) return null;
    if ((h === 'google.com' || h.endsWith('.google.com')) && /^\/(url|amp|search|imgres)(\/|$)/i.test(u.pathname)) return null;
    return u.toString().slice(0, 300);
  } catch { return null; }
}

// รหัสอ้างอิงครูแบบทึบ (ไม่เปิดเผย code_id ซึ่งเป็นส่วนหนึ่งของรหัสล็อกอินครู)
// ชื่อในระบบเป็นแค่คำว่า "ครู" = ยังไม่มีชื่อ
const noName = (n: string) => n.replace(/\s+/g, '').replace(/^(ครู)+/, '').length < 2;
const keyOf = async (code: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gf:' + code + ':' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))))).slice(0, 8)
    .map((x) => x.toString(16).padStart(2, '0')).join('');

async function teacherList() {
  const { data } = await db.from('teachers').select('code_id, name').limit(500);
  return Promise.all((data ?? []).map(async (t) => ({
    code: t.code_id as string, key: await keyOf(t.code_id),
    name: teacherDisplayName(String(t.name).replace(/\s+/g, ' ').trim(), '', checkText),
  })));
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // cron รายวัน (service role): แก้ 0 ร มส. เก็บถาวรทั้งรายการ งานที่ส่ง และผลการแก้ (ปันขอ 13 ธ.ค. 2569)
  // ลบเฉพาะผลที่ "ยกเลิก" แล้วเกิน 30 วัน (ไม่ใช่ข้อมูลจริง)
  if (b?.action === 'purge') {
    if (!(await isServiceRole(req))) return json({ ok: false }, 401);
    await db.from('grade_fix_results').delete().eq('status', 'cancelled').lt('cancelled_at', new Date(Date.now() - RESULT_CANCELLED_KEEP_DAYS * 86_400_000).toISOString());
    return json({ ok: true, removed: 0 });
  }

  // ---------- ฝ่ายวิชาการ (academic.html): รหัสวิชาการ เก็บแค่ sha256 · ผิด 8 ครั้ง/10 นาทีต่อไอพีถูกบล็อก ----------
  if (typeof b?.acode === 'string') {
    const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
    const akey = `acip:${ip}`;
    const slot = await reserve(db, akey, 20, 600);
    if (!slot.ok) return json({ ok: false, error: 'rate' }, 429);
    const { data: acc } = await db.from('academic_access').select('code_hash').eq('id', 1).maybeSingle();
    if (!acc?.code_hash || (await sha256(b.acode.trim().toUpperCase())) !== acc.code_hash) {
      await slot.fail();
      await db.rpc('auth_fail', { p_key: 'acall', p_window_secs: 3600 });   // ใช้แจ้งเตือนแอดมินเท่านั้น
      await new Promise((r) => setTimeout(r, 600));
      return json({ ok: false, error: 'auth' }, 401);
    }
    await slot.pass();
    if (b.action === 'ac_list') {   // ล่าสุดก่อน · กรองตามสถานะ ('sent' = ยังไม่ลงระบบ, 'recorded', 'all')
      let q = db.from('grade_fix_results').select('id, student_id, class_id, subject, subject_code, fail_kind, grade, teacher_name, status, created_at, recorded_at').neq('status', 'cancelled');
      if (b.status === 'sent' || b.status === 'recorded') q = q.eq('status', b.status);
      const { data, error } = await q.order('id', { ascending: false }).limit(3000);
      if (error) { console.error(error); return json({ ok: false }, 500); }
      return json({ ok: true, items: data ?? [] });
    }
    if (b.action === 'ac_mark') {   // ติ๊ก/เอาติ๊กออก "ลงระบบแล้ว"
      const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 500);
      if (!ids.length) return json({ ok: false }, 400);
      const on = b.recorded !== false;
      const { data, error } = await db.from('grade_fix_results').update({ status: on ? 'recorded' : 'sent', recorded_at: on ? new Date().toISOString() : null })
        .in('id', ids).eq('status', on ? 'sent' : 'recorded').select('id, student_id, subject');
      if (error) { console.error(error); return json({ ok: false }, 500); }
      if (on) {   // แจ้งเตือนนักเรียนเป็นชุดละ 20 (ไม่รอทีละคน กันหมดเวลา) ทำต่อเบื้องหลังหลังตอบหน้าเว็บ
        const rows = data ?? [];
        EdgeRuntime.waitUntil((async () => { for (let i = 0; i < rows.length; i += 20) await Promise.allSettled(rows.slice(i, i + 20).map((r) => pushToPerson(db, r.student_id, { title: 'ClassKhab · แก้ 0 ร มส.', body: 'ฝ่ายวิชาการลงผลการแก้ ' + r.subject + ' แล้ว', url: './?gf=1', tag: 'gf-result' }, 'gfr:' + r.id, 60))); })().catch((e) => console.error('ac push', String(e))));
      }
      return json({ ok: true, changed: data?.length ?? 0 });
    }
    return json({ ok: true });   // ตรวจรหัสอย่างเดียว (หน้าเข้าสู่ระบบ)
  }

  // ---------- ใครเรียก ----------
  let tid: string | null = null, sid: string | null = null;
  if (typeof b?.ttoken === 'string') {
    tid = await verifyTeacherToken(b.ttoken);
    if (!tid) return json({ ok: false, error: 'auth' }, 401);
    const { data: t } = await db.from('teachers').select('code_id').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
  } else {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    sid = await studentOf(db, b.sid, classId);
  }
  // ครู: ดึงชื่อและตารางสอนล่าสุด (หน้าเว็บเก็บตารางไว้ตั้งแต่ล็อกอิน เรียกตอนเปิดแอปเพื่อรับตารางที่นำเข้าทีหลัง)
  if (b.action === 'me') {
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const { data: me } = await db.from('teachers').select('name, schedule').eq('code_id', tid).maybeSingle();
    return me ? json({ ok: true, name: me.name, schedule: me.schedule ?? [] }) : json({ ok: false, error: 'auth' }, 401);
  }

  const helper = !!sid && !!(await db.from('grade_fix_helpers').select('student_id').eq('student_id', sid).maybeSingle()).data;

  // deno-lint-ignore no-explicit-any
  const out = (r: any) => ({ id: r.id, teacher: r.teacher_name, subject: r.subject, fix0: r.fix0, fixr: r.fixr, fixms: r.fixms, fixmp: r.fixmp ?? null, place: r.place, due: r.due, link: r.link ?? null, byTeacher: r.by_teacher, updated: r.updated_at });
  const COLS = 'id, owner_code, teacher_name, subject, fix0, fixr, fixms, fixmp, place, due, link, status, by_teacher, updated_at';

  // ผลการแก้ที่ยังไม่ถูกยกเลิกของงานแต่ละชิ้น (work_id -> ผล)
  const resultsOf = async (workIds: number[]) => {
    const m = new Map<number, { kind: string; grade: string; status: string }>();
    if (!workIds.length) return m;
    const { data } = await db.from('grade_fix_results').select('work_id, fail_kind, grade, status').in('work_id', workIds).neq('status', 'cancelled');
    for (const r of data ?? []) m.set(r.work_id, { kind: r.fail_kind, grade: r.grade, status: r.status });
    return m;
  };

  const unreadFor = async (col: 'student_id' | 'teacher_code', val: string, fromTeacher: boolean) => {
    const { data } = await db.from('grade_fix_msgs').select('teacher_code, student_id').eq(col, val).eq('from_teacher', fromTeacher).eq('read', false).limit(500);
    return data ?? [];
  };

  // ---------- แชต: นักเรียนเริ่มได้อย่างเดียว ครูตอบเฉพาะคนที่ทักมา ----------
  if (b.action === 'chat' || b.action === 'send') {
    if (!tid && !sid) return json({ ok: false, error: 'email' }, 403);
    let code: string, stu: string;
    if (tid) {
      code = tid; stu = String(b.student ?? '');
      if (!/^\d{4,8}$/.test(stu)) return json({ ok: false }, 400);
      const { count } = await db.from('grade_fix_msgs').select('id', { count: 'exact', head: true }).eq('teacher_code', code).eq('student_id', stu).eq('from_teacher', false);
      if (!count) return json({ ok: false }, 404);
    } else {
      const t = (await teacherList()).find((x) => x.key === b.teacher);
      if (!t) return json({ ok: false, error: 'teacher' }, 404);
      const { count } = await db.from('grade_fix').select('id', { count: 'exact', head: true }).eq('owner_code', t.code).eq('status', 'approved');
      if (!count) return json({ ok: false, error: 'teacher' }, 404);
      code = t.code; stu = sid!;
    }
    if (b.action === 'send') {
      const body = typeof b.body === 'string' ? b.body.replace(/[ \t]+/g, ' ').trim().slice(0, MSG_MAX) : '';
      if (!body) return json({ ok: false, error: 'empty' }, 400);
      if (checkText(body) !== null) return json({ ok: false, error: 'words' }, 422);
      const mine = () => db.from('grade_fix_msgs').select('id', { count: 'exact', head: true }).eq('from_teacher', !!tid).eq(tid ? 'teacher_code' : 'student_id', tid ? code : stu);
      const [{ count: m }, { count: d }] = await Promise.all([mine().gte('created_at', new Date(Date.now() - 60_000).toISOString()), mine().gte('created_at', new Date(Date.now() - 86_400_000).toISOString())]);
      if ((m ?? 0) >= PER_MIN || (!tid && (d ?? 0) >= PER_DAY)) return json({ ok: false, error: 'rate' }, 429);
      const { error } = await db.from('grade_fix_msgs').insert({ teacher_code: code, student_id: stu, from_teacher: !!tid, body });
      if (error) { console.error(error); return json({ ok: false }, 500); }
      // แจ้งเตือนไม่ใส่ชื่อหรือข้อความ (ขึ้นบนหน้าจอล็อกได้)
      await pushToPerson(db, tid ? stu : 'T:' + code, { title: 'ClassKhab · แก้ 0 ร มส.', body: tid ? 'ครูตอบกลับแล้ว เปิดแอปเพื่ออ่าน' : 'มีนักเรียนทักมา เปิดแอปเพื่อตอบ', url: './?gf=1', tag: 'gradefix' }, 'gf:' + (tid ? 't:' : 's:') + code + ':' + stu, 30);
    }
    const { data, error } = await db.from('grade_fix_msgs').select('id, from_teacher, body, created_at').eq('teacher_code', code).eq('student_id', stu).order('id', { ascending: false }).limit(100);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    await db.from('grade_fix_msgs').update({ read: true }).eq('teacher_code', code).eq('student_id', stu).eq('from_teacher', !tid).eq('read', false);
    return json({ ok: true, messages: (data ?? []).reverse().map((x) => ({ id: x.id, me: x.from_teacher === !!tid, body: x.body, at: x.created_at })) });
  }

  if (b.action === 'list') {
    const { data, error } = await db.from('grade_fix').select(COLS).eq('status', 'approved').order('teacher_name').order('subject').limit(500);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const res: Record<string, unknown> = { ok: true, items: (data ?? []).map((r) => ({ ...out(r), mine: !!tid && r.owner_code === tid })), role: tid ? 'teacher' : helper ? 'helper' : 'student' };
    if (tid || helper) {
      const list = await teacherList();
      res.teachers = list.map((t) => ({ key: t.key, name: t.name, me: t.code === tid })).sort((x, y) => x.name.localeCompare(y.name, 'th'));
    }
    if (tid) {
      const { data: mine } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
      res.needName = !!mine && noName(String(mine.name));
      const { data: p } = await db.from('grade_fix').select(COLS).eq('status', 'pending').eq('owner_code', tid).order('id').limit(50);
      res.pending = (p ?? []).map(out);
    }
    res.canChat = !!tid || !!sid;
    // ปุ่มทักครู: ใส่รหัสอ้างอิงทึบของครูให้ทุกรายการ + จำนวนที่ครูตอบแล้วยังไม่อ่าน
    const keys = new Map<string, string>();
    for (const r of data ?? []) if (!keys.has(r.owner_code)) keys.set(r.owner_code, await keyOf(r.owner_code));
    const unread = new Map<string, number>();
    if (sid) for (const m of await unreadFor('student_id', sid, true)) unread.set(m.teacher_code, (unread.get(m.teacher_code) ?? 0) + 1);
    // ใบงานของทุกรายการ · งานที่นักเรียนคนนี้ส่ง · จำนวนงานรอตรวจ (เฉพาะรายการของครูคนนี้)
    const ids = (data ?? []).map((r) => r.id);
    const sheets = new Map<number, unknown[]>(), mineW = new Map<number, unknown[]>(), newW = new Map<number, number>();
    if (ids.length) {
      const { data: fs } = await db.from('grade_fix_files').select('id, entry_id, name, size').eq('kind', 'sheet').in('entry_id', ids).order('id');
      for (const f of fs ?? []) { if (!sheets.has(f.entry_id)) sheets.set(f.entry_id, []); sheets.get(f.entry_id)!.push({ id: f.id, name: f.name, size: f.size }); }
      if (sid) {
        const { data: ws } = await db.from('grade_fix_files').select('id, entry_id, name, note, status, tnote, created_at').eq('kind', 'work').eq('student_id', sid).in('entry_id', ids).order('id');
        const rs = await resultsOf((ws ?? []).map((w) => w.id));
        for (const w of ws ?? []) { if (!mineW.has(w.entry_id)) mineW.set(w.entry_id, []); mineW.get(w.entry_id)!.push({ id: w.id, name: w.name, note: w.note, status: w.status, tnote: w.tnote, at: w.created_at, result: rs.get(w.id) ?? null }); }
      }
      if (tid) {
        const own = (data ?? []).filter((r) => r.owner_code === tid).map((r) => r.id);
        if (own.length) { const { data: nw } = await db.from('grade_fix_files').select('entry_id').eq('kind', 'work').eq('status', 'sent').in('entry_id', own).limit(2000); for (const w of nw ?? []) newW.set(w.entry_id, (newW.get(w.entry_id) ?? 0) + 1); }
      }
    }
    res.items = (data ?? []).map((r) => ({ ...out(r), mine: !!tid && r.owner_code === tid, tkey: keys.get(r.owner_code), unread: unread.get(r.owner_code) ?? 0,
      sheets: sheets.get(r.id) ?? [], works: mineW.get(r.id) ?? [], workNew: newW.get(r.id) ?? 0 }));
    res.canSend = !!sid;
    if (tid) {   // กล่องข้อความของครู: ล่าสุดก่อน พร้อมจำนวนที่ยังไม่อ่าน
      const { data: ms } = await db.from('grade_fix_msgs').select('student_id, body, from_teacher, read, created_at').eq('teacher_code', tid).order('id', { ascending: false }).limit(500);
      const th = new Map<string, { student: string; last: string; at: string; unread: number; room?: string | null }>();
      for (const m of ms ?? []) {
        let t = th.get(m.student_id);
        if (!t) { t = { student: m.student_id, last: m.body.slice(0, 60), at: m.created_at, unread: 0 }; th.set(m.student_id, t); }
        if (!m.from_teacher && !m.read) t.unread++;
      }
      const ids = [...th.keys()].slice(0, 100);
      if (ids.length) { const { data: st } = await db.from('students').select('student_id, class_id').in('student_id', ids); for (const x of st ?? []) th.get(x.student_id)!.room = x.class_id; }
      res.threads = [...th.values()].slice(0, 100);
    }
    return json(res);
  }

  // ---------- ใบงาน / งานที่ส่ง ----------
  const entryOf = async (id: unknown) => {
    const n = Number(id); if (!Number.isInteger(n) || n <= 0) return null;
    const { data } = await db.from('grade_fix').select('id, owner_code, subject, status').eq('id', n).maybeSingle();
    return data;
  };
  const fileOf = async (id: unknown) => {
    const n = Number(id); if (!Number.isInteger(n) || n <= 0) return null;
    const { data } = await db.from('grade_fix_files').select('id, entry_id, kind, student_id, path, name, status').eq('id', n).maybeSingle();
    if (!data) return null;
    const e = await entryOf(data.entry_id);
    return e ? { ...data, owner: e.owner_code as string, subject: e.subject as string, approved: e.status === 'approved' } : null;
  };

  if (b.action === 'open') {   // เปิดไฟล์: ใบงาน = ทุกคนที่ล็อกอิน · งานที่ส่ง = นักเรียนเจ้าของงานหรือครูเจ้าของรายการ
    const f = await fileOf(b.fid); if (!f) return json({ ok: false, error: 'gone' }, 404);
    const can = f.kind === 'sheet' ? (f.approved || f.owner === tid) : (f.owner === tid || (!!sid && f.student_id === sid));
    if (!can) return json({ ok: false, error: 'role' }, 403);
    const { data: u, error } = await db.storage.from(BUCKET).createSignedUrl(f.path, 600, /\.(pdf|jpg|png)$/i.test(f.name) ? undefined : { download: f.name });   // รูป/PDF เปิดดูได้ ไม่บังคับโหลด
    if (error || !u?.signedUrl) { console.error('gf open', error?.message); return json({ ok: false }, 500); }
    return json({ ok: true, url: u.signedUrl, name: f.name });
  }

  if (b.action === 'sheet_add') {   // ครูเจ้าของรายการแนบใบงาน
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const e = await entryOf(b.id); if (!e || e.owner_code !== tid) return json({ ok: false, error: 'gone' }, 404);
    const { count } = await db.from('grade_fix_files').select('id', { count: 'exact', head: true }).eq('entry_id', e.id).eq('kind', 'sheet');
    if ((count ?? 0) >= MAX_SHEETS) return json({ ok: false, error: 'max_sheets' }, 409);
    const fi = fileIn(b, false); if (typeof fi === 'string') return json({ ok: false, error: fi }, 422);
    const path = `sheet/${e.id}/${rid()}.${fi.ext}`;
    const { error: up } = await db.storage.from(BUCKET).upload(path, fi.bin, { contentType: fi.mime });
    if (up) { console.error('gf sheet up', up.message); return json({ ok: false }, 500); }
    const { error } = await db.from('grade_fix_files').insert({ entry_id: e.id, kind: 'sheet', path, name: fi.name, mime: fi.mime, size: fi.bin.length });
    if (error) { console.error(error); await db.storage.from(BUCKET).remove([path]); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  if (b.action === 'sheet_del') {
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const f = await fileOf(b.fid); if (!f || f.kind !== 'sheet' || f.owner !== tid) return json({ ok: false, error: 'gone' }, 404);
    await db.storage.from(BUCKET).remove([f.path]); await db.from('grade_fix_files').delete().eq('id', f.id);
    return json({ ok: true });
  }

  if (b.action === 'work_send') {   // นักเรียนส่งงาน (ต้องล็อกอินอีเมลโรงเรียน)
    if (!sid) return json({ ok: false, error: 'email' }, 403);
    const e = await entryOf(b.id); if (!e || e.status !== 'approved') return json({ ok: false, error: 'gone' }, 404);
    const note = clean(b.note, 200) || null;
    if (note && checkText(note) !== null) return json({ ok: false, error: 'words' }, 422);
    const [{ count: mine }, { count: today }] = await Promise.all([
      db.from('grade_fix_files').select('id', { count: 'exact', head: true }).eq('entry_id', e.id).eq('kind', 'work').eq('student_id', sid),
      db.from('grade_fix_files').select('id', { count: 'exact', head: true }).eq('kind', 'work').eq('student_id', sid).gte('created_at', new Date(Date.now() - 86_400_000).toISOString()),
    ]);
    if ((mine ?? 0) >= MAX_WORKS) return json({ ok: false, error: 'max_works' }, 409);
    if ((today ?? 0) >= WORK_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
    const fi = fileIn(b, true); if (typeof fi === 'string') return json({ ok: false, error: fi }, 422);
    const { data: st } = await db.from('students').select('class_id').eq('student_id', sid).maybeSingle();
    const path = `work/${e.id}/${sid}/${rid()}.${fi.ext}`;
    const { error: up } = await db.storage.from(BUCKET).upload(path, fi.bin, { contentType: fi.mime });
    if (up) { console.error('gf work up', up.message); return json({ ok: false }, 500); }
    const { error } = await db.from('grade_fix_files').insert({ entry_id: e.id, kind: 'work', student_id: sid, class_id: st?.class_id ?? null, path, name: fi.name, mime: fi.mime, size: fi.bin.length, note });
    if (error) { console.error(error); await db.storage.from(BUCKET).remove([path]); return json({ ok: false }, 500); }
    // แจ้งครู (ไม่ใส่ชื่อนักเรียนบนหน้าจอล็อก) · รวบไม่เกิน 1 ครั้ง/5 นาทีต่อรายการ
    await pushToPerson(db, 'T:' + e.owner_code, { title: 'ClassKhab · แก้ 0 ร มส.', body: 'มีนักเรียนส่งงาน ' + e.subject + ' เปิดแอปเพื่อตรวจ', url: './?gf=1', tag: 'gf-work' }, 'gfw:' + e.id, 300);
    return json({ ok: true });
  }

  if (b.action === 'work_del') {   // นักเรียนลบงานที่ยังไม่ถูกตรวจ
    if (!sid) return json({ ok: false, error: 'email' }, 403);
    const f = await fileOf(b.fid); if (!f || f.kind !== 'work' || f.student_id !== sid) return json({ ok: false, error: 'gone' }, 404);
    if (f.status !== 'sent') return json({ ok: false, error: 'checked' }, 409);
    await db.storage.from(BUCKET).remove([f.path]); await db.from('grade_fix_files').delete().eq('id', f.id);
    return json({ ok: true });
  }

  if (b.action === 'work_list') {   // ครูเจ้าของรายการดูงานที่ส่งมา
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const e = await entryOf(b.id); if (!e || e.owner_code !== tid) return json({ ok: false, error: 'gone' }, 404);
    const { data, error } = await db.from('grade_fix_files').select('id, student_id, class_id, name, note, status, tnote, created_at, stu_name, stu_no').eq('entry_id', e.id).eq('kind', 'work').order('id', { ascending: false }).limit(1000);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const rs = await resultsOf((data ?? []).map((w) => w.id));
    // ชื่อ + เลขที่ จากรายชื่อนักเรียนของโรงเรียน (student_roster, migration 0083) · ไม่มีเลขที่ = แสดงแค่ชื่อ · งานเก่าที่นักเรียนกรอกชื่อเองยังใช้ได้
    const ros = new Map<string, { name: string; no: number | null }>();
    const sids = [...new Set((data ?? []).map((w) => w.student_id as string))];
    for (let i = 0; i < sids.length; i += 200) { const { data: rr } = await db.from('student_roster').select('student_id, name, no').in('student_id', sids.slice(i, i + 200)); for (const x of rr ?? []) ros.set(x.student_id, { name: x.name, no: x.no }); }
    return json({ ok: true, subject: e.subject, works: (data ?? []).map((w) => ({ id: w.id, student: w.student_id, room: w.class_id, sname: ros.get(w.student_id)?.name ?? w.stu_name ?? null, sno: ros.has(w.student_id) ? ros.get(w.student_id)!.no : w.stu_no ?? null, name: w.name, note: w.note, status: w.status, tnote: w.tnote, at: w.created_at, result: rs.get(w.id) ?? null })) });
  }

  if (b.action === 'result_send') {   // ครูส่งผลการแก้ให้วิชาการ: งานต้อง "ผ่าน" แล้ว · หนึ่งงานหนึ่งผล
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const f = await fileOf(b.fid); if (!f || f.kind !== 'work' || f.owner !== tid) return json({ ok: false, error: 'gone' }, 404);
    if (f.status !== 'ok') return json({ ok: false, error: 'not_ok' }, 409);
    if (!FAIL_KINDS.includes(b.kind) || (b.kind === 'มผ' ? b.grade !== 'ผ' : !GRADES.includes(b.grade))) return json({ ok: false }, 400);
    // นักเรียนหนึ่งคนมีผลที่ยังไม่ยกเลิกได้ผลเดียวต่อวิชา (ส่งหลายไฟล์ก็ส่งผลได้ครั้งเดียว)
    const { count: had } = await db.from('grade_fix_results').select('id', { count: 'exact', head: true }).eq('entry_id', f.entry_id).eq('student_id', f.student_id!).neq('status', 'cancelled');
    if (had) return json({ ok: false, error: 'dup' }, 409);
    const [{ data: st }, { data: t }] = await Promise.all([
      db.from('students').select('class_id').eq('student_id', f.student_id!).maybeSingle(),
      db.from('teachers').select('name').eq('code_id', tid).maybeSingle(),
    ]);
    if (!t || noName(String(t.name))) return json({ ok: false, error: 'need_name' }, 409);   // วิชาการต้องรู้ว่าครูคนไหนส่ง
    const code = (f.subject.match(/[ก-ฮA-Za-z]{1,2}\d{5}/) ?? [null])[0];
    const { data: ins, error } = await db.from('grade_fix_results').insert({
      work_id: f.id, entry_id: f.entry_id, student_id: f.student_id, class_id: st?.class_id ?? null, subject: f.subject, subject_code: code,
      fail_kind: b.kind, grade: b.grade, teacher_code: tid, teacher_name: String(t?.name ?? 'ครู').slice(0, 80),
    }).select('id').single();
    if (error) { if (error.code === '23505') return json({ ok: false, error: 'dup' }, 409); console.error(error); return json({ ok: false }, 500); }
    // ส่งต่อเป็นคำร้องแก้ 0 ร มส. ใน Smart School (หน้ากลุ่มวิชาการ) · ไม่สำเร็จ = ผลยังอยู่ในหน้าวิชาการของ ClassKhab ตามเดิม
    let ss: string = 'off';
    if (ssConfigured()) {
      const when = await ssTerm(b.term === 'cur' ? 'cur' : 'prev');
      if (!when) ss = 'term';
      else {
        const r = await ssWrite(`/students/${encodeURIComponent(f.student_id!)}/grade-petitions`, {
          ...when, subject_code: (code ?? f.subject).slice(0, 20), subject_name: f.subject.slice(0, 150), teacher_name: String(t?.name ?? 'ครู').slice(0, 100),
          grade: b.kind, reason: b.kind === 'มผ' ? 'ครูส่งผลการแก้ผ่าน ClassKhab: ผ่าน (ผ)' : `ครูส่งผลการแก้ผ่าน ClassKhab: ได้เกรด ${b.grade}`, external_id: `ck-r-${ins.id}`,
        });
        ss = r.status === 200 || r.status === 201 ? 'sent' : r.status === 404 ? 'no_student' : 'fail';
        if (ss !== 'sent') console.error('gradefix ss petition', r.status);
      }
    }
    await pushToPerson(db, f.student_id!, { title: 'ClassKhab · แก้ 0 ร มส.', body: 'ครูส่งผลการแก้ ' + f.subject + ' ให้ฝ่ายวิชาการแล้ว', url: './?gf=1', tag: 'gf-result' }, 'gfs:' + f.id, 60);
    return json({ ok: true, ss });
  }

  if (b.action === 'result_cancel') {   // ครูยกเลิกผลที่ส่ง (ได้จนกว่าวิชาการจะลงระบบ)
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const f = await fileOf(b.fid); if (!f || f.kind !== 'work' || f.owner !== tid) return json({ ok: false, error: 'gone' }, 404);
    const { data: cur } = await db.from('grade_fix_results').select('id, student_id').eq('work_id', f.id).eq('teacher_code', tid).eq('status', 'sent').maybeSingle();
    if (!cur) return json({ ok: false, error: 'recorded' }, 409);
    if (ssConfigured()) {   // ยกเลิกคำร้องใน Smart School ด้วย · วิชาการพิจารณาไปแล้ว = ยกเลิกไม่ได้
      const base = `/students/${encodeURIComponent(cur.student_id)}/grade-petitions`;
      const l = await ssFetch(base);
      const p = l.status === 200 ? unwrapList(l.body).find((x) => x?.external_id === `ck-r-${cur.id}`) : null;
      if (p?.id && p.status === 'pending') {
        const c = await ssWrite(`${base}/${p.id}/cancel`, {});
        if (c.status === 422) return json({ ok: false, error: 'recorded' }, 409);
      } else if (p && p.status !== 'cancelled' && p.status !== 'rejected') return json({ ok: false, error: 'recorded' }, 409);
    }
    const { data, error } = await db.from('grade_fix_results').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', cur.id).eq('status', 'sent').select('id');
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return data?.length ? json({ ok: true }) : json({ ok: false, error: 'recorded' }, 409);
  }

  if (b.action === 'work_mark') {   // ครูตรวจ: ผ่าน / ให้แก้ (+ข้อความสั้น)
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const f = await fileOf(b.fid); if (!f || f.kind !== 'work' || f.owner !== tid) return json({ ok: false, error: 'gone' }, 404);
    const st = b.status === 'ok' ? 'ok' : b.status === 'redo' ? 'redo' : b.status === 'sent' ? 'sent' : null;
    if (!st) return json({ ok: false }, 400);
    const tnote = clean(b.tnote, 200) || null;
    if (tnote && checkText(tnote) !== null) return json({ ok: false, error: 'words' }, 422);
    if (st !== 'ok' && (await resultsOf([f.id])).size) return json({ ok: false, error: 'has_result' }, 409);   // ส่งผลให้วิชาการแล้ว ต้องยกเลิกผลก่อน
    const { error } = await db.from('grade_fix_files').update({ status: st, tnote, checked_at: st === 'sent' ? null : new Date().toISOString() }).eq('id', f.id);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    if (st !== 'sent') await pushToPerson(db, f.student_id!, { title: 'ClassKhab · แก้ 0 ร มส.', body: st === 'ok' ? 'ครูตรวจงาน ' + f.subject + ' แล้ว ผ่าน' : 'ครูให้แก้ไขงาน ' + f.subject + ' เปิดแอปเพื่อดู', url: './?gf=1', tag: 'gf-mark' }, 'gfm:' + f.id + ':' + st, 60);
    return json({ ok: true });
  }

  // ครูที่ยังไม่มีชื่อในระบบ ตั้งชื่อตัวเองได้ครั้งเดียว (มีชื่อแล้วแก้ไม่ได้ ต้องให้แอดมินแก้)
  if (b.action === 'setname') {
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const { data: me } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (!me || !noName(String(me.name))) return json({ ok: false, error: 'locked' }, 409);
    const n = clean(b.name, 60).replace(/^(ครู)+\s*/, '');
    if (!/^[฀-๿a-zA-Z. ]{4,60}$/.test(n) || !n.includes(' ')) return json({ ok: false, error: 'format' }, 400);
    if (checkText(n) !== null) return json({ ok: false, error: 'words' }, 422);
    const full = 'ครู' + n;
    const { data: all } = await db.from('teachers').select('name').limit(500);
    if ((all ?? []).some((t) => String(t.name).replace(/\s+/g, '') === full.replace(/\s+/g, ''))) return json({ ok: false, error: 'taken' }, 409);
    const { error } = await db.from('teachers').update({ name: full }).eq('code_id', tid);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  if (!tid && !helper) return json({ ok: false, error: 'role' }, 403);
  const me = tid ? 'T:' + tid : sid!;

  if (b.action === 'save') {
    const subject = clean(b.subject, 60);
    const f = { fix0: clean(b.fix0, 400) || null, fixr: clean(b.fixr, 400) || null, fixms: clean(b.fixms, 400) || null, fixmp: clean(b.fixmp, 400) || null, place: clean(b.place, 120) || null, due: clean(b.due, 60) || null };
    if (!subject || !(f.fix0 || f.fixr || f.fixms || f.fixmp)) return json({ ok: false, error: 'empty' }, 400);
    if ([subject, ...Object.values(f)].some((v) => v && checkText(v) !== null)) return json({ ok: false, error: 'words' }, 422);
    let link: string | null = null;
    if (typeof b.link === 'string' && b.link.trim()) {
      link = okLink(b.link.trim());
      if (!link) return json({ ok: false, error: 'link_host' }, 422);
    }
    const list = await teacherList();
    const owner = b.teacher ? list.find((t) => t.key === b.teacher) : list.find((t) => t.code === tid);
    if (!owner) return json({ ok: false, error: 'teacher' }, 400);
    if (noName(owner.name)) return json({ ok: false, error: 'noname' }, 409);
    const own = !!tid && owner.code === tid;
    if (!own) {
      const { count } = await db.from('grade_fix').select('id', { count: 'exact', head: true }).eq('by_id', me).eq('status', 'pending');
      if ((count ?? 0) >= MAX_PENDING) return json({ ok: false, error: 'rate' }, 429);
    }
    const row = { owner_code: owner.code, teacher_name: owner.name, subject, ...f, link, status: own ? 'approved' : 'pending', by_teacher: own, by_id: me, updated_at: new Date().toISOString() };
    const id = Number(b.id);
    if (own && Number.isInteger(id) && id > 0) {   // ครูแก้ของตัวเอง
      const { data, error } = await db.from('grade_fix').update(row).eq('id', id).eq('owner_code', tid).select('id');
      if (error) { console.error(error); return json({ ok: false }, 500); }
      if (!data?.length) return json({ ok: false }, 404);
      return json({ ok: true, status: row.status });
    }
    const { count } = await db.from('grade_fix').select('id', { count: 'exact', head: true }).eq('owner_code', owner.code);
    if ((count ?? 0) >= MAX_PER_TEACHER + MAX_PENDING) return json({ ok: false, error: 'rate' }, 429);
    const { error } = await db.from('grade_fix').insert(row);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, status: row.status });
  }

  // อนุมัติ/ลบ: เฉพาะครูเจ้าของ
  if (b.action === 'approve' || b.action === 'delete') {
    if (!tid) return json({ ok: false, error: 'role' }, 403);
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    if (b.action === 'delete') {
      const { data: e } = await db.from('grade_fix').select('id').eq('id', id).eq('owner_code', tid).maybeSingle();
      if (e) {
        const { data: fs } = await db.from('grade_fix_files').select('path').eq('entry_id', id); if (fs?.length) await db.storage.from(BUCKET).remove(fs.map((x) => x.path));
        // ผลที่ส่งให้วิชาการแต่ยังไม่ลงระบบ: ยกเลิกไปด้วย (ไม่งั้นค้างโดยที่ครูยกเลิกเองไม่ได้แล้ว)
        await db.from('grade_fix_results').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('entry_id', id).eq('teacher_code', tid).eq('status', 'sent');
      }
    }
    const q = b.action === 'approve'
      ? db.from('grade_fix').update({ status: 'approved', updated_at: new Date().toISOString() }).eq('id', id).eq('owner_code', tid).select('id')
      : db.from('grade_fix').delete().eq('id', id).eq('owner_code', tid).select('id');
    const { data, error } = await q;
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return data?.length ? json({ ok: true }) : json({ ok: false }, 404);
  }

  return json({ ok: false }, 400);
}));
