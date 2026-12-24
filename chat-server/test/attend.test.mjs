// รัน: node --test chat-server/test/attend.test.mjs (ใช้ node:sqlite แทน better-sqlite3 · ข้อมูลสมมติ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { attSecret, attTicket } from '../../supabase/functions/_shared/atticket.ts';

process.env.GAME_SECRET = 'test-secret-not-real-0123456789abcdef';
const { ATT_SECRET, STEP_MS, makeAttend, codeFor, readCode, bkkDate } = await import('../attend.mjs');

const now = Date.parse('2026-12-24T08:40:05+07:00');
const key = await attSecret(process.env.GAME_SECRET);
const e = now / 1000 + 600;
const teacher = await attTicket(key, { k: 't', tid: 'AAAA', c: 'ม.3/1', p: 1, d: bkkDate(now), e });
const pupil = (sid, c = 'ม.3/1') => attTicket(key, { k: 's', sid, c, e });

test('คีย์ฝั่ง Supabase กับฝั่งเครื่องตรงกัน', () => assert.equal(key, ATT_SECRET));

test('รหัสใช้ได้ช่วงปัจจุบันและช่วงก่อนหน้าเท่านั้น', () => {
  const c = codeFor('abc', now);
  assert.equal(readCode(c, now), 'abc');
  assert.equal(readCode(c, now + STEP_MS), 'abc');
  assert.equal(readCode(c, now + 2 * STEP_MS), 'expired');
  assert.equal(readCode(c.replace(/.$/, (x) => (x === 'A' ? 'B' : 'A')), now), null);
  assert.equal(readCode('zzz', now), null);
});

test('เปิดคาบ สแกน ซ้ำ ผิดห้อง เครื่องเดียวสองคน และลบหลัง 7 วัน', async () => {
  const api = makeAttend(new DatabaseSync(':memory:'));
  const open = api.teacher(teacher, now);
  assert.equal(open.ok, true);
  assert.equal(api.scan(await pupil('90001'), open.code, 'device-AAAA', now).already, false);
  assert.equal(api.scan(await pupil('90001'), open.code, 'device-AAAA', now).already, true);
  assert.equal(api.scan(await pupil('90002'), open.code, 'device-BBBB', now).ok, true);
  assert.equal(api.scan(await pupil('90003'), open.code, 'device-AAAA', now).ok, true);
  assert.equal(api.scan(await pupil('90004', 'ม.3/2'), open.code, 'device-CCCC', now).error, 'room');
  assert.equal(api.scan(await pupil('90005'), open.code, 'device-DDDD', now + 3 * STEP_MS).error, 'expired');
  assert.equal(api.scan(teacher, open.code, 'x', now).error, 'ticket');   // ตั๋วครูใช้สแกนไม่ได้
  const again = api.teacher(teacher, now);
  assert.deepEqual(again.scans.map((s) => [s.sid, s.shared]), [['90001', true], ['90002', false], ['90003', true]]);
  assert.equal(api.teacher(teacher, now + 86_400_000).ok, false);   // ตั๋วหมดอายุแล้ว
  api.purge(now + 8 * 86_400_000);
  assert.equal(api.teacher(teacher, now).scans.length, 0);
});
