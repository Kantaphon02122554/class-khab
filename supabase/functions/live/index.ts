import { safe } from '../_shared/limit.ts';
import { adminGate, ipOf } from '../_shared/admin.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

// ถ่ายทอดสด: เว็บเรียกด้วย anon key
//   {action:'get'}                                   → ใครก็ดูได้ ตอบสถานะไลฟ์ + ลิงก์ฝัง
//   {action:'set', password, on, url, title}         → แอดมินเท่านั้น (รหัสแอดมินแบบเดียวกับหน้าแอดมิน เก็บเป็น PBKDF2 ใน secret ADMIN_HASH)
// รับลิงก์เฉพาะ YouTube / Facebook เท่านั้น แล้วแปลงเป็นลิงก์ฝังที่นี่ (หน้าเว็บไม่เชื่อลิงก์อื่นที่ไม่ผ่านการตรวจ)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });


const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const FB_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch']);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function toEmbed(raw: string): { kind: 'youtube' | 'facebook'; embed: string; url: string; linkOnly?: boolean } | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (YT_HOSTS.has(host)) {
    let id = '';
    if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? '';
    else if (u.pathname === '/watch') id = u.searchParams.get('v') ?? '';
    else { const m = /^\/(live|embed|shorts)\/([A-Za-z0-9_-]{11})/.exec(u.pathname); if (m) id = m[2]; }
    if (YT_ID.test(id)) return { kind: 'youtube', embed: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&playsinline=1`, url: `https://www.youtube.com/watch?v=${id}` };
    const ch = /^\/channel\/(UC[A-Za-z0-9_-]{22})\/live/.exec(u.pathname);
    if (ch) return { kind: 'youtube', embed: `https://www.youtube.com/embed/live_stream?channel=${ch[1]}&autoplay=1&rel=0&playsinline=1`, url: `https://www.youtube.com/channel/${ch[1]}/live` };
    return null;
  }
  if (FB_HOSTS.has(host)) {
    if (/\/live\/producer\b/.test(u.pathname)) return null;
    const share = /^\/share\/[vr]\/[A-Za-z0-9_-]+/.test(u.pathname);
    if (host !== 'fb.watch' && !share && !/\/(videos|watch|reel|live)(\/|$)/.test(u.pathname + '/')) return null;
    if (share) return { kind: 'facebook', url: u.origin + u.pathname, embed: '', linkOnly: true };
    const url = u.origin + u.pathname + (u.searchParams.get('v') ? `?v=${encodeURIComponent(u.searchParams.get('v')!)}` : '');
    return { kind: 'facebook', url, embed: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=true&allowfullscreen=true` };
  }
  return null;
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

Deno.serve(safe(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any = {};
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  if (b?.action === 'get') {
    const { data, error } = await db.from('live_stream').select('on_air, title, url, embed, kind, updated_at').eq('id', 1).maybeSingle();
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const on = !!data?.on_air && (!!data.embed || !!data.url);
    return json({ ok: true, on, title: on ? data!.title : '', kind: on ? data!.kind : '', embed: on ? data!.embed : '', url: on ? data!.url : '', at: data?.updated_at ?? null });
  }

  if (b?.action === 'set') {
    const gate = await adminGate(db, ipOf(req), b.password);
    if (gate !== 'ok') return json({ ok: false, error: gate === 'rate' ? 'rate' : 'auth' }, gate === 'rate' ? 429 : 401);

    const on = b.on === true, title = clean(b.title, 60), rawUrl = clean(b.url, 300), linkOnly = b.link_only === true;
    let kind = '', embed = '', url = '';
    if (rawUrl) {
      const p = toEmbed(rawUrl);
      if (p) { kind = p.kind; embed = linkOnly || p.linkOnly ? '' : p.embed; url = p.url; }
      else if (on) return json({ ok: false, error: 'url' }, 400);
    } else if (on) return json({ ok: false, error: 'url' }, 400);
    const { error } = await db.from('live_stream').upsert({ id: 1, on_air: on, title, url, embed, kind, updated_at: new Date().toISOString() });
    if (error) { console.error(error); return json({ ok: false }, 500); }
    return json({ ok: true, on, title, kind, url, link_only: !!url && !embed });
  }

  if (b?.action === 'status') {
    const gate = await adminGate(db, ipOf(req), b.password);
    if (gate !== 'ok') return json({ ok: false, error: gate === 'rate' ? 'rate' : 'auth' }, gate === 'rate' ? 429 : 401);
    const { data } = await db.from('live_stream').select('on_air, title, url, embed, kind, updated_at').eq('id', 1).maybeSingle();
    return json({ ok: true, on: !!data?.on_air, title: data?.title ?? '', url: data?.url ?? '', kind: data?.kind ?? '', link_only: !!data?.url && !data?.embed, at: data?.updated_at ?? null });
  }
  return json({ ok: false }, 400);
}));
