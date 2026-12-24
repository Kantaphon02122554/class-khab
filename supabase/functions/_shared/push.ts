import webpush from 'npm:web-push@3.6.7';
let ready = false;
function init() {
  if (ready) return;
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT'), Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'));
  ready = true;
}
export async function pushToPerson(db, who, payload, key, secs = 0) {
  try {
    if (key) {
      const { data: ok } = await db.rpc('push_allow', { p_key: key, p_secs: secs });
      if (!ok) return;
    }
    const teacher = who.startsWith('T:');
    const table = teacher ? 'teacher_push' : 'push_subscriptions';
    const { data: subs } = await db.from(table).select('endpoint, p256dh, auth').eq(teacher ? 'code_id' : 'student_id', teacher ? who.slice(2) : who).limit(5);
    if (subs?.length) await sendPush(db, subs, payload, table);
  }
  catch (e) {
    console.error('pushToPerson', String(e).slice(0, 120));
  }
}
export async function sendPush(db, subs, payload, table = 'push_subscriptions', ttl = 240) {
  init();
  const body = JSON.stringify(payload);
  const dead = [];
  let sent = 0, failed = 0;
  let next = 0;
  async function worker() {
    while (next < subs.length) {
      const s = subs[next++];
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttl, urgency: 'high' });
        sent++;
      }
      catch (e) {
        const code = e.statusCode;
        if (code === 404 || code === 410) dead.push(s.endpoint);
        else {
          failed++;
          console.error('push failed', code, String(e).slice(0, 120));
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(40, subs.length) }, worker));
  for (let i = 0; i < dead.length; i += 100) {
    await db.from(table).delete().in('endpoint', dead.slice(i, i + 100));
  }
  return { sent, failed, removed: dead.length };
}
