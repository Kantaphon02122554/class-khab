function jwtRole(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).role ?? null;
  }
  catch {
    return null;
  }
}
// ใช่ผู้เรียกระดับ service role ไหม: ตรงกับคีย์ในเครื่อง หรือเป็น JWT ที่ฐานข้อมูลยืนยันลายเซ็นให้แล้ว
// (auth_blocked เรียกได้เฉพาะ service_role จึงใช้เป็นตัวยืนยัน · ค่า role ในโทเค็นอย่างเดียวเชื่อไม่ได้)
async function verifiedByDb(token) {
  const url = Deno.env.get('SUPABASE_URL'), apikey = Deno.env.get('SUPABASE_ANON_KEY') || token;
  if (!url) return false;
  try {
    const r = await fetch(url + '/rest/v1/rpc/auth_blocked', {
      method: 'POST',
      headers: { apikey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: 'svc-check', p_max: 1, p_window_secs: 1 }),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch (e) {
    console.error('service check', e.name);
    return false;
  }
}
export async function isServiceRole(req) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (key && token.length === key.length) {
    let diff = 0;
    for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ token.charCodeAt(i);
    if (diff === 0) return true;
  }
  return jwtRole(token) === 'service_role' && await verifiedByDb(token);
}
