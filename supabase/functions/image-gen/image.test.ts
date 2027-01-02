// เรียกฟังก์ชัน image-gen จริง โดยใช้ฐานข้อมูล ที่เก็บไฟล์ และผู้ให้บริการ AI ปลอม (ไม่ต่อเน็ต ไม่เสียเงิน)
// รัน: node --test supabase/functions/image-gen/image.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, files, load, missing, reset, rpcs, tables } from '../_shared/testkit.ts';
import { flaggedBy, generate, gptMicro } from './gen.ts';

const IMG = '/9j/AAAA';
type Sent = { url: string; body: Record<string, unknown> };
const sent: Sent[] = [];
// สิ่งที่ผู้ให้บริการปลอมจะทำในรอบนี้
let plan: Record<string, unknown> = {}, look: unknown = { ok: true }, flagText = false, flagImage = false, modDown = false, genFail: 'blocked' | 'timeout' | '500' | '' = '';
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, o: { body: string }) => {
  const body = JSON.parse(o.body);
  sent.push({ url, body });
  const reply = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });
  if (url.includes('anthropic')) {
    const checking = Array.isArray(body.messages[0].content);
    return reply({ content: [{ type: 'text', text: JSON.stringify(checking ? look : plan) }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 50 } });
  }
  if (url.includes('moderations')) {
    if (modDown) return reply({}, 500);
    const image = typeof body.input[0] === 'object';
    return reply({ results: [{ flagged: image ? flagImage : flagText, category_scores: {} }] });
  }
  if (genFail === 'blocked') return reply({ error: { code: 'moderation_blocked' } }, 400);
  if (genFail === 'timeout') { const e = new Error('slow'); e.name = 'TimeoutError'; throw e; }
  if (genFail === '500') return reply({ error: {} }, 500);
  return reply({ data: [{ b64_json: IMG }], usage: { output_tokens: 200, input_tokens_details: { text_tokens: 100, image_tokens: 0 } } });
};

Object.assign(env, { OPENAI_API_KEY: 'test-only', ANTHROPIC_API_KEY: 'test-only', META_MODEL_API_KEY: 'test-only' });
const salt = new Uint8Array(16).fill(7), enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const pk = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
env.ADMIN_HASH = hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pk, 256));

const call = await load(new URL('./index.ts', import.meta.url));
const { signToken } = await import('../_shared/token.ts');

// ตรรกะเดียวกับ image_hold ใน SQL (ฉบับย่อ) ใช้ทดสอบว่าฟังก์ชันทำตามคำตอบของมันถูกต้อง
rpcs.image_hold = (a) => {
  const s = tables.image_settings[0], rows = (tables.image_jobs ||= []);
  if ((a.p_role === 'student' && !s.student_on) || (a.p_role === 'teacher' && !s.teacher_on)) return 'off';
  if (rows.some((r) => r.who === a.p_who && r.req_id === a.p_req)) return 'dup';
  const per = a.p_role === 'student' ? s.student_per_day : a.p_role === 'teacher' ? s.teacher_per_day : 20;
  if (rows.filter((r) => r.who === a.p_who && r.day === a.p_day && r.status !== 'failed').length >= per) return 'limit';
  if (rows.reduce((n, r) => n + r.micro_usd, 0) + Number(a.p_micro) > s.cap_usd * 1e6) return 'budget';
  rows.push({ who: a.p_who, req_id: a.p_req, role: a.p_role, day: a.p_day, status: 'held', micro_usd: a.p_micro, path: null });
  return 'ok';
};
rpcs.image_totals = () => [];
rpcs.auth_take = () => true; rpcs.auth_give = () => null;

const who = async (classId = 'ม.3/1') => ({ token: await signToken(classId), sid: await signToken('S:90001', 1) });
const uuid = () => crypto.randomUUID();
const make = async (extra: Record<string, unknown> = {}) => call({ action: 'make', req: uuid(), template: 'poster', text: 'โปสเตอร์วันวิทยาศาสตร์', ...(await who()), ...extra });
const jobs = () => tables.image_jobs ?? [];
function setup(over: Record<string, unknown> = {}, classId = 'ม.3/1') {
  reset(); sent.length = 0;
  plan = { ok: true, prompt: 'A science day poster with "วันวิทยาศาสตร์"' }; look = { ok: true }; flagText = flagImage = modDown = false; genFail = '';
  tables.students = [{ student_id: '90001', class_id: classId }];
  tables.image_settings = [{ id: 1, student_on: true, teacher_on: false, student_quality: 'low', student_per_day: 3, teacher_per_day: 10, cap_usd: 5, ...over }];
}
const gen = () => sent.filter((s) => s.url.includes('images/generations'));

test('นักเรียนสร้างรูปได้: ตรวจก่อนและหลัง เก็บไฟล์ คิดเงินตามจริง ไม่ส่งเลขประจำตัว', async () => {
  setup();
  const r = await make({ text: 'โปสเตอร์ของ 90001 ห้อง ม.3/1 เรื่องแยกขยะ' });
  assert.equal(r.status, 200, JSON.stringify(r)); assert.equal(r.image, IMG); assert.equal(r.left, 2);
  assert.equal(sent.filter((s) => s.url.includes('moderations')).length, 2);
  assert.ok(!JSON.stringify(sent.map((s) => s.body)).includes('90001'), 'เลขประจำตัวต้องไม่ถูกส่งออก');
  assert.ok(!JSON.stringify(sent.map((s) => s.body)).includes('ม.3/1'), 'รหัสห้องต้องไม่ถูกส่งออก');
  const g = gen()[0].body;
  assert.equal(g.model, 'gpt-image-2.5-flare'); assert.equal(g.quality, 'low'); assert.equal(g.moderation, 'auto'); assert.equal(g.size, '1024x1536');
  assert.equal(jobs()[0].status, 'done'); assert.equal(files.length, 1);
  assert.ok(jobs()[0].micro_usd >= 100 * 5 + 200 * 30, 'รวมค่ารูปจาก usage');
});

test('ปิดไว้ก่อน: สวิตช์ปิด ม.1 ครู และยังไม่ได้รัน migration ต้องไม่เรียก AI', async () => {
  setup({ student_on: false });
  assert.equal((await make()).error, 'off'); assert.equal(sent.length, 0);
  setup({}, 'ม.1/2');
  const r = await call({ action: 'make', req: uuid(), text: 'วาดแมว', ...(await who('ม.1/2')) });
  assert.equal(r.error, 'grade'); assert.equal(sent.length, 0);
  setup();
  tables.teachers = [{ code_id: 'AB12' }];
  assert.equal((await call({ action: 'make', req: uuid(), text: 'วาดแมว', ttoken: await signToken('T:AB12', 1) })).error, 'off');
  assert.equal(sent.length, 0);
  setup(); missing.add('image_settings');
  assert.equal((await make()).status, 503); assert.equal(sent.length, 0);
});

test('ครูใช้ GPT ชั่วคราวเมื่อเปิดสวิตช์ และไม่ส่งอะไรให้ Meta', async () => {
  setup({ teacher_on: true });
  tables.teachers = [{ code_id: 'AB12' }];
  const r = await call({ action: 'make', req: uuid(), text: 'ใบงานเศษส่วน', template: 'worksheet', ttoken: await signToken('T:AB12', 1) });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(gen()[0].url, 'https://api.openai.com/v1/images/generations'); assert.equal(gen()[0].body.model, 'gpt-image-2.5-flare');
  assert.ok(!sent.some((x) => String(x.url).includes('meta.ai')));
});

test('ทาง Muse ยังส่งคำสั่งถูกรูปแบบ ไว้สลับกลับเมื่อ Meta อนุญาต', async () => {
  let url = '', body: Record<string, unknown> = {};
  const f = (async (u: string, o: { body: string }) => { url = u; body = JSON.parse(o.body); return new Response(JSON.stringify({ data: [{ b64_json: '/9j/x' }] })); }) as unknown as typeof fetch;
  await generate(f, { provider: 'muse', key: 'test-only', prompt: 'p', size: '1024x1024', quality: 'low', user: 'u', ms: 1000 });
  assert.equal(url, 'https://api.meta.ai/v1/images/generations'); assert.equal(body.model, 'muse-image-2.0');
});

test('ครบโควตาและชนเพดานเงินแล้วหยุด', async () => {
  setup({ student_per_day: 1 });
  assert.equal((await make()).status, 200);
  assert.equal((await make()).error, 'limit');
  assert.equal(gen().length, 1);
  setup({ cap_usd: 0.01 });
  assert.equal((await make()).error, 'budget'); assert.equal(sent.length, 0);
});

test('เนื้อหาไม่ผ่านทุกด่าน = ไม่มีรูปส่งกลับ', async () => {
  setup(); assert.equal((await make({ text: 'ติดต่อ 0812345678 นะ' })).error, 'filter_contact'); assert.equal(sent.length, 0);
  setup(); plan = { ok: false }; let r = await make(); assert.equal(r.error, 'refused'); assert.equal(gen().length, 0); assert.equal(r.left, 3);
  setup(); flagText = true; r = await make(); assert.equal(r.error, 'refused'); assert.equal(gen().length, 0);
  setup(); genFail = 'blocked'; r = await make(); assert.equal(r.error, 'refused'); assert.equal(r.left, 3);
  for (const stage of ['moderation', 'haiku'] as const) {
    setup(); if (stage === 'moderation') flagImage = true; else look = { ok: false };
    r = await make();
    assert.equal(r.error, 'refused', stage); assert.equal(r.image, undefined); assert.equal(files.length, 0);
    assert.equal(jobs()[0].status, 'blocked'); assert.ok(jobs()[0].micro_usd > 0); assert.equal(r.left, 2, 'จ่ายเงินแล้วจึงนับโควตา');
  }
  setup(); modDown = true; r = await make(); assert.equal(r.error, 'unavailable'); assert.equal(r.image, undefined); assert.equal(gen().length, 0);
});

test('ผู้ให้บริการล้มไม่นับโควตา · หมดเวลาระหว่างสร้างนับยอดจองเป็นค่าใช้จ่าย', async () => {
  setup(); genFail = '500'; let r = await make();
  assert.equal(r.error, 'unavailable'); assert.equal(r.left, 3); assert.ok(jobs()[0].micro_usd < 1000);
  setup(); genFail = 'timeout'; r = await make();
  assert.equal(r.left, 3); assert.ok(jobs()[0].micro_usd >= 20_000);
});

test('ส่งรหัสคำขอซ้ำได้รูปเดิม ไม่สร้างใหม่ · รูปของคนอื่นดูและรายงานไม่ได้ · หมดอายุถูกลบ', async () => {
  setup(); const req = uuid();
  await make({ req });
  const again = await make({ req });
  assert.equal(again.status, 200); assert.ok(again.image); assert.equal(gen().length, 1);
  tables.students.push({ student_id: '90002', class_id: 'ม.3/1' });
  const other = { token: await signToken('ม.3/1'), sid: await signToken('S:90002', 1) };
  assert.equal((await call({ action: 'get', req, ...other })).status, 404);
  assert.equal((await call({ action: 'report', req, ...other })).status, 404);
  assert.equal((await call({ action: 'report', req, reason: 'ไม่เหมาะสม', text: 'โปสเตอร์', ...(await who()) })).ok, true);
  assert.ok(jobs()[0].reported_at && Date.parse(jobs()[0].expires_at) > Date.now() + 20 * 86_400_000);
  jobs()[0].expires_at = '2000-01-01T00:00:00.000Z';
  await call({ action: 'quota', ...(await who()) });
  assert.equal(files.length, 0); assert.equal(jobs()[0].path, null);
});

test('แอดมิน: เปิดปิดสวิตช์ ตั้งตัวเลขนอกช่วงไม่ได้ ไม่ส่งค่าคีย์', async () => {
  setup();
  assert.equal((await call({ action: 'admin_get', password: 'ผิด' })).status, 401);
  const a = { password: 'รหัสทดสอบ' };
  assert.equal((await call({ action: 'admin_set', cap_usd: 1000, ...a })).error, 'cap_usd');
  const r = await call({ action: 'admin_set', student_on: false, student_quality: 'medium', cap_usd: 3, ...a });
  assert.equal(r.settings.student_on, false); assert.equal(r.settings.student_quality, 'medium');
  assert.deepEqual(r.keys, { OPENAI_API_KEY: true, META_MODEL_API_KEY: true });
  assert.ok(!JSON.stringify(r).includes('test-only'));
});

test('แอดมินทดลองได้ตอนปิดสวิตช์ทั้งสองฝั่ง: ใช้ GPT เท่านั้น ต้องมีรหัส และหยุดที่เพดาน', async () => {
  const off = { student_on: false, teacher_on: false };
  const test1 = (password: string) => call({ action: 'admin_test', req: uuid(), template: 'illustration', text: 'ภาพวัฏจักรน้ำ', password });
  setup(off);
  assert.equal((await test1('ผิด')).status, 401); assert.equal(sent.length, 0);
  const r = await test1('รหัสทดสอบ');
  assert.equal(r.status, 200, JSON.stringify(r)); assert.equal(r.image, IMG); assert.ok(r.micro > 0);
  assert.equal(gen()[0].url, 'https://api.openai.com/v1/images/generations');
  assert.equal(jobs()[0].role, 'admin');
  assert.equal(sent.filter((s) => s.url.includes('moderations')).length, 2);
  setup({ ...off, cap_usd: 0.01 });
  assert.equal((await test1('รหัสทดสอบ')).error, 'budget'); assert.equal(sent.length, 0);
});

test('ตัวหนังสือในรูปบังคับเป็นภาษาไทย เว้นแต่ขอเป็นอังกฤษ', async () => {
  setup(); plan = { ok: true, prompt: 'A fraction worksheet headed “ใบงานเศษส่วน”' };
  await make({ template: 'worksheet' });
  assert.match(String(gen()[0].body.prompt), /ใบงานเศษส่วน.*No English words/s);
  const rewrite = sent[0].body;
  assert.match(String(rewrite.system), /Write in English only/);
  setup(); plan = { ok: true, prompt: 'An English vocabulary sheet', english: true };
  await make({ template: 'worksheet' });
  assert.ok(!String(gen()[0].body.prompt).includes('No English words'));
});

test('ตัวช่วย: คิดเงินจาก usage และเกณฑ์ตรวจเข้มกว่าค่าเริ่มต้น', () => {
  assert.equal(gptMicro({ output_tokens: 196, input_tokens_details: { text_tokens: 50, image_tokens: 0 } }, 9), 50 * 5 + 196 * 30);
  assert.equal(gptMicro(undefined, 9), 9);
  assert.equal(flaggedBy([{ flagged: false, category_scores: { sexual: 0.3 } }]), true);
  assert.equal(flaggedBy([{ flagged: false, category_scores: { sexual: 0.01, violence: 0.1 } }]), false);
});
