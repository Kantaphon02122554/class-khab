// ทดสอบส่งไฟล์ด้วยบัญชีทดสอบ (uid X:) · URL=ws://127.0.0.1:8787/chat HTTP=http://127.0.0.1:8787 CHAT_SECRET=... node test/run2.mjs
import { deflateRawSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { client } from './t1.mjs';
const HTTP = process.env.HTTP || 'http://127.0.0.1:8787';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- สร้างไฟล์ทดสอบ ----------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), nb = Buffer.from(name), crc = crc32(raw);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, nb, data); centrals.push(c, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(centrals.length / 2, 8); e.writeUInt16LE(centrals.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}
const ooxml = (dir, extra = {}, ct = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml') =>
  zip({ '[Content_Types].xml': `<?xml version="1.0"?><Types><Override PartName="/${dir}doc.xml" ContentType="${ct}"/></Types>`, '_rels/.rels': '<Relationships/>', [dir + 'doc.xml']: '<x>hello</x>', ...extra });
const ole = (...names) => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(500), ...names.map((n) => Buffer.from(n, 'utf16le')), Buffer.alloc(100)]);
const pdf = (s = '') => Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog' + s + '>>endobj\n' + ' '.repeat(200) + '\n%%EOF');

const GOOD = {
  'รายงาน.pdf': pdf(), 'งาน.docx': ooxml('word/'), 'คะแนน.xlsx': ooxml('xl/'), 'สไลด์.pptx': ooxml('ppt/'),
  'เก่า.doc': ole('WordDocument'), 'ตาราง.xls': ole('Workbook'), 'นำเสนอ.ppt': ole('PowerPoint Document'),
};
const BAD = {
  'a.zip': [zip({ 'a.txt': 'hi' }), 'file_ext'],
  'a.rar': [Buffer.from('Rar!\x1a\x07\x00' + ' '.repeat(100)), 'file_ext'],
  'a.exe': [Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300)]), 'file_ext'],
  'a.apk': [zip({ 'AndroidManifest.xml': 'x' }), 'file_ext'],
  'a.sh': [Buffer.from('#!/bin/sh\necho hi\n'.repeat(10)), 'file_ext'],
  'a.js': [Buffer.from('alert(1);'.repeat(20)), 'file_ext'],
  'a.docm': [ooxml('word/', {}, 'application/vnd.ms-word.document.macroEnabled.main+xml'), 'file_ext'],
  'a.xlsm': [ooxml('xl/'), 'file_ext'],
  'a.pptm': [ooxml('ppt/'), 'file_ext'],
  'exe-renamed.pdf': [Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300)]), 'file_type'],
  'zip-renamed.docx': [zip({ 'a.txt': 'hi' }), 'file_type'],
  'docx-as-xlsx.xlsx': [ooxml('word/'), 'file_type'],
  'macro-inside.docx': [ooxml('word/', { 'word/vbaProject.bin': 'x' }), 'file_macro'],
  'docm-renamed.docx': [ooxml('word/', {}, 'application/vnd.ms-word.document.macroEnabled.main+xml'), 'file_macro'],
  'exe-inside.xlsx': [ooxml('xl/', { 'xl/embeddings/evil.exe': 'MZ' }), 'file_macro'],
  'macro.doc': [ole('WordDocument', 'Macros'), 'file_macro'],
  'vba.xls': [ole('Workbook', '_VBA_PROJECT_CUR'), 'file_macro'],
  'script.pdf': [pdf('/OpenAction<</S/JavaScript/JS(app.alert(1))>>'), 'file_script'],
  'big.pdf': [Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(10 * 1048576 + 10)]), 'file_big'],
};

const up = (c, room, name, buf) => fetch(`${HTTP}/chat/upload-file?room=${encodeURIComponent(room)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-chat-sk': c.hello.sk, 'content-type': 'application/octet-stream' }, body: buf }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tix = (c, id) => fetch(`${HTTP}/chat/file-ticket`, { method: 'POST', headers: { 'x-chat-sk': c.hello.sk, 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

const A = await client({ u: 'X:FA', k: 's', c: 'X1', cn: 'เอฟ', cr: 1, oe: 1 });
const B = await client({ u: 'X:FB', k: 's', c: 'X1', cn: 'บีฟ', cr: 1, oe: 1 });
const C = await client({ u: 'X:FC', k: 's', c: 'X2', cn: 'ซีฟ', cr: 1, oe: 1 });
const mu = await A.req({ t: 'mutuals' });
const dm = (await A.req({ t: 'dm', h: mu.people.find((p) => p.nick === 'บีฟ').h })).room;
await A.req({ t: 'open', room: dm }); await B.req({ t: 'open', room: dm });

// ไฟล์ที่ถูกต้อง (ส่ง 7 ไฟล์ใน DM)
const sent = [];
for (const [name, buf] of Object.entries(GOOD)) { const r = await up(A, dm, name, buf); ok(r.ok, 'accept ' + name + (r.ok ? '' : ' → ' + r.error)); if (r.ok) sent.push(r.id); await sleep(120); }
await sleep(200);
const got = B.push.filter((p) => p.t === 'msg' && p.item.file).map((p) => p.item);
ok(got.length === sent.length && got.every((i) => i.file.name && i.file.bytes > 0 && !i.file.gone), 'B gets file messages live');
const f0 = got[0].file;

// ไฟล์ที่ต้องถูกปฏิเสธ (ใช้บัญชี C ในห้องของตัวเอง เพื่อไม่ชนจำกัด 10 ไฟล์/10 นาทีของ A)
const C2 = await client({ u: 'X:FC2', k: 's', c: 'X2', cn: 'ซีสอง', cr: 1, oe: 1 });
let i = 0;
for (const [name, [buf, want]] of Object.entries(BAD)) {
  const who = i++ % 2 ? C : C2;
  const r = await up(who, 'c:X2', name, buf);
  ok(!r.ok && r.error === want, `reject ${name} (${want})` + (r.ok ? ' → accepted!' : r.error !== want ? ' → ' + r.error : ''));
  await sleep(1100);   // ไม่ให้ชนจำกัด 10 ข้อความ/10 วินาที
}

// ดาวน์โหลด
let t = await tix(B, f0.id); ok(t.ok, 'member B gets download ticket');
let r = await fetch(HTTP + t.url);
ok(r.status === 200 && /attachment; filename=/.test(r.headers.get('content-disposition') || '') && r.headers.get('content-type') === 'application/octet-stream', 'B downloads as attachment');
ok(Buffer.from(await r.arrayBuffer()).equals(GOOD['รายงาน.pdf']), 'downloaded bytes match');
ok(decodeURIComponent((r.headers.get('content-disposition').match(/filename\*=UTF-8''(.+)$/) || [])[1] || '') === 'รายงาน.pdf', 'original Thai filename kept');
t = await tix(C, f0.id); ok(!t.ok && t.status === 404, 'non-member C cannot get ticket');
r = await fetch(HTTP + '/chat/file/' + f0.id); ok(r.status === 404, 'no ticket → 404');
r = await fetch(HTTP + '/chat/file/' + f0.id + '?t=' + encodeURIComponent('9999999999.WDpGQw.' + 'a'.repeat(32))); ok(r.status === 404, 'forged ticket → 404');
r = await fetch(HTTP + '/chat/file/' + f0.id + '?t=x', { method: 'GET' }); ok(r.status === 404, 'bad ticket → 404');

// จำกัด 10 ไฟล์/10 นาที (A ส่งไปแล้ว 7)
let lim = 0;
for (let k = 0; k < 5; k++) { const x = await up(A, dm, `เพิ่ม${k}.pdf`, pdf()); if (!x.ok && x.error === 'file_rate') lim++; await sleep(1100); }
ok(lim === 2, `10 files / 10 min limit (blocked ${lim} of 5)`);

// รายงานไฟล์แล้วผู้ส่งลบ → ยังไม่ลบไฟล์จนแอดมินปิดเรื่อง
const rid = sent[1];
ok((await B.req({ t: 'report', room: dm, id: rid, what: 'file' })).ok, 'B reports file');
ok((await A.req({ t: 'del', room: dm, id: rid })).ok, 'A deletes reported file message');
const ids = got.map((g) => g.file.id);
t = await tix(B, ids[1]); ok(!t.ok, 'deleted message file not downloadable by members');
// ลบไฟล์ที่ไม่มีรายงาน → ไฟล์ในดิสก์หายด้วย
ok((await A.req({ t: 'del', room: dm, id: sent[2] })).ok, 'A deletes own file message');
t = await tix(B, ids[2]); ok(!t.ok, 'deleted file gone');
console.log('done');
process.exit();
