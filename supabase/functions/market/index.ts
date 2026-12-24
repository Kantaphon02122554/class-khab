import { safe } from '../_shared/limit.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyTeacherToken, verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { promptPayError } from '../_shared/promptpay.ts';
import { pushToPerson } from '../_shared/push.ts';
import { signedUrls } from '../_shared/signed.ts';

// ร้านค้านักเรียน: เปิดร้าน ลงของ สั่งซื้อ อนุมัติ รายงาน · แอปไม่แตะเงิน ผู้ซื้อจ่ายเข้าพร้อมเพย์ของคนขายหรือเงินสด
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const no = (error: string, status = 400) => json({ ok: false, error }, status);

const MAX_ITEMS = 20, MAX_ITEMS_NEW_SHOP = 3, MAX_OPEN_ORDERS = 3, ORDERS_PER_DAY = 10, UPLOADS_PER_DAY = 20, REPORTS_PER_DAY = 5;
const REASONS = ['not_delivered', 'bad_item', 'inappropriate', 'other'];
// ของต้องห้ามที่จับได้จากคำ (ด่านแรกเท่านั้น ด่านจริงคือคนอนุมัติ)
const BANNED = ['บุหรี่', 'พอต', 'vape', 'เหล้า', 'เบียร์', 'กัญชา', 'กระท่อม', 'อาวุธ', 'ปืน', 'มีดพก', 'ประทัด', 'ดอกไม้ไฟ', 'พลุ', 'หวย', 'พนัน', 'ยาลดน้ำหนัก', 'อาหารเสริม', 'รับทำการบ้าน', 'เฉลยข้อสอบ', 'ข้อสอบหลุด', 'รับจ้างสอบ'];

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);
const textError = (s: string) => {
  if (!s) return null;
  const bad = checkText(s);
  if (bad) return 'filter_' + bad;
  const d = s.toLowerCase().replace(/[\s._\-*]+/g, '');
  return BANNED.some((w) => d.includes(w)) ? 'banned' : null;
};

// นับโควตาต่อวันด้วยตัวนับเดิมของระบบ
async function over(key: string, max: number, win = 86400): Promise<boolean> {
  await db.rpc('auth_fail', { p_key: key, p_window_secs: win });   // เพิ่มก่อนค่อยอ่าน กันยิงพร้อมกันทะลุเพดาน
  const { data } = await db.rpc('auth_blocked', { p_key: key, p_max: max + 1, p_window_secs: win });
  return !!data;
}

// deno-lint-ignore no-explicit-any
async function withPhotos(items: any[]) {
  const paths = items.map((i) => i.photo).filter(Boolean);
  if (!paths.length) return items.map((i) => ({ ...i, photo: null }));
  const url = await signedUrls(db, 'market', paths);   // ใช้ลิงก์เดิมซ้ำ ดู signed.ts
  return items.map((i) => ({ ...i, photo: url.get(i.photo) ?? null }));
}

// รูปต้องเป็น JPEG ที่หน้าเว็บวาดใหม่แล้ว (ไม่มีข้อมูลตำแหน่งติดมา) ขนาดไม่เกิน 400KB
function photoBytes(v: unknown): Uint8Array | null {
  if (typeof v !== 'string' || v.length > 560_000) return null;
  try {
    const bin = Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
    if (bin.length > 409_600 || bin[0] !== 0xff || bin[1] !== 0xd8 || bin[2] !== 0xff) return null;
    for (let i = 2; i < Math.min(bin.length - 6, 65_536); i++) if (bin[i] === 0xff && bin[i + 1] === 0xe1) return null;   // มี EXIF = ไม่ได้ผ่านการวาดใหม่
    return bin;
  } catch { return null; }
}
// แจ้งเตือนผ่านระบบเดิมของแอป (เครื่องที่กดเปิดแจ้งเตือนและล็อกอินด้วยอีเมล) ข้อความไม่ใส่ชื่อ รหัสรับของ หรือจำนวนเงิน เพราะขึ้นบนจอล็อก
const tell = (who: string, title: string, tab: 'mine' | 'orders', key: string) =>
  pushToPerson(db, who, { title, body: 'กดดูในร้านนักเรียน', url: './market.html?tab=' + tab, tag: 'market-' + tab }, 'mk|' + key, 30);
const dropPhoto = async (path: string | null | undefined) => { if (path) await db.storage.from('market').remove([path]); };

// ย้ายรูปร้านที่ยังอยู่โฟลเดอร์แบบเก่า (shops/<โฟลเดอร์ย่อย>/ไฟล์) ทำเองเมื่อแอดมินเปิดรายการ ย้ายแล้วไม่ทำซ้ำ
async function renameShopPhotos(): Promise<void> {
  const { data } = await db.from('market_shops').select('id,photo').limit(500);
  for (const s of (data ?? []).filter((x) => /^shops\/[^/]+\//.test(x.photo ?? ''))) {
    const to = `shops/${crypto.randomUUID()}.jpg`;
    const { error } = await db.storage.from('market').move(s.photo, to);
    if (error) { console.error('photo move', error.message); continue; }
    const { error: ue } = await db.from('market_shops').update({ photo: to }).eq('id', s.id).eq('photo', s.photo);
    if (ue) { console.error('photo row', ue.code); await db.storage.from('market').move(to, s.photo); }
  }
}

// ---------- วันเวลาเปิดร้านที่คนขายตั้งเอง (18 ธ.ค.) ----------
// is_open = สวิตช์เปิดปิดเอง · open_days = 0 อาทิตย์ … 6 เสาร์ (ว่าง = ทุกวัน) · open_from/open_to = ช่วงเวลา (ว่าง = ทั้งวัน) เวลาไทย
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const openNow = (s: { is_open?: boolean | null; open_days?: number[] | null; open_from?: string | null; open_to?: string | null }) => {
  if (s.is_open === false) return false;
  const n = new Date(Date.now() + 7 * 3600_000);
  if (Array.isArray(s.open_days) && s.open_days.length && !s.open_days.includes(n.getUTCDay())) return false;
  if (s.open_from && s.open_to) { const m = n.getUTCHours() * 60 + n.getUTCMinutes(); if (m < toMin(s.open_from) || m >= toMin(s.open_to)) return false; }
  return true;
};
const signOne = async (path: string | null | undefined) => {
  if (!path) return null;
  return (await signedUrls(db, 'market', [path])).get(path) ?? null;
};

// ---------- ผู้อนุมัติ (แอดมินหรือครูที่ถูกเลือก) ----------
async function reviewQueue() {
  const [{ data: shops }, { data: items }] = await Promise.all([
    db.from('market_shops').select('id,name,about,pickup,qr,photo,owner,owner_class,rev,updated_at').eq('status', 'pending').order('updated_at').limit(50),
    db.from('market_items').select('id,kind,title,detail,price,photo,rev,updated_at,market_shops(name,owner,owner_class)').eq('status', 'pending').order('updated_at').limit(50),
  ]);
  const shopsOut = await Promise.all((shops ?? []).map(async (s) => ({ ...s, photo: await signOne(s.photo) })));
  return { shops: shopsOut, items: await withPhotos(items ?? []) };
}
// deno-lint-ignore no-explicit-any
async function review(b: any, by: string) {
  const table = b.what === 'shop' ? 'market_shops' : b.what === 'item' ? 'market_items' : null;
  if (!table || !isId(b.id) || !Number.isInteger(b.rev) || typeof b.approve !== 'boolean') return no('bad');
  const note = b.approve ? null : clean(b.note, 120) || 'ไม่ผ่านการอนุมัติ';
  const { data } = await db.from(table).update({ status: b.approve ? 'approved' : 'rejected', note, reviewed_by: by })
    .eq('id', b.id).eq('rev', b.rev).eq('status', 'pending').select(table === 'market_shops' ? 'id,owner' : 'id,shop_id');
  if (!data?.length) return no('changed', 409);   // คนขายแก้ระหว่างที่ดูอยู่ ต้องโหลดใหม่
  // deno-lint-ignore no-explicit-any
  const row = data[0] as any;
  const owner = row.owner ?? (await db.from('market_shops').select('owner').eq('id', row.shop_id).maybeSingle()).data?.owner;
  if (owner) await tell(owner, (table === 'market_shops' ? 'ร้านของคุณ' : 'สินค้าของคุณ') + (b.approve ? 'ผ่านการอนุมัติแล้ว' : 'ไม่ผ่านการอนุมัติ'), 'mine', 'rv|' + b.id);
  return json({ ok: true });
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return no('method', 405);
  if (Number(req.headers.get('content-length') ?? 0) > 700_000) return no('size', 413);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return no('bad'); }
  const a = typeof b?.action === 'string' ? b.action : '';

  // ---------- แอดมิน ----------
  if (a.startsWith('admin_')) {
    const gate = await adminGate(db, ipOf(req), b.password);
    if (gate !== 'ok') return no(gate, gate === 'rate' ? 429 : 401);
    if (a === 'admin_list') {
      await renameShopPhotos();
      const [queue, { data: st }, { data: shops }, { data: reps }, { data: bans }, { data: apps }, { data: teachers }] = await Promise.all([
        reviewQueue(),
        db.from('market_settings').select('enabled,selling').eq('id', 1).maybeSingle(),
        db.from('market_shops').select('id,name,owner,owner_class,status').order('updated_at', { ascending: false }).limit(200),
        db.from('market_reports').select('shop_id,reason,reporter,reporter_class,created_at').order('created_at', { ascending: false }).limit(200),
        db.from('market_bans').select('student_id,reason,created_at'),
        db.from('market_approvers').select('code_id'),
        db.from('teachers').select('code_id,name').order('name'),
      ]);
      return json({ ok: true, enabled: !!st?.enabled, selling: !!st?.selling, queue, shops: shops ?? [], reports: reps ?? [], bans: bans ?? [], approvers: (apps ?? []).map((x) => x.code_id), teachers: teachers ?? [] });
    }
    if (a === 'admin_toggle') {
      const patch: Record<string, boolean> = {};
      for (const k of ['enabled', 'selling']) if (typeof b[k] === 'boolean') patch[k] = b[k];
      if (!Object.keys(patch).length) return no('bad');
      await db.from('market_settings').update(patch).eq('id', 1);
      return json({ ok: true });
    }
    if (a === 'admin_approver') {
      if (typeof b.code_id !== 'string' || !/^[A-Z0-9]{4}$/.test(b.code_id) || typeof b.on !== 'boolean') return no('bad');
      if (b.on) await db.from('market_approvers').upsert({ code_id: b.code_id });
      else await db.from('market_approvers').delete().eq('code_id', b.code_id);
      return json({ ok: true });
    }
    if (a === 'admin_review') return review(b, 'admin');
    if (!isId(b.id)) return no('bad');
    if (a === 'admin_hide') { await db.from('market_shops').update({ status: 'hidden', note: clean(b.note, 120) || 'แอดมินซ่อนไว้' }).eq('id', b.id); return json({ ok: true }); }
    if (a === 'admin_restore') {
      const { data: sh } = await db.from('market_shops').select('rev').eq('id', b.id).maybeSingle();
      if (!sh) return no('not_found', 404);
      await db.from('market_reports').delete().eq('shop_id', b.id);
      await db.from('market_shops').update({ status: 'pending', note: null, rev: sh.rev + 1 }).eq('id', b.id);
      return json({ ok: true });
    }
    if (a === 'admin_ban') {
      const { data: sh } = await db.from('market_shops').select('owner').eq('id', b.id).maybeSingle();
      if (!sh) return no('not_found', 404);
      await db.from('market_bans').upsert({ student_id: sh.owner, reason: clean(b.note, 120) });
      await db.from('market_shops').update({ status: 'hidden', note: 'ถูกระงับการขาย' }).eq('id', b.id);
      return json({ ok: true });
    }
    return no('bad');
  }

  // ---------- ครูผู้อนุมัติ ----------
  if (typeof b.ttoken === 'string') {
    const tid = await verifyTeacherToken(b.ttoken);
    const { data: ok } = tid ? await db.from('market_approvers').select('code_id').eq('code_id', tid).maybeSingle() : { data: null };
    if (!ok) return no('not_approver', 403);
    if (a === 'review_list') return json({ ok: true, queue: await reviewQueue() });
    if (a === 'review') return review(b, 'T:' + tid);
    return no('bad');
  }

  // ---------- นักเรียน (ต้องล็อกอินด้วยอีเมลโรงเรียน เพื่อรู้ตัวคนซื้อคนขาย) ----------
  const classId = await verifyToken(b.token);
  if (!classId) return no('auth', 401);
  const me = await studentOf(db, b.sid, classId);
  if (!me) return no('login', 401);
  const { data: st } = await db.from('market_settings').select('enabled,selling').eq('id', 1).maybeSingle();
  if (!st?.enabled) return no('off', 403);
  const { data: ban } = await db.from('market_bans').select('student_id').eq('student_id', me).maybeSingle();
  const { data: shop } = await db.from('market_shops').select('*').eq('owner', me).maybeSingle();

  if (a === 'gallery') {
    if (!st.selling) return json({ ok: true, selling: false, shops: [] });
    const { data: shops } = await db.from('market_shops').select('id,name,about,pickup,qr,owner,photo,is_open,open_days,open_from,open_to').eq('status', 'approved').order('updated_at', { ascending: false }).limit(60);
    const ids = (shops ?? []).map((s) => s.id);
    const { data: items } = ids.length ? await db.from('market_items').select('id,shop_id,kind,title,detail,price,photo,sold_out').eq('status', 'approved').in('shop_id', ids).limit(400) : { data: [] };
    const all = await withPhotos(items ?? []);
    const list = await Promise.all((shops ?? []).map(async (s) => ({ id: s.id, name: s.name, about: s.about, pickup: s.pickup, qr: !!s.qr, mine: s.owner === me, photo: await signOne(s.photo), open: openNow(s), hours: { days: s.open_days ?? null, from: s.open_from ?? null, to: s.open_to ?? null }, items: all.filter((i) => i.shop_id === s.id) })));
    return json({ ok: true, selling: true, shops: list.filter((s) => s.items.length) });
  }

  if (a === 'mine') {
    const { data: items } = shop ? await db.from('market_items').select('id,kind,title,detail,price,photo,sold_out,status,note').eq('shop_id', shop.id).order('updated_at', { ascending: false }) : { data: [] };
    return json({ ok: true, banned: !!ban, shop: shop ? { name: shop.name, about: shop.about, pickup: shop.pickup, qr: shop.qr, status: shop.status, note: shop.note, photo: await signOne(shop.photo), is_open: shop.is_open !== false, open_days: shop.open_days ?? null, open_from: shop.open_from ?? null, open_to: shop.open_to ?? null } : null, items: await withPhotos(items ?? []) });
  }

  if (a === 'shop_save') {
    if (ban) return no('banned_seller', 403);
    if (shop?.status === 'hidden') return no('hidden', 403);
    const name = clean(b.name, 40), about = clean(b.about, 200), pickup = clean(b.pickup, 100);
    if (name.length < 2 || pickup.length < 4) return no('short');
    for (const t of [name, about, pickup]) { const e = textError(t); if (e) return no(e, 422); }
    const qr = typeof b.qr === 'string' && b.qr ? b.qr.trim() : null;
    if (qr) { const e = promptPayError(qr); if (e) return no('qr_' + e, 422); }
    // รูปร้านใหม่ (JPEG ที่หน้าเว็บวาดใหม่) · ชื่อ คำอธิบาย รูป QR รูปร้าน ต้องอนุมัติใหม่ · แก้แค่นัดรับไม่ต้องอนุมัติ (แก้ 18 ธ.ค.)
    let newPhoto: string | null = null;
    if (b.photo) {
      const bytes = photoBytes(b.photo);
      if (!bytes) return no('photo');
      if (await over(`mku:${me}`, UPLOADS_PER_DAY)) return no('rate', 429);
      const path = `shops/${crypto.randomUUID()}.jpg`;
      const { error } = await db.storage.from('market').upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '604800' });
      if (error) { console.error('shop upload', error.message); return no('server', 500); }
      newPhoto = path;
    }
    if (shop && shop.name === name && shop.about === about && shop.qr === qr && !newPhoto && shop.status !== 'rejected') {
      if (shop.pickup !== pickup) await db.from('market_shops').update({ pickup, updated_at: new Date().toISOString() }).eq('id', shop.id);
      return json({ ok: true, status: shop.status });
    }
    if (await over(`mks:${me}`, 10)) { await dropPhoto(newPhoto); return no('rate', 429); }
    const row = { owner: me, owner_class: classId, name, about, pickup, qr, ...(newPhoto ? { photo: newPhoto } : {}), status: 'pending', note: null, reviewed_by: null, rev: (shop?.rev ?? 0) + 1, updated_at: new Date().toISOString() };
    const { error } = await db.from('market_shops').upsert(row, { onConflict: 'owner' });
    if (error) { console.error('shop', error.message); await dropPhoto(newPhoto); return no('server', 500); }
    if (newPhoto && shop?.photo) await dropPhoto(shop.photo);
    return json({ ok: true, status: 'pending' });
  }

  if (a === 'shop_hours') {   // เปิด/ปิดร้านเอง + วันเวลาเปิด: มีผลทันที ไม่ต้องอนุมัติ
    if (!shop) return no('no_shop');
    if (ban) return no('banned_seller', 403);
    if (shop.status === 'hidden') return no('hidden', 403);
    const patch: Record<string, unknown> = {};
    if (typeof b.is_open === 'boolean') patch.is_open = b.is_open;
    if (b.open_days !== undefined) {
      if (b.open_days === null) patch.open_days = null;
      else if (Array.isArray(b.open_days) && b.open_days.length <= 7 && b.open_days.every((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)) patch.open_days = [...new Set(b.open_days as number[])].sort();
      else return no('days');
    }
    if (b.open_from !== undefined || b.open_to !== undefined) {
      const f = b.open_from, t = b.open_to;
      if ((f === null || f === '') && (t === null || t === '')) { patch.open_from = null; patch.open_to = null; }
      else if (typeof f === 'string' && typeof t === 'string' && HHMM.test(f) && HHMM.test(t) && toMin(f) < toMin(t)) { patch.open_from = f; patch.open_to = t; }
      else return no('hours');
    }
    if (!Object.keys(patch).length) return no('bad');
    if (await over(`mkh:${me}`, 60)) return no('rate', 429);
    await db.from('market_shops').update(patch).eq('id', shop.id);
    return json({ ok: true });
  }

  if (a === 'shop_delete') {
    if (!shop) return no('no_shop');
    if (shop.status === 'hidden') return no('hidden', 403);
    const [{ count: open }, { count: reported }] = await Promise.all([
      db.from('market_orders').select('id', { count: 'exact', head: true }).eq('shop_id', shop.id).in('status', ['new', 'accepted']),
      db.from('market_reports').select('shop_id', { count: 'exact', head: true }).eq('shop_id', shop.id),
    ]);
    if (open) return no('open_shop_orders', 409);
    if (reported) return no('reported', 409);   // มีรายงานค้าง ลบหนีไม่ได้
    // ลบร้าน = ออเดอร์หายตาม ผู้ซื้อจะรายงานไม่ได้อีก จึงต้องพ้น 14 วันหลังออเดอร์ล่าสุดที่ร้านรับ
    const { data: sold } = await db.from('market_orders').select('created_at').eq('shop_id', shop.id).in('status', ['accepted', 'done']);
    if ((sold ?? []).some((o) => Date.parse(o.created_at) > Date.now() - 14 * 86400_000)) return no('recent_sales', 409);
    const { data: pics } = await db.from('market_items').select('photo').eq('shop_id', shop.id);
    await db.from('market_shops').delete().eq('id', shop.id);
    for (const p of pics ?? []) await dropPhoto(p.photo);
    await dropPhoto(shop.photo);
    return json({ ok: true });
  }

  if (a === 'item_save') {
    if (ban) return no('banned_seller', 403);
    if (!shop) return no('no_shop');
    if (shop.status === 'hidden') return no('hidden', 403);
    const kind = b.kind === 'food' ? 'food' : 'other';
    const title = clean(b.title, 50), detail = clean(b.detail, 300), price = Number(b.price);
    if (title.length < 2 || !Number.isInteger(price) || price < 1 || price > 5000) return no('short');
    if (kind === 'food' && detail.length < 10) return no('food_detail');   // อาหารต้องบอกส่วนผสม/สิ่งที่อาจแพ้
    for (const t of [title, detail]) { const e = textError(t); if (e) return no(e, 422); }
    let old: { id: string; kind: string; title: string; detail: string; photo: string | null; rev: number; status: string } | null = null;
    if (b.id) {
      if (!isId(b.id)) return no('bad');
      const { data } = await db.from('market_items').select('id,kind,title,detail,photo,rev,status').eq('id', b.id).eq('shop_id', shop.id).maybeSingle();
      if (!data) return no('not_found', 404);
      old = data;
    } else {
      const { count } = await db.from('market_items').select('id', { count: 'exact', head: true }).eq('shop_id', shop.id);
      if ((count ?? 0) >= (shop.status === 'approved' ? MAX_ITEMS : MAX_ITEMS_NEW_SHOP)) return no(shop.status === 'approved' ? 'max_items' : 'max_items_new', 429);
    }
    let photo = old?.photo ?? null;
    if (b.photo) {
      const bytes = photoBytes(b.photo);
      if (!bytes) return no('photo');
      if (await over(`mku:${me}`, UPLOADS_PER_DAY)) return no('rate', 429);
      const path = `${shop.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await db.storage.from('market').upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '604800' });
      if (error) { console.error('upload', error.message); return no('server', 500); }
      photo = path;
    }
    if (!photo) return no('photo');
    // เปลี่ยนแค่ราคาไม่ต้องอนุมัติใหม่ · เปลี่ยนรูป ชื่อ รายละเอียด หรือประเภท ต้องอนุมัติใหม่
    const review = !old || old.status === 'rejected' || old.kind !== kind || old.title !== title || old.detail !== detail || old.photo !== photo;
    const row = { shop_id: shop.id, kind, title, detail, price, photo, updated_at: new Date().toISOString(), ...(review ? { status: 'pending', note: null, reviewed_by: null, rev: (old?.rev ?? 0) + 1 } : {}) };
    const fresh = photo !== (old?.photo ?? null) ? photo : null;
    const { data: saved, error } = old
      ? await db.from('market_items').update(row).eq('id', old.id).eq('rev', old.rev).select('id')
      : await db.from('market_items').insert(row).select('id');
    if (error || !saved?.length) { await dropPhoto(fresh); if (error) console.error('item', error.message); return error ? no('server', 500) : no('changed', 409); }
    if (old && old.photo !== photo) await dropPhoto(old.photo);
    return json({ ok: true, review });
  }

  if (a === 'item_sold' || a === 'item_delete') {
    if (!shop || !isId(b.id)) return no('bad');
    const { data: it } = await db.from('market_items').select('id,photo').eq('id', b.id).eq('shop_id', shop.id).maybeSingle();
    if (!it) return no('not_found', 404);
    if (a === 'item_sold') await db.from('market_items').update({ sold_out: b.sold_out === true }).eq('id', it.id);
    else { await db.from('market_items').delete().eq('id', it.id); await dropPhoto(it.photo); }
    return json({ ok: true });
  }

  if (a === 'order_create') {
    if (!st.selling) return no('not_selling', 403);
    if (!isId(b.shop_id) || !Array.isArray(b.items) || !b.items.length || b.items.length > 5) return no('bad');
    const want = new Map<string, number>();
    for (const x of b.items) {
      const q = Number(x?.qty);
      if (!isId(x?.id) || want.has(x.id) || !Number.isInteger(q) || q < 1 || q > 20) return no('bad');
      want.set(x.id, q);
    }
    const { data: s } = await db.from('market_shops').select('id,owner,qr,status,is_open,open_days,open_from,open_to').eq('id', b.shop_id).maybeSingle();
    if (!s || s.status !== 'approved') return no('not_found', 404);
    if (s.owner === me) return no('own');
    if (!openNow(s)) return no('shop_closed', 403);   // ร้านปิดอยู่ (สวิตช์หรือนอกวันเวลาที่ร้านตั้ง)
    const pay = b.pay === 'qr' ? 'qr' : 'cash';
    if (pay === 'qr' && !s.qr) return no('no_qr');
    const { data: items } = await db.from('market_items').select('id,title,price').eq('shop_id', s.id).eq('status', 'approved').eq('sold_out', false).in('id', [...want.keys()]);
    if ((items ?? []).length !== want.size) return no('sold_out', 409);
    const lines = items!.map((i) => ({ id: i.id, title: i.title, price: i.price, qty: want.get(i.id)! }));
    const total = lines.reduce((n, l) => n + l.price * l.qty, 0);
    const { count } = await db.from('market_orders').select('id', { count: 'exact', head: true }).eq('buyer', me).in('status', ['new', 'accepted']);
    if ((count ?? 0) >= MAX_OPEN_ORDERS) return no('open_orders', 429);
    if (await over(`mko:${me}`, ORDERS_PER_DAY)) return no('rate', 429);
    const code = String(crypto.getRandomValues(new Uint16Array(1))[0] % 10000).padStart(4, '0');
    const { error } = await db.from('market_orders').insert({ shop_id: s.id, buyer: me, buyer_class: classId, items: lines, total, pay, code });
    if (error) { console.error('order', error.message); return no('server', 500); }
    await tell(s.owner, 'มีออเดอร์ใหม่ในร้านของคุณ', 'mine', 'new|' + s.id);
    return json({ ok: true, code, total });
  }

  if (a === 'my_orders') {
    const { data } = await db.from('market_orders').select('id,items,total,pay,code,status,paid_claim,created_at,market_shops(id,name,pickup,qr)').eq('buyer', me).order('created_at', { ascending: false }).limit(20);
    // QR ส่งให้ผู้ซื้อเฉพาะหลังคนขายรับออเดอร์แล้ว และร้านยังอนุมัติอยู่
    const { data: live } = await db.from('market_shops').select('id').eq('status', 'approved');
    const okShop = new Set((live ?? []).map((x) => x.id));
    // deno-lint-ignore no-explicit-any
    return json({ ok: true, orders: (data ?? []).map((o: any) => ({ id: o.id, items: o.items, total: o.total, pay: o.pay, code: o.code, status: o.status, paid_claim: o.paid_claim, created_at: o.created_at, shop_id: o.market_shops?.id, shop: o.market_shops?.name, pickup: o.market_shops?.pickup, qr: o.pay === 'qr' && o.status === 'accepted' && okShop.has(o.market_shops?.id) ? o.market_shops?.qr : null })) });
  }

  if (a === 'order_cancel' || a === 'order_paid') {
    if (!Number.isInteger(b.id)) return no('bad');
    const q = a === 'order_cancel'
      ? db.from('market_orders').update({ status: 'cancelled' }).eq('id', b.id).eq('buyer', me).eq('status', 'new')
      : db.from('market_orders').update({ paid_claim: true }).eq('id', b.id).eq('buyer', me).eq('status', 'accepted').eq('pay', 'qr');
    const { data } = await q.select('id,shop_id');
    if (!data?.length) return no('changed', 409);
    const { data: seller } = await db.from('market_shops').select('owner').eq('id', data[0].shop_id).maybeSingle();
    if (seller) await tell(seller.owner, a === 'order_cancel' ? 'ผู้ซื้อยกเลิกออเดอร์' : 'ผู้ซื้อแจ้งว่าโอนแล้ว เช็กในแอปธนาคาร', 'mine', a + '|' + b.id);
    return json({ ok: true });
  }

  if (a === 'seller_orders') {
    if (!shop) return json({ ok: true, orders: [] });
    // คนขายเห็นแค่ห้องกับรหัสรับของ ไม่เห็นเลขประจำตัวผู้ซื้อ
    const { data } = await db.from('market_orders').select('id,buyer_class,items,total,pay,code,status,paid_claim,created_at').eq('shop_id', shop.id).order('created_at', { ascending: false }).limit(50);
    return json({ ok: true, orders: data ?? [] });
  }

  if (a === 'seller_set') {
    const from = b.status === 'accepted' ? ['new'] : b.status === 'done' ? ['accepted'] : b.status === 'cancelled' ? ['new', 'accepted'] : null;
    if (!shop || !from || !Number.isInteger(b.id)) return no('bad');
    // รับออเดอร์ใหม่ต้องเป็นร้านที่อนุมัติอยู่ · ออเดอร์ที่รับแล้วปิดงานได้แม้กำลังรออนุมัติการแก้ร้าน
    if (b.status === 'accepted' && shop.status !== 'approved') return no('hidden', 403);
    if (b.status !== 'cancelled' && ban) return no('banned_seller', 403);
    const { data } = await db.from('market_orders').update({ status: b.status }).eq('id', b.id).eq('shop_id', shop.id).in('status', from).select('id,buyer');
    if (!data?.length) return no('changed', 409);
    if (b.status !== 'done') await tell(data[0].buyer, b.status === 'accepted' ? 'ร้านรับออเดอร์ของคุณแล้ว' : 'ร้านยกเลิกออเดอร์ของคุณ', 'orders', b.status + '|' + b.id);
    return json({ ok: true });
  }

  if (a === 'report') {
    if (!isId(b.shop_id) || !REASONS.includes(b.reason)) return no('bad');
    const { data: s } = await db.from('market_shops').select('id,owner,status').eq('id', b.shop_id).maybeSingle();
    if (!s || s.owner === me) return no('not_found', 404);
    if (await over(`mkr:${me}`, REPORTS_PER_DAY)) return no('rate', 429);
    await db.from('market_reports').upsert({ shop_id: s.id, reporter: me, reporter_class: classId, reason: b.reason });
    // ซ่อนอัตโนมัตินับเฉพาะคนที่ร้านรับออเดอร์แล้ว กันเพื่อนรุมกดรายงานร้านคู่แข่ง · รายงานอื่นแอดมินเห็นและตัดสินเอง
    const [{ data: all }, { data: bought }] = await Promise.all([
      db.from('market_reports').select('reporter,reporter_class').eq('shop_id', s.id),
      db.from('market_orders').select('buyer').eq('shop_id', s.id).in('status', ['accepted', 'done']),
    ]);
    const buyers = new Set((bought ?? []).map((o) => o.buyer));
    const reps = (all ?? []).filter((r) => buyers.has(r.reporter));
    if (s.status === 'approved' && reps.length >= 3 && new Set(reps.map((r) => r.reporter_class)).size >= 2) {
      await db.from('market_shops').update({ status: 'hidden', note: 'ถูกรายงานหลายครั้ง รอแอดมินตรวจ' }).eq('id', s.id);
    }
    return json({ ok: true });
  }

  return no('bad');
}));
