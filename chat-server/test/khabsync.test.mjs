// รัน: node --test chat-server/test/khabsync.test.mjs · เครื่องจำลองสองเครื่องคุยกับโมดูลเซิร์ฟเวอร์ตัวจริง (ข้อมูลสมมติ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

process.env.CHAT_SECRET = 'test-secret-not-real-0123456789abcdef';
const { makeKhabind } = await import('../chat/khabind.mjs');
await import('../../khabsync.js');
const { CKKb } = globalThis;

const ticket = (u) => { const body = Buffer.from(JSON.stringify({ u, k: 's', e: Date.now() / 1000 + 120 })).toString('base64url'); return `${body}.${createHmac('sha256', process.env.CHAT_SECRET).update(body).digest('base64url')}`; };

function world() {
  const w = { db: new DatabaseSync(':memory:'), down: null, sent: [], hold: null };
  w.api = makeKhabind(w.db);
  w.fetch = async (url, o) => {
    if (w.down === 'net') throw new Error('offline');
    const b = JSON.parse(o.body), out = (j, status = 200) => ({ status, json: async () => j });
    if (w.down === '404') return out({ ok: false }, 404);
    if (url === 'gate') return out({ ok: true, ticket: ticket(b.sid.replace('sid-', '')) });
    if (url === 'kb/session') return out(w.api.session(b.ticket));
    w.sent.push(b);
    if (w.hold) await w.hold;
    return out(w.api.sync(b));
  };
  return w;
}
let n = 0;
function device(w, uid = '90001') {
  const d = { uid, store: '', wipes: {}, hist: [], busy: false, drawn: [] };
  const load = () => {
    const s = JSON.parse(d.store || 'null');
    const x = s && s.me === d.uid ? s : { me: d.uid, chats: {} };
    if (x.chats.all) x.chats.all.m = d.hist; else x.chats.all = { at: 0, m: d.hist };
    x.wipes = { ...d.wipes[d.uid] };
    return x;
  };
  // คำสั่งล้างเก็บแยกตามบัญชี เหมือน index.html (ออกจากระบบไม่หาย)
  const save = (x) => { d.wipes[x.me] = x.wipes; delete x.wipes; for (const k of Object.keys(x.chats)) if (!x.chats[k].m.length) delete x.chats[k]; d.store = JSON.stringify(x); };
  d.open = () => { const s = JSON.parse(d.store || 'null'); d.hist = s && s.me === d.uid && s.chats.all ? s.chats.all.m : []; };
  d.client = CKKb.client({ url: 'kb/', gate: 'gate', anon: 'anon', keep: 40, maxChats: 12, fetch: w.fetch, auth: () => (d.uid ? { token: 't', sid: 'sid-' + d.uid } : null), me: () => d.uid, load, store: save, busy: () => d.busy, redraw: (c) => d.drawn.push(c) });
  d.say = (t, extra = {}) => { d.hist.push({ r: 'u', t, i: 'message-' + String(++n).padStart(6, '0'), a: Date.now() + n, ...extra }); d.save(); };
  d.save = () => { const x = load(); x.chats.all.at = Date.now(); CKKb.mark(x, Date.now()); save(x); };
  d.wipe = () => { const x = load(); x.wipes = { ...x.wipes, all: Date.now() + ++n }; d.hist.length = 0; save(x); };
  d.texts = () => { d.open(); return d.hist.map((m) => m.t); };
  d.flags = () => { d.open(); return d.hist.filter((m) => m.u).length; };
  return d;
}

test('สองเครื่องพิมพ์ตอนออฟไลน์ พอต่อได้อยู่ครบทั้งคู่', async () => {
  const w = world(), phone = device(w), pc = device(w);
  w.down = 'net';
  phone.say('จากมือถือ'); pc.say('จากคอม');
  await phone.client.pull();
  assert.deepEqual(phone.texts(), ['จากมือถือ']);
  assert.equal(phone.flags(), 1);
  w.down = null;
  const phone2 = device(w); phone2.store = phone.store; phone2.open();   // เปิดแอปใหม่
  await phone2.client.pull(); await pc.client.pull();
  assert.deepEqual(pc.texts(), ['จากมือถือ', 'จากคอม']);
  assert.equal(pc.flags(), 0);
  const phone3 = device(w); phone3.store = phone2.store; phone3.open();
  await phone3.client.pull();
  assert.deepEqual(phone3.texts(), ['จากมือถือ', 'จากคอม']);
});

test('การ์ดที่แก้ถูกส่งซ้ำ และแก้ของเดิมในที่ (ของบนจอชี้ object เดิม)', async () => {
  const w = world(), a = device(w), b = device(w);
  a.say('ทำควิซ', { c: { type: 'quiz', rooms: [] } }); await a.client.pull();
  await b.client.pull(); b.open();
  const card = b.hist[0].c;
  a.open(); a.hist[0].c.quizId = 7; a.save();
  assert.equal(a.flags(), 1);
  await a.client.pull();
  await b.client.pull();
  assert.equal(card.quizId, 7);
  assert.equal(b.drawn.length, 2);
});

test('ล้างแชทไปถึงอีกเครื่อง แม้กดตอนออฟไลน์ และไม่มีอะไรกลับมา', async () => {
  const w = world(), a = device(w), b = device(w);
  a.say('หนึ่ง'); await a.client.pull(); await b.client.pull();
  b.open(); b.hist.unshift({ r: 'u', t: 'ข้อความเก่าก่อนมีระบบ' }); b.save();
  w.down = 'net'; a.wipe();
  const a2 = device(w); a2.store = a.store; a2.wipes = a.wipes; a2.open(); await a2.client.pull();
  w.down = null;
  const a3 = device(w); a3.store = a2.store; a3.wipes = a2.wipes; a3.open(); await a3.client.pull();
  assert.deepEqual(a3.texts(), []);
  await b.client.pull();
  assert.deepEqual(b.texts(), []);
  b.say('หลังล้าง'); await b.client.pull(); await a3.client.pull();
  assert.deepEqual(a3.texts(), ['หลังล้าง']);
  assert.deepEqual(b.texts(), ['หลังล้าง']);
});

test('ล้างตอนออฟไลน์แล้วออกจากระบบ พอล็อกอินใหม่ของบนเซิร์ฟเวอร์ถูกลบ ไม่กลับมา', async () => {
  const w = world(), a = device(w);
  a.say('ลับ'); await a.client.pull();
  w.down = 'net'; a.wipe(); await a.client.now();
  a.store = ''; a.hist = [];   // ออกจากระบบ: สำเนาในเครื่องหาย คำสั่งล้างยังอยู่
  w.down = null;
  const a2 = device(w); a2.wipes = a.wipes; a2.open(); await a2.client.pull();
  assert.deepEqual(a2.texts(), []);
  assert.equal(w.db.prepare('SELECT count(*) n FROM msgs').get().n, 0);
  assert.deepEqual(a2.wipes['90001'], {});
});

test('ฐานข้อมูลบนเซิร์ฟเวอร์ว่าง/หาย เครื่องไม่ลบอะไร และข้อความเก่าที่ไม่มีรหัสไม่ถูกส่งขึ้น', async () => {
  const w = world(), a = device(w);
  a.hist.push({ r: 'u', t: 'เก่า' }); a.say('ใหม่'); await a.client.pull();
  assert.deepEqual(w.sent.flatMap((s) => s.put.map((m) => m.t)), ['ใหม่']);
  w.db.exec('DELETE FROM msgs');
  const a2 = device(w); a2.store = a.store; a2.open(); await a2.client.pull();
  assert.deepEqual(a2.texts(), ['เก่า', 'ใหม่']);
});

test('เซิร์ฟเวอร์ยังไม่มีหน้า (404) ใช้ต่อได้ ของยังค้างส่ง ไม่มี error', async () => {
  const w = world(), a = device(w);
  w.down = '404'; a.say('x'); await a.client.pull();
  assert.deepEqual(a.texts(), ['x']);
  assert.equal(a.flags(), 1);
});

test('เปลี่ยนคนระหว่างส่ง ข้อความของคนแรกไม่ขึ้นบัญชีคนที่สอง และคำตอบเก่าไม่ถูกเขียนลงเครื่อง', async () => {
  const w = world(), a = device(w);
  a.say('ลับของ A');
  let release; w.hold = new Promise((r) => (release = r));
  const p = a.client.pull();
  await new Promise((r) => setTimeout(r, 20));
  a.uid = '90002'; a.store = ''; a.hist = [];
  release(); await p; w.hold = null;
  assert.equal(a.store, '');
  await a.client.pull();
  assert.deepEqual(a.texts(), []);
  assert.deepEqual(w.db.prepare('SELECT uid FROM msgs').all().map((r) => r.uid), ['90001']);
});

test('กำลังรอคำตอบอยู่ ยังไม่เอาของจากเครื่องอื่นมาแทรก', async () => {
  const w = world(), a = device(w), b = device(w);
  a.say('จาก A'); await a.client.pull();
  b.busy = true; await b.client.pull();
  assert.deepEqual(b.texts(), []);
  b.busy = false; await b.client.pull();
  assert.deepEqual(b.texts(), ['จาก A']);
});
