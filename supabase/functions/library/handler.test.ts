// เรียก handler จริงด้วยฐานข้อมูลปลอม
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { okLink } from './rules.ts';

const rows: Record<string, unknown>[] = [];
type F = [string, string, unknown];
// query builder ปลอมแบบเก็บตัวกรอง แล้วคำนวณจาก rows
function query(table: string) {
  const f: F[] = [];
  let op = 'select', payload: Record<string, unknown> = {}, head = false;
  const match = (r: Record<string, unknown>) => f.every(([k, col, v]) => (k === 'eq' ? r[col] === v : k === 'neq' ? r[col] !== v : true));
  const run = () => {
    if (table === 'teachers') return { data: { name: 'นายทดสอบ ระบบ' }, error: null };
    if (table === 'students') return { data: f[0][2] === '90001' ? { class_id: 'ม.6/1' } : null, error: null };
    if (op === 'insert') { rows.push({ id: rows.length + 1, status: 'pending', ...payload }); return { error: null }; }
    const hit = rows.filter(match);
    if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { error: null }; }
    if (op === 'delete') { hit.forEach((r) => rows.splice(rows.indexOf(r), 1)); return { error: null }; }
    return head ? { count: hit.length, error: null } : { data: hit, error: null };
  };
  // deno-lint-ignore no-explicit-any
  const q: any = {
    select: (_c: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
    insert: (p: Record<string, unknown>) => { op = 'insert'; payload = p; return q; },
    update: (p: Record<string, unknown>) => { op = 'update'; payload = p; return q; },
    delete: () => { op = 'delete'; return q; },
    eq: (c: string, v: unknown) => { f.push(['eq', c, v]); return q; },
    neq: (c: string, v: unknown) => { f.push(['neq', c, v]); return q; },
    gte: () => q, order: () => q, limit: () => q,
    maybeSingle: () => Promise.resolve(run()),
    then: (ok: (v: unknown) => void) => ok(run()),
  };
  return q;
}
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
g.__db = { from: query, rpc: async (n: string) => ({ data: n === 'auth_take', error: null }) };

const enc = new TextEncoder(), salt = new Uint8Array(16), hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
const pkey = await crypto.subtle.importKey('raw', enc.encode('รหัสทดสอบ'), 'PBKDF2', false, ['deriveBits']);
const env: Record<string, string> = {
  TOKEN_SECRET: 'test-secret',
  ADMIN_HASH: hex(salt) + ':' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, pkey, 256)),
};
let handler: (r: Request) => Promise<Response>;
g.Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } };
registerHooks({
  resolve: (s, c, next) => (s.startsWith('npm:@supabase/') ? { url: 'data:text/javascript,export const createClient = () => globalThis.__db;', shortCircuit: true } : next(s, c)),
});
await import('./index.ts');
const { signToken } = await import('../_shared/token.ts');
const post = async (body: unknown) => {
  const r = await handler(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
  return { status: r.status, ...(await r.json()) };
};

test('ลิงก์: https จากเว็บที่อนุญาตเท่านั้น', () => {
  assert.ok(okLink('https://drive.google.com/file/d/abc'));
  assert.ok(okLink('https://www.youtube.com/watch?v=abc'));
  for (const bad of ['http://drive.google.com/x', 'https://evil.com/drive.google.com', 'https://drive.google.com.evil.com/x', 'https://a:b@drive.google.com/x', 'https://drive.google.com:8443/x', 'javascript:alert(1)', '', 5]) assert.equal(okLink(bad), null);
});

test('ต้องเข้าด้วยอีเมลโรงเรียนหรือเป็นครู · ส่งแล้วยังไม่ขึ้นจนแอดมินอนุมัติ · ไม่คืน owner', async () => {
  rows.length = 0;
  const sid = await signToken('S:90001'), other = await signToken('S:90009'), room = await signToken('ม.6/1'), ttoken = await signToken('T:AB12');
  const sheet = { action: 'submit', subject: 'ฟิสิกส์', level: 4, title: 'สรุปแรงและการเคลื่อนที่', link: 'https://drive.google.com/file/d/abc' };
  for (const who of [{}, { sid: room }, { sid: other }, { token: room }]) assert.equal((await post({ ...sheet, ...who })).status, 401);
  assert.equal((await post({ ...sheet, sid })).ok, true);
  assert.equal((await post({ ...sheet, ttoken })).error, 'dup');
  assert.equal((await post({ action: 'list', sid })).items.length, 0);
  assert.equal((await post({ action: 'queue', password: 'ผิด' })).status, 401);
  const q = await post({ action: 'queue', password: 'รหัสทดสอบ' });
  assert.equal(q.pending.length, 1);
  assert.equal((await post({ action: 'review', password: 'รหัสทดสอบ', id: q.pending[0].id, ok: true })).ok, true);
  assert.equal((await post({ action: 'list', sid })).items.length, 1);
});

test('จำกัดจำนวนรอตรวจต่อคน · ลบได้เฉพาะของตัวเอง · วิชา/ชั้น/หัวข้อต้องถูก', async () => {
  rows.length = 0;
  const sid = await signToken('S:90001'), ttoken = await signToken('T:AB12');
  const mk = (n: number) => ({ action: 'submit', sid, subject: 'เคมี', level: 0, title: 'ชีทที่ ' + n, link: 'https://docs.google.com/d/' + n });
  for (let n = 0; n < 5; n++) assert.equal((await post(mk(n))).ok, true);
  assert.equal((await post(mk(9))).error, 'rate');
  assert.equal((await post({ action: 'delete', ttoken, id: 1 })).ok, true);
  assert.equal(rows.length, 5, 'ครูคนอื่นลบของนักเรียนไม่ได้');
  assert.equal((await post({ action: 'delete', sid, id: 1 })).ok, true);
  assert.equal(rows.length, 4);
  for (const bad of [{ subject: 'วิชาแปลก' }, { level: 7 }, { title: 'a' }, { title: 'ไลน์ไอดี abc' }, { link: 'https://example.com/a' }]) assert.equal((await post({ ...mk(20), ttoken, sid: undefined, ...bad })).ok, false, JSON.stringify(bad));
});
