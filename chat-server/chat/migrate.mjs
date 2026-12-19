// ย้ายข้อความเดิมจาก Supabase (chat_messages / open_messages / tchat_messages + อีโมจิ + รายงาน) มา SQLite
// รัน: node --env-file=/etc/classkhab-play.env chat/migrate.mjs  (รันซ้ำได้ แถวที่ย้ายแล้วจะข้าม)
// ข้อความที่แอดมินซ่อนไว้ (hidden) ย้ายมาเป็น deleted=1 (ไม่แสดง แต่แอดมินยังเห็น)
import { db } from './db.mjs';
import { bridge } from './bridge.mjs';

const SRC = [
  { table: 'chat_messages', room: (r) => 'c:' + r.class_id, kind: 'class', uid: (r) => r.student_id || 'P:' + r.poster, teacher: () => 0 },
  { table: 'open_messages', room: () => 'o', kind: 'open', uid: (r) => r.student_id, teacher: (r) => (String(r.student_id).startsWith('T:') ? 1 : 0) },
  { table: 'tchat_messages', room: () => 't', kind: 'teach', uid: (r) => 'T:' + r.teacher_id, teacher: () => 1 },
];
const ins = db.prepare('INSERT OR IGNORE INTO messages (room_id, uid, nick, teacher, body, reply_to, created_at, deleted, legacy) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)');
const byLegacy = db.prepare('SELECT id FROM messages WHERE legacy = ?');
const report = [];

for (const s of SRC) {
  let after = 0, total = 0, got = 0;
  const rows = [];
  for (;;) {
    const r = await bridge('export', { table: s.table, after }, 60000);
    if (!r.ok) throw new Error(s.table + ': ' + r.error);
    total = r.total;
    rows.push(...r.rows);
    if (r.rows.length < 500) break;
    after = r.rows[r.rows.length - 1].id;
  }
  rows.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);   // id ใหม่เรียงตามเวลา
  db.transaction(() => {
    for (const r of rows) {
      const room = s.room(r);
      db.prepare('INSERT OR IGNORE INTO rooms (id, kind, title, created_at) VALUES (?, ?, ?, ?)').run(room, s.kind, s.kind === 'class' ? r.class_id : null, Date.now());
      ins.run(room, s.uid(r), r.nick, s.teacher(r), r.body, Date.parse(r.created_at), r.hidden ? 1 : 0, s.table + ':' + r.id);
      got++;
    }
    for (const r of rows) {   // ตอบกลับ: แปลง id เดิม → id ใหม่
      if (!r.reply_to) continue;
      const to = byLegacy.get(s.table + ':' + r.reply_to);
      if (to) db.prepare('UPDATE messages SET reply_to = ? WHERE legacy = ?').run(to.id, s.table + ':' + r.id);
    }
    db.prepare('UPDATE rooms SET last_at = (SELECT max(created_at) FROM messages WHERE room_id = rooms.id) WHERE id IN (SELECT DISTINCT room_id FROM messages WHERE legacy LIKE ?)').run(s.table + ':%');
  })();
  const now = db.prepare('SELECT count(*) n FROM messages WHERE legacy LIKE ?').get(s.table + ':%').n;
  report.push({ table: s.table, supabase: total, fetched: rows.length, sqlite: now, match: now === total });

  const pre = s.table.split('_')[0];
  for (const kind of ['reactions', 'reports']) {
    const r = await bridge('export', { table: pre + '_' + kind }, 60000);
    if (!r.ok) throw new Error(pre + '_' + kind + ': ' + r.error);
    let n = 0, skip = 0;
    db.transaction(() => {
      for (const x of r.rows) {
        const m = byLegacy.get(s.table + ':' + x.message_id);
        if (!m || !x.uid) { skip++; continue; }
        if (kind === 'reactions') db.prepare('INSERT OR IGNORE INTO reactions (message_id, uid, emoji) VALUES (?, ?, ?)').run(m.id, x.uid, x.emoji);
        else db.prepare("INSERT OR IGNORE INTO reports (message_id, room_id, reporter, what, created_at) VALUES (?, (SELECT room_id FROM messages WHERE id = ?), ?, 'msg', ?)").run(m.id, m.id, x.uid, Date.parse(x.created_at));
        n++;
      }
    })();
    report.push({ table: pre + '_' + kind, supabase: r.rows.length, sqlite: n, skipped: skip, match: n + skip === r.rows.length });
  }
}
console.table(report);
process.exit(report.every((r) => r.match) ? 0 : 1);
