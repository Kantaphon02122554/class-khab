// ห้องหมากรุก 2 คน: เซิร์ฟเวอร์ถือกระดานและตัดสินทุกตา ไม่มีช่องส่งข้อความ ไม่เก็บอะไรลงดิสก์
import { randomInt } from 'node:crypto';
import R from './chess-rules.cjs';

const MAX_ROOMS = 200;
const GRACE_MS = Number(process.env.CHESS_GRACE_MS || 90000);   // หลุดกลางเกม รอกลับมากี่นาที
const IDLE_MS = 30 * 60000;                                       // ไม่มีใครเดินนานเกินนี้ ปิดห้อง
const rooms = new Map();   // รหัส → ห้อง
const where = new Map();   // ผู้เล่น (u) → รหัสห้อง
let quick = null;          // ห้องจับคู่ที่รอคนที่สอง

const send = (ws, m) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 65536) ws.send(JSON.stringify(m)); };
const sideOf = (r, u) => (r.seats.w?.u === u ? 'w' : r.seats.b?.u === u ? 'b' : null);
const playing = (r) => !!(r.state && !r.over);

function push(r) {
  for (const c of ['w', 'b']) {
    const me = r.seats[c], foe = r.seats[c === 'w' ? 'b' : 'w'];
    if (!me) continue;
    const s = r.state;
    if (!s) { send(me.ws, { t: 'wait', code: r.code, quick: r.quick }); continue; }
    send(me.ws, {
      t: 'state', code: r.code, you: c, b: s.b, turn: s.turn, c: s.c, ep: s.ep, last: r.last, check: R.inCheck(s, s.turn),
      me: me.n, foe: foe ? foe.n : null, online: !!foe?.ws, over: r.over, again: { you: r.again.has(me.u), foe: !!foe && r.again.has(foe.u) },
    });
  }
}

function close(r) {
  for (const c of ['w', 'b']) { const p = r.seats[c]; if (p) { clearTimeout(p.gone); if (where.get(p.u) === r.code) where.delete(p.u); } }
  rooms.delete(r.code);
  if (quick === r.code) quick = null;
}

function start(r) {
  r.state = R.create(); r.over = null; r.last = null; r.again.clear(); r.at = Date.now();
}

// ออกจากห้องโดยตั้งใจ (หรือหลุดเกินเวลา): เกมที่เล่นอยู่ = ยอมแพ้
function quit(u, why) {
  const r = rooms.get(where.get(u));
  where.delete(u);
  if (!r) return;
  const c = sideOf(r, u);
  if (!c) return;
  if (!r.state) { close(r); return; }
  if (!r.over) r.over = { res: c === 'w' ? 'b' : 'w', why };
  clearTimeout(r.seats[c].gone);
  r.seats[c] = null;
  r.again.clear();
  if (!r.seats.w && !r.seats.b) { close(r); return; }
  push(r);
}

function sit(r, c, ws, who) {
  r.seats[c] = { u: who.u, n: who.n, ws, gone: null };
  where.set(who.u, r.code);
}

function make(ws, who, isQuick) {
  if (rooms.size >= MAX_ROOMS) { send(ws, { t: 'err', e: 'full' }); return false; }
  let code; do { code = String(randomInt(10000, 100000)); } while (rooms.has(code));
  const r = { code, quick: isQuick, seats: { w: null, b: null }, state: null, over: null, last: null, again: new Set(), at: Date.now() };
  rooms.set(code, r);
  sit(r, randomInt(2) ? 'w' : 'b', ws, who);
  if (isQuick) quick = code;
  push(r);
  return true;
}

function fill(r, ws, who) {
  sit(r, r.seats.w ? 'b' : 'w', ws, who);
  if (quick === r.code) quick = null;
  start(r);
  push(r);
}

// คืน true ถ้าผู้เล่นได้ที่นั่ง (การเชื่อมต่อนี้ใช้ต่อ)
function enter(ws, who, d) {
  const cur = rooms.get(where.get(who.u));
  if (cur) {
    const c = sideOf(cur, who.u);
    // เกมที่ยังเล่นอยู่ หรือเปิดจอใหม่ขณะรอคู่ → กลับเข้าที่เดิม
    if (c && (playing(cur) || d.mode === 'resume')) {
      const p = cur.seats[c], old = p.ws;
      clearTimeout(p.gone); p.gone = null; p.ws = ws; p.n = who.n;
      if (old && old !== ws) old.close(4001, 'replaced');
      push(cur);
      return true;
    }
    const old = c && cur.seats[c].ws;
    quit(who.u, 'left');
    if (old && old !== ws) old.close(4001, 'replaced');
  }
  if (d.mode === 'resume') { send(ws, { t: 'err', e: 'none' }); return false; }
  if (d.mode === 'code') {
    const r = typeof d.code === 'string' && /^\d{5}$/.test(d.code) ? rooms.get(d.code) : null;
    if (!r || r.state || !(r.seats.w || r.seats.b)?.ws) { send(ws, { t: 'err', e: 'no_room' }); return false; }
    fill(r, ws, who);
    return true;
  }
  if (d.mode === 'quick') {
    const r = rooms.get(quick);
    if (r && !r.state && (r.seats.w || r.seats.b)?.ws) { fill(r, ws, who); return true; }
    return make(ws, who, true);
  }
  return make(ws, who, false);
}

function message(ws, who, d) {
  const r = rooms.get(where.get(who.u));
  if (!r) return;
  const c = sideOf(r, who.u);
  if (!c || r.seats[c].ws !== ws) return;
  if (d.t === 'mv' && playing(r) && r.state.turn === c && r.seats[c]) {
    if (!Number.isInteger(d.from) || !Number.isInteger(d.to)) return;
    const next = R.move(r.state, d.from, d.to, ['q', 'r', 'b', 'n'].includes(d.promo) ? d.promo : 'q');
    if (!next) { push(r); return; }
    r.state = next; r.last = [d.from, d.to]; r.at = Date.now(); r.over = R.status(next);
    push(r);
  } else if (d.t === 'resign' && playing(r)) {
    r.over = { res: c === 'w' ? 'b' : 'w', why: 'resign' };
    push(r);
  } else if (d.t === 'again' && r.over && r.seats.w && r.seats.b) {
    r.again.add(who.u);
    if (r.again.size === 2) { const { w, b } = r.seats; r.seats = { w: b, b: w }; start(r); }   // สลับสี
    push(r);
  } else if (d.t === 'leave') {
    quit(who.u, 'resign');
    send(ws, { t: 'left' });
  }
}

function drop(ws, who) {
  const r = rooms.get(where.get(who.u));
  if (!r) return;
  const c = sideOf(r, who.u);
  if (!c || r.seats[c].ws !== ws) return;
  r.seats[c].ws = null;
  if (!playing(r)) { quit(who.u, 'left'); return; }
  r.seats[c].gone = setTimeout(() => quit(who.u, 'timeout'), GRACE_MS);
  push(r);
}

setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (now - r.at < IDLE_MS) continue;
    for (const c of ['w', 'b']) { send(r.seats[c]?.ws, { t: 'err', e: 'idle' }); r.seats[c]?.ws?.close(4006, 'idle'); }
    close(r);
  }
}, 60000).unref();

export default { enter, message, drop, count: () => rooms.size };
