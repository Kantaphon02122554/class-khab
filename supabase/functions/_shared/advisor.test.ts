import test from 'node:test';
import assert from 'node:assert/strict';
import { activeHomerooms, baseRoom, type Homeroom, type Hw, missingWork, parseDay, parseHomerooms, roomPath, termOf } from './advisor.ts';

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
test('งานค้าง: นับเฉพาะงานของห้องตัวเอง ส่งแล้วไม่นับ', () => {
  const h = (id: number, class_id: string): Hw => ({ id, class_id, title: 't', subject: null, due_at: '' });
  const ids = (m: Map<string, Hw[]>, s: string) => m.get(s)!.map((x) => x.id);
  // งานเดียวกันสั่งทั้งห้องฐานและกลุ่ม: นับครั้งเดียว (กลุ่มมองไม่เห็นของห้องฐาน)
  const m = missingWork([h(1, 'ม.4/9'), h(2, 'ม.4/9(JAP)'), h(3, 'ม.4/9(KOR)')], ['100', '200', '300', '400'],
    new Map([['100', 'ม.4/9(JAP)'], ['200', 'ม.4/9(KOR)'], ['300', 'ม.4/9']]), new Set(['3|200']));
  assert.deepEqual(ids(m, '100'), [2]);
  assert.deepEqual(ids(m, '200'), []);
  assert.deepEqual(ids(m, '300'), [1]);
  assert.deepEqual(ids(m, '400'), [1]);   // ยังไม่มีในแอป: นับงานห้องตามทะเบียน
  // ม.6/9 = id ของกลุ่มจีนเดิม: ญี่ปุ่น/เกาหลีไม่โดนนับ
  const six = missingWork([h(4, 'ม.6/9')], ['1', '2', '3'], new Map([['1', 'ม.6/9(JAP)'], ['2', 'ม.6/9(KOR)'], ['3', 'ม.6/9']]), new Set());
  assert.deepEqual([ids(six, '1'), ids(six, '2'), ids(six, '3')], [[], [], [4]]);
});
test('ครูที่ปรึกษาจาก Smart School: จับคู่รหัสก่อนอีเมล ไม่ทับห้องที่แอดมินตั้ง', () => {
  const body = { academic_year: '2569', term: 2, items: [
    { class: 'ม.1/1', teachers: [{ teacher_code: 'AAAA' }, { teacher_code: 'ZZZZ', email_hash: 'h1' }, { teacher_code: 'YYYY' }] },
    { class: 'ม.4/9(JAP)', teachers: [{ teacher_code: 'AAAA' }] }, { class: 'ม.4/9(KOR)', teachers: [{ teacher_code: 'AAAA' }] },
    { class: 'ม.1/2', teachers: [{ teacher_code: 'AAAA' }] }, { class: 'ห้องแปลก', teachers: [{ teacher_code: 'AAAA' }] }] };
  const p = parseHomerooms(body, new Set(['AAAA', 'BBBB']), new Map([['h1', 'BBBB']]), (t) => new Set(t === '2569/2' ? ['ม.1/2'] : []))!;
  assert.deepEqual(p.rows.map((r) => r.class_id + r.code_id), ['ม.1/1AAAA', 'ม.1/1BBBB', 'ม.4/9AAAA']);
  assert.deepEqual([p.term, p.unmatched, p.kept], ['2569/2', 1, 1]);
  for (const bad of [null, {}, { items: [] }, { academic_year: 'x', term: 2, items: [] }]) assert.equal(parseHomerooms(bad, new Set(), new Map(), () => new Set()), null);
});
test('ครูที่จับคู่ไม่ได้: บอกห้องกับสาเหตุ', () => {
  const t = (teacher_code: string | null, email_hash: string | null) => ({ teacher_code, email_hash });
  const items = [{ class: 'ม.2/13', teachers: [t('AAAA', null)] }, { class: 'ม.1/1', teachers: [t(null, null)] }, { class: 'ม.1/2', teachers: [t(null, 'h9'), t('ZZZZ', 'hx')] }, { class: 'ม.1/3', teachers: [] }, { class: 'ห้องพิเศษ', teachers: [t('AAAA', null)] }];
  const p = parseHomerooms({ academic_year: '2569', term: 2, items }, new Set(['AAAA']), new Map(), () => new Set(), new Set(['h9']))!;
  assert.deepEqual(p.missing, [{ class_id: 'ม.1/1', why: 'no_link' }, { class_id: 'ม.1/2', why: 'no_code' }, { class_id: 'ม.1/2', why: 'unknown' }]);
  assert.deepEqual([p.total, p.empty, p.skipped, p.unmatched, p.rooms.join()], [5, 1, 1, 3, 'ม.2/13']);
});
test('ชื่อห้องใน URL คงเครื่องหมาย / ไว้', () => assert.equal(roomPath('ม.4/9(JAP)'), '%E0%B8%A1.4/9(JAP)'));
test('การมาเรียนวันนี้: วันที่ต้องตรง สถานะแปลกเป็น NO_DATA', () => {
  const m = parseDay({ date: '2026-12-22', students: [{ student_code: 1001, status: 'LATE', late_minutes: 5, absent_30d: 1, early_leave_time: '14:00' }, { student_code: '1002', status: '???', leave_pending: true, approved_leave: 'SICK_LEAVE' }] }, '2026-12-22')!;
  assert.deepEqual(m.get('1001'), { status: 'LATE', late: 5, absent30: 1, pending: false, leave: null, early: '14:00' });
  assert.deepEqual(m.get('1002'), { status: 'NO_DATA', late: 0, absent30: 0, pending: true, leave: 'SICK_LEAVE', early: null });
  assert.equal(parseDay({ date: '2026-12-21', students: [] }, '2026-12-22'), null);
});
