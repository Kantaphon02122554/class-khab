// รัน: node --test chat-server/test/access.test.mjs
// โหลดเซิร์ฟเวอร์แชทจริง โดยจำลอง ws และ better-sqlite3 (ใช้ node:sqlite) · ข้อมูลสมมติ ไม่ต่อเน็ต
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CHAT_SECRET = 'test-secret-not-real-0123456789abcdef';
process.env.CHAT_DATA = mkdtempSync(join(tmpdir(), 'chat-test-'));
process.env.CHAT_NO_JOBS = '1';
process.env.CHAT_PENDING_PER_IP = '3';

const stub = (code) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve: (s, c, next) => {
    if (s === 'ws') return stub('export class WebSocketServer { handleUpgrade(req, socket, head, cb) { cb(socket.ws); } }');
    if (s === 'better-sqlite3') return stub("import { DatabaseSync } from 'node:sqlite';\nexport default class { constructor() { this.d = new DatabaseSync(':memory:'); } prepare(q) { return this.d.prepare(q); } exec(q) { this.d.exec(q); } pragma() {} transaction(f) { return (...a) => f(...a); } }");
    return next(s, c);
  },
});
let identity = null;   // null = ไม่มีบัญชี · 'down' = ฐานข้อมูลตอบพลาด
globalThis.fetch = async (_url, o) => {
  const body = JSON.parse(o.body);
  if (body.action !== 'identity') return new Response('{"ok":true}');
  if (identity === 'down') return new Response('{"ok":false,"error":"db"}', { status: 503 });
  return identity ? new Response(JSON.stringify({ ok: true, ...identity })) : new Response('{"ok":false,"error":"none"}', { status: 404 });
};
const chat = await import('../chat/index.mjs');

function client(ip = '10.0.0.1') {
  const ws = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0, out: [], closed: null });
  ws.send = (m) => ws.out.push(JSON.parse(m));
  ws.close = (code) => { ws.closed = code; ws.readyState = 3; ws.emit('close'); };
  ws.ping = () => {}; ws.terminate = () => ws.close(1006);
  const socket = { ws, refused: false, write: () => { socket.refused = true; }, destroy: () => {}, remoteAddress: ip };
  chat.upgrade({ headers: { origin: 'https://classkhab.com', 'x-forwarded-for': ip }, socket }, socket, Buffer.alloc(0));
  return { ws, socket, say: async (m) => { ws.emit('message', Buffer.from(JSON.stringify(m)), false); await new Promise((r) => setImmediate(r)); } };
}
const ticket = (p) => {
  const body = Buffer.from(JSON.stringify({ e: Math.floor(Date.now() / 1000) + 600, ...p })).toString('base64url');
  return body + '.' + createHmac('sha256', process.env.CHAT_SECRET).update(body).digest('base64url');
};

test('การเชื่อมต่อที่ยังไม่ยืนยันตัวมีเพดานต่อ IP · ยืนยันแล้วไม่นับ', async () => {
  const waiting = [client(), client(), client()];
  await assert.doesNotReject(chat.recheck(Date.now() + 3600000));   // รอบตรวจสิทธิ์ต้องข้ามการเชื่อมต่อที่ยังไม่ยืนยันตัว
  assert.equal(client().socket.refused, true);
  assert.equal(client('10.0.0.2').socket.refused, false);
  await waiting[0].say({ t: 'auth', ticket: ticket({ u: '90001', k: 's', c: 'ม.3/1', cn: 'ก', cr: true }) });
  assert.equal(client().socket.refused, false);
  for (const w of waiting) w.ws.close(1000);
});

test('ย้ายห้องแล้วหยุดรับข้อความห้องเดิม · ไม่มีบัญชีแล้วถูกตัดจากทุกห้อง', async () => {
  const a = client('10.0.1.1');
  await a.say({ t: 'auth', ticket: ticket({ u: '90002', k: 's', c: 'ม.3/1', cn: 'ข', cr: true }) });
  await a.say({ t: 'open', d: 1, room: 'c:ม.3/1' });
  identity = { u: '90002', k: 's', c: 'ม.3/1', cn: 'ข', cr: true };
  await chat.recheck(Date.now() + 31 * 60000);
  assert.equal(a.ws.out.some((m) => m.t === 'kicked'), false);

  const b = client('10.0.1.2');
  await b.say({ t: 'auth', ticket: ticket({ u: '90003', k: 's', c: 'ม.3/1', cn: 'ค', cr: true }) });
  await b.say({ t: 'open', d: 1, room: 'c:ม.3/1' });
  identity = { u: '90003', k: 's', c: 'ม.3/2', cn: null, cr: true };
  const real = Date.now; Date.now = () => real() + 31 * 60000;
  try { await chat.recheck(); } finally { Date.now = real; }
  assert.equal(b.ws.out.some((m) => m.t === 'kicked' && m.room === 'c:ม.3/1'), true);

  const c = client('10.0.1.3');
  await c.say({ t: 'auth', ticket: ticket({ u: '90004', k: 's', c: 'ม.3/1', cn: 'ง', cr: true }) });
  await c.say({ t: 'open', d: 1, room: 'c:ม.3/1' });
  identity = null;
  Date.now = () => real() + 62 * 60000;
  try { await chat.recheck(); } finally { Date.now = real; }
  assert.equal(c.ws.out.some((m) => m.t === 'kicked'), true);

  const d = client('10.0.1.4');
  await d.say({ t: 'auth', ticket: ticket({ u: '90005', k: 's', c: 'ม.3/1', cn: 'จ', cr: true }) });
  await d.say({ t: 'open', d: 1, room: 'c:ม.3/1' });
  identity = { u: '90005', k: 's', c: 'ม.3/1', cn: 'จ', cr: true, cut: real() + 60000 };   // แอดมินตัดหลังเชื่อมต่อ
  Date.now = () => real() + 93 * 60000;
  try { await chat.recheck(); } finally { Date.now = real; }
  assert.equal(d.ws.out.some((m) => m.t === 'kicked'), true);
  for (const x of [a, b, c, d]) x.ws.close(1000);
});

test('ฐานข้อมูลตอบพลาดชั่วคราวไม่ทำให้ใครหลุด · คนที่ถูกตัดสิทธิ์กลับมาได้เมื่อข้อมูลกลับมา · บัญชีที่ถูกตัดยังถูกตัดเมื่ออ่านรายการไม่ได้', async () => {
  const real = Date.now;
  let skew = 0;
  Date.now = () => real() + skew;
  const at = async (min, fn) => { skew = min * 60000; return fn(); };
  try {
    const a = client('10.0.2.1'), room = 'c:ม.3/1';
    const last = () => a.ws.out.filter((m) => m.t === 'r').at(-1);
    await a.say({ t: 'auth', ticket: ticket({ u: '90006', k: 's', c: 'ม.3/1', cn: 'ฉ', cr: true }) });
    await a.say({ t: 'open', d: 1, room, q: 1 });
    const healthy = { u: '90006', k: 's', c: 'ม.3/1', cn: 'ฉ', cr: true };

    identity = 'down';
    await at(31, () => chat.recheck());
    await at(32, () => a.say({ t: 'send', q: 2, room, body: 'หนึ่ง' }));
    assert.equal(last().ok, true);

    identity = null;   // เช่น ถูกเอาออกจากรายชื่อจริง
    await at(35, () => a.say({ t: 'send', q: 3, room, body: 'สอง' }));
    assert.equal(last().error, 'room');

    identity = healthy;
    await at(40, () => a.say({ t: 'open', d: 1, room, q: 4 }));
    assert.equal(last().ok, true);

    identity = { ...healthy, cut: real() + 3600_000 };
    await at(45, () => a.say({ t: 'send', q: 5, room, body: 'สาม' }));
    assert.equal(last().error, 'room');
    identity = { ...healthy, cut: null };
    await at(50, () => a.say({ t: 'open', d: 1, room, q: 6 }));
    assert.equal(last().error, 'room');
    a.ws.close(1000);
  } finally { Date.now = real; }
});
