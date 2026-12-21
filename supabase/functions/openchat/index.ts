// โอเพ่นแชท / ห้องครู เดิม (Supabase) · ข้อความย้ายไปเซิร์ฟเวอร์แชท play.classkhab.com แล้ว
// เหลือเฉพาะด่านเข้า: peek (เปิดไหม/ผ่านกติกาหรือยัง), join (ตอบคำถามทบทวน + ตั้งชื่อเล่น), rename (เปลี่ยนชื่อเล่น), tpeek (ห้องครูเปิดไหม)
// list / post / react / report / delete และ tlist / tpost / treact / tdelete / treport ปิดแล้ว (ตอบ 410 moved)
// ตาราง open_* และ tchat_* เดิมเก็บไว้ ไม่ลบ
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkNick, checkText } from '../_shared/chatfilter.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const RULES_V = 1;                  // เปลี่ยนเลขเมื่อแก้กติกา แล้วทุกคนต้องยอมรับใหม่
const QUIZ_ANSWERS = [1, 0, 2];     // เฉลยคำถามทบทวน 3 ข้อ (ข้อความคำถามอยู่ที่หน้าเว็บ)
const RENAME_GAP = 7 * 86400_000;   // เปลี่ยนชื่อเล่นได้ 7 วันครั้ง กันเปลี่ยนชื่อหนีหรือปลอมเป็นคนอื่นบ่อยๆ
const MOVED = ['list', 'post', 'react', 'report', 'delete', 'tlist', 'tpost', 'treact', 'tdelete', 'treport'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (MOVED.includes(b?.action)) return json({ ok: false, error: 'moved' }, 410);

  // ครู: โทเค็นครู (ไม่มีห้อง/เลขประจำตัว) | นักเรียน: โทเค็นห้อง + sid
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  let teacher: { id: string; nick: string } | null = null;
  let classId: string | null = null;
  if (tid) {
    const { data: t } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    const full = String(t.name).replace(/\s+/g, ' ').trim();
    const tn = typeof b.tname === 'string' ? b.tname.replace(/\s+/g, ' ').trim().slice(0, 20) : '';
    const tnOk = tn.length >= 1 && checkText(tn) === null ? tn : '';
    teacher = { id: tid, nick: tnOk || (full === 'ครู' ? 'ครู' : 'ครู' + (full.split(' ')[0] ?? '')) };
  } else {
    classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
  }

  if (b.action === 'tpeek') {
    if (!teacher) return json({ ok: false, error: 'teachers_only' }, 403);
    const { data: st } = await db.from('open_settings').select('enabled').eq('id', 'teachers').maybeSingle();
    return json({ ok: true, enabled: !!st?.enabled });
  }

  const [{ data: st }, studentSid] = await Promise.all([
    db.from('open_settings').select('enabled').eq('id', 'main').maybeSingle(),
    classId ? studentOf(db, b.sid, classId) : Promise.resolve(null),
  ]);
  if (!st?.enabled) return json({ ok: true, enabled: false });
  const sid = teacher ? 'T:' + teacher.id : studentSid;
  if (!sid) return json({ ok: true, enabled: true, need_email_login: true });

  const [{ data: memberRow }, { data: ban }] = await Promise.all([
    teacher ? Promise.resolve({ data: null }) : db.from('open_members').select('nick, rules_v, nick_changed_at').eq('student_id', sid).maybeSingle(),
    db.from('open_bans').select('until').eq('student_id', sid).maybeSingle(),
  ]);
  const member: { nick: string; rules_v: number; nick_changed_at?: string | null } | null = teacher ? { nick: teacher.nick, rules_v: RULES_V } : memberRow;
  const banned = !!ban && new Date(ban.until).getTime() > Date.now();
  const joined = !!member && member.rules_v >= RULES_V;

  const renameAt = member?.nick_changed_at ? new Date(member.nick_changed_at).getTime() + RENAME_GAP : 0;   // เวลาที่เปลี่ยนชื่อได้อีกครั้ง (0 = ได้เลย)
  const renameOk = renameAt > Date.now() ? renameAt : 0;

  if (b.action === 'peek') return json({ ok: true, enabled: true, joined, nick: member?.nick ?? null, banned, rules_v: RULES_V, rename_at: teacher ? null : renameOk });

  if (b.action === 'rename') {
    if (teacher) return json({ ok: false, error: 'teacher_profile' }, 403);   // ครูใช้ชื่อจากโปรไฟล์
    if (!member || !joined) return json({ ok: false, error: 'join_needed' }, 403);
    if (banned) return json({ ok: false, error: 'banned' }, 403);
    const nick = typeof b.nick === 'string' ? b.nick.replace(/\s+/g, ' ').trim() : '';
    if (nick === member.nick) return json({ ok: true, nick, rename_at: renameOk });
    if (renameOk) return json({ ok: false, error: 'rename_wait', rename_at: renameOk }, 429);
    const bad = checkNick(nick);
    if (bad) return json({ ok: false, error: 'nick_' + bad }, 422);
    const now = new Date();
    const { error } = await db.from('open_members').update({ nick, nick_changed_at: now.toISOString() }).eq('student_id', sid);
    if (error) {
      if (error.code === '23505') return json({ ok: false, error: 'nick_taken' }, 409);
      console.error(error); return json({ ok: false }, 500);
    }
    const { error: le } = await db.from('open_nick_log').insert({ student_id: sid, old_nick: member.nick, new_nick: nick, changed_at: now.toISOString() });
    if (le) console.error(le);
    return json({ ok: true, nick, rename_at: now.getTime() + RENAME_GAP });
  }

  if (b.action === 'join') {
    if (banned) return json({ ok: false, error: 'banned' }, 403);
    const q = Array.isArray(b.quiz) ? b.quiz : [];
    if (q.length !== QUIZ_ANSWERS.length || q.some((a: unknown, i: number) => a !== QUIZ_ANSWERS[i])) return json({ ok: false, error: 'quiz' }, 422);
    if (b.agree !== true) return json({ ok: false, error: 'agree' }, 422);
    if (member) {
      await db.from('open_members').update({ rules_v: RULES_V, agreed_at: new Date().toISOString() }).eq('student_id', sid);
      return json({ ok: true, nick: member.nick });
    }
    const nick = typeof b.nick === 'string' ? b.nick.replace(/\s+/g, ' ').trim() : '';
    const bad = checkNick(nick);
    if (bad) return json({ ok: false, error: 'nick_' + bad }, 422);
    const { error } = await db.from('open_members').insert({ student_id: sid, nick, rules_v: RULES_V });
    if (error) {
      if (error.code === '23505') return json({ ok: false, error: 'nick_taken' }, 409);
      console.error(error); return json({ ok: false }, 500);
    }
    return json({ ok: true, nick });
  }

  return json({ ok: false }, 400);
});
