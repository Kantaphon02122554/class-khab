import test from 'node:test';
import assert from 'node:assert/strict';
import { env, files, load, rpcs, tables } from '../_shared/testkit.ts';

const salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', new TextEncoder().encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));
rpcs.auth_take = () => true; rpcs.auth_give = () => null;

test('แอดมินเปิดรายการ: รูปร้านชื่อแบบเก่าถูกย้าย ชื่อใหม่ไม่มีโฟลเดอร์ย่อย และไม่ย้ายซ้ำ', async () => {
  tables.market_shops = [{ id: 1, owner: '11111', photo: 'shops/11111/a.jpg' }, { id: 2, owner: '22222', photo: null }];
  files.push('market/shops/11111/a.jpg');
  assert.equal((await call({ action: 'admin_list', password: 'รหัสทดสอบ' })).ok, true);
  const to = tables.market_shops[0].photo;
  assert.match(to, /^shops\/[0-9a-f-]{36}\.jpg$/);
  assert.deepEqual(files, ['market/' + to]);
  await call({ action: 'admin_list', password: 'รหัสทดสอบ' });
  assert.equal(tables.market_shops[0].photo, to);
});
