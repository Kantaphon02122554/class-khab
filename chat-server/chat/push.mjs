// พุชแจ้งเตือนแชท (เด้งแม้ปิดแอป) ใช้ระบบ web push เดิมของตารางเรียน ผ่าน chat-gate (action push_many)
// - ส่งเฉพาะคนที่ไม่ได้เปิดห้องนั้นอยู่ · คนที่ปิดพุชแชท/ปิดเสียงห้องนั้นไม่ได้รับ
// - รวบ: ห้องเดียวกันไม่เกิน 1 พุชต่อคนต่อ 1 นาที ข้อความที่ตามมาในนาทีนั้นรวมเป็น "มีข้อความใหม่ N ข้อความ"
// - ส่งเป็นชุดทุก 1 วินาที (ไม่ยิงทีละคน)
// ข้อความที่ไม่ผ่านตัวกรองหรือคนที่ถูกแบนไม่มาถึงที่นี่เลย (postMessage ถูกเรียกหลังตรวจผ่านแล้วเท่านั้น)
import { db } from './db.mjs';
import { bridge, cached } from './bridge.mjs';

const GAP = Number(process.env.CHAT_PUSH_GAP || 60000);   // ทดสอบตั้งให้สั้นได้
const BATCH = 300;

db.exec(`
CREATE TABLE IF NOT EXISTS push_prefs (   -- สวิตช์พุชแชท (แยกจากพุชตารางเรียน) ไม่มีแถว = เปิด
  uid TEXT PRIMARY KEY,
  off INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_mute (    -- ปิดเสียงรายห้อง
  uid TEXT NOT NULL,
  room_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (uid, room_id)
);
`);
const Q = {
  off: db.prepare('SELECT off FROM push_prefs WHERE uid = ?'),
  setOff: db.prepare('INSERT INTO push_prefs (uid, off, updated_at) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET off = excluded.off, updated_at = excluded.updated_at'),
  muted: db.prepare('SELECT 1 FROM push_mute WHERE uid = ? AND room_id = ?'),
  mutedList: db.prepare('SELECT room_id FROM push_mute WHERE uid = ? LIMIT 500'),
  mute: db.prepare('INSERT OR IGNORE INTO push_mute (uid, room_id, created_at) VALUES (?, ?, ?)'),
  unmute: db.prepare('DELETE FROM push_mute WHERE uid = ? AND room_id = ?'),
};

export function prefs(uid) {
  return { off: !!Q.off.get(uid)?.off, muted: Q.mutedList.all(uid).map((r) => r.room_id) };
}
export function setOff(uid, off) { Q.setOff.run(uid, off ? 1 : 0, Date.now()); }
export function setMute(uid, room, on) { if (on) Q.mute.run(uid, room, Date.now()); else Q.unmute.run(uid, room); }
const wants = (uid, room) => !Q.off.get(uid)?.off && !Q.muted.get(uid, room);

// ครูที่เปิดแจ้งเตือนไว้ (ห้องครู)
export async function teachers() {
  const r = await cached('push:teachers', 600000, () => bridge('teachers'));
  return r.ok && Array.isArray(r.uids) ? r.uids : [];
}

const cut = (s, n) => Array.from(String(s || '')).slice(0, n).join('');
let queue = [];
const state = new Map();   // uid|room → { last, n, timer, title, tag }

function enqueue(uid, room, title, body, tag) {
  queue.push({ uid, room, title: cut(title, 60), body: cut(body, 60), tag });
}

// watching(uid, room) = มี WebSocket ที่ออนไลน์และเปิดห้องนั้นอยู่
export function notify({ uids, room, title, body, tag, watching }) {
  const now = Date.now();
  for (const uid of uids) {
    if (watching(uid, room) || !wants(uid, room)) continue;
    const k = uid + '|' + room;
    let s = state.get(k);
    if (!s || (now - s.last >= GAP && !s.timer)) {
      enqueue(uid, room, title, body, tag);
      state.set(k, { last: now, n: 0, timer: null, title, tag });
      continue;
    }
    s.n++; s.title = title; s.tag = tag;
    if (!s.timer) {
      s.timer = setTimeout(() => {
        s.timer = null;
        if (!s.n) return;
        const n = s.n; s.n = 0;
        if (watching(uid, room) || !wants(uid, room)) return;   // เปิดห้องแล้ว/ปิดพุชระหว่างรอ
        s.last = Date.now();
        enqueue(uid, room, s.title, 'มีข้อความใหม่ ' + n + ' ข้อความ', s.tag);
      }, Math.max(1000, s.last + GAP - now));
      s.timer.unref();
    }
  }
}

setInterval(async () => {
  if (!queue.length) return;
  const items = queue.splice(0, BATCH);
  const r = await bridge('push_many', { items }, 30000);
  if (!r.ok) console.error('chat push', r.error, items.length);
}, 1000).unref();

// ล้างสถานะเก่า (เกิน 10 นาที) กันหน่วยความจำโต
setInterval(() => {
  const now = Date.now();
  for (const [k, s] of state) if (!s.timer && now - s.last > 600000) state.delete(k);
}, 300000).unref();
