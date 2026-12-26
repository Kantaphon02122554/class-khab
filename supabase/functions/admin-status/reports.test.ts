// รายงานตารางผิด: เรียก handler จริงด้วยฐานข้อมูลปลอม
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, load, rpcs, tables, reset } from '../_shared/testkit.ts';

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));

test('รายงานตารางผิด: รวมตามคาบ และแนบคาบที่อยู่ในระบบตอนนี้', async () => {
  reset();
  rpcs.auth_blocked = () => false; rpcs.auth_fail = () => null; rpcs.admin_gate = () => true; rpcs.admin_ok = () => null;
  const rep = (id: number, class_id: string, day: number, period: number, note: string) => ({ id, class_id, day, period, note, created_at: '2026-12-18T0' + id + ':00:00Z', resolved: false });
  tables.schedule_reports = [rep(1, 'ม.5/5', 5, 6, 'การงาน'), rep(2, 'ม.5/5', 5, 6, ''), rep(3, 'ม.6/9', 5, 2, '')];
  tables.schedule_items = [
    { class_id: 'ม.5/5', day: 5, period: 6, subject: 'อ32102', room: '123', teacher: 'ครู ก' },
    { class_id: 'ม.5/5', day: 5, period: 2, subject: 'ห้ามหยิบผิดคาบ', room: '1', teacher: 'ครู ข' },
  ];
  const r = await call({ password: 'รหัสทดสอบ', action: 'schedule_reports' });
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].ids.length, 2);
  assert.equal(r.items[0].now.subject, 'อ32102');
  assert.equal(r.items[1].now, null);
});
