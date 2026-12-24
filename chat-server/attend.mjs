// เช็กชื่อด้วย QR บนเครื่อง play.classkhab.com (เส้นทาง /att/*)
// ครูเปิดคาบด้วยตั๋วที่ Edge Function attend เซ็นให้ · QR เปลี่ยนทุก 15 วินาที รับช่วงปัจจุบันและช่วงก่อนหน้า
// นักเรียนสแกนแล้วส่งตั๋วของตัวเองมา · 1 คน 1 ครั้ง/คาบ · เครื่องเดียวสแกน 2 คนติดธงทั้งคู่
// เก็บแค่ เลขประจำตัว เวลา และแฮชของเครื่อง · ลบหลัง 7 วัน · ผลจริงครูเป็นคนตรวจและกดส่งเอง
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const ATT_SECRET = process.env.ATT_SECRET || (process.env.GAME_SECRET ? createHmac('sha256', process.env.GAME_SECRET).update('classkhab-att-v1').digest('hex') : '');
export const STEP_MS = 15_000;
const KEEP_MS = 7 * 86_400_000;
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://classkhab.com').split(',');

const mac = (s) => createHmac('sha256', ATT_SECRET).update(s).digest('base64url');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const bkkDate = (now) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);

/** ตั๋ว "payload.ลายเซ็น" จาก Edge Function attend · kind: 't' ครู, 's' นักเรียน */
export function readTicket(t, kind, now = Date.now()) {
  if (!ATT_SECRET || typeof t !== 'string' || t.length > 800) return null;
  const [body, sig] = t.split('.');
  if (!body || !sig || !same(sig, mac(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p.k === kind && p.e > now / 1000 ? p : null;
  } catch { return null; }
}

export const codeFor = (session, now = Date.now()) => {
  const w = Math.floor(now / STEP_MS);
  return `${session}.${w}.${mac(`qr|${session}|${w}`).slice(0, 22)}`;
};
/** คืน id คาบถ้ารหัสยังใช้ได้ ('expired' = เคยถูกแต่หมดเวลา, null = ปลอม/ผิดรูป) */
export function readCode(code, now = Date.now()) {
  const [session, w, sig] = String(code || '').split('.');
  if (!session || !/^\d+$/.test(w || '') || !sig || !same(sig, mac(`qr|${session}|${w}`).slice(0, 22))) return null;
  const age = Math.floor(now / STEP_MS) - Number(w);
  return age === 0 || age === 1 ? session : 'expired';
}

/** db = better-sqlite3 (หรือของเทียบเท่า: exec, prepare().run/get/all) */
export function makeAttend(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, day TEXT NOT NULL, class_id TEXT NOT NULL, period INTEGER NOT NULL, tid TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE (day, class_id, period, tid));
    CREATE TABLE IF NOT EXISTS scans (session TEXT NOT NULL, sid TEXT NOT NULL, at INTEGER NOT NULL, device TEXT NOT NULL, PRIMARY KEY (session, sid));`);
  const find = db.prepare('SELECT id FROM sessions WHERE day = ? AND class_id = ? AND period = ? AND tid = ?');
  const add = db.prepare('INSERT INTO sessions (id, day, class_id, period, tid, created) VALUES (?, ?, ?, ?, ?, ?)');
  const get = db.prepare('SELECT * FROM sessions WHERE id = ?');
  const list = db.prepare('SELECT sid, at, device FROM scans WHERE session = ? ORDER BY at');
  const put = db.prepare('INSERT OR IGNORE INTO scans (session, sid, at, device) VALUES (?, ?, ?, ?)');
  const oldScans = db.prepare('DELETE FROM scans WHERE session IN (SELECT id FROM sessions WHERE created < ?)');
  const oldSessions = db.prepare('DELETE FROM sessions WHERE created < ?');

  function state(id, now) {
    const rows = list.all(id), n = new Map();
    for (const r of rows) if (r.device) n.set(r.device, (n.get(r.device) || 0) + 1);
    return { code: codeFor(id, now), refresh_in: STEP_MS - (now % STEP_MS), scans: rows.map((r) => ({ sid: r.sid, at: r.at, shared: (n.get(r.device) || 0) > 1 })) };
  }
  return {
    /** ครู: เปิด (หรือกลับเข้า) คาบ แล้วคืนรหัสปัจจุบันกับคนที่สแกนแล้ว */
    teacher(ticket, now = Date.now()) {
      const t = readTicket(ticket, 't', now);
      if (!t) return { ok: false, error: 'ticket' };
      if (t.d !== bkkDate(now)) return { ok: false, error: 'day' };
      let row = find.get(t.d, t.c, t.p, t.tid);
      if (!row) { row = { id: randomBytes(9).toString('base64url') }; add.run(row.id, t.d, t.c, t.p, t.tid, now); }
      return { ok: true, ...state(row.id, now) };
    },
    /** นักเรียน: สแกนรหัส */
    scan(ticket, code, device, now = Date.now()) {
      const t = readTicket(ticket, 's', now);
      if (!t) return { ok: false, error: 'ticket' };
      const id = readCode(code, now);
      if (!id) return { ok: false, error: 'code' };
      if (id === 'expired') return { ok: false, error: 'expired' };
      const s = get.get(id);
      if (!s || s.day !== bkkDate(now)) return { ok: false, error: 'code' };
      if (s.class_id !== t.c) return { ok: false, error: 'room' };
      const dev = typeof device === 'string' && device.length >= 8 && device.length <= 80 ? createHash('sha256').update(device).digest('base64url').slice(0, 16) : '';
      const added = put.run(id, String(t.sid), now, dev).changes > 0;
      return { ok: true, already: !added, class_id: s.class_id, period: s.period };
    },
    purge(now = Date.now()) { oldScans.run(now - KEEP_MS); oldSessions.run(now - KEEP_MS); },
  };
}

// ---------- ส่วน HTTP (ใช้บนเครื่องจริง) ----------
let api = null;
export async function open(dir = join(process.env.CHAT_DATA || '/srv/classkhab-chat', 'db')) {
  if (!ATT_SECRET) throw new Error('ไม่มี GAME_SECRET');
  const { default: Database } = await import('better-sqlite3');
  mkdirSync(dir, { recursive: true });
  const db = new Database(join(dir, 'att.db'));
  db.pragma('journal_mode = WAL');
  api = makeAttend(db);
  api.purge();
  setInterval(() => api.purge(), 6 * 3_600_000).unref();
}

export function http(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'content-type'); }
  const out = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method !== 'POST' || !api) return out(404, { ok: false });
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 2000) req.destroy(); });
  req.on('end', () => {
    try {
      const b = JSON.parse(raw), path = req.url.split('?')[0];
      if (path === '/att/teacher') return out(200, api.teacher(b.ticket));
      if (path === '/att/scan') return out(200, api.scan(b.ticket, b.code, b.device));
      return out(404, { ok: false });
    } catch (e) { console.error('att', e.message); out(400, { ok: false, error: 'server' }); }
  });
}
