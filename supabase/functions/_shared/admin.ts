// สิทธิ์แอดมินของทุกฟังก์ชัน: รหัสแอดมิน (ADMIN_HASH) หรือโทเค็นแอดมินอายุสั้นที่ admin-status ออกให้หลังใส่รหัสถูก
// (หน้าแอดมินเก็บโทเค็นไว้ในเครื่องแทนรหัสจริง) · รหัสผิดนับร่วมกันทุกฟังก์ชันต่อ IP: 20 ครั้ง / 10 นาที
import { passwordOk } from './adminpw.ts';
import { reserve } from './limit.ts';

const PREFIX = 'adm1.';
const MAX_TRIES = 20, WINDOW_SECS = 600;
const enc = new TextEncoder();

// ผูกกับ ADMIN_HASH ด้วย: เปลี่ยนรหัสแอดมินแล้วโทเค็นเก่าใช้ไม่ได้ทันที
async function mac(exp: number): Promise<string | null> {
  const secret = Deno.env.get('TOKEN_SECRET'), hash = Deno.env.get('ADMIN_HASH');
  if (!secret || !hash) return null;
  const key = await crypto.subtle.importKey('raw', enc.encode('admin-session|' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(exp + '|' + hash)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function signAdminToken(ttlSecs: number): Promise<string | null> {
  const exp = Math.floor(Date.now() / 1000) + ttlSecs, s = await mac(exp);
  return s ? `${PREFIX}${exp}.${s}` : null;
}

export async function adminTokenOk(v: string): Promise<boolean> {
  const m = v.match(/^adm1\.(\d{9,12})\.([A-Za-z0-9_-]{43})$/);
  if (!m || Number(m[1]) * 1000 < Date.now()) return false;
  const want = await mac(Number(m[1]));
  if (!want) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0;
}
export const isAdminToken = (v: unknown): boolean => typeof v === 'string' && v.startsWith(PREFIX);

export const ipOf = (req: Request) => (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();

// deno-lint-ignore no-explicit-any
export async function adminGate(db: any, ip: string, pw: unknown): Promise<'ok' | 'rate' | 'admin'> {
  if (isAdminToken(pw)) return await adminTokenOk(pw as string) ? 'ok' : 'admin';
  const slot = await reserve(db, 'admpw:' + ip, MAX_TRIES, WINDOW_SECS);
  if (!slot.ok) return 'rate';
  if (await passwordOk(pw)) { await slot.pass(); return 'ok'; }
  await slot.fail();
  await new Promise((r) => setTimeout(r, 800));
  return 'admin';
}
