// แจ้งเตือนคาบต่อไป: เรียกฟังก์ชันจริงด้วยฐานข้อมูลและตัวส่ง push ปลอม (ไม่ส่งจริง ไม่ต่อเน็ต)
// รัน: node --test supabase/functions/notify-upcoming/handler.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const data = (code: string) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('npm:@supabase/supabase-js')) return data('export const createClient=()=>globalThis.__db');
    if (spec.endsWith('_shared/push.ts')) return data('export const sendPush=(...a)=>globalThis.__push(...a)');
    return next(spec, ctx);
  },
});

// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const row = (period: number, subject = 'ค21101') => ({ class_id: 'ม.1/1', period, subject, subject_name: 'คณิต', room: '111', teacher: 'ครูทดสอบ' });
let exams: unknown[] = [], examError: unknown = null;
let holiday: unknown = null, claimed = new Set<string>(), pushes: { title: string; body: string }[] = [], deleted = 0, sendResult = { sent: 1, failed: 0 };

g.__db = {
  from(table: string) {
    let op = 'select', arg: Record<string, unknown> = {};
    const q: unknown = new Proxy({}, {
      get: (_t, p) => {
        if (p === 'then') return (ok: (v: unknown) => void) => {
          let out: unknown = [];
          if (table === 'holidays') out = holiday;
          else if (table === 'events') { ok({ data: examError ? null : exams, error: examError }); return; }
          else if (table === 'period_schedules') out = null;
          else if (table === 'schedule_items') out = [row(1), row(2, 'ว21101'), row(4, 'พักกลางวัน'), row(5, 'ส21101')];
          else if (table === 'push_subscriptions') out = [{ endpoint: 'e', p256dh: 'p', auth: 'a' }];
          else if (table === 'notification_log' && op === 'upsert') {
            const k = [arg.class_id, arg.day, arg.period].join();
            out = claimed.has(k) ? [] : [{ period: arg.period }];
            claimed.add(k);
          } else if (table === 'notification_log' && op === 'delete') { deleted++; claimed.clear(); }
          ok({ data: out, error: null });
        };
        return (a: Record<string, unknown>) => { if (p === 'upsert' || p === 'delete' || p === 'update') { op = String(p); arg = a ?? {}; } return q; };
      },
    });
    return q;
  },
};
g.__push = (_db: unknown, _list: unknown, payload: { title: string; body: string }) => { pushes.push(payload); return Promise.resolve(sendResult); };

let handler: (req: Request) => Promise<Response>;
g.Deno = { env: { get: (k: string) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'test-only-key' : undefined) }, serve: (f: typeof handler) => { handler = f; } };
await import('./index.ts');

// พฤหัสบดี 24 ธ.ค. 2026
const run = async (hhmm: string, date = '2026-12-24') => {
  const res = await handler(new Request(`http://x/n?at=${date}T${hhmm}:00%2B07:00`, { headers: { Authorization: 'Bearer test-only-key' } }));
  return { status: res.status, body: await res.json() };
};
const reset = () => { exams = []; examError = null; holiday = null; claimed = new Set(); pushes = []; deleted = 0; sendResult = { sent: 1, failed: 0 }; };

test('คาบแรกแจ้งก่อนเริ่ม 15 นาที คาบถัดไปแจ้งตอนคาบก่อนหน้าจบ', async () => {
  reset();
  await run('08:04'); assert.equal(pushes.length, 0);
  await run('08:05'); assert.equal(pushes.length, 1); assert.match(pushes[0].body, /เริ่ม 08:20/);
  await run('09:10'); assert.equal(pushes.length, 2); assert.match(pushes[1].body, /เริ่ม 09:15/);
});

test('cron ยิงซ้ำในช่วงย้อนหลังไม่ส่งซ้ำ และพ้นช่วงแล้วไม่ส่ง', async () => {
  reset();
  await run('09:10'); await run('09:11'); await run('09:12');
  assert.equal(pushes.length, 1);
  reset();
  await run('09:13'); assert.equal(pushes.length, 0);
});

test('คาบที่ไม่มีคาบก่อนหน้า (หลังพัก) แจ้งตอนคาบพักจบ และไม่แจ้งพักกลางวัน', async () => {
  reset();
  await run('11:00'); assert.equal(pushes.length, 0);
  await run('12:05'); assert.equal(pushes.length, 1); assert.match(pushes[0].body, /เริ่ม 12:10/);
});

test('ส่งไม่ออกเลย = ลบ log ให้รอบถัดไปลองใหม่', async () => {
  reset(); sendResult = { sent: 0, failed: 1 };
  await run('08:05'); assert.equal(deleted, 1);
  sendResult = { sent: 1, failed: 0 };
  await run('08:06'); assert.equal(pushes.length, 2);
});

test('วันหยุด เสาร์อาทิตย์ และคนที่ไม่มีคีย์ ไม่ส่ง', async () => {
  reset(); holiday = { note: 'หยุด' };
  assert.equal((await run('08:05')).body.skipped, 'holiday');
  holiday = null;
  assert.equal((await run('08:05', '2026-12-26')).body.skipped, 'weekend');
  const res = await handler(new Request('http://x/n', { headers: { Authorization: 'Bearer wrong' } }));
  assert.equal(res.status, 401);
  assert.equal(pushes.length, 0);
});

test('วันที่อยู่ในช่วงสอบไม่ส่ง พ้นช่วงสอบหรืออ่านปฏิทินไม่ได้ ส่งตามปกติ', async () => {
  reset(); exams = [{ title: 'สอบกลางภาค' }];
  const res = await run('08:05');
  assert.equal(res.body.skipped, 'exam');
  assert.equal(pushes.length, 0);
  exams = [];
  await run('08:05'); assert.equal(pushes.length, 1);
  reset(); examError = { message: 'x' };
  await run('08:05'); assert.equal(pushes.length, 1);
});
