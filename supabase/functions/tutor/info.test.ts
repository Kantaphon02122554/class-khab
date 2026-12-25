// รัน: node --test supabase/functions/tutor/info.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInfo } from './info.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
// ฐานข้อมูลปลอม: คืนแถวตามชื่อตาราง ตัดช่วงตาม range และจดคำสั่งไว้
function fake(tables: Record<string, Any[]>, fail = '') {
  const seen: { table: string; calls: Any[][] }[] = [];
  return {
    seen,
    from(table: string) {
      const calls: Any[][] = [];
      seen.push({ table, calls });
      const q: Any = new Proxy({}, { get: (_t, p: string) => (p === 'then'
        ? (ok: Any) => {
          if (table === fail) return ok({ data: null, error: { code: 'x' } });
          let data: Any = tables[table] ?? [];
          const r = calls.find((c) => c[0] === 'range');
          if (r) data = data.slice(r[1], r[2] + 1);
          if (calls.some((c) => c[0] === 'maybeSingle')) data = data[0] ?? null;
          ok({ data, error: null });
        }
        : (...a: Any[]) => { calls.push([p, ...a]); return q; }) });
      return q;
    },
  };
}
const who = { classId: 'ม.3/1', sid: '90001' };
const fri = new Date('2026-12-25T10:30:00+07:00');   // ศุกร์ คาบ 3
const eqs = (db: ReturnType<typeof fake>, table: string) => db.seen.filter((s) => s.table === table).flatMap((s) => s.calls.filter((c) => c[0] === 'eq').map((c) => c[1] + '=' + c[2]));

test('ห้องว่าง: ใช้คาบตอนนี้ · นอกเวลาใช้คาบ 1 วันเรียนถัดไป · กรองอาคาร · อ่านเกิน 1,000 แถว และไม่อ่านซ้ำใน 10 นาที', async () => {
  const slots = [{ room: '121', day: 5, period: 3 }, { room: '122', day: 1, period: 1 }, { room: '231', day: 2, period: 2 }, { room: 'สนาม', day: 3, period: 3 }, { room: '-', day: 5, period: 3 }];
  const db = fake({ schedule_items: [...slots, ...Array.from({ length: 1200 }, () => ({ room: '121', day: 5, period: 3 })), { room: '199', day: 4, period: 4 }] });
  const r = (await runInfo(db, who, { kind: 'free_rooms' }, fri))!.content;
  assert.ok(r.includes('วันศุกร์ คาบ 3') && r.includes('122') && r.includes('199') && r.includes('สนาม'), r);
  assert.ok(!r.includes('121'), 'ห้องที่มีเรียนต้องไม่อยู่ในรายการ');
  const reads = () => db.seen.filter((s) => s.table === 'schedule_items').length;
  assert.equal(reads(), 2);
  const late = (await runInfo(db, who, { kind: 'free_rooms', building: 2 }, new Date('2026-12-25T10:35:00+07:00')))!.content;
  assert.ok(late.includes('231') && !late.includes('122') && !late.includes('สนาม'), late);
  assert.equal(reads(), 2, 'ภายใน 10 นาทีต้องใช้ของที่อ่านไว้');
  const night = (await runInfo(fake({ schedule_items: slots }), who, { kind: 'free_rooms' }, new Date('2026-12-25T18:00:00+07:00')))!.content;
  assert.ok(night.includes('วันจันทร์ คาบ 1') && night.includes('121') && !night.includes('122'), night);
  const picked = (await runInfo(fake({ schedule_items: slots }), who, { kind: 'free_rooms', day: 2, period: 2 }, fri))!.content;
  assert.ok(picked.includes('วันอังคาร คาบ 2') && !picked.includes('231'), picked);
});

test('ถามห้องเดียว: บอกว่างหรือไม่ว่างรายคาบ ไม่เดาห้องที่ไม่มีในตาราง และไม่อ่านวิชาหรือครู', async () => {
  const slots = [{ room: '222', day: 5, period: 3 }, { room: '222', day: 5, period: 4 }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((period) => ({ room: '222', day: 1, period })), { room: '2221', day: 2, period: 1 }];
  const db = fake({ schedule_items: slots });
  const r = (await runInfo(db, who, { kind: 'free_rooms', room: 'ห้อง 222' }, fri))!.content;
  assert.ok(r.includes('ตอนนี้ วันศุกร์ คาบ 3 (10:20 น.): ไม่ว่าง'), r);
  assert.ok(r.includes('คาบที่ว่างวันศุกร์: 1 (08:20), 2 (09:15), 5 (12:10)'), r);
  assert.ok(r.includes('จันทร์ ไม่มี · อังคาร 1,2,3,4,5,6,7,8,9') && r.includes('ศุกร์ 1,2,5,6,7,8,9'), r);
  assert.ok(!r.includes('ที่ถาม'));
  const tue = (await runInfo(db, who, { kind: 'free_rooms', room: '222', day: 1, period: 2 }, fri))!.content;
  assert.ok(tue.includes('ที่ถาม วันจันทร์ คาบ 2 (09:15 น.): ไม่ว่าง') && tue.includes('คาบที่ว่างวันจันทร์: ไม่มี'), tue);
  const night = (await runInfo(db, who, { kind: 'free_rooms', room: '222' }, new Date('2026-12-25T18:00:00+07:00')))!.content;
  assert.ok(!night.includes('ตอนนี้') && night.includes('คาบที่ว่างวันจันทร์'), night);
  const no = (await runInfo(db, who, { kind: 'free_rooms', room: '22' }, fri))!.content;
  assert.ok(no.includes('ไม่พบห้อง 22') && no.includes('ชื่อใกล้เคียง: 222, 2221') && !no.includes(': ว่าง'), no);
  assert.ok(!/subject|teacher|class_id/.test(JSON.stringify(db.seen)));
  const dayOnly = (await runInfo(db, who, { kind: 'free_rooms', room: 222, day: 1 }, fri))!.content;
  assert.ok(!dayOnly.includes('ที่ถาม') && dayOnly.includes('คาบที่ว่างวันจันทร์: ไม่มี'), dayOnly);
  const early = (await runInfo(db, who, { kind: 'free_rooms', room: '222' }, new Date('2026-12-25T10:15:00+07:00')))!.content;
  assert.ok(early.includes('คาบถัดไป วันศุกร์ คาบ 3') && !early.includes('ตอนนี้'), early);
  const named = fake({ schedule_items: [{ room: 'ห้องสมุด', day: 5, period: 3 }, { room: 'เกษตร 1', day: 1, period: 1 }] });
  for (const [room, want] of [['ห้องสมุด', 'ห้อง ห้องสมุด ตาม'], ['เกษตร1', 'ห้อง เกษตร 1 ตาม']]) {
    const x = (await runInfo(named, who, { kind: 'free_rooms', room }, fri))!.content;
    assert.ok(x.includes(want), x);
  }
  const odd = (await runInfo(named, who, { kind: 'free_rooms', room: 'สนามบาส' }, fri))!.content;
  assert.ok(odd.includes('ไม่พบห้อง') && odd.includes('เกษตร 1, ห้องสมุด'), odd);
});

test('ควิซ: ไม่ขึ้นที่ส่งแล้วหรือหมดเขต · ไม่อ่านข้อสอบ · ตัดชื่อครู · ใช้เลขประจำตัวจากโทเค็น', async () => {
  const db = fake({
    quizzes: [
      { id: 1, title: 'เศษส่วน ครูสมหญิง', subject: 'คณิต', teacher_name: 'ครูสมหญิง ใจดี', open_until: '2026-12-31' },
      { id: 2, title: 'ส่งแล้ว', open_until: null },
      { id: 3, title: 'หมดเขต', open_until: '2026-12-24' },
      { id: 4, title: 'ค้างกลางคัน', open_until: null },
    ],
    quiz_attempts: [{ quiz_id: 2, finished_at: '2026-12-20T00:00:00Z' }, { quiz_id: 4, finished_at: null }],
  });
  const r = (await runInfo(db, who, { kind: 'quizzes', sid: '11111' }, fri))!;
  assert.ok(r.content.includes('เศษส่วน') && r.content.includes('ค้างกลางคัน · ทำค้างอยู่'), r.content);
  assert.ok(!r.content.includes('ส่งแล้ว') && !r.content.includes('หมดเขต') && !r.content.includes('สมหญิง') && !r.card);
  assert.ok(!JSON.stringify(db.seen).includes('questions'));
  assert.deepEqual(eqs(db, 'quiz_attempts'), ['student_id=90001']);
  assert.ok(db.seen[0].calls.some((c) => c[0] === 'contains' && c[2][0] === 'ม.3/1'));
});

test('ของหาย: AI เห็นแค่จำนวน รายละเอียดอยู่ในการ์ด · ค้นด้วยคำได้', async () => {
  const rows = [{ title: 'กระเป๋าของ สมชาย', place: 'โรงอาหาร', pickup: 'ห้องปกครอง', found_on: '2026-12-24' }, { title: 'ขวดน้ำ', found_on: '2026-12-23' }];
  const r = (await runInfo(fake({ lost_items: rows }), who, { kind: 'lost_found', q: 'กระเป๋า' }, fri))!;
  assert.equal(r.card!.items.length, 1);
  assert.deepEqual(r.card!.items[0], { date: '2026-12-24', text: 'กระเป๋าของ สมชาย · เจอที่ โรงอาหาร · รับที่ ห้องปกครอง' });
  assert.ok(!r.content.includes('สมชาย') && !r.content.includes('โรงอาหาร'), r.content);
  const none = (await runInfo(fake({ lost_items: rows }), who, { kind: 'lost_found', q: 'ร่ม' }, fri))!;
  assert.ok(none.content.includes('ไม่พบ') && !none.card);
  assert.ok((await runInfo(fake({}), who, { kind: 'lost_found' }, fri))!.content.startsWith('ไม่มี'));
  const many = (await runInfo(fake({ lost_items: Array.from({ length: 23 }, () => ({ title: 'ร่ม', found_on: '2026-12-24' })) }), who, { kind: 'lost_found' }, fri))!;
  assert.equal(many.card!.items.length, 8);
  assert.ok(many.content.includes('8 จาก 23 รายการ'), many.content);
});

test('นัดครู: เห็นของห้องและของตัวเองเท่านั้น · ชื่อครูไม่ถึง AI · AI เลือกห้องหรือคนไม่ได้', async () => {
  const db = fake({ appointments: [
    { teacher_name: 'ครูสมหญิง', place: 'ห้องสมุด', note: null, at: '2026-12-28T09:00:00Z', student_id: null },
    { teacher_name: 'ครูสมศรี', place: 'ห้องแนะแนว', note: 'คุยเรื่องเกรด', at: '2026-12-29T09:00:00Z', student_id: '90001' },
    { teacher_name: 'ครูสมปอง', place: 'โรงอาหาร', note: null, at: '2026-12-29T10:00:00Z', student_id: '12345' },
  ] });
  const r = (await runInfo(db, who, { kind: 'appointments', classId: 'ม.6/1', sid: '12345' }, fri))!;
  assert.deepEqual(r.card!.items.map((x) => x.text), ['นัดทั้งห้อง · ครูสมหญิง · ห้องสมุด', 'นัดคุณ · ครูสมศรี · ห้องแนะแนว · คุยเรื่องเกรด']);
  assert.ok(!/สม|เกรด|ห้องสมุด/.test(r.content), r.content);
  assert.ok(eqs(db, 'appointments').includes('class_id=ม.3/1'));
});

test('คำขอ: ผลการเรียนอยู่ในการ์ดเท่านั้น · ของตัวเองเท่านั้น · ฐานข้อมูลอ่านไม่ได้ต้องไม่ตอบว่าไม่มี', async () => {
  const tables = {
    transcript_requests: [{ purpose_label: 'ศึกษาต่อ', copies: 2, request_date: '2026-12-20', status_label: 'รอรับ', note: null }],
    grade_fix_petitions: [{ subject_code: 'ค23101', subject_name: 'คณิตศาสตร์', grade: 'มส', status_label: 'รออนุมัติ', note: null, created_at: '2026-12-21T20:00:00Z' }],
  };
  const db = fake(tables);
  const r = (await runInfo(db, who, { kind: 'requests', sid: '12345' }, fri))!;
  assert.deepEqual(r.card!.items, [{ date: '2026-12-20', text: 'ปพ.1 2 ชุด · ศึกษาต่อ · รอรับ' }, { date: '2026-12-22', text: 'แก้ มส ค23101 คณิตศาสตร์ · รออนุมัติ' }]);
  assert.ok(!/มส|คณิต|ค23101|ศึกษาต่อ|รอรับ|รออนุมัติ/.test(r.content), r.content);
  assert.deepEqual(eqs(db, 'transcript_requests'), ['student_id=90001']);
  assert.deepEqual(eqs(db, 'grade_fix_petitions'), ['student_id=90001']);
  await assert.rejects(runInfo(fake(tables, 'grade_fix_petitions'), who, { kind: 'requests' }, fri));
  await assert.rejects(runInfo(fake({}, 'quizzes'), who, { kind: 'quizzes' }, fri));
  assert.equal(await runInfo(db, who, { kind: 'grades' }, fri), null);
});
