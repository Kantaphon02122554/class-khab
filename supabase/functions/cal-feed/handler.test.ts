// ลิงก์สมัครรับปฏิทิน: เรียกฟังก์ชันจริงด้วยฐานข้อมูลปลอม
// รัน: node --test supabase/functions/cal-feed/handler.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { db, env, missing, reset, tables } from '../_shared/testkit.ts';

// deno-lint-ignore no-explicit-any
const g = globalThis as any;
let handler!: (r: Request) => Promise<Response>;
g.__db = db;
g.fetch = async () => new Response('[]');   // รายการบัญชีที่ถูกตัด (_shared/token.ts) ไม่ต้องออกเน็ต
g.Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } };
registerHooks({
  resolve: (s, c, next) => (s.startsWith('npm:@supabase/') ? { url: 'data:text/javascript,export const createClient = () => globalThis.__db;', shortCircuit: true } : next(s, c)),
});
await import('./index.ts');
const { signToken, verifyToken } = await import('../_shared/token.ts');

let clock = Date.parse('2026-12-28T03:00:00Z');
Date.now = () => clock;
const later = () => { clock += 600_000; };   // พ้นอายุแคช

const post = async (token: unknown) => handler(new Request('http://x/functions/v1/cal-feed', { method: 'POST', body: JSON.stringify({ token }) }));
const get = async (key: string, method = 'GET') => handler(new Request(`http://x/functions/v1/cal-feed/${key}.ics`, { method }));
const keyFor = async (classId: string) => (await (await post(await signToken(classId))).json()).key as string;
const feed = async (classId: string) => { later(); const r = await get(await keyFor(classId)); assert.equal(r.status, 200); return (await r.text()).replace(/\r\n /g, ''); };
const row = (id: number, over: Record<string, unknown> = {}) => ({ id, class_id: 'ม.3/1', kind: 'homework', title: 'งาน ' + id, subject: null, due_date: '2026-12-31', due_at: null, start_at: null, created_at: '2026-12-27T01:00:00Z', ...over });
const titles = (ics: string) => ics.split('\r\n').filter((l) => l.startsWith('SUMMARY:')).map((l) => l.slice(8)).sort();

test('ต้องมีโทเค็นห้องจึงจะได้ลิงก์ และลิงก์ใช้แทนโทเค็นห้องไม่ได้', async () => {
  assert.equal((await post('x.y')).status, 401);
  assert.equal((await post(undefined)).status, 401);
  assert.equal((await post(await signToken('S:12345'))).status, 401);
  const key = await keyFor('ม.3/1');
  assert.equal(await verifyToken(key), null);
  assert.equal((await post(key)).status, 401);
});

test('key ที่ถูกแก้ หรือโทเค็นล็อกอินที่เอามาใช้แทน = 404 โดยไม่อ่านฐานข้อมูล', async () => {
  reset(); missing.add('announcements');
  const key = await keyFor('ม.3/1'), other = await keyFor('ม.3/2');
  const [c, sig] = key.split('.');
  for (const bad of [`${other.split('.')[0]}.${sig}`, `${c}.${sig.slice(0, -2)}AA`, c, await signToken('ม.3/1'), '', `${key}.x`]) assert.equal((await get(bad)).status, 404, bad);
  assert.equal((await handler(new Request(`http://x/functions/v1/cal-feed/${key}`))).status, 404);
});

test('เห็นเฉพาะงานและสอบของห้องตัวเอง · ซ่อนตามเกณฑ์เดียวกับหน้าประกาศ', async () => {
  reset();
  tables.announcements = [row(1), row(2, { kind: 'exam' }), row(3, { class_id: 'ม.3/2', title: 'ของห้องอื่น' }), row(4, { kind: 'announce' }),
    row(5, { start_at: '2027-01-30T00:00:00Z' }), row(6, { due_date: '2026-10-01' }), row(7), row(8), row(9, { created_at: '2026-09-01T00:00:00Z' })];
  tables.announcement_reports = [1, 2, 3].map(() => ({ announcement_id: 7 })).concat([1, 2].map(() => ({ announcement_id: 8 })));
  assert.deepEqual(titles(await feed('ม.3/1')), ['ส่งงาน: งาน 1', 'ส่งงาน: งาน 8', 'ส่งงาน: งาน 9', 'สอบ: งาน 2'].sort());
  assert.deepEqual(titles(await feed('ม.3/2')), ['ส่งงาน: ของห้องอื่น']);
});

test('ไม่มีข้อมูลเกินจำเป็นหลุดออกไป', async () => {
  reset();
  tables.announcements = [row(1, { body: 'เนื้อหาลับ', teacher_name: 'ครูทดสอบ', student_id: '99999', poster: 'abc' })];
  const ics = await feed('ม.3/1');
  for (const s of ['เนื้อหาลับ', 'ครูทดสอบ', '99999']) assert.ok(!ics.includes(s), s);
});

test('ชื่อครู เลขประจำตัว เบอร์ และอีเมลที่พิมพ์ไว้ในชื่องานถูกตัดออก', async () => {
  reset();
  tables.schedule_items = [{ class_id: 'ม.3/1', teacher: 'นายสมชาย ใจดี' }];
  tables.announcements = [row(1, { title: 'ส่งครูสมชาย ก่อนเที่ยง' }), row(2, { title: 'สมุดของ 29999 โทร 0812345678 a@b.com', teacher_name: 'นางสาวมานี มีนา' }),
    row(3, { title: 'ถามครูมานี' }), row(4, { title: 'แบบฝึกข้อ 1-10 ปี 2569' })];
  const ics = await feed('ม.3/1');
  for (const s of ['สมชาย', 'มานี', '29999', '0812345678', 'a@b.com']) assert.ok(!ics.includes(s), s);
  assert.ok(ics.includes('แบบฝึกข้อ 1-10 ปี 2569'));
});

test('เลื่อนวัน = UID เดิม วันใหม่ · ลบแล้วหายจากปฏิทิน · แคช 5 นาที', async () => {
  reset();
  tables.announcements = [row(1)];
  assert.match(await feed('ม.3/1'), /UID:post-1@classkhab\.com\r\nDTSTAMP:20261227T010000Z\r\nDTSTART;VALUE=DATE:20261231/);
  tables.announcements[0].due_date = '2027-01-04';
  const key = await keyFor('ม.3/1');
  assert.match(await (await get(key)).text(), /DTSTART;VALUE=DATE:20261231/);
  assert.match(await feed('ม.3/1'), /UID:post-1@classkhab\.com[\s\S]*DTSTART;VALUE=DATE:20270104/);
  tables.announcements = [];
  assert.ok(!(await feed('ม.3/1')).includes('BEGIN:VEVENT'));
});

test('อ่านฐานข้อมูลไม่ได้ = 503 ไม่ใช่ปฏิทินว่าง', async () => {
  for (const table of ['announcements', 'announcement_reports', 'schedule_items']) {
    reset(); tables.announcements = [row(1)]; missing.add(table); later();
    const r = await get(await keyFor('ม.3/1'));
    assert.equal(r.status, 503, table);
    assert.ok(!(await r.text()).includes('VCALENDAR'));
  }
});

test('หัวไฟล์ และคำขอ HEAD', async () => {
  reset(); tables.announcements = []; later();
  const key = await keyFor('ม.6/9(JAP)'), r = await get(key), h = await get(key, 'HEAD');
  assert.equal(r.headers.get('Content-Type'), 'text/calendar; charset=utf-8');
  assert.match(await r.text(), /X-WR-CALNAME:ClassKhab ม\.6\/9\(JAP\)\r\n/);
  assert.equal(h.status, 200);
  assert.equal(await h.text(), '');
  assert.equal((await get(key, 'DELETE')).status, 405);
});

test('เวลาและชื่อตรงกับปุ่มเพิ่มลงปฏิทินในหน้าเว็บ · บรรทัดไม่เกิน 75 ไบต์', async () => {
  const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
  const page = new Function(html.slice(html.indexOf('// [cal]'), html.indexOf('// [/cal]')) + '; return { calSpan, calIcs, calOfPost };')();
  const items = [
    row(1, { title: 'ก & # + , ; \\ ' + 'ยาวมาก '.repeat(20), subject: 'คณิต', due_date: '2026-12-31', due_at: '2026-12-31T16:59:00+00:00' }),
    row(2, { kind: 'exam', due_date: '2027-01-05', due_at: '2027-01-05T08:30:00+07:00' }),
    row(3, { due_date: '2026-12-31' }),
  ];
  reset(); tables.announcements = items; later();
  const raw = await (await get(await keyFor('ม.3/1'))).text();
  for (const l of raw.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
  const events = raw.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1);
  const pick = (s: string) => s.split('\r\n').filter((l) => /^(UID|DTSTART|DTEND|SUMMARY)/.test(l));
  assert.equal(events.length, items.length);
  for (const it of items) {
    const ev = page.calOfPost(it), want = pick(page.calIcs(ev, page.calSpan(ev), clock).replace(/\r\n /g, ''));
    assert.deepEqual(pick(events.find((e: string) => e.includes(`UID:post-${it.id}@`))!), want);
  }
});
