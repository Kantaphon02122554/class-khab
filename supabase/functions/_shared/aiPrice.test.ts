// รัน: node --test supabase/functions/_shared/aiPrice.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { microUsd, capMicro, overBudget, charge } from './aiPrice.ts';

const fakeDb = (row: unknown, error: unknown = null, rpcError: unknown = null, total: unknown = null) => {
  const calls: [string, Record<string, unknown>][] = [];
  const table = (t: string) => { const q = { select: () => q, eq: () => q, maybeSingle: async () => (t === 'ai_budget' ? { data: total, error: null } : { data: row, error }) }; return q; };
  return { calls, from: table, rpc: async (n: string, a: Record<string, unknown>) => { calls.push([n, a]); return { error: n === 'ai_charge_role' ? rpcError : null }; } };
};

test('ราคารวมโทเค็นแคช', () => {
  assert.equal(microUsd({ input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 800, cache_read_input_tokens: 2000 }), Math.round(100 + 50 + 100 + 20));
  assert.equal(microUsd(undefined), 0);
});

test('เพดานตามบทบาท และอ่านไม่ได้ถือว่าหมด', async () => {
  assert.equal(capMicro('student'), 5_000_000);
  assert.equal(capMicro('admin'), 500_000);
  assert.equal(await overBudget(fakeDb(null), 'student', '2026-12'), false);
  assert.equal(await overBudget(fakeDb({ micro_usd: 5_000_000 }), 'student', '2026-12'), true);
  assert.equal(await overBudget(fakeDb({ micro_usd: 2_000_000 }), 'moderation', '2026-12', 0.5), true);
  assert.equal(await overBudget(fakeDb(null, { code: '42P01' }), 'student', '2026-12'), true);
  assert.equal(await overBudget(fakeDb(null, null, null, { micro_usd: 12_000_000 }), 'student', '2026-12'), true);   // ยอดรวมถึงเพดานรวม
});

test('บันทึกตามบทบาท ถ้ายังไม่มีฟังก์ชันใหม่ลงยอดรวมเดิม', async () => {
  const ok = fakeDb(null);
  await charge(ok, 'teacher', { input_tokens: 10 }, '2026-12');
  assert.deepEqual(ok.calls.map((c) => c[0]), ['ai_charge_role']);
  const old = fakeDb(null, null, { code: 'PGRST202' });
  await charge(old, 'moderation', { output_tokens: 10 }, '2026-12');
  assert.deepEqual(old.calls.map((c) => c[0]), ['ai_charge_role', 'ai_charge']);
});
