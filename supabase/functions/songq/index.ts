import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';

// คิวเพลงรวม (ปันขอ 20 ธ.ค. 2569): อัลบั้มพิเศษแบบเปิดเพลงในรถทัวร์/ในงาน
// เจ้าของสร้างคิว ได้รหัส 6 ตัว → เพื่อนที่มีรหัสเข้ามาใส่เพลงต่อท้ายคิว → เครื่องเจ้าของเปิดเพลงตามคิว เล่นจบแล้วลบเพลงนั้นออก
// {action:'create'|'get'|'add'|'remove'|'close'|'mine', token, sid | ttoken, ...}  ต้องล็อกอินด้วยอีเมลโรงเรียน (หรือรหัสครู) เหมือนฟังก์ชัน avatar
// ใส่ได้เฉพาะเพลงที่มีในหน้าเพลงอยู่แล้ว: เพลงที่เพื่อนแชร์ (social_clips kind=song ที่ไม่ถูกซ่อน) หรือเพลงฮิตใน music-hits.json
// ชื่อเพลงเอาจากฝั่งเซิร์ฟเวอร์ ไม่รับข้อความจากผู้ใช้ นอกจากชื่อคิว (ตรวจคำต้องห้ามแบบเดียวกับแชท)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MAX_ITEMS = 150;        // เพลงที่รออยู่ในคิวหนึ่ง
const MAX_PER_USER = 5;       // เพลงที่คนหนึ่งใส่รอไว้ได้พร้อมกัน (เจ้าของคิวไม่จำกัด)
const MAX_HOSTED = 5;         // คิวที่คนหนึ่งเป็นเจ้าของได้
const ADD_GAP_MS = 3_000;     // ใส่เพลงติดกันได้ทุก 3 วินาที
const IDLE_DAYS = 3;          // คิวที่ไม่มีใครเปิดเกิน 3 วันถูกลบ
const CODE_CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const YT = /^[A-Za-z0-9_-]{11}$/;
const HITS_URL = 'https://raw.githubusercontent.com/Kantaphon02122554/class-khab/main/music-hits.json';

const anon = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).slice(0, 6)
  .map((x) => x.toString(16).padStart(2, '0')).join('');
const cleanText = (v: unknown, max: number) =>
  typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '';
const newCode = () => {   // มีตัวเลขอย่างน้อย 1 ตัวเสมอ หน้าเว็บใช้แยกรหัสคิวออกจากชื่อคิวที่พิมพ์มา
  for (;;) { const c = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => CODE_CH[x % CODE_CH.length]).join(''); if (/\d/.test(c)) return c; }
};
const normCode = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');

// เพลงฮิต: โหลดไฟล์จาก GitHub แล้วจำไว้ 10 นาที (ไฟล์เดียวกับที่หน้าเว็บใช้)
let hits: Map<string, { t: string; a: string }> | null = null, hitsAt = 0;
async function hitOf(yt: string) {
  if (!hits || Date.now() - hitsAt > 600_000) {
    try {
      const r = await fetch(HITS_URL, { signal: AbortSignal.timeout(8_000) });
      if (r.ok) {
        const d = await r.json(), m = new Map();
        // deno-lint-ignore no-explicit-any
        for (const x of (Array.isArray(d?.items) ? d.items : []) as any[]) {
          if (x && typeof x.yt === 'string' && YT.test(x.yt) && typeof x.t === 'string' && x.t.trim()) m.set(x.yt, { t: cleanText(x.t, 120), a: cleanText(x.a, 60) });
        }
        hits = m; hitsAt = Date.now();
      }
    } catch (e) { console.error('songq hits', (e as Error).name); }
  }
  return hits ? hits.get(yt) ?? null : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // ตัวตน: ครู (ttoken) = 'T:'+รหัสครู · นักเรียน = โทเค็นห้อง + sid (ต้องล็อกอินอีเมล)
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  let who: string | null = null, nick = '';
  if (tid) {
    const { data: t } = await db.from('teachers').select('name').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    who = 'T:' + tid;
    const full = String(t.name ?? '').replace(/\s+/g, ' ').trim();
    nick = full === 'ครู' || !full ? 'ครู' : 'ครู' + (full.split(' ')[0] ?? '');
  } else {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    who = await studentOf(db, b.sid, classId);
    if (!who) return json({ ok: false, error: 'need_email_login' }, 403);
    // ชื่อที่เพื่อนเห็น = ชื่อเล่นในแชท/โซเชียลของห้อง (ผ่านการตรวจแล้ว) ถ้ายังไม่ตั้ง ใช้ "เพื่อน ม.x/y"
    const { data: m } = await db.from('chat_members').select('nick').eq('class_id', classId).eq('poster', await anon(`${classId}|s:${who}`)).maybeSingle();
    nick = m?.nick ? String(m.nick).slice(0, 24) : ('เพื่อน ' + classId).slice(0, 24);
  }
  const me: string = who;

  if (b.action === 'mine') {   // คิวที่ฉันเป็นเจ้าของ (ให้เห็นทุกเครื่อง)
    const { data } = await db.from('song_queues').select('code, name').eq('host', me).order('created_at', { ascending: false }).limit(MAX_HOSTED);
    return json({ ok: true, items: data ?? [] });
  }

  if (b.action === 'create') {
    const name = cleanText(b.name, 40);
    if (!name) return json({ ok: false, error: 'empty' }, 400);
    if (checkText(name)) return json({ ok: false, error: 'name' }, 422);
    await db.from('song_queues').delete().lt('touched_at', new Date(Date.now() - IDLE_DAYS * 86_400_000).toISOString());
    const { count } = await db.from('song_queues').select('code', { count: 'exact', head: true }).eq('host', me);
    if ((count ?? 0) >= MAX_HOSTED) return json({ ok: false, error: 'too_many' }, 429);
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const { error } = await db.from('song_queues').insert({ code, name, host: me });
      if (!error) return json({ ok: true, code, name });
      if (error.code !== '23505') { console.error(error); return json({ ok: false }, 500); }
    }
    return json({ ok: false }, 500);
  }

  const code = normCode(b.code);
  if (!/^[A-Z2-9]{6}$/.test(code)) return json({ ok: false, error: 'no_queue' }, 404);
  const { data: q } = await db.from('song_queues').select('code, name, host, touched_at').eq('code', code).maybeSingle();
  if (!q) return json({ ok: false, error: 'no_queue' }, 404);
  const host = q.host === me;

  if (b.action === 'get') {
    if (Date.now() - new Date(q.touched_at).getTime() > 3_600_000) await db.from('song_queues').update({ touched_at: new Date().toISOString() }).eq('code', code);
    const { data } = await db.from('song_queue_items').select('id, src, yt, title, artist, by_owner, by_nick, created_at').eq('code', code).order('id').limit(MAX_ITEMS);
    return json({
      ok: true, code, name: q.name, host,
      items: (data ?? []).map((r) => ({ id: r.id, src: r.src, yt: r.yt, title: r.title, artist: r.artist, nick: r.by_nick, mine: r.by_owner === me, at: r.created_at })),
    });
  }

  if (b.action === 'add') {
    const src = typeof b.src === 'string' || typeof b.src === 'number' ? String(b.src) : '';
    let song: { yt: string; title: string; artist: string } | null = null;
    if (/^\d{1,15}$/.test(src)) {
      const { data: c } = await db.from('social_clips').select('yt_id, title').eq('id', Number(src)).eq('kind', 'song').eq('hidden', false).maybeSingle();
      if (c && YT.test(c.yt_id)) song = { yt: c.yt_id, title: cleanText(c.title, 120), artist: '' };
    } else if (/^h[A-Za-z0-9_-]{11}$/.test(src)) {
      const h = await hitOf(src.slice(1));
      if (h) song = { yt: src.slice(1), title: h.t, artist: h.a };
    }
    if (!song) return json({ ok: false, error: 'no_song' }, 404);
    const { data: rows } = await db.from('song_queue_items').select('id, src, by_owner, created_at').eq('code', code).order('id').limit(MAX_ITEMS + 1);
    const list = rows ?? [];
    if (list.length >= MAX_ITEMS) return json({ ok: false, error: 'full' }, 429);
    if (list.some((r) => r.src === src)) return json({ ok: false, error: 'dup' }, 409);
    const mine = list.filter((r) => r.by_owner === me);
    if (!host && mine.length >= MAX_PER_USER) return json({ ok: false, error: 'per_user' }, 429);
    const last = mine[mine.length - 1];
    if (last && Date.now() - new Date(last.created_at).getTime() < ADD_GAP_MS) return json({ ok: false, error: 'slow' }, 429);
    const { data, error } = await db.from('song_queue_items')
      .insert({ code, src, yt: song.yt, title: song.title || 'เพลง', artist: song.artist, by_owner: me, by_nick: nick || 'เพื่อน' }).select('id').single();
    if (error) { console.error(error); return json({ ok: false }, 500); }
    await db.from('song_queues').update({ touched_at: new Date().toISOString() }).eq('code', code);
    return json({ ok: true, id: data.id, ahead: list.length });
  }

  if (b.action === 'remove') {   // เจ้าของคิวลบได้ทุกเพลง (รวมตอนเล่นจบ) · คนใส่ลบเพลงของตัวเองได้
    const id = Number(b.id);
    if (!Number.isSafeInteger(id)) return json({ ok: false }, 400);
    let qb = db.from('song_queue_items').delete().eq('code', code).eq('id', id);
    if (!host) qb = qb.eq('by_owner', me);
    const { error } = await qb;
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true });
  }

  if (b.action === 'close') {
    if (!host) return json({ ok: false, error: 'not_host' }, 403);
    await db.from('song_queues').delete().eq('code', code);
    return json({ ok: true });
  }

  return json({ ok: false }, 400);
});
