// คิวอนุมัติวิดีโอ: เรียก handler จริงด้วยฐานข้อมูลปลอม
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, load, rpcs, tables, reset } from '../_shared/testkit.ts';

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));

test('คลิปรออนุมัติ: ดูคิว อนุมัติ และไม่อนุมัติ', async () => {
  reset();
  rpcs.auth_blocked = () => false; rpcs.auth_fail = () => null; rpcs.admin_gate = () => true; rpcs.admin_ok = () => null;
  tables.social_videos = [{ id: 1, kudos_id: 7, class_id: 'ม.1/1', path: 'a.mp4', status: 'review' }, { id: 2, kudos_id: 8, class_id: 'ม.1/1', path: 'b.mp4', status: 'review' }];
  tables.social_kudos = [{ id: 7, nick: 'ก', student_id: '1', line: 'x' }, { id: 8, nick: 'ข', student_id: '2', line: 'y' }];
  const pw = { password: 'รหัสทดสอบ' };
  const q = await call({ ...pw, action: 'social_video_queue' });
  assert.equal(q.pending.length, 2);
  assert.equal((await call({ action: 'social_video_queue', password: 'ผิด' })).status, 401);
  assert.equal((await call({ ...pw, action: 'social_video_review', id: 1, ok: true })).ok, true);
  assert.equal((await call({ ...pw, action: 'social_video_review', id: 2, ok: false })).ok, true);
  assert.deepEqual(tables.social_videos.map((v) => v.status), ['ok', 'dead']);
  assert.equal((await call({ ...pw, action: 'social_video_review', id: 1, ok: false })).status, 404);
});
