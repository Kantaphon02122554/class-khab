const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => {
  const p = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
};
async function key() {
  const secret = Deno.env.get('TOKEN_SECRET');
  if (!secret) throw new Error('missing TOKEN_SECRET');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// แอดมินตัดการเข้าสู่ระบบรายบัญชีได้: ตาราง token_cuts เก็บเลขรุ่นต่อบัญชี (S:เลขประจำตัว / T:รหัสครู) โทเค็นรุ่นเก่ากว่าใช้ไม่ได้
// ไม่มีเลขรุ่นในโทเค็น = 0 · ยังไม่มีตารางหรืออ่านไม่ได้ = ใช้รายการล่าสุดที่เคยอ่านได้ (ครั้งแรกคือว่าง ไม่มีใครหลุด)
const CUT_TTL_MS = 300_000;
let cuts = new Map<string, number>(), cutsAt = 0, loading: Promise<Map<string, number>> | null = null;
function loadCuts(force = false): Promise<Map<string, number>> {
  if (!force && loading) return loading;   // คำขอที่มาพร้อมกันรอผลชุดเดียวกัน
  if (!force && Date.now() - cutsAt < CUT_TTL_MS) return Promise.resolve(cuts);
  const p = fetchCuts();
  loading = p;
  return p.finally(() => { if (loading === p) loading = null; });
}
async function fetchCuts(): Promise<Map<string, number>> {
  const url = Deno.env.get('SUPABASE_URL'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !service) return cuts;
  cutsAt = Date.now();
  try {
    const r = await fetch(url + '/rest/v1/token_cuts?select=account,ver&order=cut_at.desc&limit=1000', { headers: { apikey: service, Authorization: 'Bearer ' + service }, signal: AbortSignal.timeout(2500) });
    if (r.ok) cuts = new Map((await r.json() as { account: string; ver: number }[]).map((x) => [x.account, x.ver]));
    else if (r.status !== 404) { console.error('token cuts', r.status); cutsAt = Date.now() - CUT_TTL_MS + 10_000; }
  } catch (e) { console.error('token cuts', (e as Error).name); cutsAt = Date.now() - CUT_TTL_MS + 10_000; }
  return cuts;
}
// อ่านรายการใหม่ทันที (ใช้ก่อนออกสิทธิ์ที่อยู่ยาว เช่นตั๋วแชท) ไม่รอรอบ 5 นาที
export const refreshCuts = () => loadCuts(true);
const isAccount = (c: string) => c.startsWith('S:') || c.startsWith('T:');
const stillValid = async (c: string, v: unknown) => ((await loadCuts()).get(c) ?? 0) <= (typeof v === 'number' ? v : 0);

export async function signToken(classId: string, days?: number): Promise<string> {
  const ver = isAccount(classId) ? (await loadCuts(true)).get(classId) ?? 0 : 0;
  const body = { c: classId, ...(days ? { e: Math.floor(Date.now() / 1000) + days * 86400 } : {}), ...(ver ? { v: ver } : {}) };
  const payload = b64u(enc.encode(JSON.stringify(body)));
  const sig = b64u(await crypto.subtle.sign('HMAC', await key(), enc.encode(payload)));
  return `${payload}.${sig}`;
}

export async function verifyToken(token: unknown): Promise<string | null> {
  try {
    if (typeof token !== 'string' || token.length > 400) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const ok = await crypto.subtle.verify('HMAC', await key(), unb64u(sig), enc.encode(payload));
    if (!ok) return null;
    const { c, e } = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return typeof c === 'string' && !c.startsWith('T:') && !c.startsWith('S:') && (e === undefined || e > Date.now() / 1000) ? c : null;
  } catch {
    return null;
  }
}

export async function verifyTeacherToken(token: unknown): Promise<string | null> {
  try {
    if (typeof token !== 'string' || token.length > 400) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    if (!(await crypto.subtle.verify('HMAC', await key(), unb64u(sig), enc.encode(payload)))) return null;
    const { c, v } = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return typeof c === 'string' && /^T:[A-Z0-9]{4}$/.test(c) && await stillValid(c, v) ? c.slice(2) : null;
  } catch {
    return null;
  }
}

export async function verifyStudentToken(token: unknown): Promise<string | null> {
  try {
    if (typeof token !== 'string' || token.length > 400) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    if (!(await crypto.subtle.verify('HMAC', await key(), unb64u(sig), enc.encode(payload)))) return null;
    const { c, v } = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return typeof c === 'string' && /^S:\d{4,8}$/.test(c) && await stillValid(c, v) ? c.slice(2) : null;
  } catch {
    return null;
  }
}
