import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText, checkNick } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { avatarsFor } from '../_shared/avatars.ts';
import { teacherHead, cut, PUSH_TITLE_MAX, PUSH_BODY_MAX } from '../_shared/notify.ts';
import { sendPush } from '../_shared/push.ts';

// ควิซจากครู: ครูสร้างควิซปรนัย (2–4 ตัวเลือก, 1–20 ข้อ) ให้ห้องที่เลือก นักเรียนเล่นทีละข้อแบบจับเวลา คะแนนตรวจที่เซิร์ฟเวอร์
// ครู: {action:'create'|'mine'|'results'|'close'|'delete'|'mode'|'link'|'announce', ttoken, tname?, ...}   นักเรียน: {action:'list'|'start'|'ready'|'answer'|'review'|'board', token, sid, id, nick?, ...}
// โหมด (migration 0069): normal = แบบเดิม กดปุ่มตอบ มีโบนัสความเร็ว · walk = เดินเข้าโซนคำตอบในแผนที่ 3 มิติ (map.html?quiz=ID) ตอบเมื่อหมดเวลา
//   ข้อละ 100 + โบนัสตอบเร็วสูงสุด 50 โดยไม่นับเวลาเดิน: WALK_FREE วินาทีแรกได้โบนัสเต็ม (พอเดินไปโซนไกลสุด) แล้วค่อยลดถึง 0 ตอนหมดเวลา ใช้กติกาเดียวกันทั้งคนที่เดินและคนที่กดปุ่มแทน · คำถาม/คะแนน/อันดับ ใช้ quiz_attempts เดียวกัน · เปลี่ยนโหมดได้จนกว่าจะมีคนเริ่มเล่น
// จับเวลา: เวลาข้อหนึ่งเริ่มนับใหม่ได้ครั้งเดียว (ready_idx) ผ่าน ready (หน้าเว็บใหม่ขอข้อถัดไปเมื่อพร้อมแสดง ไม่กินเวลาอ่านเฉลย) หรือ start (เปิดควิซต่อ)
//   หน้าเว็บที่ส่ง defer:true ตอนตอบ จะไม่ได้ข้อถัดไปในคำตอบ ต้องขอด้วย ready (ไม่เห็นคำถามก่อนเริ่มจับเวลา)
// ป้องกัน: คำถาม/ตัวเลือก/คำอธิบายผ่านตัวกรอง (ไม่มีลิงก์/เบอร์/คำหยาบ) · ครูมีควิซที่ยังเปิดได้ไม่เกิน 15 และสร้างได้ไม่เกิน 10/24 ชม.
// · นักเรียนต้องล็อกอินอีเมลโรงเรียน (sid) และอยู่ในห้องที่ครูเลือก · เล่นที่นับคะแนนได้ครั้งเดียวต่อควิซ (primary key) · เฉลยส่งหลังตอบแต่ละข้อเท่านั้น
// · ตอบเกินเวลา (+3 วินาทีเผื่อเน็ต) นับว่าผิด · กันตอบซ้ำ/ข้ามข้อด้วย idx (อัปเดตแบบมีเงื่อนไข) · เก็บเลขประจำตัวเท่านั้น ไม่มีชื่อนักเรียน
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
// PostgREST ตัดผลที่ 1,000 แถวเสมอ (.limit(3000) ไม่มีผล) → ดึงทีละหน้า · ควิซ 30 ห้องมีนักเรียนได้ ~1,200 คน (แก้ 14 ธ.ค. 2569)
// deno-lint-ignore no-explicit-any
async function pageAll<T = any>(mk: () => any, max = 6000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await mk().range(from, from + 999);
    if (error) { console.error('pageAll', error); break; }
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const MAX_OPEN = 15, MAX_CREATE_PER_DAY = 10, MAX_Q = 20, MAX_CLASSES = 30, GRACE = 3, WALK_FREE = 5;   // WALK_FREE: วินาทีที่ไม่นับในโหมดเดิน (เดินจากจุดเริ่มถึงโซนไกลสุด ~3 วิ + เผื่อเลี้ยว)
const MODES = ['normal', 'walk'];
const ANNOUNCE_GAP_H = 6;   // แจ้งผลควิซเดิมซ้ำได้ทุก 6 ชม.
// ลิงก์แนบควิซ: https และโดเมนเดียวกับคลังชีท (study)
const LINK_HOSTS = ['drive.google.com', 'docs.google.com', 'sites.google.com', 'youtube.com', 'youtu.be', 'canva.com', 'notion.so', 'notion.site', 'quizlet.com', 'wordwall.net', 'niets.or.th', 'mytcas.com'];
function okLink(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    const s = u.toString();
    return s.length <= 300 && LINK_HOSTS.some((x) => h === x || h.endsWith('.' + x)) ? s : null;
  } catch { return null; }
}
// '' = ไม่มีลิงก์ · null = ลิงก์ไม่ผ่าน
const linkOf = (v: unknown): string | null => { const t = typeof v === 'string' ? v.trim() : ''; return t ? okLink(t) : ''; };
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const bkkToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

type Q = { q: string; o: string[]; a: number; why?: string };
// ส่งให้นักเรียน: ไม่มีเฉลย
const pub = (qs: Q[], i: number) => ({ i, total: qs.length, q: qs[i].q, o: qs[i].o });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const today = bkkToday();

  // ================= ครู =================
  if (typeof b?.ttoken === 'string') {
    const tid = await verifyTeacherToken(b.ttoken);
    if (!tid) return json({ ok: false, error: 'auth' }, 401);
    const { data: t } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    const teacherName = teacherDisplayName(String(t.name).replace(/\s+/g, ' ').trim(), clean(b.tname, 20), checkText);

    if (b.action === 'create') {
      const title = clean(b.title, 60), subject = clean(b.subject, 30);
      if (title.length < 2) return json({ ok: false, error: 'title' }, 422);
      const per = Number(b.per_q_secs ?? 20);
      if (!Number.isInteger(per) || per < 10 || per > 60) return json({ ok: false, error: 'time' }, 422);
      let openUntil: string | null = null;
      if (b.open_until) {
        const d = String(b.open_until);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < today || d > addDays(today, 60)) return json({ ok: false, error: 'date' }, 422);
        openUntil = d;
      }
      const classes: string[] = Array.isArray(b.classes) ? [...new Set<string>(b.classes.map((c: unknown) => clean(c, 20)).filter(Boolean))].slice(0, MAX_CLASSES) : [];
      if (!classes.length) return json({ ok: false, error: 'classes' }, 422);
      const { data: found } = await db.from('classes').select('id').in('id', classes);
      if ((found ?? []).length !== classes.length) return json({ ok: false, error: 'classes' }, 422);
      if (!Array.isArray(b.questions) || b.questions.length < 1 || b.questions.length > MAX_Q) return json({ ok: false, error: 'questions' }, 422);
      const questions: Q[] = [];
      for (const x of b.questions) {
        const q = clean(x?.q, 150), why = clean(x?.why, 100);
        const o = Array.isArray(x?.o) ? x.o.map((s: unknown) => clean(s, 60)) : [];
        const a = Number(x?.a);
        if (q.length < 3 || o.length < 2 || o.length > 4 || o.some((s: string) => !s) || !Number.isInteger(a) || a < 0 || a >= o.length) return json({ ok: false, error: 'questions' }, 422);
        if (new Set(o).size !== o.length) return json({ ok: false, error: 'dup_option' }, 422);
        for (const s of [q, why, ...o]) if (s) { const bad = checkText(s); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }
        questions.push({ q, o, a, ...(why ? { why } : {}) });
      }
      for (const s of [title, subject]) if (s) { const bad = checkText(s); if (bad) return json({ ok: false, error: 'filter_' + bad }, 422); }
      const mode = MODES.includes(b.mode) ? b.mode : 'normal';
      const link = linkOf(b.link);
      if (link === null) return json({ ok: false, error: 'link_host' }, 422);
      const { count: openN } = await db.from('quizzes').select('id', { count: 'exact', head: true }).eq('teacher_id', tid).eq('closed', false);
      if ((openN ?? 0) >= MAX_OPEN) return json({ ok: false, error: 'too_many' }, 429);
      const { count: dayN } = await db.from('quizzes').select('id', { count: 'exact', head: true }).eq('teacher_id', tid).gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
      if ((dayN ?? 0) >= MAX_CREATE_PER_DAY) return json({ ok: false, error: 'rate' }, 429);
      const { data: row, error } = await db.from('quizzes').insert({ teacher_id: tid, teacher_name: teacherName, title, subject: subject || null, classes, questions, per_q_secs: per, open_until: openUntil, mode, link: link || null }).select('id').single();
      if (error) { console.error(error); return json({ ok: false }, 500); }
      return json({ ok: true, id: row.id });
    }

    if (b.action === 'mine') {
      const { data } = await db.from('quizzes').select('id, title, subject, classes, per_q_secs, open_until, closed, created_at, questions, mode, link, announced_at').eq('teacher_id', tid).order('id', { ascending: false }).limit(30);
      const ids = (data ?? []).map((x) => x.id);
      const at = ids.length ? await pageAll(() => db.from('quiz_attempts').select('quiz_id, score, finished_at').in('quiz_id', ids).order('quiz_id').order('student_id')) : [];
      const items = (data ?? []).map((x) => {
        const mine = (at ?? []).filter((a) => a.quiz_id === x.id), done = mine.filter((a) => a.finished_at);
        return { id: x.id, title: x.title, subject: x.subject, classes: x.classes, n: (x.questions as Q[]).length, per_q_secs: x.per_q_secs, open_until: x.open_until, closed: x.closed, mode: x.mode ?? 'normal', link: x.link ?? null, announced_at: x.announced_at ?? null, started: mine.length, finished: done.length, avg: done.length ? Math.round(done.reduce((s, a) => s + a.score, 0) / done.length) : 0 };
      });
      return json({ ok: true, items });
    }

    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: qz } = await db.from('quizzes').select('id, teacher_id, title, subject, teacher_name, classes, questions, closed, mode, announced_at').eq('id', id).maybeSingle();
    if (!qz || qz.teacher_id !== tid) return json({ ok: false, error: 'gone' }, 404);

    if (b.action === 'close') {   // ปิด/เปิดควิซ
      await db.from('quizzes').update({ closed: b.closed !== false }).eq('id', id);
      return json({ ok: true });
    }

    if (b.action === 'delete') {   // ลบควิซถาวร (quiz_attempts ถูกลบตามด้วย ON DELETE CASCADE) เฉพาะควิซของตัวเอง (ตรวจ teacher_id แล้วด้านบน)
      const { error } = await db.from('quizzes').delete().eq('id', id).eq('teacher_id', tid);
      if (error) { console.error(error); return json({ ok: false }, 500); }
      return json({ ok: true });
    }

    if (b.action === 'mode') {   // เปลี่ยนโหมด ปกติ ↔ เดินในแผนที่ ได้จนกว่าจะมีนักเรียนเริ่มเล่น (คะแนนในควิซเดียวกันต้องคิดแบบเดียวกัน)
      const mode = MODES.includes(b.mode) ? b.mode : null;
      if (!mode) return json({ ok: false }, 400);
      const { count } = await db.from('quiz_attempts').select('quiz_id', { count: 'exact', head: true }).eq('quiz_id', id);
      if ((count ?? 0) > 0 && mode !== qz.mode) return json({ ok: false, error: 'mode_locked' }, 409);
      await db.from('quizzes').update({ mode }).eq('id', id);
      return json({ ok: true, mode });
    }

    if (b.action === 'link') {   // เพิ่ม/แก้/ลบ ลิงก์แนบ (ค่าว่าง = ลบ)
      const link = linkOf(b.link);
      if (link === null) return json({ ok: false, error: 'link_host' }, 422);
      await db.from('quizzes').update({ link: link || null }).eq('id', id);
      return json({ ok: true, link: link || null });
    }

    if (b.action === 'announce') {   // "แจ้งผลให้นักเรียน": push ถึงคนที่เล่นจบ (ไม่ใส่คะแนนในข้อความ เพราะขึ้นบนหน้าจอล็อก)
      if (qz.announced_at && Date.now() - Date.parse(qz.announced_at) < ANNOUNCE_GAP_H * 3_600_000) return json({ ok: false, error: 'announce_rate' }, 429);
      const done = await pageAll(() => db.from('quiz_attempts').select('student_id').eq('quiz_id', id).not('finished_at', 'is', null).order('student_id'));
      const who = [...new Set((done ?? []).map((a) => a.student_id as string))];
      if (!who.length) return json({ ok: false, error: 'nobody' }, 409);
      await db.from('quizzes').update({ announced_at: new Date().toISOString() }).eq('id', id);
      const note = { kind: 'quiz' as const, title: teacherHead(qz.teacher_name ?? teacherName, qz.subject), body: `ประกาศผลควิซ หัวข้อ ${qz.title} แล้ว กดดูคะแนนและอันดับในแอป`, url: `./?quiz=${id}`, tag: `quiz-${id}` };
      let sent = 0;
      try {
        for (let i = 0; i < who.length; i += 300) {
          const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').in('student_id', who.slice(i, i + 300));
          if (subs?.length) { const r = await sendPush(db, subs, { title: cut(note.title, PUSH_TITLE_MAX), body: cut(note.body, PUSH_BODY_MAX), url: note.url, tag: note.tag }); sent += r?.sent ?? 0; }
        }
      } catch (e) { console.error('quiz announce push', String(e).slice(0, 120)); }
      return json({ ok: true, notified: who.length, devices: sent });
    }

    if (b.action === 'results') {
      const qs = qz.questions as Q[];
      const at = await pageAll(() => db.from('quiz_attempts').select('student_id, class_id, score, correct, answers, finished_at, mode').eq('quiz_id', id).order('score', { ascending: false }).order('student_id'));
      const all = at ?? [], rows = all.filter((a) => a.finished_at);
      const perQ = qs.map((x, i) => ({ q: x.q, correct: rows.filter((a) => a.answers?.[i]?.ok).length, n: rows.length }));
      // รายชื่อทั้งห้องที่เลือก: ยังไม่เล่น / กำลังเล่น / จบแล้ว (เลขประจำตัวเท่านั้น ไม่มีชื่อ)
      const st = await pageAll(() => db.from('students').select('student_id, class_id').in('class_id', (qz.classes as string[]) ?? []).order('student_id'));
      const byId = new Map(all.map((a) => [a.student_id as string, a]));
      const roster = (st ?? []).map((s) => {
        const a = byId.get(s.student_id as string);
        return { sid: s.student_id, room: s.class_id, state: !a ? 'new' : a.finished_at ? 'done' : 'playing', score: a?.score ?? 0, correct: a?.correct ?? 0, mode: a?.mode ?? null };
      }).sort((x, y) => String(x.room).localeCompare(String(y.room), 'th', { numeric: true }) || String(x.sid).localeCompare(String(y.sid)));
      return json({ ok: true, title: qz.title, mode: qz.mode ?? 'normal', total: qs.length, started: all.length, finished: rows.length, announced_at: qz.announced_at ?? null, perQ,
        rows: rows.slice(0, 200).map((a) => ({ sid: a.student_id, room: a.class_id, score: a.score, correct: a.correct, mode: a.mode ?? null })), roster });
    }
    return json({ ok: false }, 400);
  }

  // ================= นักเรียน =================
  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'login' }, 401);

  if (b.action === 'list') {
    const { data } = await db.from('quizzes').select('id, title, subject, teacher_name, per_q_secs, open_until, questions, mode, link').contains('classes', [classId]).eq('closed', false).order('id', { ascending: false }).limit(30);
    const live = (data ?? []).filter((x) => !x.open_until || x.open_until >= today);
    const ids = live.map((x) => x.id);
    const { data: at } = ids.length ? await db.from('quiz_attempts').select('quiz_id, score, correct, idx, finished_at').eq('student_id', sid).in('quiz_id', ids) : { data: [] };
    return json({ ok: true, items: live.map((x) => {
      const a = (at ?? []).find((y) => y.quiz_id === x.id), n = (x.questions as Q[]).length;
      return { id: x.id, title: x.title, subject: x.subject, teacher: x.teacher_name, n, per_q_secs: x.per_q_secs, open_until: x.open_until, mode: x.mode ?? 'normal', link: x.link ?? null, state: !a ? 'new' : a.finished_at ? 'done' : 'playing', score: a?.score ?? 0, correct: a?.correct ?? 0 };
    }) });
  }

  const id = Number(b.id);
  if (!Number.isInteger(id)) return json({ ok: false }, 400);
  const { data: qz } = await db.from('quizzes').select('id, classes, questions, per_q_secs, open_until, closed, mode, link').eq('id', id).maybeSingle();
  if (!qz || !(qz.classes as string[]).includes(classId)) return json({ ok: false, error: 'gone' }, 404);
  const qs = qz.questions as Q[], per = qz.per_q_secs as number, mode = (qz.mode as string) ?? 'normal';
  // เวลาที่เหลือของข้อปัจจุบันตามนาฬิกาเซิร์ฟเวอร์ (วินาที)
  const leftOf = (startedAt: string) => Math.max(0, Math.round((per - (Date.now() - Date.parse(startedAt)) / 1000) * 10) / 10);
  const { data: cur } = await db.from('quiz_attempts').select('*').eq('quiz_id', id).eq('student_id', sid).maybeSingle();

  if (b.action === 'start') {
    if (cur?.finished_at) return json({ ok: true, done: true, score: cur.score, correct: cur.correct, total: qs.length });
    if (qz.closed || (qz.open_until && qz.open_until < today)) return json({ ok: false, error: 'closed' }, 403);
    // ชื่อเล่นจากโปรไฟล์ของนักเรียน (ไว้แสดงในอันดับห้อง) ผ่านตัวกรองคำ/ลิงก์/เบอร์ ไม่ผ่าน = ไม่แสดงชื่อ
    // หน้าเว็บเป็นคนส่งชื่อเล่นมา (เซิร์ฟเวอร์ไม่มีชื่อเล่นของนักเรียนเก็บไว้) จึงคุมที่เซิร์ฟเวอร์ด้วยกฎชื่อเล่นเดียวกับแชต (checkNick: ห้ามชื่อที่ทำให้เข้าใจว่าเป็นครู/แอดมิน)
    // และห้ามซ้ำกับคนอื่นในควิซ+ห้องเดียวกัน กันสวมชื่อเพื่อนบนอันดับ ถ้าไม่ผ่านจะขึ้น "ไม่ระบุชื่อ"
    const nk = clean(b.nick, 16);
    let nick: string | null = nk && checkNick(nk) === null ? nk : null;
    if (nick) {
      const { data: dup } = await db.from('quiz_attempts').select('student_id').eq('quiz_id', id).eq('class_id', classId).ilike('nick', nick).neq('student_id', sid).limit(1);
      if (dup?.length) nick = null;
    }
    const play = b.play === 'walk' && mode === 'walk' ? 'walk' : 'normal';
    if (!cur) {
      const { error } = await db.from('quiz_attempts').insert({ quiz_id: id, student_id: sid, class_id: classId, nick, mode: play, ready_idx: 0 });
      if (error && (error as { code?: string }).code !== '23505') { console.error(error); return json({ ok: false }, 500); }
      if (!error) return json({ ok: true, per, mode, score: 0, left: per, question: pub(qs, 0) });
      // เปิดพร้อมกันสองครั้ง: ใช้แถวที่อีกคำขอสร้างไว้ (ไม่เริ่มเวลาใหม่)
      const { data: row } = await db.from('quiz_attempts').select('idx, score, q_started_at').eq('quiz_id', id).eq('student_id', sid).maybeSingle();
      if (!row) return json({ ok: false }, 500);
      return json({ ok: true, per, mode, score: row.score, left: leftOf(row.q_started_at), question: pub(qs, row.idx) });
    }
    // เล่นต่อ: เริ่มจับเวลาข้อปัจจุบันใหม่ได้ครั้งเดียวต่อข้อ (กันเปิดใหม่ซ้ำๆ เพื่อขอเวลาคิดเพิ่ม) ถ้าใช้ไปแล้ว เวลาเดินต่อจากเดิม
    const { data: reset } = await db.from('quiz_attempts').update({ q_started_at: new Date().toISOString(), ready_idx: cur.idx, ...(nick ? { nick } : {}) })
      .eq('quiz_id', id).eq('student_id', sid).eq('idx', cur.idx).or(`ready_idx.is.null,ready_idx.lt.${cur.idx}`).select('idx').maybeSingle();
    if (!reset && nick) await db.from('quiz_attempts').update({ nick }).eq('quiz_id', id).eq('student_id', sid);
    return json({ ok: true, per, mode, score: cur.score, left: reset ? per : leftOf(cur.q_started_at), question: pub(qs, cur.idx) });
  }

  if (b.action === 'ready') {   // ขอข้อถัดไปเมื่อหน้าเว็บพร้อมแสดง (หลังดูเฉลยข้อก่อน) → เริ่มจับเวลาข้อนี้ใหม่ ครั้งเดียวต่อข้อ
    if (!cur || cur.finished_at) return json({ ok: false, error: 'order' }, 409);
    const q = Number(b.q);
    if (!Number.isInteger(q) || q !== cur.idx) return json({ ok: false, error: 'order' }, 409);
    const { data: reset } = await db.from('quiz_attempts').update({ q_started_at: new Date().toISOString(), ready_idx: q })
      .eq('quiz_id', id).eq('student_id', sid).eq('idx', q).or(`ready_idx.is.null,ready_idx.lt.${q}`).select('idx').maybeSingle();
    return json({ ok: true, per, mode, score: cur.score, left: reset ? per : leftOf(cur.q_started_at), question: pub(qs, q) });
  }

  if (b.action === 'answer') {
    if (!cur || cur.finished_at) return json({ ok: false, error: 'order' }, 409);
    const q = Number(b.q);
    if (!Number.isInteger(q) || q !== cur.idx) return json({ ok: false, error: 'order' }, 409);
    const el = (Date.now() - Date.parse(cur.q_started_at)) / 1000;
    const choice = Number.isInteger(b.choice) ? Number(b.choice) : -1;
    const right = qs[q].a, inTime = el <= per + GRACE, ok = inTime && choice === right;
    // 100 + โบนัสความเร็วสูงสุด 50 · โหมดเดิน: ไม่นับ WALK_FREE วินาทีแรก (เวลาเดินไปโซน) แล้วค่อยลด · โหมดปกติแบบเดิม
    const free = mode === 'walk' ? Math.min(WALK_FREE, per / 2) : 0;
    const gain = ok ? 100 + Math.max(0, Math.min(50, Math.round(50 * (1 - Math.max(0, el - free) / (per - free))))) : 0;
    const last = q + 1 >= qs.length, now = new Date().toISOString();
    const answers = [...(cur.answers ?? []), { c: choice, t: Math.round(el * 10) / 10, ok }];
    // ส่งข้อถัดไปพร้อมคำตอบ (หน้าเว็บเก่า) = เริ่มจับเวลาข้อนั้นแล้ว ห้าม ready/start รีเซ็ตซ้ำ (กันดูโจทย์ก่อนแล้วขอเวลาใหม่เอาโบนัสเต็ม · แก้ 14 ธ.ค. 2569)
    const sentNext = !last && b.defer !== true;
    const { data: upd } = await db.from('quiz_attempts').update({ idx: q + 1, score: cur.score + gain, correct: cur.correct + (ok ? 1 : 0), answers, q_started_at: now, finished_at: last ? now : null, ...(sentNext ? { ready_idx: q + 1 } : {}) })
      .eq('quiz_id', id).eq('student_id', sid).eq('idx', q).select('score').maybeSingle();
    if (!upd) return json({ ok: false, error: 'order' }, 409);
    // defer = หน้าเว็บใหม่: ไม่ส่งข้อถัดไปมาก่อน (ขอด้วย ready ตอนพร้อม) · หน้าเว็บเก่าได้ next เหมือนเดิม
    return json({ ok: true, correct: ok, late: !inTime, right, why: qs[q].why ?? null, gain, score: cur.score + gain, done: last, total: qs.length, correctCount: cur.correct + (ok ? 1 : 0), next: last || b.defer === true ? null : pub(qs, q + 1) });
  }

  if (b.action === 'board') {   // อันดับในห้อง: เห็นได้หลังตัวเองเล่นจบ · 5 อันดับแรก (ชื่อเล่น+รูป) + อันดับของตัวเอง · คะแนนเท่ากันใครจบก่อนได้อันดับดีกว่า
    if (!cur?.finished_at) return json({ ok: false, error: 'order' }, 403);
    const { data: rows } = await db.from('quiz_attempts').select('student_id, nick, score, correct, finished_at').eq('quiz_id', id).eq('class_id', classId)
      .not('finished_at', 'is', null).order('score', { ascending: false }).order('finished_at', { ascending: true }).limit(300);
    const list = rows ?? [], top = list.slice(0, 5), avas = await avatarsFor(db, top.map((r) => r.student_id));
    return json({ ok: true, total: list.length, myRank: list.findIndex((r) => r.student_id === sid) + 1, n: qs.length,
      top: top.map((r, i) => ({ rank: i + 1, nick: r.nick || 'ไม่ระบุชื่อ', score: r.score, correct: r.correct, me: r.student_id === sid, ava: avas.get(r.student_id) ?? null })) });
  }

  if (b.action === 'review') {   // ดูเฉลยหลังเล่นจบเท่านั้น
    if (!cur?.finished_at) return json({ ok: false, error: 'order' }, 403);
    return json({ ok: true, score: cur.score, correct: cur.correct, total: qs.length, mode, link: qz.link ?? null, review: qs.map((x, i) => ({ q: x.q, o: x.o, a: x.a, mine: cur.answers?.[i]?.c ?? -1, ok: !!cur.answers?.[i]?.ok, why: x.why ?? null })) });
  }
  return json({ ok: false }, 400);
});
