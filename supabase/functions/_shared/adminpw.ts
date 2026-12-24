// ตรวจรหัสแอดมิน (PBKDF2-SHA256 100,000 รอบ เก็บใน secret ADMIN_HASH = "saltHex:hashHex") — เหมือนใน admin-status
// ผู้เรียกต้องกันเดารหัสเอง (auth_blocked/auth_fail ด้วยคีย์ aip:<ip> ตัวเดียวกับ admin-status)
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

export async function passwordOk(pw: unknown): Promise<boolean> {
  const stored = Deno.env.get('ADMIN_HASH');
  if (!stored || typeof pw !== 'string' || pw.length > 200) return false;
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const got = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: 100_000 }, key, 256));
  const want = fromHex(hashHex);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0;
}
