// ประกาศถึงทุกเครื่อง: ปลายทางเมื่อแตะ และเวลาที่เก็บไว้ส่ง
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, load, rpcs, tables, reset } from '../_shared/testkit.ts';

const pushes: { url: string; ttl: number }[] = [];
// deno-lint-ignore no-explicit-any
(globalThis as any).__push = async (_s: unknown, p: string, o: { TTL: number }) => { pushes.push({ url: JSON.parse(p).url, ttl: o.TTL }); };

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));

test('ประกาศ: เปิดแชท AI ได้เฉพาะค่าที่กำหนด เก็บไว้ส่งถึงเที่ยงคืน · ตรวจจำนวนไม่ส่งอะไร', async () => {
  const real = Date.now;
  Date.now = () => Date.parse('2026-12-25T18:00:00+07:00');
  try {
    for (const [open, url, ttl] of [['ai', './?ai=1', 6 * 3600], [undefined, './', 240], ['https://evil.example', './', 240]] as const) {
      reset(); pushes.length = 0;
      rpcs.auth_blocked = () => false; rpcs.auth_fail = () => null; rpcs.admin_gate = () => true; rpcs.admin_ok = () => null;
      tables.classes = [{ id: 'ม.1/1' }];
      tables.push_subscriptions = [{ endpoint: 'e1', p256dh: 'p', auth: 'a', class_id: 'ม.1/1' }];
      const msg = { password: 'รหัสทดสอบ', action: 'broadcast', title: 'ก', body: 'ข', open };
      const dry = await call({ ...msg, dry: true });
      assert.equal(dry.open, open === 'ai' ? 'ai' : ''); assert.equal(pushes.length, 0);
      assert.equal((await call(msg)).sent, 1);
      assert.deepEqual(pushes, [{ url, ttl }]);
    }
  } finally { Date.now = real; }
});
