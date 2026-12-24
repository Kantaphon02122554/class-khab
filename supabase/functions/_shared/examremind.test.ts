// รัน: node --test supabase/functions/_shared/examremind.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, examNotes } from './examremind.ts';

test('addDays ข้ามเดือนและปี', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('สอบในปฏิทินส่งทุกห้อง รวมกับโพสต์ของห้อง', () => {
  const got = examNotes(['สอบกลางภาค'], [{ class_id: 'ม.3/1', title: 'บทที่ 2', subject: 'ค23101 คณิต' }], ['ม.3/1', 'ม.3/2']);
  assert.deepEqual(got.map((x) => [x.class_id, x.body]), [['ม.3/1', 'สอบกลางภาค · ค23101: บทที่ 2'], ['ม.3/2', 'สอบกลางภาค']]);
  assert.equal(got[0].title, 'อีก 3 วันสอบ (ม.3/1)');
});

test('ไม่มีสอบในปฏิทิน ส่งเฉพาะห้องที่มีโพสต์ ห้องนอกรายการเครื่องก็รวม', () => {
  const got = examNotes([], [{ class_id: 'ม.6/9', title: 'สอบย่อย', subject: null }], ['ม.3/1']);
  assert.deepEqual(got.map((x) => x.class_id), ['ม.6/9']);
});

test('เกิน 3 รายการย่อ และข้อความไม่ยาวเกิน 160', () => {
  const posts = [1, 2, 3, 4, 5].map((i) => ({ class_id: 'ม.1/1', title: 'ก'.repeat(70) + i, subject: null }));
  const [n] = examNotes([], posts, []);
  assert.equal(n.body.length, 160);
});
