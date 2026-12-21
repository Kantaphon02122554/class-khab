// รัน: node --test supabase/functions/_shared/thainame.test.ts  (node 22.18+ อ่าน .ts ได้เอง)
// ชื่อในไฟล์นี้เป็นชื่อสมมติทั้งหมด ไม่ใช่นักเรียนจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import { indexRoster, lev, matchName, nameKeys, normalize } from './thainame.ts';

test('ช่องว่างแปลกและอักขระที่มองไม่เห็น', () => {
  assert.equal(normalize('สม\u200Bชาย\u00A0ใจ\uFEFFดี'), 'สมชายใจดี');
  assert.equal(normalize(' สมชาย \t ใจดี\u3000'), 'สมชายใจดี');
  assert.equal(normalize('ก\u200Dข\u2060ค'), 'กขค');
});

test('ํา (นิคหิต+สระอา) เป็น ำ', () => {
  assert.equal(normalize('ก\u0E4D\u0E32ไร'), 'กำไร');
  assert.equal(normalize('น\u0E49\u0E4D\u0E32'), 'น้ำ');   // ไม้โท + ํ + า
  assert.equal(normalize('น\u0E4D\u0E49\u0E32'), 'น้ำ');   // ํ + ไม้โท + า
  assert.equal(normalize('น้ำ'), 'น้ำ');
});

test('ลำดับวรรณยุกต์อยู่หลังสระบน/ล่าง', () => {
  assert.equal(normalize('ก\u0E48\u0E34ง'), 'กิ่ง');      // ไม้เอกก่อนสระอิ
  assert.equal(normalize('ป\u0E49\u0E39'), 'ปู้');         // ไม้โทก่อนสระอู
  assert.equal(normalize('ก\u0E49\u0E31น'), 'กั้น');       // ไม้โทก่อนไม้หันอากาศ
  assert.equal(normalize('กิ่ง'), 'กิ่ง');
  assert.equal(normalize('ก่่า'), 'ก่า');                  // พิมพ์วรรณยุกต์ซ้ำ
});

test('เเ (สระเอสองตัว) เป็น แ', () => {
  assert.equal(normalize('\u0E40\u0E40ก้ว'), 'แก้ว');
});

test('NFC', () => {
  assert.equal(normalize('e\u0301'), '\u00E9');
});

test('คำนำหน้าทุกแบบ (ฝั่งทะเบียน)', () => {
  for (const p of ['เด็กชาย', 'เด็กหญิง', 'นางสาว', 'ด.ช.', 'ด.ญ.', 'น.ส.', 'ด.ช. ', 'ด. ช.', 'น.ส ', 'ดช.', 'นส.', 'เด็กชาย ']) {
    assert.deepEqual(nameKeys(p + 'สมใจ ดีมาก', 'roster'), ['สมใจดีมาก'], p);
  }
  assert.deepEqual(nameKeys('นายสมใจ ดีมาก', 'roster').sort(), ['นายสมใจดีมาก', 'สมใจดีมาก'].sort());
  assert.deepEqual(nameKeys('นาง สมใจ ดีมาก', 'roster').sort(), ['นางสมใจดีมาก', 'สมใจดีมาก'].sort());
  assert.deepEqual(nameKeys('สมใจ ดีมาก', 'roster'), ['สมใจดีมาก']);
  // ตัดแค่ครั้งเดียวที่ต้นชื่อ
  assert.deepEqual(nameKeys('นางสาวนางนวล ดีมาก', 'roster'), ['นางนวลดีมาก']);
});

test('ชื่อที่ขึ้นต้นด้วย นาง/นาย ฝั่ง ndlp ไม่ถูกตัด', () => {
  assert.deepEqual(nameKeys('นางนวล ดีมาก', 'ndlp'), ['นางนวลดีมาก']);
  assert.deepEqual(nameKeys('นายิกา ดีมาก', 'ndlp'), ['นายิกาดีมาก']);
  assert.deepEqual(nameKeys('ด.ญ.นางนวล ดีมาก', 'ndlp'), ['นางนวลดีมาก']);
});

test('lev', () => {
  assert.equal(lev('สมชาย', 'สมชาย'), 0);
  assert.equal(lev('สมชาย', 'สมชัย'), 1);
  assert.equal(lev('', 'กข'), 2);
});

test('จับคู่ระดับ A / B / C', () => {
  const idx = indexRoster([
    { student_id: '90001', name: 'เด็กชายสมใจ ดีมาก', class_id: 'm1-1' },
    { student_id: '90002', name: 'นางนวล ทองคำ', class_id: 'm2-1' },
    { student_id: '90003', name: 'กิ่งแก้ว ศรีสุข', class_id: 'm3-1' },
    { student_id: '90004', name: 'ภูมิ ซ้ำชื่อ', class_id: 'm4-1' },
    { student_id: '90005', name: 'ภูมิ ซ้ำชื่อ', class_id: 'm5-1' },
    { student_id: '90006', name: 'น.ส.ปรียา ใจงาม', class_id: 'm6-1' },
  ]);
  assert.equal(matchName('สมใจ', 'ดีมาก', idx).tier, 'A');
  assert.equal(matchName('สมใจ', 'ดีมาก', idx).student_id, '90001');
  assert.equal(matchName('นางนวล', 'ท\u0E2D\u0E07ค\u0E4D\u0E32', idx).student_id, '90002');   // ํา
  assert.equal(matchName('ก\u0E48\u0E34งแก\u0E49ว', 'ศรีสุข', idx).tier, 'A');                 // วรรณยุกต์ก่อนสระ
  assert.equal(matchName('ปรียา', 'ใจงาม', idx).tier, 'A');
  const b = matchName('ปรีญา', 'ใจงาม', idx);
  assert.equal(b.tier, 'B'); assert.equal(b.student_id, '90006');
  const b2 = matchName('สมใจ', 'ดีมากก', idx);
  assert.equal(b2.tier, 'B'); assert.equal(b2.student_id, '90001');
  assert.equal(matchName('ภูมิ', 'ซ้ำชื่อ', idx).tier, 'C');   // ทะเบียนมี 2 คน
  assert.equal(matchName('ไม่มี', 'ในทะเบียน', idx).tier, 'C');
  assert.equal(matchName('ไม่มี', 'ในทะเบียน', idx).student_id, undefined);
});
