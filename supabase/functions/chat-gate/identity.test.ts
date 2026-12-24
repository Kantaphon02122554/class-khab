import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { env, load, missing, tables } from '../_shared/testkit.ts';
import { signToken, verifyStudentToken } from '../_shared/token.ts';

env.CHAT_SECRET = 'test-secret-not-real-0123456789abcdef';
const call = await load(new URL('./index.ts', import.meta.url));
const ask = (uid: string) => {
  const body = { action: 'identity', uid }, ts = String(Math.floor(Date.now() / 1000));
  return call(body, { 'x-chat-ts': ts, 'x-chat-sig': createHmac('sha256', env.CHAT_SECRET).update(ts + '.' + JSON.stringify(body)).digest('base64url') });
};

test('ตัวตนแชท: อ่านฐานข้อมูลไม่สำเร็จตอบ 503 (ไม่ใช่ "ไม่มีบัญชี") · อ่านรายการตัดบัญชีไม่ได้ตอบ cut = null', async () => {
  tables.students = [{ student_id: '11111', class_id: 'ม.1/1' }];
  tables.token_cuts = [{ account: 'S:11111', ver: 1, cut_at: '2026-12-24T00:00:00.000Z' }];
  assert.equal((await ask('11111')).cut, Date.parse('2026-12-24T00:00:00.000Z'));
  assert.equal((await ask('22222')).status, 404);
  missing.add('token_cuts');
  assert.deepEqual([(await ask('11111')).ok, (await ask('11111')).cut], [true, null]);
  for (const t of ['chat_rooms', 'open_settings', 'students']) {
    missing.clear(); missing.add(t);
    assert.equal((await ask('11111')).status, 503, t);
  }
});

test('ตัดบัญชีแล้วขอตั๋วแชทด้วยโทเค็นเดิมไม่ได้ทันที · โทเค็นที่ออกใหม่ใช้ได้', async () => {
  missing.clear();
  tables.token_cuts = [];
  const room = await signToken('ม.1/1'), old = await signToken('S:11111');
  assert.equal(await verifyStudentToken(old), '11111');   // จำรายการ (ว่าง) ไว้แล้ว
  const ticket = (sid: string) => call({ action: 'ticket', token: room, sid });
  assert.equal((await ticket(old)).ok, true);
  tables.token_cuts = [{ account: 'S:11111', ver: 1, cut_at: new Date().toISOString() }];
  assert.equal((await ticket(old)).status, 401);
  assert.equal((await ticket(await signToken('S:11111'))).ok, true);
});
