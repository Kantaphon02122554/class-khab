// ใช้ในเทสต์เท่านั้น (ไม่มีฟังก์ชันไหน import): ฐานข้อมูลปลอมในหน่วยความจำ + โหลด handler ของฟังก์ชันจริง
import { registerHooks } from 'node:module';

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
export const tables: Record<string, Row[]> = {};
export const rpcs: Record<string, (args: Row) => unknown> = {};
export const env: Record<string, string> = { TOKEN_SECRET: 'test-secret', SUPABASE_URL: 'http://db', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
export const missing = new Set<string>();   // ตารางที่ยังไม่มี (จำลองว่ายังไม่ได้รัน migration)
export const files: string[] = [];

export function reset(): void {
  for (const k of Object.keys(tables)) delete tables[k];
  missing.clear(); files.length = 0;
}

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op = 'select', payload: Row[] = [], head = false, count = false, conflict: string[] = [], ignore = false, limit = 0, returning = false, desc: [string, boolean] | null = null;
  const run = () => {
    if (missing.has(table)) return { data: null, count: null, error: { code: '42P01', message: 'relation does not exist' } };
    const all = (tables[table] ||= []);
    if (op === 'insert' || op === 'upsert') {
      const out: Row[] = [];
      for (const p of payload) {
        const old = op === 'upsert' && conflict.length ? all.find((r) => conflict.every((c) => r[c] === p[c])) : null;
        if (old) { if (!ignore) { Object.assign(old, p); out.push(old); } continue; }
        const row = { id: all.length + 1, created_at: new Date().toISOString(), ...p }; all.push(row); out.push(row);
      }
      return { data: out, count: out.length, error: null };
    }
    let hit = all.filter((r) => filters.every((f) => f(r)));
    if (op === 'update') { hit.forEach((r) => Object.assign(r, payload[0])); return { data: returning ? hit : null, count: hit.length, error: null }; }
    if (op === 'delete') { hit.forEach((r) => all.splice(all.indexOf(r), 1)); return { data: returning ? hit : null, count: hit.length, error: null }; }
    if (desc) { const [c, d] = desc; hit = [...hit].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (d ? -1 : 1)); }
    const n = hit.length;
    if (limit) hit = hit.slice(0, limit);
    return { data: head ? null : hit, count: count ? n : null, error: null };
  };
  const single = () => { const r = run(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }); };
  // deno-lint-ignore no-explicit-any
  const q: any = {
    select: (_c?: string, o?: { head?: boolean; count?: string }) => { if (op !== 'select') returning = true; head = !!o?.head; count = !!o?.count; return q; },
    insert: (p: Row | Row[]) => { op = 'insert'; payload = [p].flat(); return q; },
    upsert: (p: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => { op = 'upsert'; payload = [p].flat(); conflict = (o?.onConflict ?? '').split(',').filter(Boolean); ignore = !!o?.ignoreDuplicates; return q; },
    update: (p: Row) => { op = 'update'; payload = [p]; return q; },
    delete: () => { op = 'delete'; return q; },
    eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
    neq: (c: string, v: unknown) => { filters.push((r) => r[c] !== v); return q; },
    in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
    is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q; },
    not: () => q, or: () => q, ilike: () => q,
    gt: (c: string, v: string) => { filters.push((r) => r[c] > v); return q; },
    gte: (c: string, v: string) => { filters.push((r) => r[c] >= v); return q; },
    lt: (c: string, v: string) => { filters.push((r) => r[c] < v); return q; },
    lte: (c: string, v: string) => { filters.push((r) => r[c] <= v); return q; },
    order: (c: string, o?: { ascending?: boolean }) => { desc ||= [c, o?.ascending === false]; return q; },
    limit: (n: number) => { limit = n; return q; },
    range: () => q,
    maybeSingle: single, single,
    then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
  };
  return q;
}

export const db = {
  from: query,
  rpc: async (name: string, args: Row = {}) => (name in rpcs ? { data: await rpcs[name](args), error: null } : { data: null, error: { code: 'PGRST202', message: 'no function ' + name } }),
  storage: {
    from: (bucket: string) => ({
      createSignedUploadUrl: async (p: string) => ({ data: { signedUrl: `http://s/${bucket}/${p}?upload` }, error: null }),
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `http://s/${bucket}/${p}?sig` }, error: null }),
      createSignedUrls: async (l: string[]) => ({ data: l.map((p) => ({ path: p, signedUrl: `http://s/${bucket}/${p}?sig`, error: null })), error: null }),
      upload: async (p: string) => { files.push(bucket + '/' + p); return { data: { path: p }, error: null }; },
      download: async (p: string) => (files.includes(bucket + '/' + p) ? { data: new Blob([new Uint8Array([255, 216, 255, 1])]), error: null } : { data: null, error: { message: 'not found' } }),
      move: async (a: string, b: string) => { const i = files.indexOf(bucket + '/' + a); if (i < 0) return { data: null, error: { message: 'not found' } }; files[i] = bucket + '/' + b; return { data: {}, error: null }; },
      remove: async (l: string[]) => { for (const p of l) files.splice(files.indexOf(bucket + '/' + p) >>> 0, 1); return { data: [], error: null }; },
    }),
  },
};

// โหลดฟังก์ชันจริง แล้วคืนตัวเรียกแบบ POST JSON · ต้องเรียกครั้งเดียวต่อไฟล์เทสต์
export async function load(path: URL): Promise<(body: unknown, headers?: Record<string, string>) => Promise<Row>> {
  // deno-lint-ignore no-explicit-any
  const g = globalThis as any;
  let handler!: (r: Request) => Promise<Response>;
  g.__db = db;
  const realFetch = g.fetch;   // รายการบัญชีที่ถูกตัด (_shared/token.ts อ่านผ่าน REST) มาจากตารางปลอมเดียวกัน
  g.fetch = async (u: string, o?: unknown) => (String(u).includes('/rest/v1/token_cuts')
    ? new Response(JSON.stringify(tables.token_cuts ?? []), { status: missing.has('token_cuts') ? 404 : 200 })
    : realFetch(u, o));
  g.Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } };
  g.EdgeRuntime = { waitUntil: () => {} };
  registerHooks({
    resolve: (s, c, next) => (s.startsWith('npm:@supabase/') || s.startsWith('https://esm.sh/@supabase/') || s.startsWith('jsr:@supabase/')
      ? { url: 'data:text/javascript,export const createClient = () => globalThis.__db;', shortCircuit: true }
      : s.startsWith('npm:web-push') ? { url: 'data:text/javascript,export default { setVapidDetails() {}, sendNotification: async (...a) => globalThis.__push?.(...a) ?? {} };', shortCircuit: true }
      : next(s, c)),
  });
  await import(path.href);
  return async (body, headers = {}) => {
    const r = await handler(new Request('http://x', { method: 'POST', headers, body: JSON.stringify(body) }));
    const text = await r.text();
    let j: Row = {}; try { j = JSON.parse(text); } catch { j = { text }; }
    return { status: r.status, ...j };
  };
}
