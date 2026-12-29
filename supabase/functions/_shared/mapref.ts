// แตะตัวละครในแผนที่เพื่อแอดเพื่อน: game-ticket ใส่รหัสคนที่เข้ารหัสแล้วลงตั๋วเกม เซิร์ฟเวอร์เกมถือไว้แทน
// (อ่านไม่ออก คีย์ไม่ออกจาก Supabase) และส่งให้เฉพาะคนที่แตะ แล้ว social เป็นคนเปิดรหัส
const te = new TextEncoder();
const TTL_SECS = 12 * 3600;

// รหัสคนในโซเชียล/แชท (poster) สูตรเดียวกันทุกที่ แก้ตรงนี้ = คนเดิมกลายเป็นคนใหม่
export const anonId = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)))).slice(0, 6)
  .map((x) => x.toString(16).padStart(2, '0')).join('');

const key = () => crypto.subtle.digest('SHA-256', te.encode('map-f|' + (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')))
  .then((d) => crypto.subtle.importKey('raw', d, 'AES-GCM', false, ['encrypt', 'decrypt']));

export async function sealPerson(poster: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = te.encode(JSON.stringify({ p: poster, e: Math.floor(Date.now() / 1000) + TTL_SECS }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), body));
  return btoa(String.fromCharCode(...iv, ...ct)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// คืน null ถ้าถูกแก้ หมดอายุ หรือไม่ใช่รหัสแบบนี้
export async function openPerson(code: unknown): Promise<string | null> {
  if (typeof code !== 'string' || code.length < 40 || code.length > 200 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    const raw = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await key(), raw.slice(12));
    const o = JSON.parse(new TextDecoder().decode(pt));
    return typeof o.p === 'string' && o.e > Date.now() / 1000 ? o.p : null;
  } catch { return null; }
}
