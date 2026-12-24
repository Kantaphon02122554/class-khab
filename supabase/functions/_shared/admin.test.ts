import test from 'node:test';
import assert from 'node:assert/strict';
import { db, env, rpcs } from './testkit.ts';

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
// deno-lint-ignore no-explicit-any
(globalThis as any).Deno = { env: { get: (k: string) => env[k] } };
const { adminGate, signAdminToken, adminTokenOk } = await import('./admin.ts');

const count = new Map<string, number>();
const atomic = () => {
  count.clear();
  rpcs.auth_take = (a) => { const n = (count.get(a.p_key) ?? 0) + 1; count.set(a.p_key, n); return n <= a.p_max; };
  rpcs.auth_give = (a) => count.set(a.p_key, Math.max(0, (count.get(a.p_key) ?? 0) - 1));
};

test('รหัสผิดพร้อมกันจำนวนมาก: ตรวจจริงไม่เกินเพดาน', async () => {
  atomic();
  const out = await Promise.all(Array.from({ length: 60 }, () => adminGate(db, '1.1.1.1', 'ผิด')));
  assert.equal(out.filter((x) => x === 'admin').length, 20);
  assert.equal(out.filter((x) => x === 'rate').length, 40);
  assert.equal(await adminGate(db, '1.1.1.1', 'รหัสทดสอบ'), 'rate');
});

test('รหัสถูกไม่กินโควตา (พร้อมกันเท่าเพดานได้ และใช้ซ้ำได้เรื่อยๆ)', async () => {
  atomic();
  for (let i = 0; i < 5; i++) {
    const out = await Promise.all(Array.from({ length: 20 }, () => adminGate(db, '2.2.2.2', 'รหัสทดสอบ')));
    assert.ok(out.every((x) => x === 'ok'));
  }
  assert.equal(count.get('admpw:2.2.2.2'), 0);
});

test('ยังไม่ได้รัน migration: ใช้ตัวนับเดิม นับเฉพาะรหัสผิด', async () => {
  delete rpcs.auth_take; delete rpcs.auth_give;
  let fails = 0;
  rpcs.auth_blocked = (a) => fails >= a.p_max;
  rpcs.auth_fail = () => { fails++; };
  for (let i = 0; i < 30; i++) assert.equal(await adminGate(db, '3.3.3.3', 'รหัสทดสอบ'), 'ok');
  assert.equal(fails, 0);
  assert.equal(await adminGate(db, '3.3.3.3', 'ผิด'), 'admin');
  assert.equal(fails, 1);
});

test('โทเค็นแอดมิน: ใช้แทนรหัสได้ หมดอายุ/ถูกแก้/เปลี่ยนรหัสแล้วใช้ไม่ได้', async () => {
  atomic();
  const t = (await signAdminToken(60))!;
  assert.equal(await adminGate(db, '4.4.4.4', t), 'ok');
  assert.equal(await adminTokenOk((await signAdminToken(-10))!), false);
  assert.equal(await adminTokenOk(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A')), false);
  assert.equal(await adminTokenOk(t.replace(/\.(\d+)\./, (_m, e) => '.' + (Number(e) + 999) + '.')), false);
  const old = env.ADMIN_HASH; env.ADMIN_HASH = '00:' + '1'.repeat(64);
  assert.equal(await adminTokenOk(t), false);
  env.ADMIN_HASH = old;
});
