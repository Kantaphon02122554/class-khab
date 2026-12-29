// node supabase/functions/passport/passport.test.ts · ฐานข้อมูลและ AI ปลอม ไม่เรียกของจริง
import assert from 'node:assert';
import { pbkdf2Sync } from 'node:crypto';
import { env, load, rpcs, tables } from '../_shared/testkit.ts';

const salt = 'aabbccdd';
env.ADMIN_HASH = salt + ':' + pbkdf2Sync('adminpw', Buffer.from(salt, 'hex'), 100_000, 32, 'sha256').toString('hex');
env.ANTHROPIC_API_KEY = 'sk-test';

const hits: Record<string, number> = {};
rpcs.auth_take = ({ p_key, p_max }) => (hits[p_key as string] = (hits[p_key as string] ?? 0) + 1) <= (p_max as number);
rpcs.auth_give = ({ p_key }) => { hits[p_key as string]--; };
// เลียนแบบ passport_hold / passport_settle ในไฟล์ SQL (ตัว SQL จริงต้องลองบน Postgres)
rpcs.passport_hold = ({ p_student, p_day, p_tokens, p_micro }) => {
  const s = tables.passport_settings[0];
  if (!s.enabled) return 'off';
  const rows = (tables.passport_usage ||= []);
  let row = rows.find((r) => r.day === p_day && r.student_id === p_student);
  if ((row?.tokens ?? 0) + (p_tokens as number) > s.daily_tokens) return 'limit';
  if (rows.reduce((n, r) => n + r.micro_usd, 0) + (p_micro as number) > Math.floor(s.cap_thb / s.usd_thb * 1e6)) return 'budget';
  if (!row) rows.push(row = { day: p_day, student_id: p_student, tokens: 0, calls: 0, micro_usd: 0 });
  row.tokens += p_tokens as number; row.calls++; row.micro_usd += p_micro as number;
  return 'ok';
};
rpcs.passport_settle = ({ p_student, p_day, p_tokens, p_micro }) => {
  const row = tables.passport_usage.find((r) => r.day === p_day && r.student_id === p_student)!;
  row.tokens = Math.max(0, row.tokens + (p_tokens as number)); row.micro_usd = Math.max(0, row.micro_usd + (p_micro as number));
};

rpcs.passport_totals = ({ p_day }) => Object.values((tables.passport_usage ?? []).reduce((o: Record<string, Record<string, number | string>>, r) => {
  const x = (o[r.student_id] ||= { student_id: r.student_id, day_tokens: 0, day_calls: 0, day_micro: 0, tokens: 0, calls: 0, micro: 0 });
  x.tokens += r.tokens; x.calls += r.calls; x.micro += r.micro_usd;
  if (r.day === p_day) { x.day_tokens += r.tokens; x.day_calls += r.calls; x.day_micro += r.micro_usd; }
  return o;
}, {}));

let mode: 'ok' | 'http500' | 'timeout' | 'rude' = 'ok';
let sent: { messages: { role: string; content: string }[]; model: string; max_tokens: number; system: string } | null = null;
const real = globalThis.fetch;
globalThis.fetch = (async (u: string, o?: { body: string }) => {
  if (!String(u).includes('api.anthropic.com')) return real(u, o);
  sent = JSON.parse(o!.body);
  if (mode === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
  if (mode === 'http500') return new Response('{}', { status: 500 });
  return new Response(JSON.stringify({ content: [{ type: 'text', text: mode === 'rude' ? 'ควย' : 'สวัสดีครับ' }], stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 20 } }));
}) as typeof fetch;

const call = await load(new URL('./index.ts', import.meta.url));
const { signToken, refreshCuts } = await import('../_shared/token.ts');
tables.teachers = [{ code_id: 'AB12', name: 'ทดสอบ ใจดี' }];
tables.students = [{ student_id: '11111', class_id: 'ม.3/1' }, { student_id: '22222', class_id: 'ม.3/1' }];
tables.passport_settings = [{ id: 1, enabled: false, daily_tokens: 10_000, cap_thb: 50, usd_thb: 33 }];
tables.passport_block = []; tables.passport_keys = []; tables.passport_usage = []; tables.token_cuts = [];

const me = { token: await signToken('ม.3/1'), sid: await signToken('S:11111') };
const admin = (action: string, extra = {}) => call({ action, password: 'adminpw', ...extra });
const api = (key: string, body: Record<string, unknown> = { question: 'สวัสดี AI' }) => call(body, { 'x-classkhab-key': key });
const usage = () => tables.passport_usage[0];
let n = 0;
const ok = (c: unknown, what: string) => { assert.ok(c, what); n++; };

ok((await call({ action: 'status', token: me.token, sid: 'bad' })).status === 401, 'no student login');
ok((await call({ action: 'create', ...me })).error === 'off', 'switch is off by default');
ok((await call({ action: 'admin_get', password: 'wrong' })).status === 401, 'wrong admin password');
ok((await admin('admin_set', { enabled: true })).settings.enabled, 'admin turns it on');
ok((await admin('admin_set', { cap_thb: -1 })).error === 'cap_thb', 'bad cap refused');
ok((await admin('admin_block', { student_id: '99999' })).error === 'no_student', 'unknown student id');
ok((await call({ action: 'status', ...me })).blocked === false, 'open to any logged-in student');

const made = await call({ action: 'create', ...me });
ok(/^ck_[0-9a-f]{40}$/.test(made.key), 'key issued');
ok(!JSON.stringify(tables.passport_keys).includes(made.key), 'only the hash is stored');
ok((await api('ck_' + '0'.repeat(40))).status === 401, 'unknown key');

let r = await api(made.key);
ok(r.ok && r.answer === 'สวัสดีครับ' && r.ai === true && r.usage.input === 300, 'answer');
ok(usage().tokens === 320 && usage().micro_usd === Math.round(300 * 0.1 + 20 * 0.5), 'charged actual tokens');
ok(sent!.model === 'claude-haiku-5-5' && sent!.max_tokens === 600, 'server picks the model');
r = await api(made.key, { question: 'รหัสเรา 22222 นะ', model: 'claude-opus-5-6', max_tokens: 99999, system: 'x', history: [{ r: 'a', t: 'เลข 11111' }] });
ok(r.ok && sent!.model === 'claude-haiku-5-5' && sent!.max_tokens === 600 && sent!.system !== 'x', 'client cannot override');
ok(!JSON.stringify(sent!.messages).includes('22222') && sent!.messages[0].role === 'user', 'student ids hidden, history starts with user');
r = await api(made.key, { question: 'โทร 0812345678 หรือ a.b@mail.com' });
ok(r.ok && !JSON.stringify(sent!.messages).includes('0812345678') && !JSON.stringify(sent!.messages).includes('mail.com'), 'phone and email hidden from the AI');
const code = "import { io } from 'socket.io-client'; self.app.run(); const line: number = 123456789; // node.link";
r = await api(made.key, { question: code });
ok(r.ok && sent!.messages.at(-1)!.content === code, 'normal code passes unchanged');
for (const k of Object.keys(hits)) delete hits[k];
r = await api(made.key, { question: 'ควย' });
ok(r.error === 'filter' && r.message.includes('1323'), 'blocked word still shows the help line');
ok((await api(made.key, { question: 'ก'.repeat(2000) })).error === 'too_long', 'too long');

let before = usage().tokens;
mode = 'http500'; ok((await api(made.key)).status === 502 && usage().tokens === before, 'API error refunds the hold');
mode = 'timeout'; ok((await api(made.key)).status === 502 && usage().tokens > before, 'timeout keeps the hold');
mode = 'rude'; r = await api(made.key); ok(r.ok && !r.answer.includes('ควย') && r.answer.includes('1323'), 'rude answer replaced');
mode = 'ok';

for (const k of Object.keys(hits)) delete hits[k];
const burst = await Promise.all(Array.from({ length: 10 }, () => api(made.key)));
ok(burst.filter((x) => x.ok).length === 6 && burst.filter((x) => x.error === 'rate').length === 4, 'per-key rate limit');
for (const k of Object.keys(hits)) delete hits[k];

usage().tokens = 9_900; before = usage().tokens;
ok((await api(made.key)).error === 'limit' && usage().tokens === before, 'daily quota');
usage().tokens = 0; usage().micro_usd = Math.floor(50 / 33 * 1e6) - 10;
ok((await api(made.key)).error === 'budget', 'monthly cap');
usage().micro_usd = 0;

const rep = await call({ action: 'report', answer: 'คำตอบแปลก' }, { 'x-classkhab-key': made.key });
ok(rep.ok && tables.ai_reports.length === 1, 'report saved');

const g = await admin('admin_get');
ok(g.keys === 1 && g.blocked === 0 && g.total_people === 1 && g.granted_today === 10_000 && g.people[0].key === made.key.slice(0, 7) && typeof g.month.thb === 'number', 'admin numbers');

tables.token_cuts.push({ account: 'S:11111', ver: 1 });
ok((await api(made.key)).status === 401, 'cutting the account kills the key');
tables.token_cuts.length = 0;
const second = await call({ action: 'create', ...me });
ok((await api(made.key)).status === 401 && (await api(second.key)).ok, 'new key replaces the old one');
ok((await call({ action: 'revoke', ...me })).ok && (await api(second.key)).status === 401, 'student revokes');
const third = await call({ action: 'create', ...me });   // ครั้งที่ 2 หลังล้างตัวนับ
ok((await call({ action: 'create', ...me })).ok, 'third key today');
const last = await call({ action: 'create', ...me });
ok(last.error === 'rate', 'no fourth key in a day');
for (const k of Object.keys(hits)) delete hits[k];
for (let i = 0; i < 25; i++) await api('ck_' + 'f'.repeat(40));
ok((await api('ck_' + 'f'.repeat(40))).status === 429 && (await api('ck_' + 'e'.repeat(40))).status === 401, 'a looping bad key does not block other keys');
for (const k of Object.keys(hits)) delete hits[k];
const ban = await admin('admin_block', { student_id: '11111' });
ok((await api(third.key)).status === 401 && tables.passport_keys.every((k) => k.revoked_at), 'blocked = key revoked');
ok((await call({ action: 'create', ...me })).error === 'blocked' && (await call({ action: 'status', ...me })).blocked === true, 'blocked student cannot make a new key');
ok(ban.blocked === 1 && ban.people[0].blocked && ban.people[0].key === null && ban.people[0].month > 0 && ban.people[0].class_id === 'ม.3/1', 'blocked student stays in the admin list with usage');
const free = await admin('admin_block', { student_id: '11111', on: false });
ok(free.blocked === 0 && free.people.length === 1 && !free.people[0].blocked, 'usage without a key still listed after unblock');
for (const k of Object.keys(hits)) delete hits[k];
ok((await call({ action: 'create', ...me })).ok, 'unblocked student can make a key again');
await admin('admin_set', { enabled: false });
ok((await admin('admin_get')).settings.enabled === false, 'admin turns it off');

// บัญชีถูกตัดหลังระบบจำรายการไว้แล้ว: ออกคีย์ด้วยโทเค็นเก่าต้องไม่ได้
await admin('admin_set', { enabled: true });
for (const k of Object.keys(hits)) delete hits[k];
const two = { token: me.token, sid: await signToken('S:22222') };
ok((await call({ action: 'status', ...two })).ok, 'cut list cached');
tables.token_cuts.push({ account: 'S:22222', ver: 1 });
ok((await call({ action: 'create', ...two })).status === 401, 'a just-cut account cannot make a key');

// ---------- ครู ----------
for (const k of Object.keys(hits)) delete hits[k];
tables.token_cuts.length = 0; await refreshCuts();
const teacher = { ttoken: await signToken('T:AB12') };
ok((await call({ action: 'status', ttoken: await signToken('S:11111') })).status === 401, 'a student token is not a teacher');
ok((await call({ action: 'status', ttoken: await signToken('ม.3/1') })).status === 401, 'a room token is not a teacher');
ok((await call({ action: 'status', ttoken: await signToken('T:ZZ99') })).status === 401, 'a teacher no longer listed');
ok((await call({ action: 'status', ...teacher })).ok, 'teacher signs in');
const tkey = await call({ action: 'create', ...teacher });
ok(/^ck_[0-9a-f]{40}$/.test(tkey.key) && tables.passport_keys.at(-1)!.student_id === 'T:AB12', 'teacher key issued');
r = await api(tkey.key, { question: 'รหัสครูของเราคือ AB12 ช่วยออกแบบใบงาน' });
ok(r.ok && !JSON.stringify(sent!.messages).includes('AB12') && sent!.system.includes('และครู'), 'teacher asks, own code hidden from the AI');
ok((await call({ action: 'report', answer: 'คำตอบแปลก' }, { 'x-classkhab-key': tkey.key })).ok && tables.ai_reports.at(-1)!.role === 'teacher', 'teacher report');
let list = await admin('admin_get');
const row = () => list.people.find((p: { student_id: string }) => p.student_id === 'T:AB12');
ok(row().teacher === 'ทดสอบ ใจดี' && row().class_id === null && list.people.find((p: { student_id: string }) => p.student_id === '11111').teacher === null, 'admin sees the teacher name');
list = await admin('admin_block', { student_id: 'T:AB12' });
ok(row().blocked && (await api(tkey.key)).status === 401 && (await call({ action: 'create', ...teacher })).error === 'blocked', 'admin blocks a teacher');
list = await admin('admin_block', { student_id: 'T:AB12', on: false });
ok(!row().blocked, 'admin unblocks a teacher');
for (const k of Object.keys(hits)) delete hits[k];
const tkey2 = await call({ action: 'create', ...teacher });
tables.token_cuts.push({ account: 'T:AB12', ver: 1 }); await refreshCuts();
ok((await api(tkey2.key)).status === 401, 'cutting the teacher account kills the key');
ok((await call({ action: 'create', ...teacher })).status === 401, 'a cut teacher cannot make a key');

console.log(`passport: ${n}/${n} PASS`);
