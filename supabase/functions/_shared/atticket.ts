// ตั๋วเช็กชื่อ QR สำหรับเครื่อง play.classkhab.com (คู่กับ chat-server/attend.mjs)
// คีย์แตกจาก GAME_SECRET ด้วย HMAC (ค่าเดียวกันสองฝั่ง) จึงใช้แทนตั๋วเกมหรือตั๋วแชทไม่ได้
const enc = new TextEncoder();
const hmac = async (key: string, data: string) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(data)));
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const attSecret = async (gameSecret: string) =>
  [...await hmac(gameSecret, 'classkhab-att-v1')].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function attTicket(secret: string, payload: Record<string, unknown>): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64u(await hmac(secret, body))}`;
}
