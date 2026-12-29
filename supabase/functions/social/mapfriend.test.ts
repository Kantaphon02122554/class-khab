import test from 'node:test';
import assert from 'node:assert/strict';
import { load, tables, rpcs } from '../_shared/testkit.ts';
import { signToken } from '../_shared/token.ts';
import { anonId, sealPerson, openPerson } from '../_shared/mapref.ts';

const call = await load(new URL('./index.ts', import.meta.url));
rpcs.social_follow_hit = () => true;
const room = 'ม.1/1', far = 'ม.2/2';
const me = await anonId(room + '|s:11111'), friend = await anonId(far + '|s:22222'), silent = await anonId(room + '|s:33333');

const setup = () => {
  tables.students = [{ student_id: '11111', class_id: room }];
  tables.social_rooms = [{ class_id: room, enabled: true }, { class_id: far, enabled: true }];
  tables.chat_members = [{ class_id: room, poster: me, nick: 'ฉันเอง', student_id: '11111' }, { class_id: far, poster: friend, nick: 'เพื่อนต่างห้อง', student_id: '22222' }];
  tables.social_follows = [];
  tables.social_profiles = [];
};
const as = async (action: string, m: unknown) => call({ action, m, token: await signToken(room), sid: await signToken('S:11111') });
const clean = (r: unknown) => { for (const secret of [friend, me, silent, '22222', '33333']) assert.equal(JSON.stringify(r).includes(secret), false, secret); };

test('แผนที่: แตะแล้วเห็นชื่อในโซเชียล และเพิ่มเพื่อนต่างห้องได้ โดยไม่หลุดรหัสคน', async () => {
  setup();
  const code = await sealPerson(friend);
  const st = await as('follow_status', code);
  assert.equal(st.status, 200);
  assert.equal(st.nick, 'เพื่อนต่างห้อง');
  assert.equal(st.is_following, false);
  clean(st);
  const fo = await as('follow', code);
  assert.equal(fo.status, 200);
  assert.equal(fo.is_following, true);
  clean(fo);
  assert.deepEqual(tables.social_follows.map((r) => [r.follower_id, r.following_id]), [[me, friend]]);
});

test('แผนที่: รหัสเสีย หมดอายุ หรือรหัสแบบอื่น ตอบว่าไม่พบ ไม่ตกไปเป็นตัวเอง', async () => {
  setup();
  const good = await sealPerson(friend);
  const real = Date.now;
  Date.now = () => real() - 13 * 3600_000;
  const old = await sealPerson(friend);
  Date.now = real;
  assert.equal(await openPerson(old), null);
  const flipped = good.slice(0, -2) + (good.at(-2) === 'A' ? 'B' : 'A') + good.at(-1);
  for (const bad of [flipped, old, '', 'x', friend, 123, {}, 'A'.repeat(80)]) {
    for (const action of ['follow', 'follow_status']) {
      const r = await as(action, bad);
      assert.equal(r.status, 404, action + ' ' + String(bad).slice(0, 12));
      assert.equal(r.error, 'gone');
      assert.equal('self' in r, false);
    }
  }
  assert.equal(tables.social_follows.length, 0);
});

test('แผนที่: ตัวเอง คนที่ยังไม่ตั้งชื่อ ห้องที่ปิด และคนดูที่ยังไม่ตั้งชื่อ', async () => {
  setup();
  const self = await as('follow', await sealPerson(me));
  assert.equal(self.error, 'follow_self');
  assert.equal((await as('follow_status', await sealPerson(silent))).error, 'gone');
  tables.social_rooms = [{ class_id: room, enabled: true }, { class_id: far, enabled: false }];
  assert.equal((await as('follow', await sealPerson(friend))).error, 'gone');
  setup();
  tables.chat_members = tables.chat_members.filter((m) => m.poster !== me);
  const r = await as('follow', await sealPerson(friend));
  assert.equal(r.error, 'nick_needed');
  assert.equal(tables.social_follows.length, 0);
});
