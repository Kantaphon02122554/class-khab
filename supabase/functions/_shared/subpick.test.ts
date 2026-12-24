// รัน: node --test supabase/functions/_shared/subpick.test.ts (ข้อมูลครูในไฟล์นี้เป็นค่าสมมติ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { assign, candidates, periodsOf, type Teacher } from './subpick.ts';

const s = (day: number, period: number, subject = 'ว31101', cls = 'ม.4/1') => ({ day, period, subject, class: cls });
const T = (code_id: string, ...schedule: unknown[]): Teacher => ({ code_id, schedule });
const base = { dow: 1, absent: ['AAAA'] };
const need = { period: 2, subject: 'ค31101', class: 'ม.4/2' };

test('ตัดครูที่ไม่อยู่ ครูที่มีสอนคาบนั้น และครูที่ไม่มีตาราง', () => {
  const list = [T('AAAA', s(1, 2)), T('BUSY', s(1, 2)), T('FREE', s(1, 3)), T('NONE'), { code_id: 'NULL', schedule: null }];
  assert.deepEqual(candidates(list, need, base), ['FREE']);
});

test('เพดานสอนแทน 2 คาบ/วัน และรวม 6 คาบ/วัน', () => {
  const two = T('TWO1', s(1, 9));
  const full = T('FULL', s(1, 3), s(1, 4), s(1, 5), s(1, 6), s(1, 7), s(1, 8));
  const five = T('FIVE', s(1, 3), s(1, 4), s(1, 5), s(1, 6), s(1, 7));
  const taken = [{ taker_id: 'TWO1', period: 3 }, { taker_id: 'TWO1', period: 4 }];
  assert.deepEqual(candidates([two, full, five], need, { ...base, taken }), ['FIVE']);
});

test('พักกลางวันไม่นับเป็นคาบสอน และคาบที่ปฏิเสธ/ขอคนแทนไว้ถือว่าไม่ว่าง', () => {
  const list = [T('LNCH', s(1, 2, 'พักกลางวัน'), s(1, 3)), T('AWAY', s(1, 3))];
  assert.deepEqual(candidates(list, need, { ...base, away: ['AWAY|2'] }), ['LNCH']);
});

test('เรียง: สอนแทนเดือนนี้น้อย → กลุ่มสาระเดียวกัน → เคยสอนห้องนั้น → คาบน้อย', () => {
  const list = [
    T('MANY', s(2, 1, 'ค31102', 'ม.4/2')),
    T('MATH', s(1, 3, 'ค31102', 'ม.5/1'), s(1, 4)),
    T('ROOM', s(1, 3, 'ท31101', 'ม.4/2 talent')),
    T('IDLE', s(2, 1, 'ท31101', 'ม.6/1')),
  ];
  assert.deepEqual(candidates(list, need, { ...base, monthCount: new Map([['MANY', 3]]) }), ['MATH', 'ROOM', 'IDLE', 'MANY']);
});

test('จัดทั้งวัน: ไม่เกินคนละ 2 คาบ และคาบที่ไม่มีใครว่างเป็น null', () => {
  const list = [T('ONE1', s(2, 1)), T('TWO2', s(1, 1), s(1, 2), s(1, 3))];
  const needs = [1, 2, 3, 4].map((period) => ({ period }));
  const got = assign(list, needs, base);
  assert.equal(got.filter((x) => x.code_id === 'ONE1').length, 2);
  assert.deepEqual(got.map((x) => x.period), [1, 2, 3, 4]);
  assert.equal(got.find((x) => x.period === 4)!.code_id !== null, true);
  assert.equal(got.filter((x) => x.code_id === null).length, 1);
});

test('จัดคาบที่มีตัวเลือกน้อยสุดก่อน', () => {
  // คาบ 1 เลือกได้ทั้งสองคน คาบ 2 เลือกได้แค่ FLEX ถ้าเพดาน 1 คาบ คาบ 2 ต้องได้ FLEX
  const list = [T('FLEX', s(2, 1)), T('ONLY', s(1, 2))];
  assert.deepEqual(assign(list, [{ period: 1 }, { period: 2 }], { ...base, maxSubPerDay: 1 }), [{ period: 1, code_id: 'ONLY' }, { period: 2, code_id: 'FLEX' }]);
});

test('periodsOf รวมคาบซ้ำและตัดพักกลางวัน', () => {
  assert.deepEqual(periodsOf([s(1, 3), s(1, 1), s(1, 3, 'x'), s(1, 4, 'พักกลางวัน'), s(2, 1)], 1).map((x) => x.period), [1, 3]);
});

test('ครูที่ขอคนแทนคาบอื่นวันนั้นถูกเรียงไว้ท้าย', () => {
  const list = [T('MAYB', s(2, 1, 'ค31102')), T('SURE', s(2, 1, 'ท31101'))];
  assert.deepEqual(candidates(list, need, { ...base, doubtful: ['MAYB'] }), ['SURE', 'MAYB']);
});
