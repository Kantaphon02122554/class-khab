// ฐานข้อมูลแชท (SQLite ไฟล์เดียว) อยู่ใน /srv/classkhab-chat/db แยกจากโค้ดเกม
// เวลาเก็บเป็นมิลลิวินาที (UTC) · ไม่มีการลบอัตโนมัติ
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DATA = process.env.CHAT_DATA || '/srv/classkhab-chat';
export const IMG_DIR = join(DATA, 'img');
export const FILE_DIR = join(DATA, 'files');
for (const d of [join(DATA, 'db'), IMG_DIR, FILE_DIR]) mkdirSync(d, { recursive: true });

export const db = new Database(join(DATA, 'db', 'chat.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');
db.pragma('cache_size = -8000');   // ~8 MB พอสำหรับเครื่อง RAM 1 GB

db.exec(`
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,            -- c:<ห้องเรียน> | o | t | d:<แฮช> | g:<เลข>
  kind TEXT NOT NULL,             -- class | open | teach | dm | group
  title TEXT,
  owner TEXT,
  created_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS members (   -- เฉพาะแชทส่วนตัวและกลุ่ม
  room_id TEXT NOT NULL REFERENCES rooms(id),
  uid TEXT NOT NULL,
  role TEXT NOT NULL,             -- owner | mod | member | invited
  invited_by TEXT,
  joined_at INTEGER NOT NULL,
  last_read INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, uid)
);
CREATE INDEX IF NOT EXISTS members_uid ON members(uid, role);
CREATE TABLE IF NOT EXISTS people (    -- ตัวแทนผู้ใช้ที่หน้าเว็บเห็น (h) ไม่เปิดเผยเลขประจำตัว
  h TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  nick TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  nick TEXT NOT NULL,
  teacher INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  yt TEXT,                        -- JSON {id,title}
  reply_to INTEGER,
  created_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,   -- 1 = ผู้ส่งลบแล้วแต่ยังมีรายงานค้าง (ซ่อนจากทุกคน เก็บไว้ให้แอดมิน)
  legacy TEXT                     -- ที่มาตอนย้ายจาก Supabase เช่น chat_messages:12
);
CREATE INDEX IF NOT EXISTS messages_room_time ON messages(room_id, created_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS messages_legacy ON messages(legacy) WHERE legacy IS NOT NULL;
CREATE TABLE IF NOT EXISTS media (     -- รูป (และไฟล์ในช่วงที่ 2) ของข้อความ
  id TEXT PRIMARY KEY,            -- ชื่อสุ่ม 32 ตัว (เดาไม่ได้) = ชื่อไฟล์ในดิสก์
  message_id INTEGER NOT NULL REFERENCES messages(id),
  kind TEXT NOT NULL,             -- img | file
  name TEXT,                      -- ชื่อไฟล์เดิม (ไฟล์เท่านั้น)
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  uid TEXT NOT NULL,
  room_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,             -- ไฟล์: 1 ปีหลังส่ง · รูป: null
  gone INTEGER NOT NULL DEFAULT 0 -- 1 = ลบไฟล์ในดิสก์แล้ว (หมดอายุ)
);
CREATE INDEX IF NOT EXISTS media_msg ON media(message_id);
CREATE INDEX IF NOT EXISTS media_uid ON media(uid, kind, gone);
CREATE INDEX IF NOT EXISTS media_exp ON media(expires_at) WHERE expires_at IS NOT NULL AND gone = 0;
CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL,
  uid TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, uid)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL,
  room_id TEXT NOT NULL,
  reporter TEXT NOT NULL,
  what TEXT NOT NULL DEFAULT 'msg',   -- msg | img | file
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  UNIQUE (message_id, reporter)
);
CREATE INDEX IF NOT EXISTS reports_open ON reports(closed_at, message_id);
CREATE TABLE IF NOT EXISTS storage_daily (
  day TEXT PRIMARY KEY,           -- YYYY-MM-DD (เวลาไทย)
  disk_used INTEGER, disk_total INTEGER,
  chat_files INTEGER, chat_imgs INTEGER, chat_db INTEGER, game INTEGER
);
`);

for (const [id, kind, title] of [['o', 'open', 'โอเพ่นแชท'], ['t', 'teach', 'ห้องครู']]) {
  db.prepare('INSERT OR IGNORE INTO rooms (id, kind, title, created_at) VALUES (?, ?, ?, ?)').run(id, kind, title, Date.now());
}
