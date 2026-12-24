import test from 'node:test';
import assert from 'node:assert/strict';
import { env, load, rpcs, tables } from '../_shared/testkit.ts';
import { verifyStudentToken, signToken } from '../_shared/token.ts';

const salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', new TextEncoder().encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));
rpcs.auth_take = () => true; rpcs.auth_give = () => null;
const pw = { password: 'รหัสทดสอบ' };

test('แอดมินตัดบัญชีทีละคน: เพิ่มเลขรุ่น ถอดเครื่องแจ้งเตือนของคนนั้น และเก็บโทเค็นแอดมินแยก', async () => {
  tables.students = [{ student_id: '11111', class_id: 'ม.1/1' }];
  tables.teachers = [{ code_id: 'AB12', name: 'ครูทดสอบ' }];
  tables.push_subscriptions = [{ endpoint: 'a', student_id: '11111' }, { endpoint: 'b', student_id: '22222' }];
  tables.token_cuts = [];
  assert.equal((await call({ action: 'token_cut', account: 'S:11111' })).status, 401);
  assert.equal((await call({ ...pw, action: 'token_cut', account: 'S:99999' })).status, 404);
  assert.equal((await call({ ...pw, action: 'token_cut', account: 'ม.1/1' })).status, 404);
  assert.equal((await call({ ...pw, action: 'token_cut', account: 'S:11111' })).ok, true);
  assert.equal((await call({ ...pw, action: 'token_cut', account: 'S:11111' })).ok, true);
  assert.equal(tables.token_cuts.length, 1);
  assert.equal(tables.token_cuts[0].ver, 2);
  assert.deepEqual(tables.push_subscriptions.map((r) => r.endpoint), ['b']);
  assert.equal(await verifyStudentToken(await signToken('S:11111')), '11111');
  const t = await call({ ...pw, action: 'admin_login', keep: false });
  assert.match(t.token, /^adm1\./);
  assert.equal((await call({ password: t.token, action: 'token_accounts' })).ok, true);
  assert.equal((await call({ password: t.token, action: 'admin_login' })).status, 401);
});
