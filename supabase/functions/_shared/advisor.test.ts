import test from 'node:test';
import assert from 'node:assert/strict';
import { activeHomerooms, baseRoom, type Homeroom, type Hw, missingWork, termOf } from './advisor.ts';

test('ห้องกลุ่มภาษาอยู่ห้องทะเบียนเดียวกัน', () => {
  assert.equal(baseRoom('ม.4/9(JAP)'), 'ม.4/9');
  assert.equal(baseRoom('ม.4/10'), 'ม.4/10');
});
test('ภาคเรียนตามเวลาไทย', () => {
  assert.equal(termOf(new Date('2026-12-22T00:00:00Z')), '2569/2');
  assert.equal(termOf(new Date('2027-02-01T00:00:00Z')), '2569/2');
  assert.equal(termOf(new Date('2027-04-30T18:00:00Z')), '2570/1');   // 1 พ.ค. เวลาไทย
});
test('ใช้ภาคล่าสุดของปีเดียวกัน ไม่ข้ามปี', () => {
  const r = (class_id: string, code_id: string, term: string): Homeroom => ({ class_id, code_id, term, source: 'admin' });
  const got = activeHomerooms([r('ม.1/1', 'AAAA', '2569/1'), r('ม.1/1', 'BBBB', '2569/2'), r('ม.1/2', 'CCCC', '2569/1'), r('ม.1/3', 'DDDD', '2568/2')], '2569/2');
  assert.deepEqual(got.map((x) => x.code_id), ['BBBB', 'CCCC']);
});
test('งานค้าง: ส่งแล้วไม่นับ งานกลุ่มภาษานับเฉพาะกลุ่ม', () => {
  const h = (id: number, class_id: string): Hw => ({ id, class_id, title: 't', subject: null, due_at: '' });
  const m = missingWork([h(1, 'ม.4/9'), h(2, 'ม.4/9(JAP)')], ['100', '200'], new Map([['100', 'ม.4/9(JAP)'], ['200', 'ม.4/9(KOR)']]), new Set(['1|200']));
  assert.deepEqual(m.get('100')!.map((x) => x.id), [1, 2]);
  assert.deepEqual(m.get('200'), []);
});
