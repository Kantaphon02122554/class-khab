// เรียกฟังก์ชัน pick-group จริง โดยใช้ฐานข้อมูลในหน่วยความจำและโทเค็นปลอม
// รัน: node --test supabase/functions/pick-group/handler.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('npm:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient=()=>globalThis.__db', shortCircuit: true };
    if (spec.endsWith('_shared/token.ts')) return { url: 'data:text/javascript,export const signToken=async(c)=>"room:"+c;export const verifyStudentToken=async(t)=>t==="ok"?"10001":null', shortCircuit: true };
    return next(spec, ctx);
  },
});

// deno-lint-ignore no-explicit-any
const g = globalThis as any;
let student = { student_id: '10001', class_id: '' };
g.__db = {
  from: () => {
    let value: Record<string, unknown> | null = null;
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      update: (v: Record<string, unknown>) => { value = v; return q; },
      eq: () => q,
      maybeSingle: () => Promise.resolve({ data: { ...student }, error: null }),
      then: (ok: (v: unknown) => unknown) => { if (value) Object.assign(student, value); return Promise.resolve({ data: [{ ...student }], error: null }).then(ok); },
    };
    return q;
  },
};
let handler: (r: Request) => Promise<Response>;
g.Deno = { env: { get: () => 'x' }, serve: (h: typeof handler) => { handler = h; } };
await import('./index.ts');

const pick = async (classId: string, group: string, sid = 'ok') => {
  student = { student_id: '10001', class_id: classId };
  const res = await handler(new Request('http://x', { method: 'POST', body: JSON.stringify({ sid, group }) }));
  return { status: res.status, body: await res.json(), now: student.class_id };
};

test('ม.6/9 เลือกญี่ปุ่น/เกาหลี ย้ายห้องได้', async () => {
  for (const x of ['JAP', 'KOR']) {
    const r = await pick('ม.6/9', x);
    assert.equal(r.now, `ม.6/9(${x})`);
    assert.equal(r.body.token, `room:ม.6/9(${x})`);
  }
});

test('ม.6/9 เลือกจีน อยู่ห้องเดิม (ไม่สร้างห้อง ม.6/9(CHI) ที่ไม่มีตาราง)', async () => {
  const r = await pick('ม.6/9', 'CHI');
  assert.equal(r.now, 'ม.6/9');
  assert.equal(r.body.class_id, 'ม.6/9');
});

test('ม.4/9 ม.5/9 เลือกจีน ยังย้ายไปห้อง (CHI) เหมือนเดิม', async () => {
  for (const c of ['ม.4/9', 'ม.5/9']) assert.equal((await pick(c, 'CHI')).now, `${c}(CHI)`);
});

test('ห้องอื่นและคนที่เลือกแล้วย้ายไม่ได้ · โทเค็นไม่ถูกต้องถูกปฏิเสธ', async () => {
  assert.equal((await pick('ม.3/9', 'JAP')).now, 'ม.3/9');
  assert.equal((await pick('ม.6/9(JAP)', 'KOR')).now, 'ม.6/9(JAP)');
  const bad = await pick('ม.6/9', 'JAP', 'bad');
  assert.equal(bad.status, 401);
  assert.equal(bad.now, 'ม.6/9');
});
