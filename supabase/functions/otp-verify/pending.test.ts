import test from 'node:test';
import assert from 'node:assert/strict';
import { load, rpcs, tables } from '../_shared/testkit.ts';
import { hashCode } from '../_shared/otp.ts';

const call = await load(new URL('./index.ts', import.meta.url));
const fails = new Map<string, number>();
rpcs.auth_blocked = (a) => (fails.get(a.p_key) ?? 0) >= a.p_max;
rpcs.auth_fail = (a) => fails.set(a.p_key, (fails.get(a.p_key) ?? 0) + 1);
const email = '12345@thaboschool.ac.th';
const from = (ip: string) => ({ 'cf-connecting-ip': ip });

test('ไม่มีรหัสค้าง: ส่งมากี่ครั้งก็ไม่ถูกนับ บัญชีไม่ถูกล็อก', async () => {
  for (let i = 0; i < 40; i++) assert.equal((await call({ email, code: '000000' }, from('9.9.9.9'))).error, 'expired');
  assert.equal(fails.size, 0);
});

test('เดาผิดจาก IP อื่น ไม่ล็อกเจ้าของบัญชีที่ IP ของตัวเอง', async () => {
  fails.set('vs:12345:9.9.9.9', 15);
  assert.equal((await call({ email, code: '000000' }, from('9.9.9.9'))).status, 429);
  tables.students = [{ student_id: '12345', class_id: 'm1-1' }];
  tables.otp_codes = [{ student_id: '12345', code_hash: await hashCode('123456', '12345', 'test-secret'), expires_at: new Date(Date.now() + 60_000).toISOString(), attempts: 0 }];
  const ok = await call({ email, code: '123456' }, from('1.2.3.4'));
  assert.equal(ok.ok, true);
});

test('รหัสหนึ่งใบยังลองได้ 5 ครั้ง ไม่ว่าจะเปลี่ยน IP', async () => {
  tables.otp_codes = [{ student_id: '12345', code_hash: await hashCode('123456', '12345', 'test-secret'), expires_at: new Date(Date.now() + 60_000).toISOString(), attempts: 0 }];
  for (let i = 0; i < 5; i++) assert.equal((await call({ email, code: '000000' }, from('5.5.5.' + i))).error, 'wrong');
  assert.equal((await call({ email, code: '123456' }, from('1.2.3.4'))).error, 'expired');
});
