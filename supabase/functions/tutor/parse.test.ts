// รัน: node --test supabase/functions/tutor/parse.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDraft, parseQuiz } from './parse.ts';

test('ร่างประกาศ: อ่าน JSON แม้มีข้อความรอบๆ และปฏิเสธที่ไม่ผ่านตัวกรอง', () => {
  assert.deepEqual(parseDraft('```json\n{"title":"งดเรียน","body":"พรุ่งนี้\\n\\n\\n\\nงดเรียน"}\n```'), { title: 'งดเรียน', body: 'พรุ่งนี้\n\nงดเรียน' });
  assert.equal(parseDraft('{"title":"ติดต่อ 081-234-5678","body":""}'), null);
  assert.equal(parseDraft('ไม่ใช่ json'), null);
});

test('ข้อสอบ: ทิ้งข้อที่ผิดกติกา และไม่เกินจำนวนที่ขอ', () => {
  const good = { q: '2+2 ได้เท่าไร', o: ['3', '4'], a: 1, why: 'บวก' };
  const bad = [{ q: 'ซ้ำ ซ้ำ', o: ['1', '1'], a: 0 }, { q: 'ไม่มีตัวเลือก', o: ['1'], a: 0 }, { q: 'เฉลยเกิน', o: ['1', '2'], a: 5 }, { q: 'x', o: ['1', '2'], a: 0 }];
  assert.deepEqual(parseQuiz(JSON.stringify({ questions: [...bad, good, good, good] }), 2), [good, good]);
  assert.deepEqual(parseQuiz('{}', 5), []);
});

test('ข้อสอบที่ถูกตัดกลางคัน: เก็บข้อที่ครบ', () => {
  const good = { q: 'ข้อที่มี } และ "คำพูด" [ข้างใน]', o: ['1', '2'], a: 0, why: '' };
  const cut = '{"questions":[' + JSON.stringify(good) + ',' + JSON.stringify(good) + ',{"q":"ข้อที่สามถูก';
  assert.deepEqual(parseQuiz(cut, 20), [good, good]);
});
