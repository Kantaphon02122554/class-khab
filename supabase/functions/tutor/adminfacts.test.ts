// รัน: node --test supabase/functions/tutor/adminfacts.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetFacts, gapFacts, healthFacts, roomFacts, statsFacts, usageFacts } from './adminfacts.ts';

const X = 'ความลับห้ามหลุด';
const now = Date.parse('2026-12-24T03:00:00Z');

test('ผลที่ส่งให้ AI มีแต่ตัวเลขรวม ไม่มีรหัสห้อง ข้อความ error หรือข้อความอิสระ', () => {
  const out = [
    healthFacts({
      cron: { job: { active: true, schedule: X }, last_run: { start: '2026-12-24T02:59:00Z', status: 'succeeded', msg: X }, runs_60m: 60, failed_24h: 0 },
      http: { ok_60m: 5, bad_60m: 1, last_bad: { err: X, status: 500 } },
      notify: { last_sent: '2026-12-24T02:00:00Z', sent_24h: 3, by_day: [{ day: X, n: X }] },
      push: { total: 9, by_class: [{ class: X, n: 1 }] },
      content: { classes: 2, classes_no_schedule: [X, X], classes_no_password: [X] },
    }, now),
    statsFacts({ visits: [{ day: '2026-12-23', n: 4, teachers: 1, note: X }], today_by_class: [{ class: X, n: 3 }], logins: { students: 7, by_class: [{ class: X }] }, login_gaps: { by_class: [X] } }),
    gapFacts({ total: 10, logged_in: 4, by_class: [{ class: X }], unlinked_ndlp: { total: 1, email: X } }),
    roomFacts([{ class: X, push: 0, line: 1, items: 0, has_pw: false, ann_7d: 2, last_notified: null }], now),
    budgetFacts('2026-12', 1_500_000, [{ role: 'student', micro_usd: 1_000_000 }, { role: X, micro_usd: 5 }], () => 5_000_000),
  ] as const;
  assert.ok(!JSON.stringify(out).includes(X));
  assert.equal(out[0].classes_without_schedule, 2);
  assert.equal(out[0].notify_job_minutes_since_run, 1);
  assert.equal(out[1].visitors_today_with_a_class, 3);
  assert.equal(out[2].total, 10);
  assert.equal(out[3].rooms_without_password, 1);
  assert.equal(out[3].rooms_not_notified_7d, 1);
  assert.equal(out[4].roles[0].used_pct, 20);
  assert.equal(out[4].total_usd, 1.5);
});

test('ตัวเลขน้องคาบ: เลขประจำตัวและข้อความอิสระไม่หลุด', () => {
  const out = usageFacts({
    enabled: true,
    days: [{ day: X, rows: [{ student_id: '90001', n: 2, tokens: 50, note: X }, { student_id: 'T:AB12', n: 1, tokens: X }] }],
    reminders: { pending: X, sent7: 1, overdue: 0, title: X },
    summary: { school_day: true, expected: 3, done: 1, note: X },
    reports: { student: 1, teacher: 0, admin: 0, answer: X },
  });
  const all = JSON.stringify(out);
  assert.ok(!all.includes(X) && !all.includes('90001') && !all.includes('AB12'), all);
  assert.equal(out.today!.student_questions, 2);
  assert.equal(out.reminders.pending_upcoming, null);
});

test('ตัวเลขน้องคาบ: ห้องที่ไม่มีอะไรจะบอกไม่นับเป็นข้อความ · วันที่ยังไม่นับโทเค็นไม่รายงานเป็น 0', () => {
  const out = usageFacts({
    days: [{ day: '2026-12-22', rows: [{ student_id: '90001', n: 4, tokens: 0 }] }, { day: '2026-12-23', rows: [] }],
    summary: { written: 5, blank: 2 },
  });
  assert.equal(out.morning_summary_today.messages_with_text, 3);
  assert.equal(out.last_7_days[0].student_quota_tokens, null);
  assert.equal(out.last_7_days[1].student_quota_tokens, 0);
});
