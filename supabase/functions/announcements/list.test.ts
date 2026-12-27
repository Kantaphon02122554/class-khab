// รายการประกาศของห้อง: เรียกฟังก์ชันจริงด้วยฐานข้อมูลปลอม
// รัน: node --test supabase/functions/announcements/list.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, missing, reset, tables } from '../_shared/testkit.ts';

const call = await load(new URL('./index.ts', import.meta.url));
const { signToken } = await import('../_shared/token.ts');

const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const date = (days: number) => new Date(Date.now() + 7 * 3_600_000 + days * day).toISOString().slice(0, 10);
const row = (id: number, over: Record<string, unknown> = {}) => ({ id, class_id: 'ม.3/1', kind: 'homework', title: 'งาน ' + id, due_date: null, start_at: null, created_at: ago(1), poster: 'x', ...over });
const list = async () => call({ action: 'list', token: await signToken('ม.3/1') });
const ids = async () => ((await list()).items as { id: number }[]).map((a) => a.id);

test('งานและสอบที่ยังไม่ถึงกำหนดแสดงเสมอ แม้โพสต์ไว้เกิน 30 วัน', async () => {
  reset();
  tables.announcements = [
    row(1, { created_at: ago(55), due_date: date(4) }),
    row(2, { created_at: ago(90), due_date: date(0), kind: 'exam' }),
    row(3, { created_at: ago(55), due_date: date(-1) }),                 // เลยกำหนดแล้วและเก่า = หายตามเดิม
    row(4, { created_at: ago(55) }),                                     // ไม่มีกำหนดและเก่า = หายตามเดิม
    row(5, { created_at: ago(55), due_date: date(4), kind: 'announce' }),
    row(6, { created_at: ago(55), due_date: date(4), class_id: 'ม.3/2' }),
    row(7, { created_at: ago(2), due_date: date(-1) }),
    row(8, { created_at: ago(1) }),
  ];
  assert.deepEqual(await ids(), [8, 7, 1, 2]);   // ใหม่สุดขึ้นก่อน ไม่ซ้ำ
});

test('โพสต์ใหม่เกิน 40 รายการ ไม่ดันงานที่ค้างส่งให้หาย', async () => {
  reset();
  tables.announcements = [row(1, { created_at: ago(55), due_date: date(4) }), ...Array.from({ length: 45 }, (_, i) => row(i + 2, { kind: 'announce' }))];
  const got = await ids();
  assert.equal(got.length, 41);
  assert.ok(got.includes(1));
});

test('งานเก่าที่ยังไม่ถึงกำหนดยังถูกซ่อนตามเดิมเมื่อถูกรายงานครบ หรือยังไม่ถึงเวลาแจ้ง', async () => {
  reset();
  tables.announcements = [
    row(1, { created_at: ago(55), due_date: date(4) }),
    row(2, { created_at: ago(55), due_date: date(4), start_at: new Date(Date.now() + day).toISOString() }),
    row(3, { created_at: ago(55), due_date: date(4) }),
  ];
  tables.announcement_reports = [1, 2, 3].map((n) => ({ announcement_id: 1, reporter: 'r' + n }));
  assert.deepEqual(await ids(), [3]);
});

test('อ่านฐานข้อมูลไม่ได้ = 500', async () => {
  reset();
  missing.add('announcements');
  assert.equal((await list()).status, 500);
});
