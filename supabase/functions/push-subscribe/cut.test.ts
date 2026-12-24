import test from 'node:test';
import assert from 'node:assert/strict';
import { load, rpcs, tables } from '../_shared/testkit.ts';
import { signToken, verifyStudentToken, verifyTeacherToken } from '../_shared/token.ts';

const call = await load(new URL('./index.ts', import.meta.url));
rpcs.auth_take = () => true; rpcs.auth_give = () => null;
const room = 'ม.1/1', key = { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) };
const sub = (n: string) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + n.padEnd(30, 'x'), keys: key });

test('ตัดบัญชีแล้วลงทะเบียนเครื่องแจ้งเตือนผูกกับบัญชีนั้นด้วยโทเค็นเดิมไม่ได้ทันที (นักเรียนและครู)', async () => {
  tables.classes = [{ id: room }];
  tables.students = [{ student_id: '11111', class_id: room }];
  tables.teachers = [{ code_id: 'AB12' }];
  tables.push_subscriptions = []; tables.teacher_push = []; tables.token_cuts = [];
  const token = await signToken(room), sid = await signToken('S:11111'), tt = await signToken('T:AB12');
  assert.equal(await verifyStudentToken(sid), '11111');   // จำรายการ (ว่าง) ไว้แล้ว
  assert.equal(await verifyTeacherToken(tt), 'AB12');
  tables.token_cuts = [{ account: 'S:11111', ver: 1 }, { account: 'T:AB12', ver: 1 }];
  await call({ action: 'subscribe', class_id: room, token, sid, subscription: sub('pupil') });
  assert.equal(tables.push_subscriptions.some((r) => r.student_id === '11111'), false);
  assert.equal((await call({ action: 'subscribe_teacher', token: tt, subscription: sub('staff') })).status, 401);
  assert.equal(tables.teacher_push.length, 0);
  // ล็อกอินใหม่แล้วใช้ได้ตามเดิม
  await call({ action: 'subscribe', class_id: room, token, sid: await signToken('S:11111'), subscription: sub('pupil') });
  assert.equal(tables.push_subscriptions.filter((r) => r.student_id === '11111').length, 1);
  assert.equal((await call({ action: 'subscribe_teacher', token: await signToken('T:AB12'), subscription: sub('staff') })).ok, true);
});

test('การผูกเครื่องกับบัญชีเปลี่ยนตามสถานะการเข้าสู่ระบบ', async () => {
  tables.classes = [{ id: room }];
  tables.students = [{ student_id: '22222', class_id: room }];
  tables.push_subscriptions = []; tables.teacher_push = []; tables.token_cuts = [];
  const token = await signToken(room), sid = await signToken('S:22222'), device = sub('shared');
  const bound = () => tables.push_subscriptions.find((r) => r.endpoint === device.endpoint)?.student_id ?? null;
  await call({ action: 'subscribe', class_id: room, token, sid, subscription: device });
  assert.equal(bound(), '22222');
  await call({ action: 'subscribe', class_id: room, token, subscription: device });   // หน้าเว็บรุ่นเก่า: คงเดิม
  assert.equal(bound(), '22222');
  assert.equal((await call({ action: 'unbind', subscription: device })).ok, true);
  assert.equal(bound(), null);
  await call({ action: 'subscribe', class_id: room, token, sid, subscription: device });
  await call({ action: 'subscribe', class_id: room, token, nobody: true, subscription: device });
  assert.equal(bound(), null);
  assert.equal(tables.push_subscriptions.length, 1, 'ยังรับแจ้งเตือนของห้องได้');
});
