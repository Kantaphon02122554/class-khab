// ไฟล์เอกสารในแชท: PDF, Word, Excel, PowerPoint เท่านั้น
// - ตรวจทั้งนามสกุลและเนื้อไฟล์ (magic bytes) ที่เซิร์ฟเวอร์ · ไม่รับไฟล์ที่มีมาโคร/สคริปต์
// - เก็บในดิสก์ด้วยชื่อสุ่ม ชื่อจริงอยู่ใน SQLite · ไม่เปิดผ่านเว็บเซิร์ฟเวอร์ตรงๆ
// - ดาวน์โหลด: ขอตั๋วสั้น (ต้องเป็นสมาชิกแชทนั้นที่ล็อกอินอยู่) แล้วโหลดผ่าน route นี้ (Content-Disposition: attachment)
// - หมดอายุ 1 ปี: งานประจำวันตี 3 (เวลาไทย) ลบไฟล์ในดิสก์ ข้อความยังอยู่ ขึ้น "ไฟล์หมดอายุแล้ว"
//   ไฟล์ที่ถูกรายงานไม่ลบจนกว่าแอดมินปิดเรื่อง · งานเดียวกันบันทึกพื้นที่ดิสก์รายวัน
import { join } from 'node:path';
import { createReadStream, writeFileSync, unlinkSync, statSync, readdirSync, lstatSync, statfsSync } from 'node:fs';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { db, DATA, IMG_DIR, FILE_DIR } from './db.mjs';
import { CHAT_SECRET } from './secret.mjs';
import { checkText } from './filter.mjs';
import * as chat from './index.mjs';

const MB = 1048576, DAY = 86400000, BKK = 7 * 3600000;
const MAX_FILE = 10 * MB;
const USER_QUOTA = Number(process.env.CHAT_FILE_QUOTA || 200 * MB);
const TOTAL_MAX = Number(process.env.CHAT_FILE_TOTAL || 0);   // เพดานรวมทั้งระบบ: ผู้ใช้เลือกไม่ใช้ (0 = ปิด) ตั้งค่าได้ภายหลังถ้าต้องการ
const KEEP = 365 * DAY;
const FILES_PER_10MIN = 10;
// โฟลเดอร์เกมที่นักเรียนสร้าง (ตั้ง GAME_DIR ใน /etc/classkhab-play.env) · ไม่ตั้ง = รายงาน 0 ไม่นับทั้ง /opt/classkhab-play
const GAME_DIR = process.env.GAME_DIR || '';

const TYPES = {
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  doc: { mime: 'application/msword', kind: 'ole' },
  xls: { mime: 'application/vnd.ms-excel', kind: 'ole' },
  ppt: { mime: 'application/vnd.ms-powerpoint', kind: 'ole' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'ooxml', dir: 'word/' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'ooxml', dir: 'xl/' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'ooxml', dir: 'ppt/' },
};
const EXEC_RE = /\.(exe|dll|com|scr|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|msi|apk|jar|sh|hta|lnk|py|php|pl|rb)$/i;

const expired = (m, now = Date.now()) => !!m.gone || (m.expires_at && m.expires_at <= now);
export const present = (m) => ({ id: m.id, name: m.name, bytes: m.bytes, ext: extOf(m.name), gone: expired(m) });
export const pathOf = (m) => join(FILE_DIR, m.id);
const extOf = (name) => { const x = /\.([a-z0-9]{1,5})$/i.exec(name || ''); return x ? x[1].toLowerCase() : ''; };
const out = (res, status, b) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(b)); };

// ---------- ตรวจเนื้อไฟล์ ----------
const has16 = (buf, s) => buf.includes(Buffer.from(s, 'utf16le'));
function checkPdf(b) {
  if (b.subarray(0, 1024).indexOf('%PDF-') === -1) return 'type';
  const s = b.toString('latin1');
  // สคริปต์ / สั่งเปิดโปรแกรม / ฝังไฟล์อื่นในเอกสาร
  if (/\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA)\b/.test(s)) return 'script';
  return null;
}
function checkOle(b, ext) {
  if (!b.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) return 'type';
  // มาโคร VBA (Word/Excel/PowerPoint แบบเก่า) หรือ object ฝัง
  if (has16(b, '_VBA_PROJECT') || has16(b, 'Macros') || has16(b, 'Ole10Native') || has16(b, 'PROJECTwm')) return 'macro';
  const want = { doc: 'WordDocument', xls: 'Workbook', ppt: 'PowerPoint Document' }[ext];
  if (!has16(b, want) && !(ext === 'xls' && has16(b, 'Book'))) return 'type';
  return null;
}
// อ่านรายการไฟล์ใน ZIP จาก central directory (ไม่แตกทั้งไฟล์)
function zipEntries(b) {
  const min = Math.max(0, b.length - 65557);
  let eocd = -1;
  for (let i = b.length - 22; i >= min; i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const n = b.readUInt16LE(eocd + 10), size = b.readUInt32LE(eocd + 12), off = b.readUInt32LE(eocd + 16);
  if (n > 5000 || off + size > b.length) return null;
  const list = [];
  let p = off;
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) return null;
    const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), usize = b.readUInt32LE(p + 24);
    const nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lho = b.readUInt32LE(p + 42);
    list.push({ name: b.subarray(p + 46, p + 46 + nl).toString('utf8'), method, csize, usize, lho });
    p += 46 + nl + el + cl;
  }
  return list;
}
function zipRead(b, e) {
  if (e.lho + 30 > b.length || b.readUInt32LE(e.lho) !== 0x04034b50 || e.usize > 4 * MB) return null;
  const start = e.lho + 30 + b.readUInt16LE(e.lho + 26) + b.readUInt16LE(e.lho + 28);
  const raw = b.subarray(start, start + e.csize);
  try { return e.method === 0 ? raw : e.method === 8 ? inflateRawSync(raw, { maxOutputLength: 4 * MB }) : null; } catch { return null; }
}
function checkOoxml(b, ext) {
  if (b.readUInt32LE(0) !== 0x04034b50) return 'type';
  const list = zipEntries(b);
  if (!list) return 'type';
  const names = list.map((e) => e.name);
  if (!names.includes('[Content_Types].xml') || !names.some((n) => n.startsWith(TYPES[ext].dir))) return 'type';
  // ซิปที่ใส่ไฟล์อื่นมาปลอมเป็นเอกสาร / มาโคร / ActiveX / ไฟล์โปรแกรมฝัง
  if (names.some((n) => /vbaProject\.bin$|vbaData\.xml$|\/activeX\//i.test(n))) return 'macro';
  if (names.some((n) => EXEC_RE.test(n) || /\/embeddings\/.*\.(bin|exe|zip|rar|7z)$/i.test(n) || n.includes('..'))) return 'macro';
  const total = list.reduce((s, e) => s + e.usize, 0);
  if (total > 200 * MB) return 'type';   // zip bomb
  const ct = zipRead(b, list.find((e) => e.name === '[Content_Types].xml'));
  if (!ct) return 'type';
  const s = ct.toString('utf8');
  if (/macroEnabled|vbaProject|ms-office\.activeX/i.test(s)) return 'macro';
  return null;
}
export function inspect(name, b) {
  const ext = extOf(name);
  if (!TYPES[ext]) return 'ext';
  if (b.length < 64) return 'type';
  const t = TYPES[ext].kind;
  return t === 'pdf' ? checkPdf(b) : t === 'ole' ? checkOle(b, ext) : checkOoxml(b, ext);
}

// ---------- อัปโหลด ----------
const used = db.prepare("SELECT coalesce(sum(bytes), 0) n FROM media WHERE kind = 'file' AND uid = ? AND gone = 0 AND expires_at > ?");
const usedAll = db.prepare("SELECT coalesce(sum(bytes), 0) n FROM media WHERE kind = 'file' AND gone = 0");
const recent = db.prepare("SELECT count(*) n FROM media WHERE kind = 'file' AND uid = ? AND created_at > ?");
const fileLog = new Map();   // กันส่งพร้อมกันหลายไฟล์ก่อนลง DB
function filesOk(uid) {
  const now = Date.now();
  const a = (fileLog.get(uid) || []).filter((t) => now - t < 600000);
  const n = Math.max(a.length, recent.get(uid, now - 600000).n);
  if (n >= FILES_PER_10MIN) { fileLog.set(uid, a); return false; }
  a.push(now); fileLog.set(uid, a);
  return true;
}
const cleanName = (s) => Array.from(String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim()).slice(-120).join('');

export async function upload(req, res, u) {
  const q = new URL(req.url, 'http://x').searchParams;
  const room = String(q.get('room') || ''), name = cleanName(q.get('name'));
  const a = chat.access(u, room);
  if (!a) return out(res, 403, { ok: false, error: 'room' });
  if (!name || !TYPES[extOf(name)]) { req.resume(); return out(res, 415, { ok: false, error: 'file_ext' }); }
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_FILE) { req.resume(); return out(res, 413, { ok: false, error: 'file_big' }); }
  await chat.fresh(u);
  const nm = await chat.dmBlock(u, room, a);
  if (nm) { req.resume(); return out(res, 403, { ok: false, error: nm }); }
  const ban = chat.banned(u, a);
  if (ban) { req.resume(); return out(res, 403, { ok: false, error: 'banned', until: ban }); }
  const now = Date.now();
  if (used.get(u.uid, now).n + Math.max(len, 1) > USER_QUOTA) { req.resume(); return out(res, 413, { ok: false, error: 'file_quota' }); }
  if (TOTAL_MAX && usedAll.get().n + Math.max(len, 1) > TOTAL_MAX) { req.resume(); return out(res, 507, { ok: false, error: 'file_full' }); }
  if (!chat.rateOk(u.uid)) { req.resume(); return out(res, 429, { ok: false, error: 'rate10' }); }
  if (!filesOk(u.uid)) { req.resume(); return out(res, 429, { ok: false, error: 'file_rate' }); }
  let b;
  try { b = await chat.readBody(req, MAX_FILE); } catch { return out(res, 413, { ok: false, error: 'file_big' }); }
  if (used.get(u.uid, now).n + b.length > USER_QUOTA) return out(res, 413, { ok: false, error: 'file_quota' });
  const bad = inspect(name, b);
  if (bad) return out(res, 415, { ok: false, error: 'file_' + bad });
  const base = name.replace(/\.[^.]+$/, '');
  const nb = checkText(base);
  if (nb && nb !== 'empty') return out(res, 422, { ok: false, error: 'file_name' });
  const v = await chat.vetText(u, a, q.get('body') || '', true);
  if (v.error) return out(res, 422, { ok: false, ...v });
  if (!chat.access(u, room)) return out(res, 403, { ok: false, error: 'room' });
  const id = randomBytes(16).toString('hex');
  writeFileSync(join(FILE_DIR, id), b, { mode: 0o600 });
  const ext = extOf(name);
  const reply = Number(q.get('reply')) || undefined;
  const mid = chat.postMessage(u, room, a, { body: v.body, yt: v.yt, reply }, { id, kind: 'file', name, mime: TYPES[ext].mime, bytes: b.length, expires_at: now + KEEP });
  return out(res, 200, { ok: true, id: mid });
}

// ---------- ดาวน์โหลด ----------
const sig = (s) => createHmac('sha256', CHAT_SECRET).update('file:' + s).digest('base64url').slice(0, 32);
export function makeTicket(mediaId, who, secs = 60) {
  const e = Math.floor(Date.now() / 1000) + secs;
  const w = Buffer.from(who).toString('base64url');
  return `${e}.${w}.${sig(mediaId + '.' + e + '.' + w)}`;
}
function readFileTicket(mediaId, t) {
  const [e, w, s] = String(t || '').split('.');
  if (!e || !w || !s || Number(e) < Date.now() / 1000) return null;
  const want = sig(mediaId + '.' + e + '.' + w);
  if (want.length !== s.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  return Buffer.from(w, 'base64url').toString();
}
const mediaRow = db.prepare("SELECT * FROM media WHERE id = ? AND kind = 'file'");
const msgRow = db.prepare('SELECT id, room_id, deleted FROM messages WHERE id = ?');

// ขอตั๋ว: ต้องเปิดแชทนั้นได้ (สมาชิก/ห้องเดียวกัน) และไฟล์ยังไม่หมดอายุ
export async function ticket(req, res, u) {
  let d; try { d = JSON.parse((await chat.readBody(req, 4096)).toString('utf8')); } catch { return out(res, 400, { ok: false }); }
  const m = /^[a-f0-9]{32}$/.test(String(d.id)) ? mediaRow.get(d.id) : null;
  const msg = m ? msgRow.get(m.message_id) : null;
  if (!m || !msg || msg.deleted || !chat.access(u, m.room_id)) return out(res, 404, { ok: false, error: 'file_none' });
  if (expired(m)) return out(res, 410, { ok: false, error: 'file_gone' });
  return out(res, 200, { ok: true, url: '/chat/file/' + m.id + '?t=' + encodeURIComponent(makeTicket(m.id, u.uid)) });
}
export async function download(req, res, id) {
  const t = new URL(req.url, 'http://x').searchParams.get('t');
  const m = /^[a-f0-9]{32}$/.test(id) ? mediaRow.get(id) : null;
  const who = m ? readFileTicket(m.id, t) : null;
  if (!m || !who) return out(res, 404, { ok: false, error: 'file_none' });
  if (who !== 'admin') {
    // ตรวจซ้ำตอนโหลด: ยังเป็นสมาชิกห้องอยู่ (ถูกเตะออก/ออกจากกลุ่มแล้วโหลดไม่ได้)
    const msg = msgRow.get(m.message_id);
    const mem = db.prepare("SELECT role FROM members WHERE room_id = ? AND uid = ?").get(m.room_id, who);
    const needMember = /^[dg]:/.test(m.room_id);
    if (!msg || msg.deleted || (needMember && (!mem || mem.role === 'invited')) || expired(m)) return out(res, 404, { ok: false, error: 'file_none' });
  }
  let st; try { st = statSync(pathOf(m)); } catch { return out(res, 410, { ok: false, error: 'file_gone' }); }
  const ascii = m.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(m.name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  createReadStream(pathOf(m)).pipe(res);
}

// ---------- งานประจำวัน (ตี 3 เวลาไทย): ลบไฟล์หมดอายุ + บันทึกพื้นที่ ----------
const openRep = db.prepare('SELECT 1 FROM reports WHERE message_id = ? AND closed_at IS NULL LIMIT 1');
export function expireOne(m, now = Date.now()) {
  if (m.gone || !m.expires_at || m.expires_at > now || openRep.get(m.message_id)) return false;
  try { unlinkSync(pathOf(m)); } catch { /* ไม่มีไฟล์แล้ว */ }
  db.prepare('UPDATE media SET gone = 1 WHERE id = ?').run(m.id);
  return true;
}
export function expireAll(now = Date.now()) {
  let n = 0;
  for (const m of db.prepare("SELECT * FROM media WHERE kind = 'file' AND gone = 0 AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 5000").all(now)) if (expireOne(m, now)) n++;
  return n;
}
function dirBytes(dir, depth = 0) {
  let n = 0;
  let list; try { list = readdirSync(dir); } catch { return 0; }
  for (const f of list) {
    const p = join(dir, f);
    let s; try { s = lstatSync(p); } catch { continue; }
    if (s.isDirectory() && depth < 20) n += dirBytes(p, depth + 1);
    else if (s.isFile()) n += s.blocks ? s.blocks * 512 : s.size;
  }
  return n;
}
const fileBytes = (p) => { try { return statSync(p).size; } catch { return 0; } };
export function measure() {
  const fs = statfsSync('/');
  const total = fs.blocks * fs.bsize, free = fs.bfree * fs.bsize;
  const dbf = join(DATA, 'db', 'chat.sqlite');
  return {
    disk_used: total - free, disk_total: total,
    chat_files: dirBytes(FILE_DIR), chat_imgs: dirBytes(IMG_DIR),
    chat_db: fileBytes(dbf) + fileBytes(dbf + '-wal') + fileBytes(dbf + '-shm'),
    game: GAME_DIR ? dirBytes(GAME_DIR) : 0,
  };
}
const bkkDay = (t = Date.now()) => new Date(t + BKK).toISOString().slice(0, 10);
function record() {
  const s = measure();
  db.prepare(`INSERT INTO storage_daily (day, disk_used, disk_total, chat_files, chat_imgs, chat_db, game) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET disk_used = excluded.disk_used, disk_total = excluded.disk_total, chat_files = excluded.chat_files, chat_imgs = excluded.chat_imgs, chat_db = excluded.chat_db, game = excluded.game`)
    .run(bkkDay(), s.disk_used, s.disk_total, s.chat_files, s.chat_imgs, s.chat_db, s.game);
  return s;
}
export function daily() {
  try {
    const n = expireAll();
    record();
    console.log('chat daily: expired', n);
  } catch (e) { console.error('chat daily', e); }
}
function schedule() {
  const now = Date.now();
  const at3 = Math.floor((now + BKK) / DAY) * DAY - BKK + 3 * 3600000;
  const next = at3 > now ? at3 : at3 + DAY;
  setTimeout(() => { daily(); schedule(); }, next - now).unref();
}
if (!process.env.CHAT_NO_JOBS) {
  schedule();
  // เพิ่งเปิดเครื่อง/ติดตั้งใหม่: ถ้าวันนี้ยังไม่มีบันทึก บันทึกเลย (ไม่ลบอะไร)
  setTimeout(() => { try { if (!db.prepare('SELECT 1 FROM storage_daily WHERE day = ?').get(bkkDay())) record(); } catch (e) { console.error('chat storage', e); } }, 5000).unref();
}

export async function storage(days) {
  const n = Math.min(365, Math.max(1, Number(days) || 30));
  const hist = db.prepare('SELECT * FROM storage_daily ORDER BY day DESC LIMIT ?').all(n).reverse();
  const now = measure();
  return { now, history: hist, quota: { user: USER_QUOTA, total: TOTAL_MAX, used: usedAll.get().n } };
}
