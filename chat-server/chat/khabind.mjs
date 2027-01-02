// แชท Khabind ตามบัญชี (เส้นทาง /kb/) · สำเนาของแชทที่อยู่ในเครื่องผู้ใช้ เก็บคนละฐานข้อมูลกับแชทคุยกัน
// - เข้าด้วยตั๋วแชทจาก chat-gate (นักเรียนที่ล็อกอินอีเมลโรงเรียน หรือครู) แลกเป็นรหัสรอบใช้งาน 30 นาที
// - รหัสผู้ใช้มาจากตั๋วเท่านั้น ทุกคนอ่าน/ล้างได้แต่ของตัวเอง · ไม่มีคำสั่งสำหรับแอดมินอ่านแชท
// - 40 ข้อความต่อแชท 12 แชทต่อคน ไม่เกิน 2 MB ต่อคน ลบเองเมื่อเกิน 30 วัน
// - เซิร์ฟเวอร์ไม่มีข้อมูล ≠ ให้เครื่องลบ: เครื่องลบตามเฉพาะเมื่อมีหมายว่า "ล้างแชท" (wipes)
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CHAT_SECRET as SECRET } from './secret.mjs';

export const DAYS = 30, KEEP = 40, CHATS = 12;
const DAY = 86_400_000, SESSION_MS = 30 * 60_000, USER_BYTES = 2_000_000, MSG_BYTES = 40_000, BODY_MAX = 600_000, PER_MIN = 60;
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://classkhab.com').split(',');
const CHAT_KEY = /^(all|hw:[A-Za-z0-9-]{1,40})$/, MSG_ID = /^[A-Za-z0-9-]{8,40}$/;

/** ตั๋วจาก chat-gate · เอาเฉพาะนักเรียน (s) กับครู (t) ตั๋วแอดมินใช้ไม่ได้ */
export function readTicket(t, now = Date.now(), secret = SECRET) {
  if (secret.length < 32 || typeof t !== 'string' || t.length > 2000) return null;
  const [body, sig] = t.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && typeof p.u === 'string' && p.u && (p.k === 's' || p.k === 't') && p.e > now / 1000 ? p.u : null;
  } catch { return null; }
}

// เก็บเฉพาะช่องที่รู้จัก ผิดรูป = null
function clean(x, now) {
  if (!x || typeof x !== 'object' || !CHAT_KEY.test(x.chat) || !MSG_ID.test(x.i)) return null;
  if (!Number.isSafeInteger(x.a) || !Number.isSafeInteger(x.v) || (x.r !== 'u' && x.r !== 'a') || typeof x.t !== 'string') return null;
  const m = { i: x.i, a: Math.min(x.a, now + 5 * 60_000), v: Math.min(x.v, now + 5 * 60_000), r: x.r, t: x.t };
  if (typeof x.d === 'string' && x.d.length <= 10) m.d = x.d;
  if (x.p) m.p = 1;
  if (typeof x.g === 'string' && /^[a-z_]{1,20}$/.test(x.g)) m.g = x.g;
  if (x.c && typeof x.c === 'object' && !Array.isArray(x.c)) m.c = x.c;
  const raw = JSON.stringify(m);
  return Buffer.byteLength(raw) <= MSG_BYTES ? { chat: x.chat, m, raw } : null;
}

/** db = better-sqlite3 (หรือของเทียบเท่า: exec, prepare().run/get/all) */
export function makeKhabind(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS msgs (uid TEXT NOT NULL, chat TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, v INTEGER NOT NULL, bytes INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (uid, chat, id));
    CREATE INDEX IF NOT EXISTS msgs_age ON msgs(at);
    CREATE TABLE IF NOT EXISTS wipes (uid TEXT NOT NULL, chat TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (uid, chat));`);
  const wipeOf = db.prepare('SELECT at FROM wipes WHERE uid = ? AND chat = ?');
  const setWipe = db.prepare('INSERT INTO wipes (uid, chat, at) VALUES (?, ?, ?) ON CONFLICT(uid, chat) DO UPDATE SET at = max(at, excluded.at)');
  const dropWiped = db.prepare('DELETE FROM msgs WHERE uid = ? AND chat = ? AND at <= ?');
  const upsert = db.prepare(`INSERT INTO msgs (uid, chat, id, at, v, bytes, data) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, chat, id) DO UPDATE SET v = excluded.v, bytes = excluded.bytes, data = excluded.data WHERE excluded.v >= msgs.v`);
  const trimChat = db.prepare('DELETE FROM msgs WHERE uid = ? AND chat = ? AND id NOT IN (SELECT id FROM msgs WHERE uid = ? AND chat = ? ORDER BY at DESC, rowid DESC LIMIT ?)');
  const chatsOf = db.prepare('SELECT chat, max(at) last FROM msgs WHERE uid = ? GROUP BY chat ORDER BY last DESC');
  const dropChat = db.prepare('DELETE FROM msgs WHERE uid = ? AND chat = ?');
  const sizes = db.prepare('SELECT rowid AS n, bytes FROM msgs WHERE uid = ? ORDER BY at DESC, rowid DESC');
  const dropRow = db.prepare('DELETE FROM msgs WHERE rowid = ?');
  const allMsgs = db.prepare('SELECT chat, data FROM msgs WHERE uid = ? AND at > ? ORDER BY at, rowid');
  const allWipes = db.prepare('SELECT chat, at FROM wipes WHERE uid = ?');
  const oldMsgs = db.prepare('DELETE FROM msgs WHERE at <= ?');
  const oldWipes = db.prepare('DELETE FROM wipes WHERE at <= ?');

  const sessions = new Map();   // รหัสรอบใช้งาน → {uid, until, n, from}
  const old = (now) => now - DAYS * DAY;

  return {
    session(ticket, now = Date.now()) {
      const uid = readTicket(ticket, now);
      if (!uid) return { ok: false, error: 'ticket' };
      for (const [k, s] of sessions) if (s.until <= now) sessions.delete(k);
      const mine = [...sessions].filter(([, s]) => s.uid === uid);
      if (mine.length >= 5) sessions.delete(mine[0][0]);
      const sk = randomBytes(18).toString('base64url');
      sessions.set(sk, { uid, until: now + SESSION_MS, n: 0, from: now });
      return { ok: true, sk, ttl: SESSION_MS };
    },
    /** ล้าง → บันทึก → (ถ้าขอ) ส่งของทั้งหมดของเจ้าของกลับ */
    sync(b, now = Date.now()) {
      const s = sessions.get(String(b?.sk || ''));
      if (!s || s.until <= now) return { ok: false, error: 'session' };
      if (now - s.from >= 60_000) { s.from = now; s.n = 0; }
      if (++s.n > PER_MIN) return { ok: false, error: 'rate' };
      const uid = s.uid, done = [], touched = new Set();

      for (const w of Array.isArray(b.wipes) ? b.wipes.slice(0, 100) : []) {
        if (!w || !CHAT_KEY.test(w.chat) || !Number.isSafeInteger(w.at)) continue;
        const at = Math.min(w.at, now + 5 * 60_000);
        if (at <= old(now)) continue;
        setWipe.run(uid, w.chat, at); dropWiped.run(uid, w.chat, at);
      }
      for (const x of Array.isArray(b.put) ? b.put.slice(0, 80) : []) {
        if (x && typeof x.i === 'string') done.push(x.i);   // รับทราบทุกตัว ตัวที่ใช้ไม่ได้เครื่องจะได้ไม่ส่งซ้ำไม่รู้จบ
        const c = clean(x, now);
        if (!c || c.m.a <= old(now) || c.m.a <= (wipeOf.get(uid, c.chat)?.at ?? 0)) continue;
        upsert.run(uid, c.chat, c.m.i, c.m.a, c.m.v, Buffer.byteLength(c.raw), c.raw);
        touched.add(c.chat);
      }
      if (touched.size) {
        for (const chat of touched) trimChat.run(uid, chat, uid, chat, KEEP);
        for (const r of chatsOf.all(uid).slice(CHATS)) dropChat.run(uid, r.chat);
        let total = 0;
        for (const r of sizes.all(uid)) { total += r.bytes; if (total > USER_BYTES) dropRow.run(r.n); }
      }
      if (!b.pull) return { ok: true, done };
      const chats = {}, wipes = {};
      for (const r of allMsgs.all(uid, old(now))) (chats[r.chat] ||= []).push(JSON.parse(r.data));
      for (const r of allWipes.all(uid)) wipes[r.chat] = r.at;
      return { ok: true, done, chats, wipes };
    },
    purge(now = Date.now()) { oldMsgs.run(old(now)); oldWipes.run(old(now)); },
  };
}

// ---------- ส่วน HTTP (ใช้บนเครื่องจริง) ----------
let api = null;
export async function open(dir = join(process.env.CHAT_DATA || '/srv/classkhab-chat', 'db')) {
  if (SECRET.length < 32) throw new Error('ไม่มี CHAT_SECRET');
  const { default: Database } = await import('better-sqlite3');
  mkdirSync(dir, { recursive: true });
  const db = new Database(join(dir, 'khabind.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('secure_delete = ON');   // เขียนทับเนื้อความที่ลบ · ในไฟล์ -wal ของเก่าค้างได้จนถึงรอบล้างรายชั่วโมง
  api = makeKhabind(db);
  const tidy = () => { api.purge(); db.pragma('wal_checkpoint(TRUNCATE)'); };
  tidy();
  setInterval(tidy, 3_600_000).unref();
}

export function http(req, res, use = api) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'content-type'); }
  const out = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method !== 'POST' || !use) return out(404, { ok: false });
  const parts = [];
  let n = 0;
  req.on('data', (c) => { n += c.length; if (n > BODY_MAX) { req.destroy(); return; } parts.push(c); });
  req.on('end', () => {
    try {
      const b = JSON.parse(Buffer.concat(parts).toString('utf8')), path = req.url.split('?')[0];
      const r = path === '/kb/session' ? use.session(b.ticket) : path === '/kb/sync' ? use.sync(b) : null;
      if (!r) return out(404, { ok: false });
      return out(r.ok ? 200 : r.error === 'rate' ? 429 : 401, r);
    } catch (e) {
      console.error('khabind', e.message);
      if (!res.headersSent) out(400, { ok: false });
    }
  });
}
