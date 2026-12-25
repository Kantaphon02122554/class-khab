// เรียกฟังก์ชัน game-ai จริง โดยใช้ฐานข้อมูลและ AI ปลอม (ไม่ต่อเน็ต) · เน้นรูปอ้างอิงที่แนบมากับคำสั่ง
// รัน: node --test supabase/functions/game-ai/handler.test.ts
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
const env: Record<string, string> = { TOKEN_SECRET: 'test-only', ANTHROPIC_API_KEY: 'test-only' };
const ID = '11111111-1111-1111-1111-111111111111';
const rows: Record<string, unknown> = {}, ops: { table: string; calls: unknown[][] }[] = [], rpcs: { name: string; a: Record<string, unknown> }[] = [];
const query = (result: () => unknown, calls: unknown[][] = []) => {
  const q: unknown = new Proxy({}, { get: (_t, p) => (p === 'then' ? (ok: (v: unknown) => void) => ok({ data: result(), error: null }) : (...a: unknown[]) => { calls.push([p, ...a]); return q; }) });
  return q;
};
g.__db = {
  from: (t: string) => { const calls: unknown[][] = []; ops.push({ table: t, calls }); return query(() => rows[t] ?? null, calls); },
  rpc: (name: string, a: Record<string, unknown> = {}) => { rpcs.push({ name, a }); return query(() => (name === 'game_reserve' ? 7 : name === 'game_set_code' ? false : true)); },
};
let handler: (req: Request) => Promise<Response>;
g.Deno = { env: { get: (k: string) => env[k] }, serve: (f: typeof handler) => { handler = f; } };

type Block = { type: string; text?: string; source?: { media_type: string; data: string } };
const sent: { system: unknown; messages: { role: string; content: string | Block[] }[] }[] = [];
let replies: string[] = [];
g.fetch = (_u: string, o: { body: string }) => {
  sent.push(JSON.parse(o.body));
  return Promise.resolve(new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: replies.shift() ?? 'อยากได้แบบไหนครับ' }], usage: { input_tokens: 2500, output_tokens: 20 } })));
};

await import('./index.ts');
const { signToken } = await import('../_shared/token.ts');

// JPEG ปลอม: หัว JFIF แล้วตามด้วยข้อมูลภาพ
const jpeg = (size = 2000, marker = 0xe0) => Buffer.from([0xff, 0xd8, 0xff, marker, 0, 4, 0, 0, 0xff, 0xda, ...new Array(size).fill(1)]).toString('base64');
const reset = (game: Record<string, unknown> = {}) => {
  ops.length = 0; rpcs.length = 0; sent.length = 0; replies = [];
  rows.students = { class_id: 'ม.3/1' };
  rows.games = { id: ID, owner: '90001', title: 'เกมทดสอบ', kind: '2d', code: null, notes: '', scene: null, status: 'draft', last_in_tokens: 0, ...game };
  rows.game_messages = [];
  rows.game_settings = { enabled: true, per_user_micro: 100_000, monthly_cap_micro: 1_000_000, max_games_per_user: 10 };
};
const chat = async (extra: Record<string, unknown>) => {
  const res = await handler(new Request('http://x/game-ai', { method: 'POST', body: JSON.stringify({ action: 'chat', id: ID, token: await signToken('ม.3/1'), sid: await signToken('S:90001', 1), ...extra }) }));
  return { status: res.status, ...(await res.json()) };
};
const lastContent = (i = 0) => sent[i].messages.at(-1)!.content;
const reserved = () => rpcs.find((r) => r.name === 'game_reserve')?.a.p_hold as number;
const saved = () => ops.filter((o) => o.table === 'game_messages').flatMap((o) => o.calls).filter((c) => c[0] === 'insert').flatMap((c) => c[1] as { content: string }[]);

test('แนบรูป: AI ได้รูปคู่กับข้อความ ยอดจองไม่พองตาม base64 และไม่บันทึกรูป', async () => {
  reset();
  const image = jpeg(280_000);
  const r = await chat({ message: 'ทำเกมเก็บของแบบในรูป', image });
  assert.equal(r.status, 200);
  const c = lastContent() as Block[];
  assert.deepEqual(c.map((b) => b.type), ['image', 'text']);
  assert.equal(c[0].source!.data, image); assert.equal(c[0].source!.media_type, 'image/jpeg');
  assert.ok(c[1].text!.includes('ทำเกมเก็บของแบบในรูป'));
  assert.ok(JSON.stringify(sent[0].system).includes('REFERENCE IMAGE'));
  // MAX_OUT 12000 × 0.5 = 6000 · ส่วนขาเข้าต้องเป็นหลักพัน ไม่ใช่หลักหมื่น
  assert.ok(reserved() < 9000, String(reserved()));
  assert.equal(saved()[0].content, '[แนบรูป] ทำเกมเก็บของแบบในรูป');
  assert.ok(!JSON.stringify(ops).includes(image.slice(0, 200)));
});

test('แนบรูปอย่างเดียวไม่พิมพ์: ใช้คำสั่งตั้งต้น', async () => {
  reset();
  const r = await chat({ message: '', image: jpeg() });
  assert.equal(r.status, 200);
  assert.ok((lastContent() as Block[])[1].text!.includes('ใช้รูปนี้เป็นแบบอ้างอิง'));
});

test('รูปเสีย ใหญ่เกิน หรือมี EXIF: ปฏิเสธก่อนจองงบและไม่เรียก AI', async () => {
  for (const [image, error] of [['ไม่ใช่รูป', 'image'], [jpeg(400_000), 'image_big'], [jpeg(2000, 0xe1), 'image'], [Buffer.from('PNG!').toString('base64'), 'image'], [123, 'image']] as const) {
    reset();
    const r = await chat({ message: 'ทำเกม', image });
    assert.equal(r.status, 422); assert.equal(r.error, error); assert.ok(r.message);
    assert.equal(rpcs.length, 0); assert.equal(sent.length, 0);
  }
});

test('บีบอัดแชตก่อนตอบ: รูปยังไปกับคำสั่งรอบนี้', async () => {
  reset({ last_in_tokens: 50_000 });
  rows.game_messages = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, role: i % 2 ? 'a' : 'u', content: 'ข้อความ ' + i }));
  replies = ['บันทึกเกม: เกมเก็บดาว'];
  const r = await chat({ message: 'เปลี่ยนตัวละครตามรูป', image: jpeg() });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 2);
  assert.ok(!JSON.stringify(sent[0]).includes('base64'));
  assert.equal((lastContent(1) as Block[])[0].type, 'image');
});

test('เกมในแผนที่แนบรูปได้', async () => {
  reset({ kind: 'map' });
  const r = await chat({ message: 'ทำเกมตามรูป', image: jpeg() });
  assert.equal(r.status, 200);
  assert.equal((lastContent() as Block[])[0].type, 'image');
  const sys = JSON.stringify(sent[0].system);
  assert.ok(sys.includes('do not write any drawing code'));
  assert.ok(!sys.includes('canvas, CSS or inline SVG'));   // แผนที่ห้ามโค้ดวาด
  assert.ok(sys.includes('[แนบรูป] in an earlier message'));
});

test('ไม่แนบรูป: ส่งเป็นข้อความเหมือนเดิม ไม่มีกฎรูป', async () => {
  reset();
  const r = await chat({ message: 'ทำเกมเก็บดาว' });
  assert.equal(r.status, 200);
  assert.equal(typeof lastContent(), 'string');
  assert.ok(!JSON.stringify(sent[0].system).includes('REFERENCE IMAGE'));
  assert.equal(saved()[0].content, 'ทำเกมเก็บดาว');
});
