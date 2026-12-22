// รหัสแอดมิน (ADMIN_HASH เดียวกับ admin-status) + กันเดารหัส: ผิด 10 ครั้งใน 10 นาทีต่อ IP ต่อฟังก์ชัน
const enc = new TextEncoder();
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
async function passwordOk(pw: unknown): Promise<boolean> {
  const stored = Deno.env.get('ADMIN_HASH');
  if (!stored || typeof pw !== 'string' || pw.length > 200) return false;
  const [saltHex, hashHex] = stored.split(':');
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const got = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: 100_000 }, key, 256));
  const want = fromHex(hashHex);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0;
}
export const ipOf = (req: Request) => (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
// deno-lint-ignore no-explicit-any
export async function adminGate(db: any, prefix: string, ip: string, pw: unknown): Promise<'ok' | 'rate' | 'admin'> {
  const key = prefix + ':' + ip;
  const { data: blocked, error } = await db.rpc('auth_blocked', { p_key: key, p_max: 10, p_window_secs: 600 });
  if (error) throw new Error('auth_blocked ' + error.code);
  if (blocked) return 'rate';
  if (await passwordOk(pw)) return 'ok';
  await db.rpc('auth_fail', { p_key: key, p_window_secs: 600 });
  await new Promise((r) => setTimeout(r, 800));
  return 'admin';
}
