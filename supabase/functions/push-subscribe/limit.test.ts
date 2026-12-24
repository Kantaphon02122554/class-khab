import test from 'node:test';
import assert from 'node:assert/strict';
import { load, rpcs, tables } from '../_shared/testkit.ts';
import { signToken } from '../_shared/token.ts';

const call = await load(new URL('./index.ts', import.meta.url));
rpcs.auth_take = () => true; rpcs.auth_give = () => null;
const room = 'ม.1/1', key = { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) };
const sub = (n: string) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + n.padEnd(30, 'x'), keys: key });
const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();

test('ห้องเต็ม: คนที่ล็อกอินรายคนแทนที่เครื่องไม่ระบุตัวเก่าสุดได้ คนไม่ระบุตัวได้ full', async () => {
  tables.classes = [{ id: room }];
  tables.students = [{ student_id: '11111', class_id: room }];
  tables.push_subscriptions = Array.from({ length: 150 }, (_, i) => ({ endpoint: 'old' + i, class_id: room, created_at: at(150 - i) }));
  const token = await signToken(room);
  assert.equal((await call({ action: 'subscribe', class_id: room, token, subscription: sub('guest') })).error, 'full');
  assert.equal((await call({ action: 'subscribe', class_id: room, token, sid: await signToken('S:11111'), subscription: sub('pupil') })).ok, true);
  assert.equal(tables.push_subscriptions.length, 150);
  assert.equal(tables.push_subscriptions.some((r) => r.endpoint === 'old149'), false);
});

test('คนหนึ่งมีเครื่องได้ไม่เกิน 15 เครื่อง เก่าสุดถูกถอด', async () => {
  tables.push_subscriptions = Array.from({ length: 15 }, (_, i) => ({ endpoint: 'mine' + i, class_id: room, student_id: '11111', created_at: at(i) }));
  assert.equal((await call({ action: 'subscribe', class_id: room, token: await signToken(room), sid: await signToken('S:11111'), subscription: sub('new') })).ok, true);
  assert.equal(tables.push_subscriptions.length, 15);
  assert.equal(tables.push_subscriptions.some((r) => r.endpoint === 'mine0'), false);
});
