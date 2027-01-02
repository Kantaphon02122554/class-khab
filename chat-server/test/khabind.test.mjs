// รัน: node --test chat-server/test/khabind.test.mjs (ใช้ node:sqlite แทน better-sqlite3 · ข้อมูลสมมติ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

process.env.CHAT_SECRET = 'test-secret-not-real-0123456789abcdef';
const { makeKhabind, readTicket, http, DAYS, KEEP, CHATS } = await import('../chat/khabind.mjs');

const now = Date.parse('2027-01-03T10:00:00+07:00'), DAY = 86_400_000;
const ticket = (u, k = 's', e = now / 1000 + 120, secret = process.env.CHAT_SECRET) => {
  const body = Buffer.from(JSON.stringify({ u, k, e })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const make = () => { const db = new DatabaseSync(':memory:'); return { db, api: makeKhabind(db) }; };
const login = (api, u, at = now) => api.session(ticket(u, 's', at / 1000 + 120), at).sk;
const msg = (i, at, t = 'สวัสดี', extra = {}) => ({ chat: 'all', i: 'msg-' + String(i).padStart(6, '0'), a: at, v: at, r: 'u', t, ...extra });
const pull = (api, sk, at = now) => api.sync({ sk, pull: true }, at);
const texts = (r, chat = 'all') => (r.chats[chat] || []).map((m) => m.t);

test('ตั๋ว: ปลอม หมดอายุ ตั๋วแอดมิน ใช้ไม่ได้', () => {
  assert.equal(readTicket(ticket('90001'), now), '90001');
  assert.equal(readTicket(ticket('T:AAAA', 't'), now), 'T:AAAA');
  assert.equal(readTicket(ticket('90001', 's', now / 1000 - 1), now), null);
  assert.equal(readTicket(ticket('admin', 'a'), now), null);
  assert.equal(readTicket(ticket('90001', 's', now / 1000 + 120, 'another-secret-0123456789abcdefgh'), now), null);
  const [, sig] = ticket('90001').split('.');
  assert.equal(readTicket(ticket('90002').split('.')[0] + '.' + sig, now), null);
  assert.equal(readTicket('x', now), null);
});

test('คนอื่นอ่านและล้างของเราไม่ได้ รหัสรอบใช้งานหมดอายุ', () => {
  const { api } = make();
  const a = login(api, '90001'), b = login(api, '90002');
  api.sync({ sk: a, put: [msg(1, now - 1000, 'ของ A')] }, now);
  assert.deepEqual(texts(pull(api, b)), []);
  api.sync({ sk: b, wipes: [{ chat: 'all', at: now }], uid: '90001' }, now);
  assert.deepEqual(texts(pull(api, a)), ['ของ A']);
  assert.equal(api.sync({ sk: 'nope', pull: true }, now).error, 'session');
  assert.equal(api.sync({ sk: a, pull: true }, now + 31 * 60_000).error, 'session');
});

test('สองเครื่องเพิ่มคนละข้อความ อยู่ครบทั้งคู่ เรียงตามเวลา · ข้อความเดิมแก้ได้เฉพาะรุ่นที่ใหม่กว่า', () => {
  const { api } = make();
  const phone = login(api, '90001'), pc = login(api, '90001');
  api.sync({ sk: pc, put: [msg(2, now - 1000, 'จากคอม')] }, now);
  api.sync({ sk: phone, put: [msg(1, now - 5000, 'จากมือถือ')] }, now);
  assert.deepEqual(texts(pull(api, pc)), ['จากมือถือ', 'จากคอม']);
  api.sync({ sk: pc, put: [msg(1, now - 5000, 'แก้แล้ว', { v: now, c: { type: 'quiz', quizId: 7 } })] }, now);
  api.sync({ sk: phone, put: [msg(1, now - 5000, 'รุ่นเก่า')] }, now);
  const r = pull(api, phone);
  assert.deepEqual(texts(r), ['แก้แล้ว', 'จากคอม']);
  assert.equal(r.chats.all[0].c.quizId, 7);
});

test('ล้างแชทไปถึงอีกเครื่อง และของที่ค้างส่งจากก่อนล้างไม่กลับมา', () => {
  const { api } = make();
  const phone = login(api, '90001'), pc = login(api, '90001');
  api.sync({ sk: phone, put: [msg(1, now - 5000), msg(3, now - 4000, 'อีกแชท', { chat: 'hw:12' })] }, now);
  api.sync({ sk: phone, wipes: [{ chat: 'all', at: now - 1000 }] }, now);
  const late = api.sync({ sk: pc, put: [msg(2, now - 3000, 'ค้างส่ง')], pull: true }, now);
  assert.deepEqual(late.done, ['msg-000002']);
  assert.deepEqual(texts(late), []);
  assert.equal(late.wipes.all, now - 1000);
  assert.deepEqual(texts(late, 'hw:12'), ['อีกแชท']);
  api.sync({ sk: pc, put: [msg(4, now, 'หลังล้าง')] }, now);
  assert.deepEqual(texts(pull(api, phone)), ['หลังล้าง']);
});

test('จำกัดจำนวน ขนาด ช่องที่รับ และลบเมื่อเกิน 30 วัน', () => {
  const { api, db } = make();
  const sk = login(api, '90001');
  api.sync({ sk, put: Array.from({ length: KEEP + 5 }, (_, n) => msg(n, now - 100_000 + n, 'ข้อ ' + n)) }, now);
  let r = pull(api, sk);
  assert.equal(r.chats.all.length, KEEP);
  assert.equal(r.chats.all[0].t, 'ข้อ 5');
  api.sync({ sk, put: Array.from({ length: CHATS + 3 }, (_, n) => msg('h' + n, now - 50_000 + n, 'x', { chat: 'hw:' + n })) }, now);
  assert.equal(Object.keys(pull(api, sk).chats).length, CHATS);
  const bad = [msg('big', now, 'ก'.repeat(20_000)), msg('key', now, 'x', { chat: '../x' }), msg('role', now, 'x', { r: 'system' }), msg('old', now - (DAYS + 1) * DAY, 'เก่า'), msg('zz', now, 'มีช่องแปลก', { chat: 'hw:zz', secret: 'x' })];
  const done = api.sync({ sk, put: bad }, now).done;
  assert.equal(done.length, bad.length);   // รับทราบทั้งหมด จะได้ไม่ส่งซ้ำ
  r = pull(api, sk);
  assert.deepEqual(Object.keys(r.chats['hw:zz'][0]).sort(), ['a', 'i', 'r', 't', 'v']);
  assert.equal(JSON.stringify(r).includes('กกกกกก'), false);
  assert.equal(JSON.stringify(r).includes('เก่า'), false);
  api.purge(now + (DAYS + 1) * DAY);
  assert.equal(db.prepare('SELECT count(*) n FROM msgs').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM wipes').get().n, 0);
});

test('คนเดียวเก็บได้ไม่เกิน 2 MB และยิงถี่เกินถูกกัน', () => {
  const { api, db } = make();
  const sk = login(api, '90001');
  for (let c = 0; c < 4; c++) api.sync({ sk, put: Array.from({ length: 20 }, (_, n) => msg(c + '-' + n, now - 100_000 + c * 100 + n, 'a'.repeat(38_000), { chat: 'hw:' + c })) }, now);
  assert.ok(db.prepare('SELECT sum(bytes) s FROM msgs').get().s <= 2_000_000);
  let last; for (let n = 0; n < 70; n++) last = pull(api, sk);
  assert.equal(last.error, 'rate');
});

test('HTTP: CORS เฉพาะเว็บเรา ใช้จริงได้ครบรอบ', async () => {
  const { api } = make();
  const srv = createServer((req, res) => http(req, res, api));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const post = (path, body, origin = 'https://classkhab.com') => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });
  try {
    const s = await post('/kb/session', { ticket: ticket('90001', 's', Date.now() / 1000 + 60) });
    assert.equal(s.headers.get('access-control-allow-origin'), 'https://classkhab.com');
    const { sk } = await s.json();
    const at = Date.now();
    assert.equal((await post('/kb/sync', { sk, put: [msg(1, at)] })).status, 200);
    assert.equal((await (await post('/kb/sync', { sk, pull: true })).json()).chats.all.length, 1);
    assert.equal((await post('/kb/session', { ticket: 'x' })).status, 401);
    assert.equal((await post('/kb/nothing', {})).status, 404);
    assert.equal((await post('/kb/sync', {}, 'https://evil.example')).headers.get('access-control-allow-origin'), null);
  } finally { srv.close(); }
});
