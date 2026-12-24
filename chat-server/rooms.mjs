// ห้องเล่นรวมของเกมที่นักเรียนสร้าง (2–45 คน): ส่งต่อได้แค่ตัวเลข ไม่มีช่องข้อความ ไม่เก็บอะไรลงดิสก์
import { randomInt } from 'node:crypto';

const MAX_PLAYERS = 45, MAX_ROOMS = 100, NUMS = 8, EVENTS_PER_SEC = 10;
const IDLE_MS = 30 * 60000;
const rooms = new Map();    // รหัส → ห้อง
const byUser = new Map();   // u → { room, p } บัญชีเดียวอยู่ได้ห้องเดียว

const send = (ws, text) => { if (ws.readyState === 1 && ws.bufferedAmount < 262144) ws.send(text); };
const all = (r, m) => { const text = JSON.stringify(m); for (const p of r.players.values()) send(p.ws, text); };
const nums = (v) => (Array.isArray(v) && v.length >= 1 && v.length <= NUMS && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e6) ? v.map((n) => Math.round(n * 100) / 100) : null);

function info(r) {
  const players = [...r.players.values()].map((p) => [p.seat, p.n]);
  for (const p of r.players.values()) send(p.ws, JSON.stringify({ t: 'room', code: r.code, game: r.game, max: r.max, you: p.seat, host: r.host, started: r.started, seed: r.seed, players }));
}

function remove(entry) {
  const { room: r, p } = entry;
  if (r.players.get(p.seat) !== p) return;
  r.players.delete(p.seat);
  if (byUser.get(p.u) === entry) byUser.delete(p.u);
  if (!r.players.size) { rooms.delete(r.code); return; }
  if (r.host === p.seat) r.host = Math.min(...r.players.keys());
  all(r, { t: 'gone', id: p.seat });
  info(r);
}

function add(r, ws, who) {
  let seat = 1; while (r.players.has(seat)) seat++;
  const p = { seat, u: who.u, n: who.n, ws, last: null, dirty: false, evAt: 0, evN: 0 };
  r.players.set(seat, p);
  const entry = { room: r, p };
  byUser.set(who.u, entry);
  info(r);
  return entry;
}

const fail = (ws, e) => { send(ws, JSON.stringify({ t: 'err', e })); return null; };

// คืนที่นั่ง (ใช้ต่อกับการเชื่อมต่อนี้) หรือ null
function enter(ws, who, d) {
  const old = byUser.get(who.u);
  if (old) { const w = old.p.ws; remove(old); if (w !== ws) w.close(4001, 'replaced'); }
  if (d.mode === 'code') {
    const r = typeof d.code === 'string' && /^\d{5}$/.test(d.code) ? rooms.get(d.code) : null;
    if (!r) return fail(ws, 'no_room');
    if (r.started) return fail(ws, 'started');
    if (r.players.size >= r.max) return fail(ws, 'full');
    return add(r, ws, who);
  }
  if (typeof d.game !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.game) || !Number.isInteger(d.max) || d.max < 2 || d.max > MAX_PLAYERS) return fail(ws, 'bad');
  if (rooms.size >= MAX_ROOMS) return fail(ws, 'busy');
  let code; do { code = String(randomInt(10000, 100000)); } while (rooms.has(code));
  const r = { code, game: d.game, max: d.max, host: 1, started: false, seed: 0, players: new Map(), events: [], at: Date.now() };
  rooms.set(code, r);
  return add(r, ws, who);
}

function message(entry, d) {
  const { room: r, p } = entry;
  if (r.players.get(p.seat) !== p) return;
  if (d.t === 's' && r.started) {
    const v = nums(d.v); if (v) { p.last = v; p.dirty = true; r.at = Date.now(); }
  } else if (d.t === 'e' && r.started) {
    const v = nums(d.v), now = Date.now();
    if (now - p.evAt > 1000) { p.evAt = now; p.evN = 0; }
    if (v && ++p.evN <= EVENTS_PER_SEC) { r.at = now; r.events.push([p.seat, v]); }
  } else if (d.t === 'start' && r.host === p.seat && !r.started && r.players.size >= 2) {
    r.started = true; r.seed = randomInt(1, 1000000); r.at = Date.now(); r.events = [];
    for (const q of r.players.values()) { q.last = null; q.dirty = false; }
    info(r);
  } else if (d.t === 'lobby' && r.host === p.seat && r.started) {
    r.started = false; r.events = []; info(r);
  }
}

// รวมเหตุการณ์ (ตามลำดับที่มาถึง) และสถานะที่เปลี่ยน ส่งเป็นก้อนให้ทั้งห้อง 10 ครั้ง/วินาที
// เหตุการณ์ส่งกลับคนส่งด้วย ทุกเครื่องจึงเห็นลำดับเดียวกัน
setInterval(() => {
  for (const r of rooms.values()) {
    if (!r.started) continue;
    if (r.events.length) { all(r, { t: 'e', l: r.events }); r.events = []; }
    const list = [];
    for (const p of r.players.values()) if (p.dirty) { list.push([p.seat, ...p.last]); p.dirty = false; }
    if (list.length) all(r, { t: 's', p: list });
  }
}, 100).unref();

setInterval(() => {
  for (const r of rooms.values()) {
    if (Date.now() - r.at < IDLE_MS) continue;
    for (const p of [...r.players.values()]) { send(p.ws, '{"t":"err","e":"idle"}'); p.ws.close(4006, 'idle'); byUser.delete(p.u); }
    rooms.delete(r.code);
  }
}, 60000).unref();

export default { enter, message, drop: remove, count: () => rooms.size };
