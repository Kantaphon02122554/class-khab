// เซิร์ฟเวอร์แชท ClassKhab: แชทห้องเรียน แชทส่วนตัว (1:1) แชทกลุ่ม โอเพ่นแชท และห้องครู
// ต่อผ่าน WebSocket ตัวเดียวกับเกม (เส้นทาง /chat) · ข้อความเก็บใน SQLite บนเครื่องนี้ · ไม่มีการลบอัตโนมัติ
// ตั๋วเข้าแชทออกโดยฟังก์ชัน chat-gate ใน Supabase (ตรวจโทเค็น ClassKhab แล้วเซ็นด้วย CHAT_SECRET อายุ 2 นาที)
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { db, IMG_DIR } from './db.mjs';
import { bridge, cached, forget } from './bridge.mjs';
import { checkText, checkOpenText, takeYouTube, aiTake } from './filter.mjs';
import * as files from './files.mjs';
import * as pushQ from './push.mjs';

import { CHAT_SECRET as SECRET } from './secret.mjs';
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://classkhab.com').split(',');
const IMG_BASE = process.env.CHAT_IMG_BASE || '/chat-img/';
const MAX_CONN = Number(process.env.CHAT_MAX_CONN || 2000);
if (SECRET.length < 32) throw new Error('CHAT_SECRET ต้องยาวอย่างน้อย 32 ตัวอักษร');

const MAX_LEN = { class: 300, open: 300, teach: 500, dm: 1000, group: 1000 };
const HIDE_AT = { class: 3, open: 3, teach: 2, dm: 99, group: 3 };   // รายงานถึงเกณฑ์ = ซ่อนจากทุกคน (คนรายงานไม่เห็นเองตั้งแต่ครั้งแรก)
const GROUP_MAX = 100;
const RX_SET = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const DAY = 86400000, BKK = 7 * 3600000;

// ---------- ตั๋ว ----------
function readTicket(t) {
  if (typeof t !== 'string' || t.length > 2000) return null;
  const [body, sig] = t.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', SECRET).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && typeof p.u === 'string' && p.e > Date.now() / 1000 ? p : null;
  } catch { return null; }
}
const handle = (uid) => createHmac('sha256', SECRET).update('h:' + uid).digest('base64url').slice(0, 16);
const rid = () => randomBytes(16).toString('hex');
const bkkToday = (now = Date.now()) => Math.floor((now + BKK) / DAY) * DAY - BKK;
const clean = (s, n) => (typeof s === 'string' ? Array.from(s.replace(/[ \t\r\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()).slice(0, n).join('') : '');

// ผู้ใช้จากตั๋ว: u = เลขประจำตัว | T:รหัสครู · c = ห้องเรียน · cn/on/tn = ชื่อในแชทห้อง/โอเพ่นแชท/ห้องครู
function userFrom(p) {
  const u = {
    uid: p.u, teacher: p.k === 't', c: p.c || null, cn: p.cn || null, on: p.on || null, tn: p.tn || null, tf: p.tf || p.tn || null,
    cr: !!p.cr, oe: !!p.oe, te: !!p.te, cb: Number(p.cb) || 0, ob: Number(p.ob) || 0, at: Date.now(), since: Date.now(),
  };
  u.h = handle(u.uid);
  u.dn = u.teacher ? (u.tn || 'ครู') : (u.cn || u.on || 'เพื่อน');
  db.prepare('INSERT INTO people (h, uid, nick, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(h) DO UPDATE SET nick = excluded.nick, updated_at = excluded.updated_at').run(u.h, u.uid, u.dn, Date.now());
  return u;
}
const isTest = (uid) => uid.startsWith('X:');   // บัญชีทดสอบ (ออกตั๋วได้ด้วย CHAT_SECRET เท่านั้น ไม่มีในระบบจริง)

// รีเฟรชสถานะแบน/เปิดปิดห้องจาก Supabase ทุก 2 นาที (ตั๋วบอกแค่ตอนเข้า)
async function fresh(u) {
  if (Date.now() - u.at < 120000 || isTest(u.uid)) return;
  const r = await cached('id:' + u.uid, 60000, () => bridge('identity', { uid: u.uid }));
  if (r.error === 'none') { Object.assign(u, { gone: true, at: Date.now() }); return; }   // ไม่มีบัญชีนี้ในระบบแล้ว
  if (!r.ok) { u.at = Date.now() - 90000; return; }   // ถามไม่สำเร็จ: คงสิทธิ์เดิม อีก 30 วินาทีค่อยถามใหม่
  if (typeof r.cut === 'number') u.cut = r.cut;   // null = อ่านไม่ได้รอบนี้ คงค่าเดิม
  u.gone = (u.cut || 0) > u.since;   // แอดมินตัดบัญชีหลังจากเชื่อมต่อครั้งนี้
  if (!u.teacher && r.c) u.c = r.c;   // ย้ายห้อง
  Object.assign(u, { cb: Number(r.cb) || 0, ob: Number(r.ob) || 0, cr: !!r.cr, oe: !!r.oe, te: !!r.te, at: Date.now() });
  if (!u.teacher) { u.cn = r.cn || u.cn; u.on = r.on || null; }
}

// ---------- สิทธิ์ห้อง ----------
const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?');
const memberRow = db.prepare('SELECT role, last_read FROM members WHERE room_id = ? AND uid = ?');
function access(u, id) {
  if (u.gone || typeof id !== 'string' || id.length > 80) return null;
  if (id === 'o') {
    const nick = u.teacher ? (u.tn || 'ครู') : u.on;
    if (!u.oe || !nick) return null;
    return { kind: 'open', nick, post: true, delOwn: true, keepDel: true, img: 'open', blur: false, ban: 'open' };   // ลบเองได้ แต่เก็บไว้ให้แอดมินดู
  }
  if (id === 't') return u.teacher && u.te ? { kind: 'teach', nick: u.tf || 'ครู', post: true, delOwn: false, img: 'open', blur: false, ban: null } : null;
  if (id.startsWith('c:')) {
    if (u.teacher || !u.c || id !== 'c:' + u.c || !u.cr || !u.cn) return null;
    ensureRoom(id, 'class', u.c);
    return { kind: 'class', nick: u.cn, post: true, delOwn: true, img: 'strict', blur: true, ban: 'class' };
  }
  const r = roomRow.get(id);
  if (!r || (r.kind !== 'dm' && r.kind !== 'group')) return null;
  const m = memberRow.get(id, u.uid);
  if (!m || m.role === 'invited') return null;
  return { kind: r.kind, nick: u.dn, post: true, delOwn: true, img: 'strict', blur: true, ban: 'class', role: m.role, room: r };
}
function ensureRoom(id, kind, title) {
  db.prepare('INSERT OR IGNORE INTO rooms (id, kind, title, created_at) VALUES (?, ?, ?, ?)').run(id, kind, title, Date.now());
}
function banned(u, a) {
  const until = a.ban === 'open' ? u.ob : a.ban === 'class' ? u.cb : 0;
  return until > Date.now() ? until : 0;
}

// ---------- ข้อความ ----------
const Q = {
  today: db.prepare('SELECT * FROM messages WHERE room_id = ? AND created_at >= ? AND deleted = 0 ORDER BY created_at DESC, id DESC LIMIT 500'),
  latest: db.prepare('SELECT * FROM messages WHERE room_id = ? AND deleted = 0 ORDER BY created_at DESC, id DESC LIMIT ?'),
  older: db.prepare('SELECT * FROM messages WHERE room_id = ? AND deleted = 0 AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?'),
  hasOlder: db.prepare('SELECT 1 FROM messages WHERE room_id = ? AND deleted = 0 AND (created_at < ? OR (created_at = ? AND id < ?)) LIMIT 1'),
  one: db.prepare('SELECT * FROM messages WHERE id = ?'),
  insert: db.prepare('INSERT INTO messages (room_id, uid, nick, teacher, body, yt, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  touch: db.prepare('UPDATE rooms SET last_at = ? WHERE id = ?'),
  openReports: db.prepare('SELECT count(*) n FROM reports WHERE message_id = ? AND closed_at IS NULL'),
};
const inList = (sql, ids) => db.prepare(sql.replace('(?)', '(' + ids.map(() => '?').join(',') + ')')).all(...ids);
const peopleH = new Map();
function hOf(uid) {
  let h = peopleH.get(uid);
  if (!h) { h = handle(uid); peopleH.set(uid, h); }
  return h;
}

// แปลงแถวเป็นข้อความที่ส่งให้หน้าเว็บ (ไม่มีเลขประจำตัว) · ซ่อนข้อความที่ถูกรายงานถึงเกณฑ์ และที่คนนี้รายงานเอง
function present(rows, u, kind) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const reps = inList('SELECT message_id, reporter, closed_at FROM reports WHERE message_id IN (?)', ids);
  const openN = new Map(), mine = new Set();
  for (const r of reps) {
    if (r.closed_at === null) openN.set(r.message_id, (openN.get(r.message_id) || 0) + 1);
    if (r.reporter === u.uid) mine.add(r.message_id);
  }
  const rx = new Map();
  for (const r of inList('SELECT message_id, uid, emoji FROM reactions WHERE message_id IN (?)', ids)) {
    const e = rx.get(r.message_id) || { c: {}, m: null };
    e.c[r.emoji] = (e.c[r.emoji] || 0) + 1; if (r.uid === u.uid) e.m = r.emoji;
    rx.set(r.message_id, e);
  }
  const media = new Map();
  for (const m of inList('SELECT * FROM media WHERE message_id IN (?)', ids)) media.set(m.message_id, m);
  const replyIds = [...new Set(rows.map((r) => r.reply_to).filter(Boolean))];
  const replies = new Map();
  if (replyIds.length) for (const r of inList('SELECT id, nick, body, deleted, room_id FROM messages WHERE id IN (?)', replyIds)) replies.set(r.id, r);
  const out = [];
  for (const r of rows) {
    if ((openN.get(r.id) || 0) >= HIDE_AT[kind] && r.uid !== u.uid) continue;
    const md = media.get(r.id);
    const rp = r.reply_to ? replies.get(r.reply_to) : null;
    out.push({
      id: r.id, room: r.room_id, h: hOf(r.uid), nick: r.nick, teacher: !!r.teacher, body: r.body, at: r.created_at,
      own: r.uid === u.uid, reported: mine.has(r.id),
      yt: r.yt ? JSON.parse(r.yt) : null,
      img: md && md.kind === 'img' ? IMG_BASE + md.id + '.jpg' : null,
      file: md && md.kind === 'file' ? files.present(md) : null,
      reply: r.reply_to ? (rp && !rp.deleted && rp.room_id === r.room_id ? { id: rp.id, nick: rp.nick, body: Array.from(rp.body || (rp.id ? '[รูป/ไฟล์]' : '')).slice(0, 80).join('') } : { gone: true }) : null,
      rx: rx.get(r.id) || null,
    });
  }
  return out;
}

// ลบจริง (ข้อความ + รูป/ไฟล์ในดิสก์) · ถ้ายังมีรายงานค้าง แค่ซ่อนไว้รอแอดมินปิดเรื่อง
function hardDelete(id) {
  const ms = db.prepare('SELECT * FROM media WHERE message_id = ?').all(id);
  db.transaction(() => {
    db.prepare('DELETE FROM media WHERE message_id = ?').run(id);
    db.prepare('DELETE FROM reactions WHERE message_id = ?').run(id);
    db.prepare('DELETE FROM reports WHERE message_id = ?').run(id);
    db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  })();
  for (const m of ms) {
    try { unlinkSync(m.kind === 'img' ? join(IMG_DIR, m.id + '.jpg') : files.pathOf(m)); } catch { /* ไม่มีไฟล์แล้ว */ }
  }
}
// keep = ผู้ใช้ลบในห้องที่ต้องเก็บไว้ให้แอดมิน (โอเพ่นแชท): ซ่อนจากทุกคนในแชท แต่หน้าแอดมินยังเห็น จนกว่าแอดมินจะลบจริง
export function deleteMessage(id, byAdmin = false, keep = false) {
  const m = Q.one.get(id);
  if (!m) return null;
  if (!byAdmin && (keep || Q.openReports.get(id).n > 0)) db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(id);
  else hardDelete(id);
  broadcast(m.room_id, () => ({ t: 'gone', room: m.room_id, id }));
  return m;
}

// ---------- อ่านแล้ว (ห้องรวม: แชทห้อง โอเพ่นแชท ห้องครู) ใช้แสดงจุดยังไม่อ่านในแถวปักหมุดหน้ารายการแชท ----------
db.exec(`CREATE TABLE IF NOT EXISTS reads (uid TEXT NOT NULL, room_id TEXT NOT NULL, last_read INTEGER NOT NULL, PRIMARY KEY (uid, room_id))`);
const readsQ = {
  set: db.prepare('INSERT INTO reads (uid, room_id, last_read) VALUES (?, ?, ?) ON CONFLICT(uid, room_id) DO UPDATE SET last_read = excluded.last_read'),
  get: db.prepare('SELECT last_read FROM reads WHERE uid = ? AND room_id = ?'),
  first: db.prepare('INSERT OR IGNORE INTO reads (uid, room_id, last_read) VALUES (?, ?, ?)'),
};
function markRead(uid, room) {
  if (/^[dg]:/.test(room)) db.prepare('UPDATE members SET last_read = ? WHERE room_id = ? AND uid = ?').run(Date.now(), room, uid);
  else readsQ.set.run(uid, room, Date.now());
}

// ---------- การเชื่อมต่อ ----------
const conns = new Set();
const byRoom = new Map();   // ห้อง → Set(conn)
const byUid = new Map();    // uid → Set(conn)
const sessions = new Map(); // คีย์อัปโหลด → { conn, until }
function sendTo(c, m) { if (c.ws.readyState === 1 && c.ws.bufferedAmount < 1 << 20) c.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
function broadcast(room, make) {
  const set = byRoom.get(room);
  if (!set) return;
  for (const c of set) { const m = make(c); if (m) sendTo(c, m); }
}
function toUid(uid, m) { for (const c of byUid.get(uid) || []) sendTo(c, m); }
function leaveRoom(c, room) { c.rooms.delete(room); const s = byRoom.get(room); if (s) { s.delete(c); if (!s.size) byRoom.delete(room); } }

// จำกัด 10 ข้อความ / 10 วินาที / คน (รวมทุกแชท ทุกจอ)
const sendLog = new Map();
function rateOk(uid) {
  const now = Date.now();
  const a = (sendLog.get(uid) || []).filter((t) => now - t < 10000);
  if (a.length >= 10) { sendLog.set(uid, a); return false; }
  a.push(now); sendLog.set(uid, a);
  return true;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of sendLog) if (!a.some((t) => now - t < 10000)) sendLog.delete(k); for (const [k, s] of sessions) if (s.until < now) sessions.delete(k); }, 60000).unref();

// โอเพ่นแชทผ่าน AI ทุกข้อความ: คงขีดจำกัดเดิม (5 วินาที/ข้อความ, 20 ข้อความ/10 นาที) กันงบ AI หมด
function openSlowOk(uid) {
  const now = Date.now();
  const last = db.prepare("SELECT created_at FROM messages WHERE room_id = 'o' AND uid = ? ORDER BY created_at DESC LIMIT 1").get(uid);
  if (last && now - last.created_at < 5000) return 'slow';
  const n = db.prepare("SELECT count(*) n FROM messages WHERE room_id = 'o' AND uid = ? AND created_at > ?").get(uid, now - 600000).n;
  return n >= 20 ? 'rate' : null;
}

const ytCache = new Map();
async function ytTitle(id) {
  if (ytCache.has(id)) return ytCache.get(id);
  let title = null;
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: AbortSignal.timeout(6000) });
    if (r.ok) title = String((await r.json()).title || '').replace(/\s+/g, ' ').trim().slice(0, 150) || null;
  } catch { /* ไม่มีชื่อก็แสดงแค่รูปตัวอย่าง */ }
  if (ytCache.size > 2000) ytCache.clear();
  ytCache.set(id, title);
  return title;
}

// ตรวจข้อความก่อนลง (ใช้ทั้งข้อความล้วนและคำบรรยายรูป/ไฟล์) คืน { body, yt } หรือ { error }
export async function vetText(u, a, raw, allowEmpty) {
  let body = clean(raw, MAX_LEN[a.kind]);
  const y = takeYouTube(body);
  body = y.rest;
  if (!body && !y.id) return allowEmpty ? { body: '', yt: null } : { error: 'filter_empty' };
  if (body && a.kind !== 'teach') {
    const bad = a.kind === 'open' ? checkOpenText(body) : checkText(body);
    if (bad === 'word') return await strike(u, a);
    if (bad) return { error: 'filter_' + bad };
  }
  if (a.kind === 'open' && body) {
    const back = aiTake(u.uid, 'text', 30);   // ข้อความที่ตรวจแล้วไม่ผ่าน (รวมที่กำลังตรวจอยู่) ได้ 30 ครั้ง/วัน
    if (!back) return { error: 'rate' };
    const v = isTest(u.uid) ? { ok: true, v: 'ok' } : await bridge('mod_text', { text: body, teacher: u.teacher });
    if (!v.ok || v.v === 'ok') back();
    if (!v.ok) return { error: 'review_unavailable' };
    if (v.v === 'care') return { error: 'care' };
    if (v.v === 'sexual') return await strike(u, a, 'ai_sexual');
    if (v.v !== 'ok') return { error: 'ai_' + v.v };
  }
  const yt = y.id ? { id: y.id, title: await ytTitle(y.id) } : null;
  return { body, yt };
}
async function strike(u, a, error = 'filter_word') {
  if (isTest(u.uid)) return { error };
  const r = await bridge('strike', { uid: u.uid, scope: a.ban === 'open' ? 'open' : 'class' });
  if (r.ok && r.ban) {
    const until = Date.now() + r.hours * 3600000;
    if (a.ban === 'open') u.ob = until; else u.cb = until;
    forget('id:' + u.uid);
    return { error: 'banned', hours: r.hours, auto: true };
  }
  return { error, left: r.left };
}

// บันทึกข้อความ (และสื่อแนบถ้ามี) แล้วส่งให้ทุกคนในห้อง
export function postMessage(u, roomId, a, { body, yt, reply }, media) {
  const now = Date.now();
  let replyTo = null;
  if (Number.isInteger(reply) && reply > 0) { const r = Q.one.get(reply); if (r && r.room_id === roomId && !r.deleted) replyTo = r.id; }
  const id = db.transaction(() => {
    const id = Number(Q.insert.run(roomId, u.uid, a.nick, u.teacher ? 1 : 0, body, yt ? JSON.stringify(yt) : null, replyTo, now).lastInsertRowid);
    if (media) db.prepare('INSERT INTO media (id, message_id, kind, name, mime, bytes, uid, room_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(media.id, id, media.kind, media.name || null, media.mime, media.bytes, u.uid, roomId, now, media.expires_at || null);
    Q.touch.run(now, roomId);
    return id;
  })();
  const row = Q.one.get(id);
  broadcast(roomId, (c) => ({ t: 'msg', room: roomId, item: present([row], c.u, a.kind)[0] }));
  notifyPush(u, roomId, a, row, media);
  return id;
}

// ---------- พุชแจ้งเตือน (เด้งแม้ปิดแอป) ดู push.mjs ----------
// แชทส่วนตัว/กลุ่ม: ทุกข้อความ · ห้องครู: ครูทุกคนที่เปิดแจ้งเตือน · โอเพ่นแชท: เฉพาะคนที่ถูกตอบกลับหรือถูกแท็ก @ชื่อ · แชทห้อง: ไม่พุช
const watchingRoom = (uid, room) => [...(byUid.get(uid) || [])].some((c) => c.rooms.has(room) && c.ws.readyState === 1);
const openNickQ = db.prepare("SELECT nick, uid FROM messages WHERE room_id = 'o' AND created_at > ? GROUP BY nick, uid ORDER BY max(created_at) DESC LIMIT 2000");
let openNicks = { at: 0, list: [] };
function openMentions(body) {
  if (!body || !body.includes('@')) return [];
  if (Date.now() - openNicks.at > 300000) openNicks = { at: Date.now(), list: openNickQ.all(Date.now() - 60 * DAY).sort((a, b) => b.nick.length - a.nick.length) };
  const out = new Set();
  for (const p of openNicks.list) { if (body.includes('@' + p.nick)) out.add(p.uid); if (out.size >= 5) break; }
  return [...out];
}
async function notifyPush(u, roomId, a, row, media) {
  try {
    const what = media ? (media.kind === 'img' ? 'ส่งรูป' : 'ส่งไฟล์') : (row.body || (row.yt ? 'ส่งคลิป' : ''));
    const line = a.nick + ': ' + what;
    const base = { room: roomId, watching: watchingRoom, tag: 'cm-' + roomId.slice(0, 30) };
    if (a.kind === 'dm' || a.kind === 'group') {
      const mem = db.prepare("SELECT uid FROM members WHERE room_id = ? AND role != 'invited' AND uid != ?").all(roomId, u.uid).map((m) => m.uid);
      for (const uid of mem) toUid(uid, { t: 'bump', room: roomId });
      pushQ.notify({ ...base, uids: mem.filter((x) => !isTest(x)), title: a.kind === 'dm' ? a.nick : (a.room?.title || 'กลุ่ม'), body: line });
    } else if (a.kind === 'teach') {
      if (isTest(u.uid)) return;
      const all = (await pushQ.teachers()).filter((x) => x !== u.uid);
      pushQ.notify({ ...base, uids: all, title: 'ห้องครู', body: line });
    } else if (a.kind === 'open') {
      if (isTest(u.uid)) return;
      const rep = row.reply_to ? Q.one.get(row.reply_to) : null;
      const to = new Set(openMentions(row.body));
      if (rep && rep.room_id === 'o') to.add(rep.uid);
      to.delete(u.uid);
      for (const uid of [...to]) if (isTest(uid)) to.delete(uid);
      if (rep && to.has(rep.uid)) pushQ.notify({ ...base, uids: [rep.uid], title: 'ทั้งโรงเรียน', body: a.nick + ' ตอบกลับคุณ: ' + what, tag: 'cm-o-' + rep.uid.slice(-6) });
      const tagged = [...to].filter((x) => !rep || x !== rep.uid);
      if (tagged.length) pushQ.notify({ ...base, uids: tagged, title: 'ทั้งโรงเรียน', body: a.nick + ' แท็กคุณ: ' + what });
    }
  } catch (e) { console.error('chat push', e); }
}

// ---------- คำสั่งจากหน้าเว็บ ----------
async function handle_(c, d) {
  const u = c.u;
  const ok = (x = {}) => sendTo(c, { t: 'r', q: d.q, ok: true, ...x });
  const no = (error, x = {}) => sendTo(c, { t: 'r', q: d.q, ok: false, error, ...x });
  switch (d.t) {
    case 'open': {
      if (u.gone) await fresh(u);
      const a = access(u, d.room);
      if (!a) return no('room');
      c.rooms.add(d.room);
      if (!byRoom.has(d.room)) byRoom.set(d.room, new Set());
      byRoom.get(d.room).add(c);
      // วันนี้ (เวลาไทย) ทั้งหมด ถ้าวันนี้ยังไม่มีข้อความ เอา 30 ข้อความล่าสุด
      let rows = Q.today.all(d.room, bkkToday());
      if (!rows.length) rows = Q.latest.all(d.room, 30);
      rows.reverse();
      const first = rows[0];
      const more = !!(first && Q.hasOlder.get(d.room, first.created_at, first.created_at, first.id));
      markRead(u.uid, d.room);
      const info = { kind: a.kind, nick: a.nick, blur: a.blur, delOwn: a.delOwn, keepDel: !!a.keepDel, banned: banned(u, a) || 0, sk: c.sk };
      if (a.kind === 'dm') { const p = db.prepare('SELECT p.h, p.nick FROM members m JOIN people p ON p.uid = m.uid WHERE m.room_id = ? AND m.uid != ?').get(d.room, u.uid); info.title = p?.nick || 'เพื่อน'; info.peer = p?.h; }
      if (a.kind === 'group') { info.title = a.room.title; info.role = a.role; }
      return ok({ room: d.room, items: present(rows, u, a.kind), more, cursor: first ? [first.created_at, first.id] : null, info });
    }
    case 'older': {   // เลื่อนขึ้นถึงบนสุดเท่านั้น ครั้งละ 50 ข้อความ ใช้ cursor (เวลา, id) ของข้อความเก่าสุดที่โหลดแล้ว
      const a = access(u, d.room);
      if (!a) return no('room');
      const [at, id] = Array.isArray(d.before) ? d.before.map(Number) : [];
      if (!Number.isFinite(at) || !Number.isInteger(id)) return no('bad');
      const rows = Q.older.all(d.room, at, at, id, 50).reverse();
      const first = rows[0];
      const more = !!(first && Q.hasOlder.get(d.room, first.created_at, first.created_at, first.id));
      return ok({ room: d.room, items: present(rows, u, a.kind), more, cursor: first ? [first.created_at, first.id] : null });
    }
    case 'close': if (c.rooms.has(d.room)) markRead(u.uid, d.room); leaveRoom(c, d.room); return ok();
    case 'send': {
      await fresh(u);
      const a = access(u, d.room);
      if (!a) return no('room');
      const b = banned(u, a);
      if (b) return no('banned', { until: b });
      if (!rateOk(u.uid)) return no('rate10');
      if (a.kind === 'open') { const s = openSlowOk(u.uid); if (s) return no(s); }
      const nm = await dmBlock(u, d.room, a);
      if (nm) return no(nm);
      const v = await vetText(u, a, d.body, false);
      if (v.error) return no(v.error, v);
      if (!access(u, d.room)) return no('room');
      const id = postMessage(u, d.room, a, { body: v.body, yt: v.yt, reply: d.reply });
      return ok({ id });
    }
    case 'del': {
      const a = access(u, d.room);
      const m = Number.isInteger(d.id) ? Q.one.get(d.id) : null;
      if (!a || !m || m.room_id !== d.room || m.deleted) return no('bad');
      if (!a.delOwn || m.uid !== u.uid) return no('forbidden');   // ห้องครู: แอดมินลบได้คนเดียว
      deleteMessage(m.id, false, !!a.keepDel);
      return ok();
    }
    case 'react': {
      const a = access(u, d.room);
      const m = Number.isInteger(d.id) ? Q.one.get(d.id) : null;
      if (!a || !m || m.room_id !== d.room || m.deleted) return no('bad');
      if (banned(u, a)) return no('banned');
      const cur = db.prepare('SELECT emoji FROM reactions WHERE message_id = ? AND uid = ?').get(m.id, u.uid);
      const want = RX_SET.includes(d.emoji) ? d.emoji : null;
      if (!want || cur?.emoji === want) db.prepare('DELETE FROM reactions WHERE message_id = ? AND uid = ?').run(m.id, u.uid);
      else db.prepare('INSERT INTO reactions (message_id, uid, emoji) VALUES (?, ?, ?) ON CONFLICT(message_id, uid) DO UPDATE SET emoji = excluded.emoji').run(m.id, u.uid, want);
      const all = db.prepare('SELECT uid, emoji FROM reactions WHERE message_id = ?').all(m.id);
      broadcast(d.room, (cc) => {
        const e = { c: {}, m: null };
        for (const r of all) { e.c[r.emoji] = (e.c[r.emoji] || 0) + 1; if (r.uid === cc.u.uid) e.m = r.emoji; }
        return { t: 'rx', room: d.room, id: m.id, rx: e };
      });
      return ok();
    }
    case 'report': {   // รายงานข้อความ/รูป/ไฟล์ → เข้าหน้าแอดมิน · ข้อความที่มีรายงานค้างจะไม่ถูกลบจากเครื่องจนกว่าแอดมินปิดเรื่อง
      const a = access(u, d.room);
      const m = Number.isInteger(d.id) ? Q.one.get(d.id) : null;
      if (!a || !m || m.room_id !== d.room || m.uid === u.uid) return no('bad');
      const what = ['msg', 'img', 'file'].includes(d.what) ? d.what : 'msg';
      db.prepare('INSERT OR IGNORE INTO reports (message_id, room_id, reporter, what, created_at) VALUES (?, ?, ?, ?, ?)').run(m.id, m.room_id, u.uid, what, Date.now());
      return ok();
    }
    case 'read': {
      if (access(u, String(d.room))) markRead(u.uid, String(d.room));
      return ok();
    }
    case 'inbox': return ok(inbox(u));
    case 'mutuals': {
      const r = await mutualList(u);
      return r ? ok({ people: r }) : no('unavailable');
    }
    case 'dm': {   // เริ่มแชทส่วนตัว: ต้องติดตามกันทั้งสองฝ่าย
      const p = typeof d.h === 'string' ? db.prepare('SELECT uid, nick FROM people WHERE h = ?').get(d.h) : null;
      if (!p || p.uid === u.uid) return no('bad');
      if (!(await mutual(u.uid, p.uid))) return no('not_mutual');
      const pair = [u.uid, p.uid].sort();
      const id = 'd:' + createHash('sha256').update(SECRET + '|' + pair.join('|')).digest('base64url').slice(0, 22);
      db.transaction(() => {
        ensureRoom(id, 'dm', null);
        for (const x of pair) db.prepare("INSERT OR IGNORE INTO members (room_id, uid, role, joined_at) VALUES (?, ?, 'member', ?)").run(id, x, Date.now());
      })();
      return ok({ room: id });
    }
    case 'g_create': {
      if (u.teacher) return no('forbidden');
      const title = clean(d.title, 40);
      const bad = checkText(title);
      if (bad) return no(bad === 'empty' ? 'title' : 'filter_' + bad);
      const mine = db.prepare("SELECT count(*) n FROM rooms WHERE kind = 'group' AND owner = ?").get(u.uid).n;
      if (mine >= 20) return no('too_many');
      const id = 'g:' + randomBytes(9).toString('base64url');
      db.transaction(() => {
        db.prepare("INSERT INTO rooms (id, kind, title, owner, created_at, last_at) VALUES (?, 'group', ?, ?, ?, ?)").run(id, title, u.uid, Date.now(), Date.now());
        db.prepare("INSERT INTO members (room_id, uid, role, joined_at) VALUES (?, ?, 'owner', ?)").run(id, u.uid, Date.now());
      })();
      return ok({ room: id });
    }
    case 'g_invite': {   // เชิญได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายกับคนเชิญ · คนถูกเชิญต้องกดรับก่อน
      const a = access(u, d.room);
      if (!a || a.kind !== 'group') return no('bad');
      const hs = Array.isArray(d.hs) ? [...new Set(d.hs.filter((x) => typeof x === 'string'))].slice(0, 30) : [];
      const n = db.prepare('SELECT count(*) n FROM members WHERE room_id = ?').get(d.room).n;
      if (n + hs.length > GROUP_MAX) return no('full', { left: GROUP_MAX - n });
      const done = [], skipped = [];
      for (const h of hs) {
        const p = db.prepare('SELECT uid FROM people WHERE h = ?').get(h);
        if (!p || memberRow.get(d.room, p.uid) || !(await mutual(u.uid, p.uid))) { skipped.push(h); continue; }
        db.prepare("INSERT OR IGNORE INTO members (room_id, uid, role, invited_by, joined_at) VALUES (?, ?, 'invited', ?, ?)").run(d.room, p.uid, u.uid, Date.now());
        toUid(p.uid, { t: 'bump', room: d.room, invite: true });
        done.push(h);
      }
      return ok({ invited: done, skipped });
    }
    case 'g_accept': case 'g_decline': {
      const m = memberRow.get(String(d.room), u.uid);
      if (!m || m.role !== 'invited') return no('bad');
      if (d.t === 'g_decline') db.prepare('DELETE FROM members WHERE room_id = ? AND uid = ?').run(d.room, u.uid);
      else db.prepare("UPDATE members SET role = 'member', joined_at = ? WHERE room_id = ? AND uid = ?").run(Date.now(), d.room, u.uid);
      groupChanged(d.room);
      return ok({ room: d.room });
    }
    case 'g_info': {
      const a = access(u, d.room);
      if (!a || a.kind !== 'group') return no('bad');
      const mem = db.prepare("SELECT m.uid, m.role, p.h, p.nick FROM members m LEFT JOIN people p ON p.uid = m.uid WHERE m.room_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'mod' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, m.joined_at").all(d.room);
      return ok({ room: d.room, title: a.room.title, role: a.role, max: GROUP_MAX, members: mem.map((m) => ({ h: m.h || hOf(m.uid), nick: m.nick || 'เพื่อน', role: m.role, me: m.uid === u.uid })) });
    }
    case 'g_role': {   // เจ้าของตั้ง/ถอดผู้ช่วยดูแล
      const a = access(u, d.room);
      if (!a || a.kind !== 'group' || a.role !== 'owner') return no('forbidden');
      const p = db.prepare('SELECT uid FROM people WHERE h = ?').get(String(d.h));
      const m = p && memberRow.get(d.room, p.uid);
      if (!m || !['mod', 'member'].includes(m.role) || !['mod', 'member'].includes(d.role)) return no('bad');
      db.prepare('UPDATE members SET role = ? WHERE room_id = ? AND uid = ?').run(d.role, d.room, p.uid);
      groupChanged(d.room);
      return ok();
    }
    case 'g_kick': {   // เจ้าของและผู้ช่วยเอาคนออกได้ (ผู้ช่วยเอาผู้ช่วยด้วยกัน/เจ้าของออกไม่ได้)
      const a = access(u, d.room);
      if (!a || a.kind !== 'group' || !['owner', 'mod'].includes(a.role)) return no('forbidden');
      const p = db.prepare('SELECT uid FROM people WHERE h = ?').get(String(d.h));
      const m = p && memberRow.get(d.room, p.uid);
      if (!m || m.role === 'owner' || (a.role === 'mod' && m.role === 'mod') || p.uid === u.uid) return no('bad');
      db.prepare('DELETE FROM members WHERE room_id = ? AND uid = ?').run(d.room, p.uid);
      kickFromRoom(p.uid, d.room);
      groupChanged(d.room);
      return ok();
    }
    case 'g_leave': {   // ทุกคนออกจากกลุ่มเองได้เสมอ · เจ้าของออก → ส่งต่อให้ผู้ช่วยคนแรก หรือสมาชิกที่อยู่นานสุด
      const m = memberRow.get(String(d.room), u.uid);
      const r = roomRow.get(String(d.room));
      if (!m || !r || r.kind !== 'group') return no('bad');
      db.transaction(() => {
        db.prepare('DELETE FROM members WHERE room_id = ? AND uid = ?').run(d.room, u.uid);
        if (m.role === 'owner') {
          const next = db.prepare("SELECT uid FROM members WHERE room_id = ? AND role IN ('mod', 'member') ORDER BY CASE role WHEN 'mod' THEN 0 ELSE 1 END, joined_at LIMIT 1").get(d.room);
          if (next) { db.prepare("UPDATE members SET role = 'owner' WHERE room_id = ? AND uid = ?").run(d.room, next.uid); db.prepare('UPDATE rooms SET owner = ? WHERE id = ?').run(next.uid, d.room); }
          else db.prepare('UPDATE rooms SET owner = NULL WHERE id = ?').run(d.room);
        }
      })();
      kickFromRoom(u.uid, d.room);
      groupChanged(d.room);
      return ok();
    }
    case 'push_prefs': return ok(pushQ.prefs(u.uid));
    case 'push_off': pushQ.setOff(u.uid, !!d.off); return ok(pushQ.prefs(u.uid));
    case 'mute': {   // ปิด/เปิดเสียงพุชรายห้อง (ต้องเข้าห้องนั้นได้)
      if (!access(u, d.room)) return no('room');
      pushQ.setMute(u.uid, d.room, !!d.on);
      return ok(pushQ.prefs(u.uid));
    }
    case 'ping': return ok();
    case 'map_say': { const r = await mapSay(u, d); return r.error ? no(r.error, r) : ok(r); }
    default: return no('bad');
  }
}
function kickFromRoom(uid, room) { for (const c of byUid.get(uid) || []) { leaveRoom(c, room); sendTo(c, { t: 'kicked', room }); } }
function groupChanged(room) { broadcast(room, () => ({ t: 'group', room })); }

function inbox(u) {
  const rows = db.prepare(`SELECT r.id, r.kind, r.title, r.last_at, m.role, m.last_read, m.invited_by FROM members m JOIN rooms r ON r.id = m.room_id
    WHERE m.uid = ? ORDER BY r.last_at DESC LIMIT 200`).all(u.uid);
  const rooms = [], invites = [];
  for (const r of rows) {
    if (r.role === 'invited') {
      const by = db.prepare('SELECT nick FROM people WHERE uid = ?').get(r.invited_by);
      invites.push({ room: r.id, title: r.title, by: by?.nick || 'เพื่อน' });
      continue;
    }
    const last = db.prepare('SELECT m.id, m.uid, m.nick, m.body, m.created_at, (SELECT kind FROM media WHERE message_id = m.id) mk FROM messages m WHERE room_id = ? AND deleted = 0 ORDER BY created_at DESC, id DESC LIMIT 1').get(r.id);
    const unread = db.prepare('SELECT count(*) n FROM (SELECT 1 FROM messages WHERE room_id = ? AND created_at > ? AND uid != ? AND deleted = 0 LIMIT 99)').get(r.id, r.last_read, u.uid).n;
    let title = r.title, peer = null;
    if (r.kind === 'dm') { const p = db.prepare('SELECT p.h, p.nick FROM members m JOIN people p ON p.uid = m.uid WHERE m.room_id = ? AND m.uid != ?').get(r.id, u.uid); title = p?.nick || 'เพื่อน'; peer = p?.h || null; }
    rooms.push({ room: r.id, kind: r.kind, title, peer, unread, last: last ? { body: last.body || (last.mk === 'img' ? '[รูป]' : last.mk === 'file' ? '[ไฟล์]' : '[คลิป]'), at: last.created_at, own: last.uid === u.uid, nick: last.nick } : null });
  }
  // แถวปักหมุด: ห้องรวมที่คนนี้เข้าได้ + ข้อความล่าสุด + จำนวนยังไม่อ่าน (ครั้งแรกนับจากตอนนี้ ไม่ขึ้น 99+)
  const pins = {};
  const pinRooms = [];
  if (!u.teacher && u.c && u.cr && u.cn) pinRooms.push(['class', 'c:' + u.c]);
  if (u.oe && (u.teacher || u.on)) pinRooms.push(['open', 'o']);
  if (u.teacher && u.te) pinRooms.push(['teach', 't']);
  for (const [k, id] of pinRooms) {
    readsQ.first.run(u.uid, id, Date.now());
    const lr = readsQ.get.get(u.uid, id)?.last_read || Date.now();
    const last = db.prepare('SELECT m.uid, m.nick, m.body, m.created_at, (SELECT kind FROM media WHERE message_id = m.id) mk FROM messages m WHERE room_id = ? AND deleted = 0 ORDER BY created_at DESC, id DESC LIMIT 1').get(id);
    const unread = db.prepare('SELECT count(*) n FROM (SELECT 1 FROM messages WHERE room_id = ? AND created_at > ? AND uid != ? AND deleted = 0 LIMIT 99)').get(id, lr, u.uid).n;
    pins[k] = { room: id, unread, last: last ? { nick: last.nick, own: last.uid === u.uid, body: last.body || (last.mk === 'img' ? '[รูป]' : last.mk === 'file' ? '[ไฟล์]' : '[คลิป]'), at: last.created_at } : null };
  }
  return { rooms, invites, pins };
}

// true/false = ติดตามกันสองฝ่ายหรือไม่ · null = ถามไม่สำเร็จ · จำไว้ไม่เกิน 60 วินาที (เลิกติดตามแล้วมีผลภายใน 1 นาที)
async function mutualState(a, b) {
  if (isTest(a) || isTest(b)) return isTest(a) && isTest(b);
  const key = 'mu:' + [a, b].sort().join('|');
  const r = await cached(key, 60000, () => bridge('mutual', { a, b }));
  return r.ok ? !!r.mutual : null;
}
async function mutual(a, b) {
  return (await mutualState(a, b)) === true;
}
// แชทส่วนตัว: ต้องยังติดตามกันสองฝ่ายทุกครั้งที่ส่ง (ข้อความเก่ายังอ่านได้) คืนรหัสข้อผิดพลาด หรือ null = ส่งได้
async function dmBlock(u, roomId, a) {
  if (a.kind !== 'dm') return null;
  const other = db.prepare('SELECT uid FROM members WHERE room_id = ? AND uid != ?').get(roomId, u.uid);
  if (!other) return 'not_mutual';
  const s = await mutualState(u.uid, other.uid);
  return s === null ? 'unavailable' : s ? null : 'not_mutual';
}
async function mutualList(u) {
  if (isTest(u.uid)) return db.prepare("SELECT h, nick FROM people WHERE uid LIKE 'X:%' AND uid != ? LIMIT 300").all(u.uid);
  if (u.teacher) return [];
  const r = await cached('ml:' + u.uid, 60000, () => bridge('mutuals', { uid: u.uid }));
  if (!r.ok) return null;
  const out = [];
  for (const p of r.people || []) {
    const h = hOf(p.uid);
    db.prepare('INSERT INTO people (h, uid, nick, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(h) DO UPDATE SET nick = excluded.nick, updated_at = excluded.updated_at').run(h, p.uid, p.nick || 'เพื่อน', Date.now());
    out.push({ h, nick: p.nick || 'เพื่อน' });
  }
  return out;
}

// ---------- ลูกโป่งข้อความในแผนที่ 3 มิติ ----------
// server.mjs (ฝั่งเกม) เป็นคนส่งต่อให้คนที่ออนไลน์ผ่าน setMap · ไม่พุช ไม่มีทางให้นักเรียนเปิดอ่านย้อนหลัง
// เพื่อน = ติดตามกันสองฝั่ง กรองคำแบบแชทส่วนตัว · ทุกคน = ทั้งโรงเรียนที่เปิดรับ กรองคำ + AI ตรวจแบบโอเพ่นแชท
// ข้อความที่ส่งผ่านเก็บในตาราง messages (ห้อง ma = ทุกคน, mf = เพื่อน) ให้แอดมินดูอย่างเดียว ครบกำหนดแล้วลบ
const MAP_LEN = 80, MAP_DAY = 40;   // ส่งแบบ "ทุกคน" ต่อคนต่อวัน
const MAP_DAY_ALL = Number(process.env.CHAT_MAP_DAY_ALL || 300);   // ทั้งโรงเรียนต่อวัน กันงบ AI หมด
const MAP_KEEP = Number(process.env.CHAT_MAP_KEEP_DAYS || 30) * DAY;
const MAP_RULES = 1;   // รุ่นของกติกาที่หน้าแผนที่ให้กดยอมรับ
const MAP_GAP = Number(process.env.CHAT_MAP_GAP_MS ?? 2500);
let map = null;
export function setMap(m) { map = m; }
// แบบ "ทุกคน" เปิดเมื่อตั้ง CHAT_MAP_ALL=1 (deploy.sh ตั้งให้) เอาออกแล้วรีสตาร์ต = ปิด
export const mapAll = process.env.CHAT_MAP_ALL === '1';
export function purgeMapChat(now = Date.now()) {
  return db.prepare("DELETE FROM messages WHERE room_id IN ('ma', 'mf') AND created_at < ?").run(now - MAP_KEEP).changes;
}
purgeMapChat();
setInterval(() => { try { purgeMapChat(); } catch (e) { console.error('map purge', e.message); } }, 3600000).unref();
const mapLast = new Map(), mapBusy = new Set();
async function mapSay(u, d) {
  const all = d.scope === 'all';
  if (!map) return { error: 'off' };
  if (d.rules !== MAP_RULES) return { error: 'rules' };
  if (!map.in(u.uid)) return { error: 'not_in_map' };
  if (all && !mapAll) return { error: 'all_closed' };
  if (mapBusy.has(u.uid) || Date.now() - (mapLast.get(u.uid) || 0) < MAP_GAP) return { error: 'slow' };
  mapBusy.add(u.uid);
  mapLast.set(u.uid, Date.now());   // นับทุกครั้งที่ลองส่ง กันกดรัวด้วยข้อความที่ถูกกรอง
  try {
    await fresh(u);
    if (u.gone) return { error: 'room' };
    if (!all && u.teacher) return { error: 'teacher_friends' };
    if (all && !u.oe) return { error: 'all_closed' };
    // แอดมินระงับจากแชทห้องหรือโอเพ่นแชทอย่างใดอย่างหนึ่ง = ส่งในแผนที่ไม่ได้ทั้งสองแบบ
    const until = Math.max(banned(u, { ban: 'class' }), banned(u, { ban: 'open' }));
    if (until) return { error: 'banned', until };
    const a = all ? { kind: 'open', ban: 'open' } : { kind: 'dm', ban: 'class' };
    const text = clean(typeof d.body === 'string' ? d.body.replace(/\s+/g, ' ') : '', MAP_LEN);
    if (!text) return { error: 'filter_empty' };
    if (takeYouTube(text).id) return { error: 'filter_link' };
    if (all) {
      const back = aiTake(u.uid, 'map', MAP_DAY);
      if (!back) return { error: 'map_day' };
      if (!aiTake('*', 'mapall', MAP_DAY_ALL)) { back(); return { error: 'map_full' }; }
    }
    const v = await vetText(u, a, text, false);
    if (v.error) return v;
    let friends = [];
    if (!u.teacher) {
      const r = await cached('ml:' + u.uid, 60000, () => bridge('mutuals', { uid: u.uid }));
      if (r.ok) friends = (r.people || []).map((p) => p.uid);
      else if (!all) return { error: 'net' };
    }
    const sent = map.deliver(u.uid, friends, all, v.body);
    if (!sent) return { error: 'not_in_map' };
    Q.insert.run(all ? 'ma' : 'mf', u.uid, sent.name, u.teacher ? 1 : 0, v.body, null, null, Date.now());
    return { n: sent.n, body: v.body };
  } finally { mapBusy.delete(u.uid); }
}

// ---------- WebSocket /chat ----------
const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
// จำกัดเฉพาะการเชื่อมต่อที่ยังไม่ยืนยันตัว (โรงเรียนใช้ IP เดียวกัน แต่การยืนยันใช้เวลาไม่ถึงวินาที จึงไม่จำกัดคนที่เข้าแล้ว)
const PENDING_PER_IP = Number(process.env.CHAT_PENDING_PER_IP || 150), pendingByIp = new Map();
const ipOfReq = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',').pop().trim();
export function upgrade(req, socket, head) {
  const ip = ipOfReq(req);
  if (!ORIGINS.includes(req.headers.origin) || conns.size >= MAX_CONN || (pendingByIp.get(ip) || 0) >= PENDING_PER_IP) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => connection(ws, ip));
}
function connection(ws, ip) {
  pendingByIp.set(ip, (pendingByIp.get(ip) || 0) + 1);
  let pending = true;
  const settle = () => { if (!pending) return; pending = false; const n = pendingByIp.get(ip) - 1; if (n > 0) pendingByIp.set(ip, n); else pendingByIp.delete(ip); };
  const c = { ws, u: null, rooms: new Set(), sk: null, n: 0, at: Date.now(), alive: true };
  const timer = setTimeout(() => ws.close(4003, 'no ticket'), 5000);
  ws.on('pong', () => { c.alive = true; });
  ws.on('error', () => {});
  ws.on('message', async (raw, binary) => {
    const now = Date.now();
    if (now - c.at > 1000) { c.at = now; c.n = 0; }
    if (++c.n > 20 || binary) { ws.close(4004, 'rate'); return; }
    let d; try { d = JSON.parse(raw.toString()); } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (!c.u) {
      const p = d.t === 'auth' ? readTicket(d.ticket) : null;
      if (!p || p.k === 'a') { ws.close(4003, 'bad ticket'); return; }
      clearTimeout(timer);
      settle();
      c.u = userFrom(p);
      c.sk = randomBytes(18).toString('base64url');
      sessions.set(c.sk, { conn: c, until: Date.now() + 12 * 3600000 });
      conns.add(c);
      if (!byUid.has(c.u.uid)) byUid.set(c.u.uid, new Set());
      byUid.get(c.u.uid).add(c);
      sendTo(c, { t: 'hello', me: { h: c.u.h, nick: c.u.dn, teacher: c.u.teacher }, sk: c.sk, rooms: { class: c.u.c && c.u.cr && !c.u.teacher ? 'c:' + c.u.c : null, cn: !!c.u.cn, open: !!c.u.oe, on: !!(c.u.on || c.u.teacher), teach: c.u.teacher && c.u.te, dm: !c.u.teacher } });
      return;
    }
    try { await handle_(c, d); } catch (e) { console.error('chat', d.t, e); sendTo(c, { t: 'r', q: d.q, ok: false, error: 'server' }); }
  });
  ws.on('close', () => {
    clearTimeout(timer);
    settle();
    conns.delete(c);
    for (const r of [...c.rooms]) { if (c.u) markRead(c.u.uid, r); leaveRoom(c, r); }
    if (c.u) { const s = byUid.get(c.u.uid); if (s) { s.delete(c); if (!s.size) byUid.delete(c.u.uid); } }
    if (c.sk) sessions.delete(c.sk);
  });
}
setInterval(() => { for (const c of conns) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 30000).unref();

// คนที่เปิดห้องค้างไว้เฉยๆ: ตรวจสิทธิ์ซ้ำเมื่อข้อมูลเก่าเกิน 30 นาที (ย้ายห้อง ถูกลบ ถูกตัดบัญชี) · ห่างไว้เพื่อไม่เรียก Supabase ถี่
let rechecking = false;
export async function recheck(now = Date.now()) {
  if (rechecking) return;
  rechecking = true;
  try {
    for (const c of [...conns]) {
      if (!c.u || (!c.rooms.size && !c.u.gone) || now - c.u.at < 1800000) continue;   // !c.u = ยังไม่ยืนยันตัว
      try {
        await fresh(c.u);
        for (const room of [...c.rooms]) if (!access(c.u, room)) { leaveRoom(c, room); sendTo(c, { t: 'kicked', room }); }
      } catch (e) { console.error('recheck', e.message); }
    }
  } finally { rechecking = false; }
}
setInterval(() => { recheck().catch((e) => console.error('recheck', e.message)); }, 60000).unref();

// ---------- HTTP: อัปโหลดรูป/ไฟล์, ดาวน์โหลดไฟล์, หน้าแอดมิน ----------
function cors(req, res) {
  const o = req.headers.origin;
  if (ORIGINS.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-chat-sk, authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
}
const jsonOut = (res, status, b) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(b)); };
export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', (ch) => { n += ch.length; if (n > max) { reject(new Error('big')); req.destroy(); return; } parts.push(ch); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
export const sessionUser = (req) => { const s = sessions.get(String(req.headers['x-chat-sk'] || '')); return s && s.until > Date.now() && s.conn.ws.readyState === 1 ? s.conn.u : null; };

// รูป: เบราว์เซอร์บีบอัดเป็น JPEG แล้วส่งมา · เซิร์ฟเวอร์ให้ AI ตรวจก่อนเก็บ (แชทส่วนตัว/กลุ่ม/ห้องเรียน เกณฑ์เข้มกว่าโอเพ่นแชท)
async function uploadImage(req, res, u) {
  let d;
  try { d = JSON.parse((await readBody(req, 1_600_000)).toString('utf8')); } catch { return jsonOut(res, 413, { ok: false, error: 'big' }); }
  await fresh(u);
  const a = access(u, d.room);
  if (!a) return jsonOut(res, 403, { ok: false, error: 'room' });
  const b = banned(u, a);
  if (b) return jsonOut(res, 403, { ok: false, error: 'banned', until: b });
  const m = typeof d.img === 'string' ? d.img.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/) : null;
  if (!m || m[1].length > 1_100_000 || m[1].length < 400 || !m[1].startsWith('/9j/')) return jsonOut(res, 400, { ok: false, error: 'img' });
  const bin = Buffer.from(m[1], 'base64');
  const head = bin.subarray(0, 3000).toString('latin1');
  if (head.includes('Exif') || head.includes('ns.adobe.com') || head.includes('photoshop')) return jsonOut(res, 400, { ok: false, error: 'img' });
  if (!rateOk(u.uid)) return jsonOut(res, 429, { ok: false, error: 'rate10' });
  if (a.kind === 'open') { const s = openSlowOk(u.uid); if (s) return jsonOut(res, 429, { ok: false, error: s }); }
  const nm = await dmBlock(u, d.room, a);
  if (nm) return jsonOut(res, 403, { ok: false, error: nm });
  const v = await vetText(u, a, d.body || '', true);
  if (v.error) return jsonOut(res, 422, { ok: false, ...v });
  const back = aiTake(u.uid, 'img', 30);   // รูปที่ส่งตรวจได้ 30 ครั้ง/วัน
  if (!back) return jsonOut(res, 429, { ok: false, error: 'rate' });
  const verdict = await bridge('mod_img', { img: m[1], level: a.img, text: v.body }, 45000);
  if (!verdict.ok) { back(); return jsonOut(res, 503, { ok: false, error: 'review_unavailable' }); }
  if (verdict.v === 'care') return jsonOut(res, 422, { ok: false, error: 'care' });
  if (verdict.v !== 'ok') return jsonOut(res, 422, { ok: false, error: 'img_' + verdict.v });
  if (!access(u, d.room)) return jsonOut(res, 403, { ok: false, error: 'room' });
  const id = rid();
  writeFileSync(join(IMG_DIR, id + '.jpg'), bin, { mode: 0o644 });
  const mid = postMessage(u, d.room, a, { body: v.body, yt: v.yt, reply: d.reply }, { id, kind: 'img', mime: 'image/jpeg', bytes: bin.length });
  return jsonOut(res, 200, { ok: true, id: mid });
}

// เครื่องมี RAM 1 GB และอัปโหลดอ่านทั้งไฟล์เข้าหน่วยความจำ: พร้อมกันได้ไม่เกิน 4 ทั้งระบบ คนละไม่เกิน 2
const uploading = new Map();
let uploads = 0;
function uploadSlot(uid, res) {
  const mine = uploading.get(uid) || 0;
  if (uploads >= 4 || mine >= 2) return false;
  uploads++; uploading.set(uid, mine + 1);
  // ส่งค้างครึ่งทางไม่ให้จองช่องนานเกิน 2 นาที
  const stall = setTimeout(() => { if (!res.req.complete) res.req.destroy(); }, 120000);
  res.once('close', () => {
    clearTimeout(stall);
    uploads--;
    const left = uploading.get(uid) - 1;
    if (left) uploading.set(uid, left); else uploading.delete(uid);
  });
  return true;
}

export async function http(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const path = req.url.split('?')[0];
  try {
    if (path === '/chat/admin' && req.method === 'POST') return await admin(req, res);
    if (path.startsWith('/chat/file/') && req.method === 'GET') return await files.download(req, res, path.slice(11));
    const u = sessionUser(req);
    if (!u) return jsonOut(res, 401, { ok: false, error: 'auth' });
    if ((path === '/chat/upload' || path === '/chat/upload-file') && req.method === 'POST' && !uploadSlot(u.uid, res)) { req.resume(); return jsonOut(res, 503, { ok: false, error: 'busy_upload' }); }
    if (path === '/chat/upload' && req.method === 'POST') return await uploadImage(req, res, u);
    if (path === '/chat/upload-file' && req.method === 'POST') return await files.upload(req, res, u);
    if (path === '/chat/file-ticket' && req.method === 'POST') return await files.ticket(req, res, u);
    return jsonOut(res, 404, { ok: false });
  } catch (e) {
    console.error('chat http', path, e);
    if (!res.headersSent) jsonOut(res, 500, { ok: false });
  }
}

// ---------- แอดมิน (ตั๋วแอดมินจาก chat-gate ที่ตรวจรหัสแอดมินแล้ว อายุ 30 นาที) ----------
const KIND_OF = (id) => id === 'ma' || id === 'mf' ? 'map' : id === 'o' ? 'open' : id === 't' ? 'teach' : id.startsWith('c:') ? 'class' : id.startsWith('d:') ? 'dm' : 'group';
function adminRow(r, reps) {
  const md = db.prepare('SELECT * FROM media WHERE message_id = ?').get(r.id);
  return {
    id: r.id, room: r.room_id, kind: KIND_OF(r.room_id), uid: r.uid, nick: r.nick, body: r.body, at: r.created_at, deleted: !!r.deleted,
    yt: r.yt ? JSON.parse(r.yt) : null, img: md?.kind === 'img' ? IMG_BASE + md.id + '.jpg' : null, file: md?.kind === 'file' ? { id: md.id, name: md.name, bytes: md.bytes, gone: !!md.gone, expired: !!(md.expires_at && md.expires_at <= Date.now()) } : null,
    reports: reps,
  };
}
async function admin(req, res) {
  const t = readTicket(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!t || t.k !== 'a') return jsonOut(res, 401, { ok: false, error: 'auth' });
  let d; try { d = JSON.parse((await readBody(req, 65536)).toString('utf8')); } catch { return jsonOut(res, 400, { ok: false }); }
  switch (d.action) {
    case 'reports': {   // เรื่องที่ยังไม่ปิด รวมตามข้อความ
      const rows = db.prepare(`SELECT message_id, count(*) n, group_concat(DISTINCT what) what, min(created_at) first FROM reports WHERE closed_at IS NULL GROUP BY message_id ORDER BY first DESC LIMIT 200`).all();
      const items = [];
      for (const r of rows) { const m = Q.one.get(r.message_id); if (m) items.push({ ...adminRow(m, r.n), what: r.what, first: r.first }); }
      return jsonOut(res, 200, { ok: true, items });
    }
    case 'room': {   // ข้อความล่าสุดของห้อง (รวมที่ผู้ส่งลบแต่ยังรอปิดเรื่อง)
      const id = String(d.room || '');
      if (!/^(m|o|t|c:[^\s]{1,20}|[dg]:[A-Za-z0-9_-]{6,30})$/.test(id)) return jsonOut(res, 400, { ok: false });
      const max = Math.min(200, Number(d.limit) || 80), before = Number.isInteger(d.before) && d.before > 0 ? d.before : Number.MAX_SAFE_INTEGER;
      // m = แชทในแผนที่ทั้งสองแบบ เรียงตามเลขข้อความ ส่ง before มาเพื่อดูย้อนหลังต่อได้จนครบช่วงที่เก็บ
      const rows = id === 'm'
        ? db.prepare("SELECT * FROM messages WHERE room_id IN ('ma', 'mf') AND id < ? ORDER BY id DESC LIMIT ?").all(before, max)
        : db.prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(id, max);
      const reps = new Map();
      if (rows.length) for (const r of inList('SELECT message_id, count(*) n FROM reports WHERE closed_at IS NULL AND message_id IN (?) GROUP BY message_id', rows.map((x) => x.id))) reps.set(r.message_id, r.n);
      return jsonOut(res, 200, { ok: true, items: rows.map((r) => adminRow(r, reps.get(r.id) || 0)) });
    }
    case 'delete': {   // แอดมินลบได้ทุกแชท (ลบข้อความ + รูป/ไฟล์ในดิสก์ + ปิดเรื่องที่รายงาน)
      const id = Number(d.id);
      if (!Number.isInteger(id)) return jsonOut(res, 400, { ok: false });
      deleteMessage(id, true);
      return jsonOut(res, 200, { ok: true });
    }
    case 'close': {   // ปิดเรื่อง (ไม่ผิด) · ถ้าผู้ส่งกดลบไว้แล้ว ตอนนี้ค่อยลบจริง
      const id = Number(d.id);
      if (!Number.isInteger(id)) return jsonOut(res, 400, { ok: false });
      db.prepare('UPDATE reports SET closed_at = ? WHERE message_id = ? AND closed_at IS NULL').run(Date.now(), id);
      const m = Q.one.get(id);
      if (m?.deleted) hardDelete(id);
      else if (m) {
        for (const md of db.prepare("SELECT * FROM media WHERE message_id = ? AND kind = 'file'").all(id)) files.expireOne(md);   // หมดอายุระหว่างรอตรวจ → ลบตอนปิดเรื่อง
      }
      if (m && !m.deleted) broadcast(m.room_id, (c) => ({ t: 'msg', room: m.room_id, item: present([m], c.u, KIND_OF(m.room_id))[0] }));
      return jsonOut(res, 200, { ok: true });
    }
    case 'stats': {
      const n = (sql, ...a) => db.prepare(sql).get(...a).n;
      return jsonOut(res, 200, {
        ok: true, online: conns.size, people: byUid.size,
        messages: n('SELECT count(*) n FROM messages'), groups: n("SELECT count(*) n FROM rooms WHERE kind = 'group'"), dms: n("SELECT count(*) n FROM rooms WHERE kind = 'dm'"),
        open_reports: n('SELECT count(DISTINCT message_id) n FROM reports WHERE closed_at IS NULL'),
        rss_mb: Math.round(process.memoryUsage().rss / 1048576),
      });
    }
    case 'file': {   // แอดมินโหลดไฟล์ที่ถูกรายงานได้ (รวมที่หมดอายุแต่ยังไม่ลบเพราะรอตรวจ)
      const md = /^[a-f0-9]{32}$/.test(String(d.id)) ? db.prepare("SELECT * FROM media WHERE id = ? AND kind = 'file' AND gone = 0").get(d.id) : null;
      if (!md) return jsonOut(res, 404, { ok: false, error: 'file_gone' });
      return jsonOut(res, 200, { ok: true, url: '/chat/file/' + md.id + '?t=' + encodeURIComponent(files.makeTicket(md.id, 'admin', 120)) });
    }
    case 'storage': return jsonOut(res, 200, { ok: true, ...(await files.storage(d.days)) });
    default: return jsonOut(res, 400, { ok: false });
  }
}

export const stats = () => ({ online: conns.size });
export { access, isTest, rateOk, banned, fresh, dmBlock };
