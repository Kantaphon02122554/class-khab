// เรียกฟังก์ชัน tutor-remind จริง โดยใช้ฐานข้อมูลในหน่วยความจำ push ปลอม และ AI ปลอม (ไม่ต่อเน็ต)
// รัน: node --test supabase/functions/tutor-remind/handler.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('npm:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient=()=>globalThis.__db', shortCircuit: true };
    if (spec.startsWith('npm:web-push')) return { url: 'data:text/javascript,export default {setVapidDetails(){},sendNotification:(...a)=>globalThis.__push(...a)}', shortCircuit: true };
    return next(spec, ctx);
  },
});

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const env: Record<string, string> = { SUPABASE_URL: 'http://db', SUPABASE_SERVICE_ROLE_KEY: 'service-test', ANTHROPIC_API_KEY: 'test-only' };
const tables: Record<string, Row[]> = {};

const table = (name: string) => {
  let op = 'select', value: Row = {}, opts: Row = {}, one = false, returning = false, from = 0, to = 1e9;
  const filters: ((r: Row) => boolean)[] = [];
  const run = () => {
    const rows = (tables[name] ??= []), hit = rows.filter((r) => filters.every((f) => f(r)));
    let data: Row[] | null = hit.slice(from, to).map((r) => ({ ...r }));
    if (op === 'update') { for (const r of hit) Object.assign(r, value); data = returning ? hit.map((r) => ({ ...r })) : null; }
    if (op === 'delete') { tables[name] = rows.filter((r) => !hit.includes(r)); data = null; }
    if (op === 'upsert') {
      const keys = String(opts.onConflict).split(',');
      const old = rows.find((r) => keys.every((k) => r[k] === value[k]));
      if (!old) rows.push({ ...value });
      data = old ? [] : [{ ...value }];
    }
    return { data: one ? data?.[0] ?? null : data, error: null };
  };
  const where = (f: (r: Row) => boolean) => { filters.push(f); return q; };
  // deno-lint-ignore no-explicit-any
  const q: any = {
    select: () => { returning = true; return q; },
    update: (v: Row) => { op = 'update'; value = v; return q; },
    upsert: (v: Row, o: Row) => { op = 'upsert'; value = v; opts = o; return q; },
    delete: () => { op = 'delete'; return q; },
    eq: (k: string, v: unknown) => where((r) => r[k] === v),
    is: (k: string, v: unknown) => where((r) => (r[k] ?? null) === v),
    in: (k: string, v: unknown[]) => where((r) => v.includes(r[k])),
    lt: (k: string, v: string) => where((r) => r[k] != null && r[k] < v),
    lte: (k: string, v: string) => where((r) => r[k] != null && r[k] <= v),
    gte: (k: string, v: string) => where((r) => r[k] != null && r[k] >= v),
    order: () => q,
    // เฉพาะรูปแบบ 'date.eq.X,end_date.gte.X'
    or: (expr: string) => where((r) => expr.split(',').some((p) => { const [k, op, v] = p.split('.'); return op === 'eq' ? r[k] === v : r[k] != null && r[k] >= v; })),
    limit: (n: number) => { to = from + n; return q; },
    range: (a: number, b: number) => { from = a; to = b + 1; return q; },
    maybeSingle: () => { one = true; return q; },
    then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
  };
  return q;
};
g.__db = { from: table, rpc: () => Promise.resolve({ data: null, error: null }) };

const pushed: { to: string; ttl: number; title: string; body: string }[] = [];
let pushFails = false;
g.__push = (sub: Row, body: string, o: Row) => {
  if (pushFails) return Promise.reject({ statusCode: 500 });
  const p = JSON.parse(body);
  pushed.push({ to: sub.endpoint, ttl: o.TTL, title: p.title, body: p.body });
  return Promise.resolve();
};
const asked: Row[] = [];
let aiText: string | null = 'เช้านี้คาบแรกฟิสิกส์ อย่าลืมใบงาน', aiStop = 'end_turn';
g.fetch = (_u: string, o: { body: string }) => {
  asked.push(JSON.parse(o.body));
  return Promise.resolve(aiText === null ? new Response('', { status: 500 })
    : new Response(JSON.stringify({ stop_reason: aiStop, content: [{ type: 'text', text: aiText }], usage: { input_tokens: 10, output_tokens: 5 } })));
};

let handler: (req: Request) => Promise<Response>;
g.Deno = { env: { get: (k: string) => env[k] }, serve: (f: typeof handler) => { handler = f; } };
await import('./index.ts');

const run = async (at: string, dry = false, key = 'service-test') => {
  const res = await handler(new Request(`http://x/tutor-remind?at=${encodeURIComponent(at)}${dry ? '&dry=1' : ''}`, { headers: { Authorization: 'Bearer ' + key } }));
  return res.status === 200 ? await res.json() : { status: res.status };
};
const sub = (endpoint: string, student_id: string | null, class_id = 'ม.3/1') => ({ endpoint, p256dh: 'p', auth: 'a', student_id, class_id });
const SAT = '2026-12-26T06:30:00+07:00', MON = '2026-12-28T06:30:00+07:00';
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  pushed.length = 0; asked.length = 0; pushFails = false; aiStop = 'end_turn'; aiText = 'เช้านี้คาบแรกฟิสิกส์ อย่าลืมใบงาน';
  tables.schedule_items = [{ class_id: 'ม.3/1', day: 1, period: 1, subject: 'ฟิสิกส์', room: '312', teacher: 'ครูสมศรี ใจดี' }];
  tables.announcements = [{ id: 1, class_id: 'ม.3/1', kind: 'homework', title: 'ใบงานแรง ครูสมศรี', due_date: '2026-12-28', teacher_id: 'T1', teacher_name: 'ครูสมศรี ใจดี', created_at: '2026-12-27T00:00:00Z' }];
};
const reminder = (id: number, at: string, student_id = '90001') => ({ id, student_id, title: 'ส่งใบงาน', at: new Date(at).toISOString(), sent_at: null });

test('คนนอกเรียกไม่ได้', async () => {
  reset();
  assert.equal((await run(MON, false, 'anon')).status, 401);
  assert.equal(pushed.length, 0);
});

test('เตือนวันเสาร์ส่งได้ ส่วนสรุปเช้าไม่ส่ง · รันซ้อนกันสองรอบส่งครั้งเดียว', async () => {
  reset();
  tables.tutor_reminders = [reminder(1, SAT), reminder(2, '2026-12-26T18:00:00+07:00')];
  tables.push_subscriptions = [sub('e1', '90001'), sub('e2', '90002')];
  const [a, b] = await Promise.all([run(SAT), run(SAT)]);
  assert.equal(a.reminders.sent + b.reminders.sent, 1);
  assert.equal(a.summary.skipped, 'not a school morning');
  assert.deepEqual(pushed.map((p) => [p.to, p.body, p.ttl]), [['e1', 'ส่งใบงาน', 21600]]);
  assert.equal(asked.length, 0);
});

test('ส่งไม่ออก = คืนให้รอบหน้า · ค้างเกิน 6 ชั่วโมงไม่ส่งย้อนหลัง · dry ไม่เปลี่ยนอะไร', async () => {
  reset();
  tables.tutor_reminders = [reminder(1, SAT)];
  tables.push_subscriptions = [sub('e1', '90001')];
  assert.equal((await run(SAT, true)).reminders.due, 1);
  assert.equal(tables.tutor_reminders[0].sent_at, null);
  pushFails = true;
  assert.equal((await run(SAT)).reminders.failed, 1);
  assert.equal(tables.tutor_reminders[0].sent_at, null);
  pushFails = false;
  assert.equal((await run('2026-12-26T06:35:00+07:00')).reminders.sent, 1);
  reset();
  tables.tutor_reminders = [reminder(1, SAT)];
  tables.push_subscriptions = [sub('e1', '90001')];
  assert.equal((await run('2026-12-26T13:00:00+07:00')).reminders.sent, 0);
  assert.equal(pushed.length, 0);
});

test('สรุปเช้า: AI เขียนครั้งเดียวต่อห้อง ส่งตามเวลาของแต่ละคน เครื่องที่ปิดไว้ไม่ได้ และไม่ส่งซ้ำ', async () => {
  reset();
  tables.push_subscriptions = [sub('default', '90001'), sub('code', null), sub('late', '90002'), sub('off', '90003')];
  tables.tutor_summary_pref = [{ student_id: '90002', enabled: true, send_at: '07:00' }, { student_id: '90003', enabled: false, send_at: '06:30' }];
  await run(MON);
  assert.deepEqual(pushed.map((p) => p.to).sort(), ['code', 'default']);
  assert.equal(pushed[0].body, aiText);
  const prompt = JSON.stringify(asked[0]);
  assert.ok(prompt.includes('ใบงานแรง') && !prompt.includes('สมศรี') && !/9000\d/.test(prompt), prompt);
  await run('2026-12-28T06:35:00+07:00');
  assert.equal(pushed.length, 2);
  await run('2026-12-28T07:00:00+07:00');
  assert.deepEqual(pushed.slice(2).map((p) => p.to), ['late']);
  assert.equal(asked.length, 1, 'ห้องเดียวกันใช้ข้อความเดิม');
});

test('TUTOR_SUMMARY_CLASSES จำกัดสรุปเช้าไว้เฉพาะห้องที่ทดลอง เตือนส่วนตัวไม่ถูกจำกัด', async () => {
  reset();
  env.TUTOR_SUMMARY_CLASSES = ' ม.3/1 ';
  try {
    tables.tutor_reminders = [reminder(1, MON, '90009')];
    tables.push_subscriptions = [sub('mine', '90001'), sub('other', '90009', 'ม.4/2')];
    await run(MON);
    assert.deepEqual(pushed.filter((p) => p.title === 'สรุปเช้านี้จาก Khabind').map((p) => p.to), ['mine']);
    assert.deepEqual(pushed.filter((p) => p.title === 'Khabind เตือน').map((p) => p.to), ['other']);
    assert.equal(asked.length, 1);
  } finally { delete env.TUTOR_SUMMARY_CLASSES; }
});

test('แตะเตือนที่ตั้งไว้ต้องเปิดแชท: ลิงก์ไม่ซ้ำกันต่อรายการ แอปที่เปิดค้างจึงพาไปใหม่ทุกครั้ง', async () => {
  reset();
  const links: string[] = [], real = g.__push;
  g.__push = (s: unknown, p: string, o: unknown) => { links.push(JSON.parse(p).url); return real(s, p, o); };
  try {
    tables.tutor_reminders = [reminder(1, MON, '90001'), reminder(2, MON, '90001')];
    tables.push_subscriptions = [sub('mine', '90001')];
    await run(MON);
    assert.deepEqual(links.filter((u) => u.startsWith('./?ai=')).sort(), ['./?ai=tutor-r1', './?ai=tutor-r2']);
  } finally { g.__push = real; }
});

test('ข้อความ AI ชนเพดานคำตอบ: ยังใช้ได้และตัดที่ 160 ตัวอักษร', async () => {
  reset();
  aiStop = 'max_tokens'; aiText = 'อย่าลืมใบงาน '.repeat(30);
  tables.push_subscriptions = [sub('e1', '90001')];
  await run(MON);
  assert.equal(pushed[0].body.length, 160);
  assert.ok(pushed[0].body.startsWith('อย่าลืมใบงาน'));
  assert.equal(asked[0].max_tokens, 500);
});

test('AI ใช้ไม่ได้ใช้ข้อความสำเร็จรูป (ไม่มีชื่อครู) · วันหยุดไม่ส่ง', async () => {
  reset();
  aiText = null;
  tables.push_subscriptions = [sub('e1', '90001')];
  await run(MON);
  assert.ok(pushed[0].body.includes('ฟิสิกส์') && pushed[0].body.includes('ใบงานแรง') && !pushed[0].body.includes('สมศรี'), pushed[0].body);
  reset();
  tables.push_subscriptions = [sub('e1', '90001')];
  tables.holidays = [{ date: '2026-12-28', note: 'หยุด' }];
  assert.equal((await run(MON)).summary.skipped, 'holiday');
  assert.equal(pushed.length + asked.length, 0);
});

test('เตือนของครูส่งไปเครื่องครูคนนั้นเท่านั้น ไม่ปนกับเครื่องนักเรียน และไม่ส่งซ้ำ', async () => {
  reset();
  tables.tutor_reminders = [];
  tables.teacher_reminders = [{ id: 1, teacher_id: 'AB12', title: 'เก็บใบงาน', at: new Date(SAT).toISOString(), sent_at: null }];
  tables.teacher_push = [{ ...sub('t1', ''), code_id: 'AB12' }, { ...sub('t2', ''), code_id: 'CD34' }];
  tables.push_subscriptions = [sub('e1', '90001')];
  const [a, b] = await Promise.all([run(SAT), run(SAT)]);
  assert.equal(a.teacher.sent + b.teacher.sent, 1);
  assert.deepEqual(pushed.map((p) => [p.to, p.body]), [['t1', 'เก็บใบงาน']]);
});

test('วันสอบ: สรุปเช้าบอกเรื่องสอบแทนคาบปกติ ไม่เรียก AI · พ้นช่วงสอบกลับเป็นปกติ', async () => {
  reset();
  tables.events = [{ date: '2026-12-28', end_date: '2026-12-29', kind: 'exam', title: 'สอบกลางภาค' }];
  tables.push_subscriptions = [sub('e1', '90001')];
  await run(MON);
  assert.ok(pushed[0].body.startsWith('วันนี้สอบกลางภาค') && !pushed[0].body.includes('ฟิสิกส์') && pushed[0].body.includes('ใบงานแรง') && !pushed[0].body.includes('สมศรี'), pushed[0].body);
  assert.ok(pushed[0].body.length <= 160);
  assert.equal(asked.length, 0);
  // สอบวันเดียว (end_date ว่าง) และห้องที่ไม่มีคาบ งาน หรือประกาศ ก็ยังได้
  reset();
  tables.schedule_items = []; tables.announcements = [];
  tables.events = [{ date: '2026-12-28', end_date: null, kind: 'exam', title: 'สอบกลางภาค' }];
  tables.push_subscriptions = [sub('e1', '90001')];
  await run(MON);
  assert.ok(pushed[0].body.startsWith('วันนี้สอบกลางภาค'), pushed[0]?.body);
  reset();
  tables.events = [{ date: '2026-12-21', end_date: '2026-12-25', kind: 'exam', title: 'สอบกลางภาค' }, { date: '2026-12-28', end_date: null, kind: 'event', title: 'กีฬาสี' }];
  tables.push_subscriptions = [sub('e1', '90001')];
  await run(MON);
  assert.equal(pushed[0].body, aiText);
});
