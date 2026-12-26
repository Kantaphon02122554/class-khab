import { createClient } from 'npm:@supabase/supabase-js@2';
import { signToken, verifyStudentToken } from '../_shared/token.ts';

// นักเรียน ม.4/9, ม.5/9, ม.6/9 ที่รายชื่อโรงเรียนไม่ได้ระบุกลุ่มภาษา (16 ธ.ค.): เลือกกลุ่มเองครั้งเดียวหลังล็อกอินด้วยอีเมล
// {sid: โทเค็นนักเรียน, group: 'JAP'|'KOR'|'CHI'} → ย้าย class_id จาก 'ม.4/9' เป็น 'ม.4/9(JAP)' แล้วตอบ {ok, class_id, token(โทเค็นห้องใหม่)}
// เลือกได้เฉพาะคนที่ยังอยู่ห้องแบบไม่มีกลุ่ม เลือกแล้วเปลี่ยนเองไม่ได้ (ต้องให้แอดมินแก้)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const BASE = ['ม.4/9', 'ม.5/9', 'ม.6/9'];
// ม.6/9 ห้องเดิมคือตารางกลุ่มจีนอยู่แล้ว (ไม่มีห้อง ม.6/9(CHI)) จึงย้ายเฉพาะญี่ปุ่น/เกาหลี
const CHI_IS_BASE = ['ม.6/9'];
const GROUPS = ['JAP', 'KOR', 'CHI'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  const sid = await verifyStudentToken(b?.sid);
  if (!sid) return json({ ok: false, error: 'auth' }, 401);
  const group = typeof b?.group === 'string' ? b.group.toUpperCase() : '';
  if (!GROUPS.includes(group)) return json({ ok: false, error: 'group' }, 400);
  const { data: st } = await db.from('students').select('class_id').eq('student_id', sid).maybeSingle();
  if (!st) return json({ ok: false, error: 'auth' }, 401);
  if (!BASE.includes(st.class_id) || (group === 'CHI' && CHI_IS_BASE.includes(st.class_id))) return json({ ok: true, class_id: st.class_id, token: await signToken(st.class_id), already: true });
  const to = `${st.class_id}(${group})`;
  // อัปเดตแบบมีเงื่อนไข: กดพร้อมกันหลายครั้งก็ย้ายได้ครั้งเดียว
  const { data: up, error } = await db.from('students').update({ class_id: to, updated_at: new Date().toISOString() }).eq('student_id', sid).eq('class_id', st.class_id).select('class_id');
  if (error) { console.error('pick-group', error); return json({ ok: false }, 500); }
  const cls = up?.length ? to : ((await db.from('students').select('class_id').eq('student_id', sid).maybeSingle()).data?.class_id ?? to);
  return json({ ok: true, class_id: cls, token: await signToken(cls) });
});
