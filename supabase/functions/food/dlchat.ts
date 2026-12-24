import { pushToPerson } from '../_shared/push.ts';
import { checkOpenText, normalize } from '../_shared/chatfilter.ts';
import { nextStrike } from '../_shared/strikes.ts';

// deno-lint-ignore no-explicit-any
type Db = any;
type J = (body: unknown, status?: number) => Response;
const MAX_LEN = 200, SLOW_MS = 1500, MAX_PER_10MIN = 40, LIST_MAX = 150;
const OPEN_ST = ['taken', 'going'];
const q = (id: number) => '#' + (id % 1000);
const SOCIAL = /(ไอจี|instagram|\big\b|เฟส|facebook|\bfb\b|tiktok|ติกตอก|discord|ดิสคอรด|ดิสคอด|telegram|เทเลแกรม|snapchat|@[a-z0-9._]{3,})/i;
const chatCheck = (t: string) => checkOpenText(t) ?? (SOCIAL.test(normalize(t)) ? 'contact' : null);

async function ping(id: number) {
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  try {
    await fetch(url + '/realtime/v1/api/broadcast', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: 'delivery', event: 'chat', payload: { id } }] }), signal: AbortSignal.timeout(3000),
    });
  } catch (e) { console.error('dl chat ping', String(e).slice(0, 100)); }
}

export async function dlChatCounts(db: Db, ids: number[], myRole: 'o' | 'c'): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!ids.length) return out;
  const { data } = await db.from('delivery_msgs').select('order_id').in('order_id', ids).eq('role', myRole === 'o' ? 'c' : 'o').eq('hidden', false).limit(2000);
  for (const r of data ?? []) out.set(r.order_id, (out.get(r.order_id) ?? 0) + 1);
  return out;
}

// deno-lint-ignore no-explicit-any
export async function dlChat(db: Db, b: any, json: J, me: string, day: string, shopName: (id: number) => string): Promise<Response> {
  const id = Number(b.id);
  if (!Number.isInteger(id)) return json({ ok: false }, 400);
  const { data: o } = await db.from('food_orders').select('id, student_id, courier_id, shop_id, status, dl_status').eq('id', id).eq('day', day).maybeSingle();
  const role: 'o' | 'c' | null = !o ? null : o.student_id === me ? 'o' : o.courier_id === me ? 'c' : null;
  if (!o || !role) return json({ ok: false, error: 'gone' }, 404);
  const open = !!o.courier_id && OPEN_ST.includes(o.dl_status) && o.status !== 'rejected';
  const pair = [o.student_id, o.courier_id].filter(Boolean);

  if (b.action === 'dl_chat') {
    if (!open) return json({ ok: true, open: false, items: [] });
    const after = Number.isInteger(b.after) && b.after > 0 ? b.after : 0;
    const [{ data: rows }, other] = await Promise.all([
      db.from('delivery_msgs').select('id, role, body, created_at, reported_at').eq('order_id', id).in('sender', pair).eq('hidden', false).gt('id', after).order('id').limit(LIST_MAX),
      role === 'o' ? db.from('delivery_couriers').select('name').eq('student_id', o.courier_id).maybeSingle().then((r: { data: { name: string } | null }) => r.data?.name ?? 'คนส่ง') : Promise.resolve('คนสั่ง'),
    ]);
    const { data: st } = await db.from('delivery_chat_strikes').select('banned_until').eq('sid', me).maybeSingle();
    const banned = st?.banned_until && Date.parse(st.banned_until) > Date.now() ? st.banned_until : null;
    return json({
      ok: true, open: true, role, other, q: q(id), shop: shopName(o.shop_id), banned,
      // deno-lint-ignore no-explicit-any
      items: (rows ?? []).map((r: any) => ({ id: r.id, mine: r.role === role, body: r.body, at: r.created_at, reported: r.role !== role && !!r.reported_at })),
    });
  }

  if (!open) return json({ ok: false, error: 'chat_closed' }, 409);

  if (b.action === 'dl_chat_report') {
    const mid = Number(b.mid);
    if (!Number.isInteger(mid)) return json({ ok: false }, 400);
    const { data } = await db.from('delivery_msgs').update({ reported_at: new Date().toISOString() }).eq('id', mid).eq('order_id', id).in('sender', pair).neq('role', role).is('reported_at', null).select('id').maybeSingle();
    return json({ ok: true, done: !!data });
  }

  if (b.action === 'dl_chat_send') {
    const { data: st } = await db.from('delivery_chat_strikes').select('hits, first_at, bans, banned_until').eq('sid', me).maybeSingle();
    if (st?.banned_until && Date.parse(st.banned_until) > Date.now()) return json({ ok: false, error: 'chat_banned', until: st.banned_until }, 403);
    const body = typeof b.body === 'string' ? b.body.replace(/\s+/g, ' ').trim().slice(0, MAX_LEN) : '';
    const bad = chatCheck(body);
    if (bad) {
      if (bad !== 'word') return json({ ok: false, error: 'filter_' + bad }, 422);
      const now = Date.now(), r = nextStrike(st ?? null, now);
      await db.from('delivery_chat_strikes').upsert({
        sid: me, hits: r.hits, first_at: r.first_at, bans: r.bans, updated_at: new Date(now).toISOString(),
        ...(r.ban ? { banned_until: new Date(now + r.hours * 3_600_000).toISOString() } : {}),
      }, { onConflict: 'sid' });
      if (r.ban) return json({ ok: false, error: 'chat_banned', hours: r.hours }, 403);
      return json({ ok: false, error: 'filter_word', left: r.left }, 422);
    }
    const now = Date.now();
    const [{ data: last }, { count }] = await Promise.all([
      db.from('delivery_msgs').select('created_at').eq('order_id', id).eq('sender', me).order('id', { ascending: false }).limit(1).maybeSingle(),
      db.from('delivery_msgs').select('id', { count: 'exact', head: true }).eq('sender', me).gte('created_at', new Date(now - 600_000).toISOString()),
    ]);
    if (last && now - Date.parse(last.created_at) < SLOW_MS) return json({ ok: false, error: 'slow' }, 429);
    if ((count ?? 0) >= MAX_PER_10MIN) return json({ ok: false, error: 'rate' }, 429);
    const { data, error } = await db.from('delivery_msgs').insert({ order_id: id, sender: me, role, body }).select('id').single();
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const to = role === 'o' ? o.courier_id : o.student_id;
    let from = 'คนสั่ง';
    if (role === 'c') { const { data: c } = await db.from('delivery_couriers').select('name').eq('student_id', me).maybeSingle(); from = c?.name ?? 'คนส่ง'; }
    await Promise.all([
      ping(id),
      pushToPerson(db, to, {
        title: (role === 'c' ? 'คนส่ง ' + from : 'คนสั่ง') + ' · ออเดอร์ ' + q(id),
        body: 'ส่งข้อความใหม่ถึงคุณ แตะเพื่อเปิดแชต',
        url: role === 'c' ? './?food=1&dlchat=' + id : './delivery.html?chat=' + id, tag: 'dlchat-' + id,
      }, 'dlc|' + id + '|' + to, 45),
    ]);
    return json({ ok: true, id: data.id });
  }
  return json({ ok: false }, 400);
}
