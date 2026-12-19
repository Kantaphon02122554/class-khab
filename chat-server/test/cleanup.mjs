// ลบข้อมูลของบัญชีทดสอบ (uid ขึ้นต้น X:) ออกจากฐานแชท · รัน: CHAT_DATA=/srv/classkhab-chat node test/cleanup.mjs
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { db, IMG_DIR, FILE_DIR } from '../chat/db.mjs';
const X = "uid LIKE 'X:%'";
const rooms = db.prepare(`SELECT id FROM rooms WHERE id IN ('c:X1','c:X2') OR (id GLOB '[dg]:*' AND NOT EXISTS (SELECT 1 FROM members m WHERE m.room_id = rooms.id AND m.uid NOT LIKE 'X:%'))`).all().map((r) => r.id);
const inRooms = rooms.length ? `room_id IN (${rooms.map(() => '?').join(',')})` : '0';
const msgs = db.prepare(`SELECT id FROM messages WHERE ${X} OR ${inRooms}`).all(...rooms).map((r) => r.id);
let files = 0;
db.transaction(() => {
  for (const id of msgs) {
    for (const m of db.prepare('SELECT id, kind FROM media WHERE message_id = ?').all(id)) {
      try { unlinkSync(m.kind === 'img' ? join(IMG_DIR, m.id + '.jpg') : join(FILE_DIR, m.id)); files++; } catch { /* */ }
    }
    db.prepare('DELETE FROM media WHERE message_id = ?').run(id);
    db.prepare('DELETE FROM reactions WHERE message_id = ?').run(id);
    db.prepare('DELETE FROM reports WHERE message_id = ?').run(id);
    db.prepare('UPDATE messages SET reply_to = NULL WHERE reply_to = ?').run(id);
    db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  }
  db.prepare(`DELETE FROM reactions WHERE ${X}`).run();
  db.prepare("DELETE FROM reports WHERE reporter LIKE 'X:%'").run();
  db.prepare(`DELETE FROM members WHERE ${X}`).run();
  for (const r of rooms) { db.prepare('DELETE FROM members WHERE room_id = ?').run(r); db.prepare('DELETE FROM rooms WHERE id = ?').run(r); }
  db.prepare(`DELETE FROM people WHERE ${X}`).run();
})();
console.log({ rooms: rooms.length, messages: msgs.length, files, left: db.prepare(`SELECT COUNT(*) n FROM messages WHERE ${X}`).get().n });
