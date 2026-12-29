import test from 'node:test';
import assert from 'node:assert/strict';
import { load, tables, env } from '../_shared/testkit.ts';
import { signToken } from '../_shared/token.ts';
import { anonId, openPerson } from '../_shared/mapref.ts';

env.GAME_SECRET = 'g'.repeat(40);
const call = await load(new URL('./index.ts', import.meta.url));
const read = (ticket: string) => Buffer.from(ticket.split('.')[0], 'base64url').toString('utf8');

test('ตั๋วเกม: นักเรียนมีรหัสคนที่เข้ารหัสไว้ ไม่มีเลขประจำตัวหรือรหัสโซเชียลให้อ่าน', async () => {
  const room = 'ม.1/1';
  tables.students = [{ student_id: '11111', class_id: room }];
  const r = await call({ token: await signToken(room), sid: await signToken('S:11111'), nick: '😀'.repeat(30) });
  assert.equal(r.ok, true);
  assert.ok(r.ticket.length <= 600, 'เซิร์ฟเวอร์เกมรับตั๋วไม่เกิน 600 ตัว ได้ ' + r.ticket.length);
  const body = JSON.parse(read(r.ticket));
  const poster = await anonId(room + '|s:11111');
  assert.equal(await openPerson(body.f), poster);
  assert.equal(read(r.ticket).includes('11111'), false);
  assert.equal(read(r.ticket).includes(poster), false);
});

test('ตั๋วเกม: ครูไม่มีรหัสคน', async () => {
  tables.teachers = [{ code_id: 'AB12', name: 'ครูทดสอบ นามสมมติ' }];
  const r = await call({ ttoken: await signToken('T:AB12') });
  assert.equal(r.ok, true);
  assert.equal('f' in JSON.parse(read(r.ticket)), false);
});
