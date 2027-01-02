// เซิร์ฟเวอร์ออนไลน์ ClassKhab: แผนที่ (ส่งต่อตำแหน่งกับอีโมต) และหมากรุก (chess.mjs) ไม่เก็บอะไรลงดิสก์ ไม่ต่อฐานข้อมูล
// แชท (chat/) ใช้ WebSocket ตัวเดียวกันที่เส้นทาง /chat แยกจากเกม เก็บข้อความใน SQLite ที่ /srv/classkhab-chat
// เครื่องนี้ถือแค่ GAME_SECRET และ CHAT_SECRET (ตรวจตั๋วอายุสั้น) ห้ามเอา TOKEN_SECRET ของ Supabase มาใส่ที่นี่
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import chess from './chess.mjs';
import games from './rooms.mjs';

const SECRET = process.env.GAME_SECRET || '';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';          // ของจริงให้ Caddy ต่อเข้ามาจากเครื่องเดียวกันเท่านั้น
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://classkhab.com').split(',');
const ROOM_MAX = Number(process.env.ROOM_MAX || 30);
const TOTAL_MAX = Number(process.env.TOTAL_MAX || 300);
const TICK_MS = 100;
const EMOTES = 5;
const COLORS = ['#2563eb', '#e11d48', '#d97706', '#059669', '#7c3aed', '#db2777', '#0891b2', '#4d7c0f'];
if (SECRET.length < 32) { console.error('GAME_SECRET ต้องยาวอย่างน้อย 32 ตัวอักษร'); process.exit(1); }

// แชทพัง/ยังไม่ได้ตั้งค่า ต้องไม่ลากเกมล้มตาม
let chat = null;
try { chat = await import('./chat/index.mjs'); console.log('chat: พร้อม'); } catch (e) { console.error('chat: ปิดอยู่', e.message); }

// เช็กชื่อ QR (attend.mjs) เปิดไม่ได้ก็ไม่กระทบเกมและแชท ครูยังเช็กชื่อแบบกดเองได้
let att = null;
try { att = await import('./attend.mjs'); await att.open(); console.log('attend: พร้อม'); } catch (e) { att = null; console.error('attend: ปิดอยู่', e.message); }

// สำเนาแชท Khabind ตามบัญชี (chat/khabind.mjs) เปิดไม่ได้ก็ไม่กระทบเกมและแชท หน้าเว็บยังเก็บแชทในเครื่องตามเดิม
let kb = null;
try { kb = await import('./chat/khabind.mjs'); await kb.open(); console.log('khabind: พร้อม'); } catch (e) { kb = null; console.error('khabind: ปิดอยู่', e.message); }

function readTicket(t) {
  if (typeof t !== 'string' || t.length > 600) return null;
  const [body, sig] = t.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', SECRET).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p.u !== 'string' || typeof p.n !== 'string' || !(p.e > Date.now() / 1000)) return null;
    // f = รหัสคนที่ Supabase เข้ารหัสไว้ (เครื่องนี้อ่านไม่ออก) ถือไว้ส่งให้คนที่แตะตัวละครเท่านั้น
    const f = typeof p.f === 'string' && /^[A-Za-z0-9_-]{40,200}$/.test(p.f) ? p.f : null;
    return { u: p.u.slice(0, 64), n: Array.from(p.n).slice(0, 20).join('') || 'เพื่อน', f };
  } catch { return null; }
}

const rooms = [];           // แต่ละห้องคือ Set ของผู้เล่น
const byUser = new Map();   // บัญชีเดียวเข้าได้ทีละจอ จอใหม่เตะจอเก่า
let nextId = 1, total = 0;

const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const send = (ws, msg) => { if (ws.readyState === 1 && ws.bufferedAmount < 65536) ws.send(msg); };
const others = (me, msg) => { for (const p of me.room) if (p !== me) send(p.ws, msg); };
const row = (p) => [p.id, p.x, p.z, p.y, p.h, p.m];
const card = (p) => ({ id: p.id, n: p.n, c: p.c, s: p.seen ? row(p) : null, ...(p.a ? { a: p.a } : {}) });
// ตัวละครที่เลือก: ตัวเลขลำดับ 4 ตัว (ชุด ทรงผม สีผม หน้า) · ไม่ส่งต่อข้อความอิสระใดๆ
const look = (a) => (Array.isArray(a) && a.length === 4 && a.every((v) => Number.isInteger(v) && v >= 0 && v < 32) ? [...a] : null);

function leave(p) {
  if (!p.room) return;
  p.room.delete(p); total--;
  if (byUser.get(p.u) === p) byUser.delete(p.u);
  others(p, JSON.stringify({ t: 'leave', id: p.id }));
  p.room = null;
}

function join(ws, who, all, a) {
  const old = byUser.get(who.u);
  if (old) { const o = old.ws; leave(old); o.close(4001, 'replaced'); }
  if (total >= TOTAL_MAX) { ws.close(4002, 'full'); return null; }
  let room = rooms.find((r) => r.size < ROOM_MAX);
  if (!room) { room = new Set(); rooms.push(room); }
  let h = 0; for (const ch of who.u) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const me = { ws, room, id: nextId++, u: who.u, n: who.n, c: COLORS[h % COLORS.length], x: 0, z: 0, y: 0, h: 0, m: 0, seen: false, dirty: false, at: Date.now(), allow: 0, emoteAt: 0, all, a, f: who.f || null, askAt: 0, asks: 0 };
  send(ws, JSON.stringify({ t: 'welcome', id: me.id, c: me.c, p: [...room].map(card), chat: chat?.setMap ? 1 : 0, all: chat?.mapAll ? 1 : 0, fr: 1 }));
  room.add(me); total++; byUser.set(me.u, me);
  others(me, JSON.stringify({ t: 'join', p: card(me) }));
  return me;
}

// แตะตัวละคร: ส่งรหัสของคนนั้นให้คนที่แตะคนเดียว เฉพาะคนในห้องเดียวกัน ไม่เกิน 10 ครั้ง/10 วินาที
function askFriend(me, id) {
  const now = Date.now();
  if (now - me.askAt > 10000) { me.askAt = now; me.asks = 0; }
  if (++me.asks > 10) return;
  const p = [...me.room].find((x) => x.id === id && x !== me);
  send(me.ws, JSON.stringify({ t: 'f', id, f: p?.f ?? null }));
}

// ลูกโป่งข้อความ: chat/ ตรวจข้อความแล้วเรียกตรงนี้ · รหัสในตั๋วเกมคำนวณจากเลขประจำตัวแบบเดียวกับ game-ticket
const gameId = (uid) => createHmac('sha256', SECRET).update('u:' + uid).digest('base64url').slice(0, 22);
chat?.setMap?.({
  in: (uid) => !!byUser.get(gameId(uid))?.room,
  // ส่งให้คนที่ออนไลน์ในแผนที่ทุกห้อง: เพื่อนของคนพูดได้เห็นเสมอ คนอื่นเห็นเมื่อคนพูดส่งแบบ "ทุกคน" และคนรับเปิดแบบ "ทุกคน"
  // ชื่อแนบไปด้วย เพราะคนต่างห้องไม่มีตัวคนพูดในจอ · คืน {จำนวนคนรับ, ชื่อ} · null = คนพูดไม่ได้อยู่ในแผนที่แล้ว
  deliver(uid, friends, all, body) {
    const me = byUser.get(gameId(uid));
    if (!me?.room) return null;
    const mine = new Set(friends.map(gameId)), msg = JSON.stringify({ t: 'b', id: me.id, n: me.n, m: body, f: all ? 0 : 1 });
    let n = 0;
    for (const room of rooms) for (const p of room) if (p !== me && (mine.has(p.u) || (all && p.all))) { send(p.ws, msg); n++; }
    return { n, name: me.n };
  },
});

// ตำแหน่ง: จำกัดความเร็ว (เดินจริง ~5 ม./วิ) เกินก็ขยับตามทีละนิด ไม่ค้างถาวร
function move(me, d) {
  const x = num(d.x, -400, 400), z = num(d.z, -400, 400), y = num(d.y, -2, 20), h = num(d.h, -1000, 1000);
  if (x === null || z === null || y === null || h === null) return;
  const now = Date.now(), dt = Math.min(1, (now - me.at) / 1000);
  me.at = now;
  me.allow = Math.min(15, me.allow + dt * 12);
  let nx = x, nz = z;
  if (me.seen) {
    const dist = Math.hypot(x - me.x, z - me.z);
    if (dist > me.allow) { const k = me.allow / dist; nx = me.x + (x - me.x) * k; nz = me.z + (z - me.z) * k; }
    me.allow -= Math.min(dist, me.allow);
  }
  const r = (v) => Math.round(v * 100) / 100;
  me.x = r(nx); me.z = r(nz); me.y = r(y); me.h = r(h); me.m = d.m ? 1 : 0; me.seen = true; me.dirty = true;
}

// หมากรุกพังต้องไม่ลากแผนที่ล้มตาม
const safe = (ws, fn) => { try { fn(); } catch (e) { console.error('chess', e); ws.close(1011, 'error'); } };

const http = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, kb: kb ? 1 : 0, players: total, chess: chess.count(), rooms: games.count(), chat: chat ? chat.stats().online : null })); return; }
  if (chat && req.url.startsWith('/chat/')) { chat.http(req, res); return; }
  if (att && req.url.startsWith('/att/')) { att.http(req, res); return; }
  if (kb && req.url.startsWith('/kb/')) { kb.http(req, res); return; }
  res.writeHead(404); res.end();
});
const wss = new WebSocketServer({
  noServer: true, maxPayload: 1024, perMessageDeflate: false,
  verifyClient: ({ origin }) => ORIGINS.includes(origin),   // ไม่จำกัดต่อ IP เพราะ Wi-Fi โรงเรียนออกเน็ต IP เดียวกันทั้งโรงเรียน
});
// จำกัดเฉพาะการเชื่อมต่อที่ยังไม่ยืนยันตัว ต่อ IP (คนที่เข้าแล้วไม่จำกัด เพราะทั้งโรงเรียนใช้ IP เดียวกัน)
const PENDING_PER_IP = Number(process.env.PENDING_PER_IP || 150), pendingByIp = new Map();
const ipOfReq = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',').pop().trim();
http.on('upgrade', (req, socket, head) => {
  if (req.url === '/chat' || req.url.startsWith('/chat?')) {
    if (chat) chat.upgrade(req, socket, head); else { socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n'); socket.destroy(); }
    return;
  }
  if ((pendingByIp.get(ipOfReq(req)) || 0) >= PENDING_PER_IP) { socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  if (wss.clients.size > TOTAL_MAX + 50) { ws.close(4002, 'full'); return; }
  const ip = ipOfReq(req);
  pendingByIp.set(ip, (pendingByIp.get(ip) || 0) + 1);
  let pending = true;
  const settle = () => { if (!pending) return; pending = false; const n = pendingByIp.get(ip) - 1; if (n > 0) pendingByIp.set(ip, n); else pendingByIp.delete(ip); };
  let me = null, player = null, seat = null, count = 0, windowAt = Date.now();
  const timer = setTimeout(() => ws.close(4003, 'no ticket'), 5000);
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (raw, binary) => {
    const now = Date.now();
    if (now - windowAt > 1000) { windowAt = now; count = 0; }
    if (++count > 30 || binary) { ws.close(4004, 'rate'); return; }
    let d; try { d = JSON.parse(raw.toString()); } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (seat) { safe(ws, () => games.message(seat, d)); return; }
    if (player) { safe(ws, () => chess.message(ws, player, d)); return; }
    if (!me) {
      const who = d.t === 'join' ? readTicket(d.ticket) : null;
      if (!who) { ws.close(4003, 'bad ticket'); return; }
      clearTimeout(timer);
      settle();
      if (d.app === 'chess') { safe(ws, () => { if (chess.enter(ws, who, d)) player = who; else ws.close(4005, 'no room'); }); return; }
      if (d.app === 'room') { safe(ws, () => { seat = games.enter(ws, who, d); if (!seat) ws.close(4005, 'no room'); }); return; }
      me = join(ws, who, d.cm === 'all', look(d.a));
      return;
    }
    if (!me.room) return;
    if (d.t === 'p') move(me, d);
    else if (d.t === 'cm') me.all = d.v === 'all';
    else if (d.t === 'f' && Number.isInteger(d.id)) askFriend(me, d.id);
    else if (d.t === 'v0') { me.seen = false; me.dirty = false; others(me, JSON.stringify({ t: 'hide', id: me.id })); }
    else if (d.t === 'e' && Number.isInteger(d.i) && d.i >= 0 && d.i < EMOTES && now - me.emoteAt > 1500) { me.emoteAt = now; others(me, JSON.stringify({ t: 'e', id: me.id, i: d.i })); }
  });
  ws.on('close', () => { clearTimeout(timer); settle(); if (me) leave(me); if (player) safe(ws, () => chess.drop(ws, player)); if (seat) safe(ws, () => games.drop(seat)); });
});

// รวมตำแหน่งที่เปลี่ยนแล้วส่งทีเดียว 10 ครั้ง/วินาที
setInterval(() => {
  for (const room of rooms) {
    const moved = [...room].filter((p) => p.dirty);
    if (!moved.length) continue;
    const all = moved.map(row);
    for (const p of room) {
      const list = p.dirty ? all.filter((r) => r[0] !== p.id) : all;
      if (list.length) send(p.ws, JSON.stringify({ t: 's', p: list }));
    }
    for (const p of moved) p.dirty = false;
  }
}, TICK_MS);
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 30000);

http.listen(PORT, HOST, () => console.log(`classkhab-play ฟังที่ ${HOST}:${PORT}`));
