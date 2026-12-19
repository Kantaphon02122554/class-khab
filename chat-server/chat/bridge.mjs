// ทางเชื่อมไป Supabase (ฟังก์ชัน chat-gate) สำหรับงานที่ต้องใช้ข้อมูล/คีย์ที่ไม่อยู่บนเครื่องนี้:
// การแบน (chat_bans/open_bans), การติดตามกันสองฝ่าย (social_follows), ตรวจรูป/ข้อความด้วย AI, แจ้งเตือน
// เซ็นทุกคำขอด้วย CHAT_SECRET (HMAC) · เครื่องนี้ไม่มี TOKEN_SECRET หรือ service role key
import { createHmac } from 'node:crypto';

const FN = process.env.CHAT_GATE_URL || 'https://apolfnkholadtprbyehh.supabase.co/functions/v1/chat-gate';
const ANON = process.env.SUPABASE_ANON || '';
import { CHAT_SECRET as SECRET } from './secret.mjs';

export async function bridge(action, args = {}, ms = 20000) {
  const body = JSON.stringify({ action, ...args });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', SECRET).update(ts + '.' + body).digest('base64url');
  try {
    const r = await fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON, 'x-chat-ts': ts, 'x-chat-sig': sig },
      body, signal: AbortSignal.timeout(ms),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { ok: false, error: j.error || 'http_' + r.status };
  } catch (e) {
    return { ok: false, error: 'net' };
  }
}

// แคชสั้นๆ กันยิงถี่ (สถานะแบน/ติดตามเปลี่ยนไม่บ่อย)
const cache = new Map();
export async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.v;
  const v = await fn();
  if (v && v.ok !== false) cache.set(key, { v, until: Date.now() + ms });
  if (cache.size > 5000) for (const [k, x] of cache) if (x.until < Date.now()) cache.delete(k);
  return v;
}
export const forget = (key) => cache.delete(key);
