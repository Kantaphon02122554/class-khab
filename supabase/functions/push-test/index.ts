import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from '../_shared/push.ts';
import { isServiceRole } from '../_shared/auth.ts';

// ส่งแจ้งเตือนทดสอบให้นักเรียนคนเดียว (เรียกด้วย service role เท่านั้น)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

Deno.serve(async (req) => {
  if (!(await isServiceRole(req))) return new Response('unauthorized', { status: 401 });
  const b = await req.json().catch(() => ({}));
  const sid = String(b?.student ?? '');
  if (!/^\d{4,8}$/.test(sid)) return Response.json({ ok: false, error: 'bad student' }, { status: 400 });
  const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').eq('student_id', sid).limit(5);
  if (!subs?.length) return Response.json({ ok: false, error: 'no subscription' });
  const r = await sendPush(db, subs, { title: 'ClassKhab · ทดสอบแจ้งเตือน', body: 'ถ้าเห็นข้อความนี้ แปลว่าแจ้งเตือนทำงานปกติ', url: './', tag: 'push-test' });
  return Response.json({ ok: true, devices: subs.length, ...r });
});
