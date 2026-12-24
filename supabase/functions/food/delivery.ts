import { pushToPerson } from '../_shared/push.ts';
import { checkNick } from '../_shared/chatfilter.ts';
import { periodTimes } from '../_shared/schedule.ts';
import { dlChat, dlChatCounts } from './dlchat.ts';
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// deno-lint-ignore no-explicit-any
type Db = any;
type J = (body: unknown, status?: number) => Response;
export type DlSettings = { enabled: boolean; fee: number; wait_min: number; points: string[]; after_from: string; after_to: string; anytime: boolean };
export type DlCtx = { day: string; lunch: { low: [number, number]; high: [number, number] }; shopName: (id: number) => string };

export const DL_MAX_ACTIVE = 2, DL_QR_BUCKET = 'delivery-qr', DL_URL = './delivery.html';
const OFF: DlSettings = { enabled: false, fee: 5, wait_min: 10, points: [], after_from: '16:40', after_to: '17:30', anytime: false };
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const bkk = () => new Date(Date.now() + 7 * 3600_000);
const nowMin = () => { const n = bkk(); return n.getUTCHours() * 60 + n.getUTCMinutes(); };
const dow = () => { const d = bkk().getUTCDay(); return d === 0 ? 7 : d; };
const isLow = (classId: string) => /^ม\.[123]\//.test(classId);
const q = (id: number) => '#' + (id % 1000);
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+07:00`);
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

export async function dlSettings(db: Db): Promise<DlSettings> {
  const { data } = await db.from('delivery_settings').select('enabled, fee, wait_min, points, after_from, after_to, anytime').eq('id', 1).maybeSingle();
  if (!data) return OFF;
  return { ...OFF, ...data, points: Array.isArray(data.points) ? data.points.filter((x: unknown) => typeof x === 'string') : [] };
}

export function inBreak(m: number, ctx: DlCtx, s: DlSettings) {
  if (s.anytime) return true;
  const w = (r: [number, number]) => m >= r[0] && m < r[1];
  return w(ctx.lunch.low) || w(ctx.lunch.high) || (m >= toMin(s.after_from) && m < toMin(s.after_to));
}

// deno-lint-ignore no-explicit-any
export async function freeWhy(db: Db, classId: string, mins: number[], ctx: DlCtx, s: DlSettings, cache?: Map<string, any>): Promise<string | null> {
  if (s.anytime) return null;
  const d = dow();
  if (d > 5) return null;
  const key = classId + '|' + ctx.day;
  let info = cache?.get(key);
  if (!info) {
    const [{ data: hol }, times, { data: items }] = await Promise.all([
      db.from('holidays').select('date').eq('date', ctx.day).maybeSingle(),
      periodTimes(db, ctx.day),
      db.from('schedule_items').select('period, subject').eq('class_id', classId).eq('day', d).limit(20),
    ]);
    const real = (items ?? []).filter((x: { subject: string | null }) => x.subject && x.subject !== 'พักกลางวัน' && x.subject !== '-');
    const lastEnd = real.length ? Math.max(...real.map((x: { period: number }) => times.end[x.period] ?? 0)) : toMin(s.after_from);
    info = { holiday: !!hol, lastEnd };
    cache?.set(key, info);
  }
  if (info.holiday) return null;
  const lunch = isLow(classId) ? ctx.lunch.low : ctx.lunch.high, end = toMin(s.after_to);
  for (const m of mins) if (!((m >= lunch[0] && m < lunch[1]) || (m >= info.lastEnd && m < end))) return 'class';
  return null;
}
const jobMins = (slot: string) => (slot === 'now' ? [nowMin()] : [nowMin(), toMin(slot)]);

export async function dlBroadcast(ev: 'new' | 'gone', id: number) {
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  try {
    await fetch(url + '/realtime/v1/api/broadcast', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: 'delivery', event: 'job', payload: { ev, id } }] }), signal: AbortSignal.timeout(3000),
    });
  } catch (e) { console.error('dl broadcast', String(e).slice(0, 100)); }
}

export function dlOrderCheck(b: { delivery?: unknown; drop?: unknown }, slot: string, ctx: DlCtx, s: DlSettings): { drop: string; fee: number } | string | null {
  if (b.delivery !== true) return null;
  if (!s.enabled) return 'dl_off';
  const drop = typeof b.drop === 'string' ? b.drop.trim() : '';
  if (!s.points.includes(drop)) return 'dl_point';
  if (!inBreak(slot === 'now' ? nowMin() : toMin(slot), ctx, s)) return 'dl_time';
  return { drop, fee: s.fee };
}

export async function dlOpen(db: Db, o: { id: number; slot: string; class_id: string; delivery: boolean }, ctx: DlCtx, s: DlSettings) {
  if (!o.delivery) return;
  const now = Date.now();
  let open = now;
  if (o.slot !== 'now' && /^\d\d:\d\d$/.test(o.slot)) {
    const lv = isLow(o.class_id) ? ctx.lunch.low : ctx.lunch.high;
    open = Math.max(now, at(ctx.day, o.slot) - 10 * 60_000, at(ctx.day, hhmm(lv[0])));
  }
  await db.from('food_orders').update({ dl_status: 'wait', dl_open_at: new Date(open).toISOString(), dl_deadline: new Date(open + s.wait_min * 60_000).toISOString(), dl_pushed: false })
    .eq('id', o.id).is('dl_status', null);
  if (open <= now + 30_000) EdgeRuntime.waitUntil(dlTick(db, ctx).catch((e) => console.error('dl open', e)));
}

export async function dlShopSet(db: Db, o: { id: number; delivery: boolean; dl_status: string | null; courier_id: string | null }, st: 'done' | 'rejected', shopName: string) {
  if (!o.delivery || !o.dl_status) return;
  if (st === 'rejected' && ['wait', 'taken', 'going'].includes(o.dl_status)) {
    await db.from('food_orders').update({ dl_status: 'cancelled' }).eq('id', o.id);
    await dlBroadcast('gone', o.id);
  }
  if (o.courier_id && ['taken', 'going'].includes(o.dl_status)) {
    await pushToPerson(db, o.courier_id, st === 'done'
      ? { title: shopName + ' ทำเสร็จแล้ว', body: 'งาน ' + q(o.id) + ' ไปรับที่ร้านได้เลย บอกเลขคิว ' + q(o.id), url: DL_URL, tag: 'dl-' + o.id }
      : { title: 'งาน ' + q(o.id) + ' ยกเลิก', body: shopName + ' รับออเดอร์นี้ไม่ได้ ไม่ต้องไปรับแล้ว', url: DL_URL, tag: 'dl-' + o.id });
  }
}

async function dlExpire(db: Db, ctx: DlCtx) {
  const { data } = await db.from('food_orders').update({ dl_status: 'self' }).eq('dl_status', 'wait').lte('dl_deadline', new Date().toISOString()).select('id, student_id, shop_id');
  for (const o of data ?? []) {
    await pushToPerson(db, o.student_id, { title: 'ไม่มีคนรับส่ง ' + q(o.id), body: 'ไปรับเองที่' + ctx.shopName(o.shop_id) + 'ได้เลย ไม่ต้องจ่ายค่าส่ง', url: './?food=1', tag: 'food-' + o.id });
    await dlBroadcast('gone', o.id);
  }
  return (data ?? []).length;
}

export async function dlTick(db: Db, ctx: DlCtx) {
  const s = await dlSettings(db);
  const expired = await dlExpire(db, ctx);
  const { data: jobs } = await db.from('food_orders').update({ dl_pushed: true }).eq('dl_status', 'wait').eq('dl_pushed', false).lte('dl_open_at', new Date().toISOString())
    .select('id, student_id, shop_id, slot, drop_point, dl_fee, dl_open_at');
  if (!jobs?.length) return { expired, pushed: 0 };
  const { data: cs } = s.enabled
    ? await db.from('delivery_couriers').select('student_id, class_id, banned_until').eq('ready', true).eq('ready_day', ctx.day).not('qr_path', 'is', null).limit(80)
    : { data: [] };
  const ok = (cs ?? []).filter((c: { banned_until: string | null }) => !c.banned_until || Date.parse(c.banned_until) < Date.now());
  const cache = new Map();
  let pushed = 0;
  for (const j of jobs) {
    await dlBroadcast('new', j.id);
    for (const c of ok) {
      if (c.student_id === j.student_id) continue;
      if (await freeWhy(db, c.class_id, jobMins(j.slot), ctx, s, cache)) continue;
      await pushToPerson(db, c.student_id, { title: 'งานส่งใหม่ · ค่าส่ง ' + (j.dl_fee ?? s.fee) + ' บาท', body: ctx.shopName(j.shop_id) + ' → ' + (j.drop_point ?? '') + (j.slot === 'now' ? '' : ' · รับ ' + j.slot + ' น.'), url: DL_URL + '?job=' + j.id, tag: 'dl-new' }, 'dlj|' + c.student_id + '|' + j.id + '|' + j.dl_open_at, 3600);
      pushed++;
    }
  }
  return { expired, pushed };
}

type Who = { sid: string; classId: string; teacher: boolean };
// deno-lint-ignore no-explicit-any
export async function delivery(db: Db, b: any, json: J, who: Who, ctx: DlCtx): Promise<Response> {
  const s = await dlSettings(db);
  const id = Number(b.id);
  const today = ctx.day;
  const ord = (cols: string) => db.from('food_orders').select(cols).eq('id', id).eq('day', today).maybeSingle();
  if (typeof b.action === 'string' && b.action.startsWith('dl_chat')) return await dlChat(db, b, json, who.sid, today, ctx.shopName);

  if (b.action === 'dl_qr') {
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: o } = await ord('student_id, courier_id, dl_status, dl_fee');
    if (!o || o.student_id !== who.sid || !o.courier_id || !['taken', 'going', 'delivered'].includes(o.dl_status)) return json({ ok: false, error: 'gone' }, 404);
    const { data: c } = await db.from('delivery_couriers').select('name, qr_path').eq('student_id', o.courier_id).maybeSingle();
    if (!c?.qr_path) return json({ ok: false, error: 'dl_noqr' }, 404);
    const { data: u } = await db.storage.from(DL_QR_BUCKET).createSignedUrl(c.qr_path, 300);
    if (!u) return json({ ok: false }, 500);
    return json({ ok: true, url: u.signedUrl, name: c.name, fee: o.dl_fee });
  }
  if (b.action === 'dl_self') {
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data } = await db.from('food_orders').update({ dl_status: 'self' }).eq('id', id).eq('student_id', who.sid).eq('dl_status', 'wait').select('id').maybeSingle();
    if (data) await dlBroadcast('gone', id);
    return json({ ok: !!data, error: data ? undefined : 'gone' });
  }

  if (who.teacher) return json({ ok: false, error: 'dl_student' }, 403);
  const me = who.sid;
  const { data: c } = await db.from('delivery_couriers').select('student_id, class_id, name, qr_path, ready, ready_day, banned_until, done_count').eq('student_id', me).maybeSingle();
  const banned = !!c?.banned_until && Date.parse(c.banned_until) > Date.now();
  const ready = !!c && c.ready && c.ready_day === today && !banned && !!c.qr_path && s.enabled;

  if (b.action === 'dl_me') {
    await dlExpire(db, ctx);
    const why = await freeWhy(db, who.classId, [nowMin()], ctx, s);
    const out: Record<string, unknown> = {
      ok: true, on: s.enabled, fee: s.fee, wait_min: s.wait_min, after_to: s.after_to, max: DL_MAX_ACTIVE, free: !why, anytime: s.anytime,
      me: c ? { name: c.name, has_qr: !!c.qr_path, ready, banned_until: banned ? c.banned_until : null, done: c.done_count } : null,
    };
    if (!c) return json(out);
    const [{ data: open }, { data: mine }] = await Promise.all([
      s.enabled ? db.from('food_orders').select('id, shop_id, student_id, slot, item_name, qty, drop_point, dl_fee, dl_deadline, status').eq('day', today).eq('dl_status', 'wait').lte('dl_open_at', new Date().toISOString()).order('dl_open_at').limit(30) : Promise.resolve({ data: [] }),
      db.from('food_orders').select('id, shop_id, slot, item_name, qty, drop_point, dl_fee, dl_status, status, dl_fee_got, dl_taken_at').eq('day', today).eq('courier_id', me).order('dl_taken_at').limit(30),
    ]);
    const cache = new Map();
    const jobs = [];
    for (const o of open ?? []) {
      if (o.student_id === me) continue;
      const w = banned ? 'banned' : await freeWhy(db, who.classId, jobMins(o.slot), ctx, s, cache);
      jobs.push({ id: o.id, q: q(o.id), shop: ctx.shopName(o.shop_id), item: o.item_name, qty: o.qty, drop: o.drop_point, fee: o.dl_fee ?? s.fee, slot: o.slot, deadline: o.dl_deadline, food: o.status, why: w });
    }
    out.jobs = jobs;
    const chats = await dlChatCounts(db, (mine ?? []).filter((o: { dl_status: string }) => ['taken', 'going'].includes(o.dl_status)).map((o: { id: number }) => o.id), 'c');
    // deno-lint-ignore no-explicit-any
    out.mine = (mine ?? []).map((o: any) => ({ id: o.id, q: q(o.id), shop: ctx.shopName(o.shop_id), item: o.item_name, qty: o.qty, drop: o.drop_point, fee: o.dl_fee ?? s.fee, slot: o.slot, st: o.dl_status, food: o.status, fee_got: o.dl_fee_got, chat: chats.get(o.id) ?? 0 }));
    return json(out);
  }

  if (b.action === 'dl_join') {
    if (b.agree !== true) return json({ ok: false, error: 'dl_agree' }, 422);
    const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '';
    const bad = checkNick(name);
    if (bad) return json({ ok: false, error: 'dl_name_' + bad }, 422);
    if (c) await db.from('delivery_couriers').update({ name, class_id: who.classId }).eq('student_id', me);
    else {
      const { error } = await db.from('delivery_couriers').insert({ student_id: me, class_id: who.classId, name });
      if (error) { console.error(error); return json({ ok: false }, 500); }
    }
    return json({ ok: true });
  }
  if (!c) return json({ ok: false, error: 'dl_join' }, 403);

  if (b.action === 'dl_qr_set') {
    const m = typeof b.image === 'string' ? b.image.match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/) : null;
    if (!m || m[2].length > 1_400_000) return json({ ok: false, error: 'dl_img' }, 422);
    const bin = Uint8Array.from(atob(m[2]), (x) => x.charCodeAt(0));
    const png = bin[0] === 0x89 && bin[1] === 0x50 && bin[2] === 0x4e && bin[3] === 0x47, jpg = bin[0] === 0xff && bin[1] === 0xd8 && bin[2] === 0xff;
    if (!png && !jpg) return json({ ok: false, error: 'dl_img' }, 422);
    const path = crypto.randomUUID() + (png ? '.png' : '.jpg');
    const { error } = await db.storage.from(DL_QR_BUCKET).upload(path, bin, { contentType: png ? 'image/png' : 'image/jpeg', upsert: false });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    await db.from('delivery_couriers').update({ qr_path: path }).eq('student_id', me);
    if (c.qr_path) await db.storage.from(DL_QR_BUCKET).remove([c.qr_path]);
    return json({ ok: true });
  }
  if (b.action === 'dl_qr_mine') {
    if (!c.qr_path) return json({ ok: false, error: 'dl_noqr' }, 404);
    const { data: u } = await db.storage.from(DL_QR_BUCKET).createSignedUrl(c.qr_path, 300);
    return json({ ok: !!u, url: u?.signedUrl });
  }
  if (b.action === 'dl_ready') {
    const on = b.on === true;
    if (on) {
      if (!s.enabled) return json({ ok: false, error: 'dl_off' }, 403);
      if (banned) return json({ ok: false, error: 'dl_banned', until: c.banned_until }, 403);
      if (!c.qr_path) return json({ ok: false, error: 'dl_noqr' }, 422);
    }
    await db.from('delivery_couriers').update({ ready: on, ready_day: on ? today : c.ready_day }).eq('student_id', me);
    return json({ ok: true, ready: on });
  }
  if (b.action === 'dl_history') {
    const { data } = await db.from('food_orders').select('id, day, shop_id, item_name, qty, drop_point, dl_fee, dl_fee_got, dl_done_at').eq('courier_id', me).eq('dl_status', 'delivered').order('id', { ascending: false }).limit(40);
    // deno-lint-ignore no-explicit-any
    return json({ ok: true, done: c.done_count, items: (data ?? []).map((o: any) => ({ id: o.id, q: q(o.id), day: o.day, shop: ctx.shopName(o.shop_id), item: o.item_name, qty: o.qty, drop: o.drop_point, fee: o.dl_fee, fee_got: o.dl_fee_got, at: o.dl_done_at })) });
  }
  if (b.action === 'dl_quit') {
    const { count } = await db.from('food_orders').select('id', { count: 'exact', head: true }).eq('courier_id', me).in('dl_status', ['taken', 'going']);
    if ((count ?? 0) > 0) return json({ ok: false, error: 'dl_busy' }, 409);
    if (c.qr_path) await db.storage.from(DL_QR_BUCKET).remove([c.qr_path]);
    await db.from('delivery_couriers').delete().eq('student_id', me);
    return json({ ok: true });
  }

  if (!Number.isInteger(id)) return json({ ok: false }, 400);

  if (b.action === 'dl_take') {
    if (!s.enabled) return json({ ok: false, error: 'dl_off' }, 403);
    if (banned) return json({ ok: false, error: 'dl_banned', until: c.banned_until }, 403);
    if (!c.qr_path) return json({ ok: false, error: 'dl_noqr' }, 422);
    const { data: o } = await ord('id, student_id, slot, shop_id, drop_point, dl_fee');
    if (!o) return json({ ok: false, error: 'dl_taken' }, 409);
    if (await freeWhy(db, who.classId, jobMins(o.slot), ctx, s)) return json({ ok: false, error: 'dl_class' }, 403);
    const { data: r, error } = await db.rpc('delivery_take', { p_id: id, p_courier: me, p_max: DL_MAX_ACTIVE });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    if (r !== 'ok') return json({ ok: false, error: r === 'max' ? 'dl_max' : r === 'own' ? 'dl_own' : 'dl_taken' }, 409);
    if (!ready) await db.from('delivery_couriers').update({ ready: true, ready_day: today }).eq('student_id', me);
    await dlBroadcast('gone', id);
    await pushToPerson(db, o.student_id, { title: c.name + ' รับส่ง ' + q(id) + ' แล้ว', body: 'โอนค่าส่ง ' + (o.dl_fee ?? s.fee) + ' บาทให้คนส่งตาม QR ในแอป · ส่งที่ ' + (o.drop_point ?? ''), url: './?food=1', tag: 'food-' + id });
    return json({ ok: true });
  }

  const step = async (from: string[], patch: Record<string, unknown>) => {
    const { data } = await db.from('food_orders').update(patch).eq('id', id).eq('courier_id', me).in('dl_status', from).select('id, student_id, shop_id, drop_point, status').maybeSingle();
    return data;
  };
  if (b.action === 'dl_going') {
    const o = await step(['taken'], { dl_status: 'going', dl_going_at: new Date().toISOString() });
    if (!o) return json({ ok: false, error: 'gone' }, 409);
    await pushToPerson(db, o.student_id, { title: 'กำลังไปส่ง ' + q(id), body: c.name + ' ได้อาหารจาก' + ctx.shopName(o.shop_id) + 'แล้ว กำลังไปที่ ' + (o.drop_point ?? ''), url: './?food=1', tag: 'food-' + id });
    return json({ ok: true });
  }
  if (b.action === 'dl_done') {
    const o = await step(['going'], { dl_status: 'delivered', dl_done_at: new Date().toISOString() });
    if (!o) return json({ ok: false, error: 'gone' }, 409);
    await db.from('delivery_couriers').update({ done_count: (c.done_count ?? 0) + 1 }).eq('student_id', me);
    await pushToPerson(db, o.student_id, { title: 'ส่งถึงแล้ว ' + q(id), body: c.name + ' ส่งอาหารถึง ' + (o.drop_point ?? '') + ' แล้ว', url: './?food=1', tag: 'food-' + id });
    return json({ ok: true });
  }
  if (b.action === 'dl_release') {
    const now = Date.now();
    const o = await step(['taken'], { dl_status: 'wait', courier_id: null, dl_taken_at: null, dl_open_at: new Date(now).toISOString(), dl_deadline: new Date(now + s.wait_min * 60_000).toISOString(), dl_pushed: false });
    if (!o) return json({ ok: false, error: 'gone' }, 409);
    await pushToPerson(db, o.student_id, { title: 'คนส่งยกเลิก ' + q(id), body: 'กำลังหาคนส่งใหม่ ถ้าไม่มีภายใน ' + s.wait_min + ' นาที ไปรับเองที่ร้าน', url: './?food=1', tag: 'food-' + id });
    EdgeRuntime.waitUntil(dlTick(db, ctx).catch((e) => console.error('dl release', e)));
    return json({ ok: true });
  }
  if (b.action === 'dl_fee') {
    const { data } = await db.from('food_orders').update({ dl_fee_got: b.got === true }).eq('id', id).eq('courier_id', me).select('id').maybeSingle();
    return json({ ok: !!data });
  }
  return json({ ok: false }, 400);
}
