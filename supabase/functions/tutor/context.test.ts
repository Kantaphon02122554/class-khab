import test from 'node:test';
import assert from 'node:assert/strict';
import { studentContext } from './context.ts';

// db ปลอมแบบ query builder: ทุกเมธอดคืนตัวเอง แล้ว await ได้ผลของตารางนั้น
const fake = (rows: Record<string, unknown[]>, broken = '') => ({
  from(table: string) {
    const res = table === broken ? { data: null, error: { code: 'X1' } } : { data: rows[table] ?? [], error: null };
    // deno-lint-ignore no-explicit-any
    const q: any = new Proxy({}, { get: (_t, p) => (p === 'then' ? (ok: (v: unknown) => void) => ok(res) : p === 'maybeSingle' || p === 'single' ? () => Promise.resolve({ ...res, data: null }) : () => q) });
    return q;
  },
});

const now = new Date('2026-12-24T01:00:00Z');

test('บริบทห้อง: อ่านได้ปกติ และถ้าคิวรีพังต้องโยน error ไม่เอาข้อมูลว่างไปแคช', async () => {
  const rows = { announcements: [{ id: 1, kind: 'homework', title: 'ใบงานเศษส่วน', due_date: '2026-12-25', ai_mode: 'hint' }] };
  for (const table of ['announcements', 'announcement_reports', 'substitutes', 'holidays']) {
    await assert.rejects(studentContext(fake(rows, table), 'ม.1/1-' + table, now), /context query/, table);
    assert.match(await studentContext(fake(rows), 'ม.1/1-' + table, now), /ใบงานเศษส่วน/);
  }
});
