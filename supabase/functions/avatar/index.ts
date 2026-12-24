import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { avatarsFor } from '../_shared/avatars.ts';
import { charge, overBudget } from '../_shared/aiPrice.ts';
import { reserve, safe } from '../_shared/limit.ts';

// รูปโปรไฟล์: อวตารสำเร็จรูป 72 แบบ (เลข 0-35 หน้าตาคน · 36-71 รูปสัตว์) หรืออัปโหลดรูปถ่าย
// {action:'mine'|'set_preset'|'set_photo'|'set_outfit'|'remove'|'set_prefs'|'set_albums', token, sid, ...}  ต้องล็อกอินด้วยอีเมลโรงเรียน (มี sid) เพราะผูกกับเลขประจำตัว
// รูปถ่าย: เว็บย่อเป็นสี่เหลี่ยมจัตุรัส 192px JPEG ตัด EXIF; เซิร์ฟเวอร์ตรวจไบต์แรก ขนาด ≤ 90KB แล้วให้ Haiku ตรวจภาพก่อนบันทึก (ระบบปิดเมื่อ AI ใช้ไม่ได้ ไม่ปล่อยผ่าน)
// เก็บใน bucket ส่วนตัว avatars (ชื่อไฟล์สุ่ม) เปิดดูผ่านลิงก์ชั่วคราว 7 วันที่ฟังก์ชัน chat/social/openchat ออกให้เท่านั้น
// ชื่อเล่น/คำอธิบาย/สี (set_prefs) และอัลบั้มเพลงของฉัน (set_albums) เก็บในตาราง user_prefs ให้ตามบัญชีไปทุกเครื่อง เจ้าของเห็นคนเดียว (คืนใน mine)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MODEL = 'claude-haiku-5-5';

// งบและราคา AI อยู่ที่ _shared/aiPrice.ts (บทบาท moderation)
const MAX_BYTES = 90 * 1024;
const MIN_GAP_MS = 20_000;          // เปลี่ยนรูปได้ทุก 20 วินาที
// ชุดแต่งตัว: หมวก 0-5 · แว่น 0-4 · กรอบ 0-5 · เอฟเฟกต์ 0-4 (0 = ไม่ใส่) ตัวเลขต้องตรงกับแค็ตตาล็อกในหน้าเว็บ
const OUTFIT_MAX = [5, 4, 5, 4];
const bkkMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);

const PROMPT = `คุณตรวจรูปโปรไฟล์ที่นักเรียนมัธยมไทยจะใช้ในแอปห้องเรียน ซึ่งเพื่อนทั้งโรงเรียนเห็น
ตอบเป็น JSON บรรทัดเดียวเท่านั้น {"v":"ok"} หรือ {"v":"block","r":"<เหตุผล>"}
เหตุผลมีได้เฉพาะ: sexual (เปลือย โป๊ ท่าทางยั่ว), violent (ความรุนแรง อาวุธ เลือด), unsafe (ยาเสพติด เหล้า บุหรี่ พนัน), offensive (สัญลักษณ์เกลียดชัง ท่าทางหยาบคาย การล้อเลียนหรือประจานคนอื่น), private (ตัวหนังสือที่อ่านได้เป็นเบอร์โทร ไอดีโซเชียล เลขบัตร หรือที่อยู่), other (ไม่ใช่รูปที่เหมาะเป็นโปรไฟล์ เช่น ภาพว่าง โลโก้โฆษณา ภาพหน้าจอ)
รูปถ่ายใบหน้าตัวเอง การ์ตูน สัตว์ วิว สิ่งของ ให้ ok ถ้าไม่แน่ใจให้ block`;

type Verdict = { ok: true } | { ok: false; reason: string } | { err: 'unavailable' };

async function moderateImage(b64: string): Promise<Verdict> {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return { err: 'unavailable' };
  const month = bkkMonth();
  if (await overBudget(db, 'moderation', month)) return { err: 'unavailable' };
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 60, system: PROMPT, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } },
          { type: 'text', text: 'ตรวจรูปนี้' },
        ] }],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) { console.error('avatar moderation http', res.status); return { err: 'unavailable' }; }
    const j = await res.json();
    await charge(db, 'moderation', j.usage, month);
    // deno-lint-ignore no-explicit-any
    const out = (j.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('').trim();
    const m = out.match(/\{[^{}]*\}/);
    if (!m) return { err: 'unavailable' };
    const o = JSON.parse(m[0]);
    if (o.v === 'ok') return { ok: true };
    if (o.v === 'block') return { ok: false, reason: ['sexual', 'violent', 'unsafe', 'offensive', 'private', 'other'].includes(o.r) ? o.r : 'other' };
    return { err: 'unavailable' };
  } catch (e) {
    console.error('avatar moderation', (e as Error).name);
    return { err: 'unavailable' };
  }
}

// ข้อความสั้นจากผู้ใช้: ตัดช่องว่างซ้ำ อักขระควบคุม และความยาวเกิน
const cleanText = (v: unknown, max: number) =>
  typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '';

// อัลบั้มของฉัน: สูงสุด 30 อัลบั้ม × 200 เพลง · รหัสเพลงเป็นตัวเลข (หรือข้อความสั้น) ตรงกับฝั่งหน้าเว็บ
// deno-lint-ignore no-explicit-any
function cleanAlbums(v: unknown): any[] | null {
  if (!Array.isArray(v) || v.length > 30) return null;
  const out = [];
  for (const a of v) {
    if (!a || typeof a !== 'object') return null;
    // deno-lint-ignore no-explicit-any
    const { id, name, items } = a as any;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,24}$/.test(id) || !Array.isArray(items) || items.length > 200) return null;
    const nm = cleanText(name, 40);
    if (!nm) return null;
    const its = items.filter((x) => (Number.isInteger(x) && Math.abs(x) < 1e12) || (typeof x === 'string' && x.length <= 40));
    out.push({ id, name: nm, items: its });
  }
  return out;
}

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  // ครู: โทเค็นครู (ttoken) ตัวระบุ = 'T:'+รหัสครู | นักเรียน: โทเค็นห้อง + sid (ต้องล็อกอินอีเมล)
  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  let who: string | null = null;
  if (tid) {
    const { data: t } = await db.from('teachers').select('code_id').eq('code_id', tid).maybeSingle();
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    who = 'T:' + tid;
  } else {
    const classId = await verifyToken(b?.token);
    if (!classId) return json({ ok: false, error: 'auth' }, 401);
    who = await studentOf(db, b.sid, classId);
    if (!who) return json({ ok: false, error: 'need_email_login' }, 403);
  }
  const sid: string = who;

  // ชื่อเล่น/คำอธิบาย/สี + อัลบั้ม (ไม่ต้องอ่านตาราง profiles)
  if (b.action === 'set_prefs') {
    const color = typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toLowerCase() : '';
    const at = new Date().toISOString();
    const { error } = await db.from('user_prefs').upsert(
      { owner: sid, name: cleanText(b.name, 20), bio: cleanText(b.bio, 80), color, prefs_at: at }, { onConflict: 'owner' });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, at });
  }
  if (b.action === 'set_albums') {
    const albums = cleanAlbums(b.albums);
    if (!albums) return json({ ok: false, error: 'albums' }, 422);
    if (JSON.stringify(albums).length > 60_000) return json({ ok: false, error: 'too_big' }, 422);
    const at = new Date().toISOString();
    const { error } = await db.from('user_prefs').upsert({ owner: sid, albums, albums_at: at }, { onConflict: 'owner' });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, at });
  }

  const { data: cur } = await db.from('profiles').select('kind, preset, img_path, hidden, updated_at').eq('student_id', sid).maybeSingle();
  const mineAva = async () => (await avatarsFor(db, [sid])).get(sid) ?? null;

  if (b.action === 'mine') {
    const { data: up } = await db.from('user_prefs').select('name, bio, color, prefs_at, albums, albums_at').eq('owner', sid).maybeSingle();
    return json({
      ok: true, ava: await mineAva(), hidden: !!cur?.hidden,
      prefs: up?.prefs_at ? { name: up.name, bio: up.bio, color: up.color, at: up.prefs_at } : null,
      albums: up?.albums_at ? { items: up.albums ?? [], at: up.albums_at } : null,
    });
  }

  const tooSoon = cur && Date.now() - new Date(cur.updated_at).getTime() < MIN_GAP_MS;

  if (b.action === 'set_preset') {
    const n = b.preset;
    if (!Number.isInteger(n) || n < 0 || n > 71) return json({ ok: false }, 400);
    if (tooSoon) return json({ ok: false, error: 'slow' }, 429);
    const { error } = await db.from('profiles').upsert(
      { student_id: sid, kind: 'preset', preset: n, img_path: null, hidden: false, updated_at: new Date().toISOString() },
      { onConflict: 'student_id' });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    if (cur?.img_path) await db.storage.from('avatars').remove([cur.img_path]);
    return json({ ok: true, ava: await mineAva() });
  }

  if (b.action === 'set_outfit') {   // บันทึกชุดแต่งตัว (ไม่จำกัดความถี่เท่ารูป เพราะไม่ใช้ AI/ไม่เก็บไฟล์)
    const s = typeof b.outfit === 'string' ? b.outfit : '';
    let val: string | null = null;
    if (s) {
      const parts = s.split(':').map(Number);
      if (!/^\d:\d:\d:\d$/.test(s) || parts.some((n, i) => !Number.isInteger(n) || n < 0 || n > OUTFIT_MAX[i])) return json({ ok: false, error: 'outfit' }, 422);
      val = parts.every((n) => n === 0) ? null : s;
    }
    if (cur) await db.from('profiles').update({ outfit: val }).eq('student_id', sid);
    else if (val) await db.from('profiles').insert({ student_id: sid, kind: 'preset', preset: null, outfit: val });
    return json({ ok: true, ava: await mineAva() });
  }

  if (b.action === 'remove') {
    if (cur?.img_path) await db.storage.from('avatars').remove([cur.img_path]);
    await db.from('profiles').delete().eq('student_id', sid);
    return json({ ok: true, ava: null });
  }

  if (b.action === 'set_photo') {
    if (tooSoon) return json({ ok: false, error: 'slow' }, 429);
    const data = b.file?.data;
    if (typeof data !== 'string' || data.length > 140_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return json({ ok: false, error: 'file' }, 422);
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); } catch { return json({ ok: false, error: 'file' }, 422); }
    if (bytes.length > MAX_BYTES) return json({ ok: false, error: 'too_big' }, 422);
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return json({ ok: false, error: 'file' }, 422);   // ต้องเป็น JPEG จริง

    const q = await reserve(db, 'aia:' + sid, 10, 86400);   // รูปที่ส่งให้ AI ตรวจได้ 10 ครั้ง/คน/วัน
    if (!q.ok) return json({ ok: false, error: 'slow' }, 429);
    await q.fail();
    const v = await moderateImage(data);
    if ('err' in v) return json({ ok: false, error: 'review_unavailable' }, 503);
    if (!v.ok) return json({ ok: false, error: 'ai_' + v.reason }, 422);

    const path = `${crypto.randomUUID()}.jpg`;
    const up = await db.storage.from('avatars').upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '604800', upsert: false });
    if (up.error) { console.error(up.error); return json({ ok: false }, 500); }
    const { error } = await db.from('profiles').upsert(
      { student_id: sid, kind: 'photo', preset: cur?.preset ?? null, img_path: path, hidden: false, updated_at: new Date().toISOString() },
      { onConflict: 'student_id' });
    if (error) { console.error(error); await db.storage.from('avatars').remove([path]); return json({ ok: false }, 500); }
    if (cur?.img_path) await db.storage.from('avatars').remove([cur.img_path]);
    return json({ ok: true, ava: await mineAva() });
  }

  return json({ ok: false }, 400);
}));
