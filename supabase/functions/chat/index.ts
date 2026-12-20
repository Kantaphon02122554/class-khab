// แชทห้องเดิม (Supabase) · ข้อความแชทห้องย้ายไปเซิร์ฟเวอร์แชท play.classkhab.com แล้ว
// เหลือเฉพาะ: peek (ห้องเปิดไหม + ข้อความแอดมินล่าสุด), nick (ตั้งชื่อในแชทห้อง), admin_list / admin_post (คุยกับแอดมิน)
// list / post / react / report / delete ปิดแล้ว (ตอบ 410 moved) · ตาราง chat_messages เดิมเก็บไว้ ไม่ลบ
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkNick, checkText } from '../_shared/chatfilter.ts';
import { recordStrike } from '../_shared/strikes.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const SLOW_MS = 5000;
const LIST_LIMIT = 60;
const MOVED = ['list', 'post', 'react', 'report', 'delete'];

const anon = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).slice(0, 6)
    .map((x) => x.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (MOVED.includes(b?.action)) return json({ ok: false, error: 'moved' }, 410);

  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const dev = typeof b.device === 'string' && /^[a-z0-9]{16,64}$/.test(b.device) ? b.device : null;
  if (!dev) return json({ ok: false, error: 'device' }, 400);
  const sid = await studentOf(db, b.sid, classId);
  const me = await anon(sid ? `${classId}|s:${sid}` : `${classId}|${dev}`);

  const [{ data: room }, { data: member }, { data: ban }] = await Promise.all([
    db.from('chat_rooms').select('enabled').eq('class_id', classId).maybeSingle(),
    db.from('chat_members').select('nick').eq('class_id', classId).eq('poster', me).maybeSingle(),
    db.from('chat_bans').select('until').eq('class_id', classId).eq('poster', me).maybeSingle(),
  ]);
  const enabled = !!room?.enabled;
  const banned = !!ban && new Date(ban.until).getTime() > Date.now();

  const adminLast = async () => {
    const { data } = await db.from('admin_chat').select('id').eq('class_id', classId).eq('thread', me).eq('from_admin', true)
      .order('id', { ascending: false }).limit(1).maybeSingle();
    return data?.id ?? 0;
  };

  if (b.action === 'peek') return json({ ok: true, enabled, admin_last: enabled ? await adminLast() : 0 });

  if (b.action === 'admin_list') {
    if (!enabled) return json({ ok: true, enabled: false });
    const after = Number.isInteger(b.after) && b.after > 0 ? b.after : 0;
    let q = db.from('admin_chat').select('id, from_admin, body, created_at').eq('class_id', classId).eq('thread', me);
    q = after ? q.gt('id', after).order('id', { ascending: true }).limit(100) : q.order('id', { ascending: false }).limit(LIST_LIMIT);
    const { data, error } = await q;
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const rows = after ? (data ?? []) : (data ?? []).reverse();
    return json({ ok: true, enabled: true, banned, items: rows.map((r) => ({ id: r.id, from_admin: r.from_admin, body: r.body, created_at: r.created_at })), last: rows.length ? rows[rows.length - 1].id : after });
  }

  if (!enabled) return json({ ok: false, error: 'closed' }, 403);
  if (banned) return json({ ok: false, error: 'banned' }, 403);

  const rejectText = async (bad: string) => {
    if (bad !== 'word') return json({ ok: false, error: 'filter_' + bad }, 422);
    const st = await recordStrike(db, classId, me).catch((e) => { console.error(e); return null; });
    if (st?.ban) return json({ ok: false, error: 'banned', hours: st.hours, auto: true }, 403);
    return json({ ok: false, error: 'filter_word', left: st?.left }, 422);
  };

  if (b.action === 'admin_post') {
    const body = typeof b.body === 'string' ? b.body.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    const bad = checkText(body);
    if (bad) return await rejectText(bad);
    const now = Date.now();
    const [{ data: last }, { count }] = await Promise.all([
      db.from('admin_chat').select('created_at').eq('class_id', classId).eq('thread', me).eq('from_admin', false).order('id', { ascending: false }).limit(1).maybeSingle(),
      db.from('admin_chat').select('id', { count: 'exact', head: true }).eq('class_id', classId).eq('thread', me).eq('from_admin', false).gte('created_at', new Date(now - 600_000).toISOString()),
    ]);
    if (last && now - new Date(last.created_at).getTime() < SLOW_MS) return json({ ok: false, error: 'slow' }, 429);
    if ((count ?? 0) >= 20) return json({ ok: false, error: 'rate' }, 429);
    const { data, error } = await db.from('admin_chat').insert({ class_id: classId, thread: me, from_admin: false, body, student_id: sid }).select('id').single();
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, id: data.id });
  }

  if (b.action === 'nick') {
    if (member) return json({ ok: true, nick: member.nick });
    const nick = typeof b.nick === 'string' ? b.nick.replace(/\s+/g, ' ').trim() : '';
    const bad = checkNick(nick);
    if (bad) return json({ ok: false, error: 'nick_' + bad }, 422);
    const { error } = await db.from('chat_members').insert({ class_id: classId, poster: me, nick, student_id: sid });
    if (error) {
      if (error.code === '23505') return json({ ok: false, error: 'nick_taken' }, 409);
      console.error(error); return json({ ok: false }, 500);
    }
    return json({ ok: true, nick });
  }

  return json({ ok: false }, 400);
});
