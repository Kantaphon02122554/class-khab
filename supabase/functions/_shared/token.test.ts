import test from 'node:test';
import assert from 'node:assert/strict';

const env: Record<string, string> = { TOKEN_SECRET: 'test-secret', SUPABASE_URL: 'http://db', SUPABASE_SERVICE_ROLE_KEY: 'k' };
// deno-lint-ignore no-explicit-any
(globalThis as any).Deno = { env: { get: (k: string) => env[k] } };
let db: 'missing' | 'down' | { account: string; ver: number }[] = 'missing';
globalThis.fetch = (async () => {
  if (db === 'down') throw new Error('net');
  return db === 'missing' ? new Response('', { status: 404 }) : new Response(JSON.stringify(db));
}) as typeof fetch;
const { signToken, verifyStudentToken, verifyTeacherToken, verifyToken } = await import('./token.ts');
let skew = 0;
const real = Date.now;
Date.now = () => real() + skew;
const later = () => { skew += 600_000; };   // ให้รายการที่จำไว้หมดอายุ

// โทเค็นรูปแบบเดิม (ก่อนมีเลขรุ่น) สร้างตรงๆ ให้เหมือนของที่อยู่ในเครื่องผู้ใช้
async function oldToken(c: string) {
  const b64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('base64url');
  const payload = b64(new TextEncoder().encode(JSON.stringify({ c })));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return payload + '.' + b64(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(payload)));
}

test('โทเค็นเดิมใช้ได้ทั้งตอนยังไม่มีตาราง อ่านไม่ได้ และตอนไม่มีใครถูกตัด', async () => {
  const s = await oldToken('S:11111'), t = await oldToken('T:AB12');
  for (const state of ['missing', 'down', [] as never[]] as const) {
    db = state; later();
    assert.equal(await verifyStudentToken(s), '11111');
    assert.equal(await verifyTeacherToken(t), 'AB12');
  }
  assert.equal(await signToken('S:11111'), s);
});

test('ตัดบัญชีเดียว: โทเค็นเก่าใช้ไม่ได้ ล็อกอินใหม่ใช้ได้ บัญชีอื่นและโทเค็นห้องไม่กระทบ', async () => {
  const s = await oldToken('S:11111'), other = await oldToken('S:22222'), t = await oldToken('T:AB12'), room = await oldToken('ม.1/1');
  db = [{ account: 'S:11111', ver: 1 }, { account: 'T:AB12', ver: 2 }]; later();
  assert.equal(await verifyStudentToken(s), null);
  assert.equal(await verifyTeacherToken(t), null);
  assert.equal(await verifyStudentToken(other), '22222');
  assert.equal(await verifyToken(room), 'ม.1/1');
  assert.equal(await verifyStudentToken(await signToken('S:11111')), '11111');
  assert.equal(await verifyTeacherToken(await signToken('T:AB12')), 'AB12');
  db = 'down'; later();
  assert.equal(await verifyStudentToken(s), null);   // อ่านไม่ได้ชั่วคราว: ยังจำรายการล่าสุด
});
