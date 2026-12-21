function jwtRole(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).role ?? null;
  }
  catch {
    return null;
  }
}
export function isServiceRole(req) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (key && token.length === key.length) {
    let diff = 0;
    for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ token.charCodeAt(i);
    if (diff === 0) return true;
  }
  return jwtRole(token) === 'service_role';
}
