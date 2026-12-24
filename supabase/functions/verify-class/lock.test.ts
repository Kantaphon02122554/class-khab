import test from 'node:test';
import assert from 'node:assert/strict';
import { load, rpcs, tables } from '../_shared/testkit.ts';

const salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', new TextEncoder().encode('ROOM-CODE'), 'PBKDF2', false, ['deriveBits']);
tables.class_access = [{ class_id: 'm1-1', password_hash: hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256)) }];
const call = await load(new URL('./index.ts', import.meta.url));
const count = new Map<string, number>();
rpcs.auth_blocked = (a) => (count.get(a.p_key) ?? 0) >= a.p_max;
rpcs.auth_fail = (a) => count.set(a.p_key, (count.get(a.p_key) ?? 0) + 1);
rpcs.auth_take = (a) => { const n = (count.get(a.p_key) ?? 0) + 1; count.set(a.p_key, n); return n <= a.p_max; };
rpcs.auth_give = (a) => count.set(a.p_key, (count.get(a.p_key) ?? 1) - 1);
const from = (ip: string) => ({ 'cf-connecting-ip': ip });

test('ใส่ผิดจนเต็มจาก IP หนึ่ง คนอื่นในห้องที่ IP อื่นยังเข้าได้', async () => {
  for (let i = 0; i < 200; i++) await call({ class_id: 'm1-1', password: 'x' }, from('9.9.9.9'));
  assert.equal((await call({ class_id: 'm1-1', password: 'ROOM-CODE' }, from('9.9.9.9'))).status, 429);
  assert.equal((await call({ class_id: 'm1-1', password: 'ROOM-CODE' }, from('1.2.3.4'))).ok, true);
  assert.equal(count.get('ch:m1-1'), 200);
});

test('รหัสครูผิดรวมจำนวนมากจากที่อื่น ไม่บล็อกครูคนอื่น', async () => {
  count.set('tdall', 100_000);
  const r = await call({ class_id: '__teacher__', password: 'KRU-AAAA-AAAAAAAA' }, from('1.2.3.4'));
  assert.equal(r.status, 200);
  assert.equal(r.ok, false);
});

test('ทั้งโรงเรียนใช้ IP เดียว: ล็อกอินพร้อมกันจำนวนมาก มีคนพิมพ์ผิดปนด้วย คนที่พิมพ์ถูกเข้าได้ทุกคน', async () => {
  count.clear();
  const out: boolean[] = [];
  for (let i = 0; i < 30; i++) {
    const batch = Array.from({ length: 30 }, (_, j) => call({ class_id: 'm1-1', password: j % 10 === 0 ? 'typo' : 'ROOM-CODE' }, from('7.7.7.7')));
    out.push(...(await Promise.all(batch)).filter((_, j) => j % 10 !== 0).map((r) => r.ok === true));
  }
  assert.equal(out.length, 810);
  assert.equal(out.every(Boolean), true);
});
