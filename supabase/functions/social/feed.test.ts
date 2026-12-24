import test from 'node:test';
import assert from 'node:assert/strict';
import { load, tables } from '../_shared/testkit.ts';
import { signToken } from '../_shared/token.ts';

const call = await load(new URL('./index.ts', import.meta.url));
const sha = async (s: string, n: number) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex').slice(0, n);

test('ฟีด: รหัสจัดกลุ่มเจ้าของโพสต์ต้องคำนวณจากข้อมูลที่เดาได้ไม่ได้ แต่คนเดียวกันได้รหัสเดียวกัน', async () => {
  const room = 'ม.1/1', other = await sha(room + '|s:22222', 12), me = await sha(room + '|s:11111', 12);
  tables.students = [{ student_id: '11111', class_id: room }];
  tables.social_rooms = [{ class_id: room, enabled: true }];
  tables.social_kudos = [1, 2].map((id) => ({ id, nick: 'ก', kind: 'thank', line: 'x', poster: other, student_id: '22222', hidden: false, story: false, created_at: new Date().toISOString() }));
  const r = await call({ action: 'list', token: await signToken(room), sid: await signToken('S:11111') });
  assert.equal(r.items.length, 2);
  assert.match(r.items[0].au, /^[0-9a-f]{8}$/);
  assert.equal(r.items[0].au, r.items[1].au);
  assert.notEqual(r.items[0].au, await sha(me + '|au|' + other, 8));
  assert.equal(JSON.stringify(r).includes(other), false);
});
