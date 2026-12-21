// รัน: node --test supabase/functions/_shared/otp.test.ts (อีเมล/เลขในไฟล์นี้เป็นค่าสมมติ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { ndlpHash, routeLogin, teacherHash } from './otp.ts';

const linked = new Map([['linked.kid@ndlp.go.th', '90001']]);
const find = async (e: string) => linked.get(e) ?? null;
const D = 'thaboschool.ac.th';

test('อีเมล ndlp ที่ผูกแล้ว → นักเรียน ส่งรหัสไปอีเมล ndlp', async () => {
  assert.deepEqual(await routeLogin(' Linked.Kid@NDLP.go.th ', D, find), { kind: 'student', sid: '90001', mailTo: 'linked.kid@ndlp.go.th' });
});
test('อีเมล ndlp ที่ยังไม่ผูก → ndlp_unlinked ไม่ไหลไปทางครู', async () => {
  assert.deepEqual(await routeLogin('nobody@ndlp.go.th', D, find), { kind: 'ndlp_unlinked', email: 'nobody@ndlp.go.th' });
});
test('ครูที่ใช้อีเมล ndlp และอยู่ในรายชื่อครู → ทางครู', async () => {
  const isT = async (e: string) => e === 'teacher.kru@ndlp.go.th';
  assert.deepEqual(await routeLogin('teacher.kru@ndlp.go.th', D, find, isT), { kind: 'teacher', email: 'teacher.kru@ndlp.go.th' });
  assert.deepEqual(await routeLogin('nobody@ndlp.go.th', D, find, isT), { kind: 'ndlp_unlinked', email: 'nobody@ndlp.go.th' });
});
test('อีเมลครู → ทางครูเหมือนเดิม', async () => {
  assert.deepEqual(await routeLogin('teacher.x@gmail.com', D, find), { kind: 'teacher', email: 'teacher.x@gmail.com' });
  assert.deepEqual(await routeLogin('t@sub.ndlp.go.th', D, find), { kind: 'teacher', email: 't@sub.ndlp.go.th' });
});
test('อีเมลโรงเรียน / เลขประจำตัว', async () => {
  assert.deepEqual(await routeLogin('90002', D, find), { kind: 'student', sid: '90002', mailTo: null });
  assert.deepEqual(await routeLogin('90002@thaboschool.ac.th', D, find), { kind: 'student', sid: '90002', mailTo: null });
  assert.deepEqual(await routeLogin('not an email', D, find), { kind: 'format' });
});
test('แฮช ndlp ต่างจากแฮชครู', async () => {
  const e = 'x@ndlp.go.th';
  assert.notEqual(await ndlpHash(e), await teacherHash(e));
  assert.match(await ndlpHash(e), /^[0-9a-f]{64}$/);
});
