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

export async function signToken(classId: string, days?: number): Promise<string> {
  const body = days ? { c: classId, e: Math.floor(Date.now() / 1000) + days * 86400 } : { c: classId };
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
    const { c } = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return typeof c === 'string' && /^T:[A-Z0-9]{4}$/.test(c) ? c.slice(2) : null;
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
    const { c } = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return typeof c === 'string' && /^S:\d{4,8}$/.test(c) ? c.slice(2) : null;
  } catch {
    return null;
  }
}
