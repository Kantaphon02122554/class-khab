import test from 'node:test';
import assert from 'node:assert/strict';

const env: Record<string, string> = { SUPABASE_URL: 'http://db', SUPABASE_SERVICE_ROLE_KEY: 'service-key-value', SUPABASE_ANON_KEY: 'anon' };
// deno-lint-ignore no-explicit-any
(globalThis as any).Deno = { env: { get: (k: string) => env[k] } };
const jwt = (role: string, sig: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.${sig}`;
const asked: string[] = [];
globalThis.fetch = (async (_u: string, o: RequestInit) => {
  const t = (o.headers as Record<string, string>).Authorization.slice(7);
  asked.push(t);
  return new Response('false', { status: t.endsWith('.good') ? 200 : 401 });
}) as typeof fetch;
const { isServiceRole } = await import('./auth.ts');
const req = (t: string) => new Request('http://x', { headers: t ? { Authorization: 'Bearer ' + t } : {} });

test('คีย์ตรงผ่านทันที · โทเค็นต้องให้ฐานข้อมูลยืนยันลายเซ็น', async () => {
  assert.equal(await isServiceRole(req('service-key-value')), true);
  assert.equal(asked.length, 0);
  assert.equal(await isServiceRole(req(jwt('service_role', 'good'))), true);
  assert.equal(await isServiceRole(req(jwt('service_role', 'forged'))), false);
  assert.equal(await isServiceRole(req(jwt('anon', 'good'))), false);
  assert.equal(await isServiceRole(req('')), false);
});
