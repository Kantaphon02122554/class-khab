// รัน: node --test chat-server/test/quota.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiTake } from '../chat/filter.mjs';

const now = Date.parse('2026-12-24T10:00:00+07:00');

test('จองได้ไม่เกินเพดาน คืนแล้วจองใหม่ได้ และรีเซ็ตเมื่อขึ้นวันใหม่', () => {
  const held = [1, 2, 3].map(() => aiTake('90001', 'text', 3, now));
  assert.equal(held.every(Boolean), true);
  assert.equal(aiTake('90001', 'text', 3, now), null);
  assert.ok(aiTake('90002', 'text', 3, now));
  held[0]();
  assert.ok(aiTake('90001', 'text', 3, now));
  assert.equal(aiTake('90001', 'text', 3, now), null);
  assert.ok(aiTake('90001', 'text', 3, now + 86_400_000));
});
