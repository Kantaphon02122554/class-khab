// รายงานตารางผิดและรายงานโซเชียล: เรียก handler จริงด้วยฐานข้อมูลปลอม
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, load, missing, rpcs, tables, reset } from '../_shared/testkit.ts';

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256));
const call = await load(new URL('./index.ts', import.meta.url));

test('รายงานตารางผิด: รวมตามคาบ และแนบคาบที่อยู่ในระบบตอนนี้', async () => {
  reset();
  rpcs.auth_blocked = () => false; rpcs.auth_fail = () => null; rpcs.admin_gate = () => true; rpcs.admin_ok = () => null;
  const rep = (id: number, class_id: string, day: number, period: number, note: string) => ({ id, class_id, day, period, note, created_at: '2026-12-18T0' + id + ':00:00Z', resolved: false });
  tables.schedule_reports = [rep(1, 'ม.5/5', 5, 6, 'การงาน'), rep(2, 'ม.5/5', 5, 6, ''), rep(3, 'ม.6/9', 5, 2, '')];
  tables.schedule_items = [
    { class_id: 'ม.5/5', day: 5, period: 6, subject: 'อ32102', room: '123', teacher: 'ครู ก' },
    { class_id: 'ม.5/5', day: 5, period: 2, subject: 'ห้ามหยิบผิดคาบ', room: '1', teacher: 'ครู ข' },
  ];
  const r = await call({ password: 'รหัสทดสอบ', action: 'schedule_reports' });
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].ids.length, 2);
  assert.equal(r.items[0].now.subject, 'อ32102');
  assert.equal(r.items[1].now, null);
});

const ADMIN = () => { reset(); rpcs.auth_blocked = () => false; rpcs.auth_fail = () => null; rpcs.admin_gate = () => true; rpcs.admin_ok = () => null; };
const act = (body: Record<string, unknown>) => call({ password: 'รหัสทดสอบ', ...body });
const at = (h: number) => `2026-12-18T${String(h).padStart(2, '0')}:00:00Z`;
const content = (id: number, more: Record<string, unknown> = {}) => ({ id, class_id: 'ม.1/1', nick: 'น', poster: 'p' + id, student_id: '1111', kind: 'post', title: null, line: 'ข้อความ ' + id, hidden: false, created_at: at(1), ...more });
const flag = (key: string, id: number, reason = 'bullying', h = 2) => ({ [key]: id, reporter: 'ผู้แจ้งลับ', reason, created_at: at(h) });

test('รายงานโซเชียล: รวมทุกชนิด เกณฑ์ซ่อน ลำดับ และไม่บอกว่าใครแจ้ง', async () => {
  ADMIN();
  tables.social_kudos = [content(1), content(2), content(3), content(4, { hidden: true })];
  tables.social_reports = [flag('kudos_id', 1), flag('kudos_id', 1), flag('kudos_id', 2), flag('kudos_id', 2), flag('kudos_id', 2), flag('kudos_id', 3), flag('kudos_id', 3), flag('kudos_id', 4)];
  tables.social_photos = [{ kudos_id: 3, path: 'a.jpg', pos: 0 }];
  tables.social_clips = [content(7, { src: 'tt', yt_id: 'x1', title: 'คลิป', note: 'โน้ต', line: null })];
  tables.social_clip_reports = [flag('clip_id', 7, 'selfharm', 5)];
  tables.social_comments = [content(9, { body: 'ความเห็น', line: null })];
  tables.social_creports = [flag('comment_id', 9, 'other')];
  const r = await act({ action: 'social_reports' });
  assert.equal(r.ok, true);
  const of = (type: string, id: number) => r.items.find((x: { type: string; id: number }) => x.type === type && x.id === id);
  assert.equal(r.items.length, 6);
  assert.equal(r.items[0].type, 'clip');                 // เรื่องความปลอดภัยขึ้นก่อน
  assert.equal(r.items.at(-1).id, 4);                    // ที่ซ่อนแล้วอยู่ท้าย
  assert.equal(of('clip', 7).auto_hidden, true);
  assert.equal(of('clip', 7).text, 'คลิป — โน้ต');
  assert.equal(of('post', 1).auto_hidden, false);        // 2 ครั้ง ไม่มีรูป ยังเห็น
  assert.equal(of('post', 2).auto_hidden, true);         // 3 ครั้ง
  assert.equal(of('post', 3).auto_hidden, true);         // มีรูป 2 ครั้งก็ซ่อน
  assert.equal(of('post', 3).photos.length, 1);
  assert.equal(of('comment', 9).text, 'ความเห็น');
  assert.deepEqual(of('post', 2).reasons, { bullying: 3 });
  assert.ok(!JSON.stringify(r).includes('ผู้แจ้งลับ'));
});

test('รายงานโซเชียล: ไม่มีรายงานได้รายการว่าง อ่านพลาดต้องไม่กลายเป็นว่าง', async () => {
  ADMIN();
  let r = await act({ action: 'social_reports' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.items, []);
  missing.add('social_creports');
  r = await act({ action: 'social_reports' });
  assert.equal(r.ok, false);
  ADMIN();
  tables.social_reports = [flag('kudos_id', 1)];
  missing.add('social_kudos');
  assert.equal((await act({ action: 'social_reports' })).ok, false);
});

test('รายงานโซเชียล: "ไม่ผิด" ล้างเฉพาะรายการนั้นและเลิกซ่อน', async () => {
  ADMIN();
  tables.social_kudos = [content(1, { hidden: true }), content(2, { hidden: true })];
  tables.social_reports = [flag('kudos_id', 1), flag('kudos_id', 1), flag('kudos_id', 2)];
  assert.equal((await act({ action: 'social_dismiss', type: 'post', id: 1 })).ok, true);
  assert.deepEqual(tables.social_reports.map((x) => x.kudos_id), [2]);
  assert.deepEqual(tables.social_kudos.map((x) => x.hidden), [false, true]);
  for (const type of ['constructor', 'x', undefined]) assert.equal((await act({ action: 'social_dismiss', type, id: 2 })).status, 400);
  assert.equal(tables.social_reports.length, 1);
  missing.add('social_reports');
  assert.equal((await act({ action: 'social_dismiss', type: 'post', id: 2 })).ok, false);
});
