// เรียกฟังก์ชัน tutor จริงทั้ง 3 บทบาท โดยใช้ฐานข้อมูลและ AI ปลอม (ไม่ต่อเน็ต)
// รัน: node --test supabase/functions/tutor/handler.test.ts   (node 24 ขึ้นไป)
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('npm:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient=()=>globalThis.__db', shortCircuit: true };
    return next(spec, ctx);
  },
});

// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const enc = new TextEncoder(), hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const salt = new Uint8Array(16).fill(7);
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
const env: Record<string, string> = {
  TOKEN_SECRET: 'test-only', ANTHROPIC_API_KEY: 'test-only',
  ADMIN_HASH: hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256)),
};

// ฐานข้อมูลปลอม: ทุกคำสั่งบนตารางคืนค่าตาม rows · rpc คืนค่าตาม rpcs
const rows: Record<string, unknown> = {}, rpcs: Record<string, unknown> = {}, log: string[] = [];
const query = (result: (byIn: boolean) => unknown) => {
  let byIn = false;   // .in(...) = ค้นทะเบียนหลายเลข
  const q: unknown = new Proxy({}, { get: (_t, p) => (p === 'then' ? (ok: (v: unknown) => void) => ok({ data: result(byIn), error: null, count: 0 }) : () => { if (p === 'in') byIn = true; return q; }) });
  return q;
};
g.__db = {
  from: (t: string) => query((byIn) => rows[byIn && t === 'students' ? 'students_in' : t] ?? null),
  rpc: (name: string) => { log.push(name); return query(() => rpcs[name] ?? null); },
};

let handler: (req: Request) => Promise<Response>;
g.Deno = { env: { get: (k: string) => env[k] }, serve: (f: typeof handler) => { handler = f; } };

const sent: { system: { text: string }[]; messages: { role: string; content: unknown }[]; tool_choice?: unknown; max_tokens: number }[] = [];
let replies: unknown[] = [];
g.fetch = (_url: string, o: { body: string }) => {
  sent.push(JSON.parse(o.body));
  const r = replies.shift();
  return Promise.resolve(r ? new Response(JSON.stringify(r)) : new Response('', { status: 500 }));
};
const say = (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } });
const call = (name: string) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u' + sent.length + name, name, input: {} }], usage: {} });

await import('./index.ts');
const { signToken } = await import('../_shared/token.ts');
const post = async (body: unknown) => {
  const res = await handler(new Request('http://x/tutor', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const reset = () => { sent.length = 0; log.length = 0; replies = []; rpcs.tutor_reserve = 'ok'; };

test('นักเรียน: ถามได้ คิดเงินตามบทบาท และคำถามของคนที่ไม่ได้ล็อกอินถูกปฏิเสธ', async () => {
  reset();
  rows.students = { class_id: 'ม.3/1' };
  const body = { action: 'ask', token: await signToken('ม.3/1'), sid: await signToken('S:90001', 1), question: 'แรงเสียดทานคืออะไร' };
  replies = [say('คำตอบ')];
  const r = await post(body);
  assert.equal(r.status, 200); assert.equal(r.answer, 'คำตอบ');
  assert.ok(log.includes('tutor_reserve') && log.includes('ai_charge_role'));
  assert.ok(!JSON.stringify(sent[0]).includes('90001'), 'เลขประจำตัวต้องไม่ถูกส่งให้ AI');
  assert.equal((await post({ ...body, sid: 'x.y' })).status, 401);
});

test('ครู: ร่างประกาศ ออกข้อสอบ สรุปงานค้าง · โทเค็นห้องใช้แทนครูไม่ได้', async () => {
  reset();
  rows.teachers = { code_id: 'AB12' };
  const ttoken = await signToken('T:AB12', 1);
  replies = [say('{"title":"ส่งงาน","body":"วันศุกร์"}')];
  const d = await post({ action: 'draft', ttoken, kind: 'homework', points: 'ส่งใบงานวันศุกร์' });
  assert.deepEqual(d.draft, { title: 'ส่งงาน', body: 'วันศุกร์' });
  replies = [say('{"questions":[{"q":"สองบวกสอง","o":["3","4"],"a":1}]}')];
  const q = await post({ action: 'quiz', ttoken, n: 5, material: 'การบวกเลขพื้นฐานสำหรับทบทวนก่อนสอบ '.repeat(3) });
  assert.equal(q.questions.length, 1); assert.equal(sent[1].max_tokens, 3000);
  log.length = 0;
  rpcs.teacher_missing = [{ id: 1, missing: ['90001'] }];
  const before = sent.length;
  assert.equal((await post({ action: 'missing', ttoken })).items.length, 1);
  assert.equal(sent.length, before, 'สรุปงานค้างต้องไม่เรียก AI');
  assert.equal((await post({ action: 'quota', ttoken: await signToken('ม.3/1') })).status, 401);
});

test('ครู: AI ตอบอ่านไม่ได้ = ไม่คืนโควตา (เสียค่าเรียกแล้ว) · เรียกไม่สำเร็จ = คืน', async () => {
  reset();
  const ttoken = await signToken('T:AB12', 1), body = { action: 'draft', ttoken, points: 'ส่งใบงานวันศุกร์' };
  replies = [say('ไม่ใช่ json')];
  assert.equal((await post(body)).status, 502);
  assert.ok(!log.includes('tutor_refund'));
  replies = [];
  assert.equal((await post(body)).status, 503);
  assert.ok(log.includes('tutor_refund'));
});

test('แอดมิน: รหัสผิดเข้าไม่ได้ · เครื่องมือคืนแต่ตัวเลข · เรียกเครื่องมือได้ไม่เกิน 3 รอบ', async () => {
  reset();
  assert.equal((await post({ action: 'ask', password: 'ผิด', question: 'ระบบเป็นยังไง' })).status, 401);
  assert.equal(sent.length, 0);
  rpcs.admin_rooms = [{ class: 'ม.3/1', push: 2, has_pw: true }];
  replies = [call('admin_rooms'), call('drop_table'), call('admin_rooms'), say('มี 1 ห้อง')];
  const r = await post({ action: 'ask', password: 'รหัสทดสอบ', question: 'กี่ห้อง ติดต่อ a@b.com 90001' });
  assert.equal(r.answer, 'มี 1 ห้อง'); assert.equal(sent.length, 4);
  assert.deepEqual(sent[3].tool_choice, { type: 'none' });
  const all = JSON.stringify(sent);
  assert.ok(!all.includes('ม.3/1') && !all.includes('a@b.com') && !all.includes('90001'));
  assert.ok(all.includes('"is_error":true'));
  assert.ok(!log.includes('drop_table'), 'ชื่อเครื่องมือที่ไม่รู้จักต้องไม่ถูกเรียกเป็น RPC');
});

test('แอดมิน: ดูและปิดรายการคำตอบที่ถูกรายงาน ต้องใช้รหัสแอดมิน', async () => {
  reset();
  assert.equal((await post({ action: 'reports', password: 'ผิด' })).status, 401);
  assert.equal((await post({ action: 'done', password: 'ผิด', id: 1 })).status, 401);
  const list = await post({ action: 'reports', password: 'รหัสทดสอบ' });
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.items));
  assert.equal((await post({ action: 'done', password: 'รหัสทดสอบ', id: 1 })).status, 200);
  assert.equal((await post({ action: 'done', password: 'รหัสทดสอบ', id: '1 or 1' })).status, 400);
  assert.equal(sent.length, 0);
});

test('นักเรียน: เลขของตัวเองและของเพื่อนไม่ไปถึง AI (ทั้งคำถามและประวัติ) เลขในโจทย์ยังอยู่', async () => {
  reset();
  rows.students = { class_id: 'ม.3/1' };
  rows.students_in = [{ student_id: '90002' }];
  const token = await signToken('ม.3/1'), sid = await signToken('S:90001');
  replies = [say('ได้เลย')];
  const r = await post({ action: 'ask', token, sid, question: 'เพื่อน 90002 กับฉัน 90001 ฝากเงิน 50000 บาท ได้ดอกเท่าไร', history: [{ r: 'u', t: 'เบอร์เพื่อน 081-234-5678 เลข 90002' }, { r: 'a', t: 'ครับ 90002' }] });
  assert.equal(r.ok, true);
  const out = JSON.stringify(sent[0].messages);
  assert.ok(!/90001|90002|081-234/.test(out), out);
  assert.ok(out.includes('50000'));
  rows.students_in = undefined;
});
