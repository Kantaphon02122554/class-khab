import { client, tk } from './t1.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const A = await client({ u: 'X:A', k: 's', c: 'X1', cn: 'เอ', on: 'เอโอ', cr: 1, oe: 1 });
const B = await client({ u: 'X:B', k: 's', c: 'X1', cn: 'บี', on: 'บีโอ', cr: 1, oe: 1 });
const C = await client({ u: 'X:C', k: 's', c: 'X2', cn: 'ซี', cr: 1, oe: 1 });
const T = await client({ u: 'X:T1', k: 't', tn: 'ครูทดสอบ', tf: 'ครูทดสอบ เต็ม', oe: 1, te: 1 });
ok(A.hello.rooms.class === 'c:X1', 'hello class room');
// bad ticket
// class chat
let r = await A.req({ t: 'open', room: 'c:X1' }); ok(r.ok, 'A open class');
await B.req({ t: 'open', room: 'c:X1' });
r = await C.req({ t: 'open', room: 'c:X1' }); ok(!r.ok && r.error === 'room', 'C cannot open other class');
r = await A.req({ t: 'send', room: 'c:X1', body: 'สวัสดีทุกคน' }); ok(r.ok, 'A send');
await sleep(100); ok(B.push.some((p) => p.t === 'msg' && p.item.body === 'สวัสดีทุกคน' && !p.item.own), 'B got live msg');
r = await A.req({ t: 'send', room: 'c:X1', body: 'โทร 0812345678 นะ' }); ok(!r.ok && r.error === 'filter_contact', 'filter contact');
r = await A.req({ t: 'send', room: 'c:X1', body: 'ไปดู https://example.com' }); ok(!r.ok && r.error === 'filter_link', 'filter other link');
r = await A.req({ t: 'send', room: 'c:X1', body: 'ดูคลิปนี้ https://youtu.be/dQw4w9WgXcQ' }); ok(r.ok, 'youtube allowed');
await sleep(100); const yt = B.push.find((p) => p.t === 'msg' && p.item.yt); ok(yt && yt.item.yt.id === 'dQw4w9WgXcQ' && yt.item.body === 'ดูคลิปนี้', 'yt preview id');
// reply + react
const firstId = B.push.find((p) => p.t === 'msg').item.id;
r = await B.req({ t: 'send', room: 'c:X1', body: 'หวัดดี', reply: firstId }); ok(r.ok, 'reply');
await sleep(100); const rp = A.push.find((p) => p.t === 'msg' && p.item.reply); ok(rp && rp.item.reply.nick === 'เอ', 'reply info');
r = await B.req({ t: 'react', room: 'c:X1', id: firstId, emoji: '👍' }); ok(r.ok, 'react');
await sleep(100); ok(A.push.some((p) => p.t === 'rx' && p.rx.c['👍'] === 1), 'rx broadcast');
// rate limit 10/10s
let fails = 0; for (let i = 0; i < 12; i++) { await sleep(80); const x = await A.req({ t: 'send', room: 'c:X1', body: 'ข้อความที่ ' + i }); if (!x.ok && x.error === 'rate10') fails++; }
ok(fails >= 3, 'rate limit 10/10s (rejected ' + fails + ')');
// delete own allowed in class; not others
r = await B.req({ t: 'del', room: 'c:X1', id: firstId }); ok(!r.ok, 'B cannot delete A msg');
// report then delete -> soft
r = await B.req({ t: 'report', room: 'c:X1', id: firstId }); ok(r.ok, 'B report');
r = await A.req({ t: 'del', room: 'c:X1', id: firstId }); ok(r.ok, 'A delete reported msg');
// open chat: own delete allowed, copy kept for admin
r = await T.req({ t: 'open', room: 'o' }); ok(r.ok, 'teacher open chat');
r = await T.req({ t: 'send', room: 'o', body: 'สวัสดีนักเรียน' }); ok(r.ok, 'teacher send open');
const oid = r.id;
r = await A.req({ t: 'open', room: 'o' }); r = await A.req({ t: 'del', room: 'o', id: oid }); ok(!r.ok, 'cannot delete others in open chat');
r = await T.req({ t: 'del', room: 'o', id: oid }); ok(r.ok, 'own delete in open chat');
{ const H = process.env.HTTP || 'http://127.0.0.1:8787';
  const j = await fetch(H + '/chat/admin', { method: 'POST', headers: { authorization: 'Bearer ' + tk({ u: 'admin', k: 'a' }), 'content-type': 'application/json' }, body: JSON.stringify({ action: 'room', room: 'o' }) }).then((x) => x.json());
  ok(j.ok && j.items.some((m) => m.id === oid && m.deleted), 'admin still sees deleted open chat msg'); }
r = await A.req({ t: 'open', room: 't' }); ok(!r.ok, 'student cannot open teacher room');
r = await T.req({ t: 'open', room: 't' }); ok(r.ok, 'teacher room');
// DM (test users mutual)
const mu = await A.req({ t: 'mutuals' }); ok(mu.ok && mu.people.some((p) => p.nick === 'บี'), 'mutuals list');
const bh = mu.people.find((p) => p.nick === 'บี').h;
r = await A.req({ t: 'dm', h: bh }); ok(r.ok && r.room.startsWith('d:'), 'start dm'); const dm = r.room;
r = await C.req({ t: 'open', room: dm }); ok(!r.ok, 'C cannot open A-B dm');
await A.req({ t: 'open', room: dm });
r = await A.req({ t: 'send', room: dm, body: 'ส่วนตัวนะ' }); 
await sleep(10500);
r = await A.req({ t: 'send', room: dm, body: 'ส่วนตัวนะ' }); ok(r.ok, 'dm send');
await sleep(100); ok(B.push.some((p) => p.t === 'bump' && p.room === dm), 'B inbox bump');
const ib = await B.req({ t: 'inbox' }); ok(ib.ok && ib.rooms.some((x) => x.room === dm && x.unread >= 1 && x.title === 'เอ'), 'B inbox shows dm unread');
// group
r = await A.req({ t: 'g_create', title: 'กลุ่มทดสอบ' }); ok(r.ok, 'group create'); const g = r.room;
const ch = mu.people.find((p) => p.nick === 'ซี').h;
r = await A.req({ t: 'g_invite', room: g, hs: [bh, ch] }); ok(r.ok && r.invited.length === 2, 'invite B,C');
r = await B.req({ t: 'open', room: g }); ok(!r.ok, 'invited not member yet');
r = await B.req({ t: 'g_accept', room: g }); ok(r.ok, 'B accept');
r = await C.req({ t: 'g_decline', room: g }); ok(r.ok, 'C decline');
r = await B.req({ t: 'open', room: g }); ok(r.ok && r.info.role === 'member', 'B member');
r = await B.req({ t: 'g_kick', room: g, h: A.hello.me.h }); ok(!r.ok, 'member cannot kick');
r = await A.req({ t: 'g_role', room: g, h: bh, role: 'mod' }); ok(r.ok, 'owner sets mod');
r = await A.req({ t: 'g_info', room: g }); ok(r.ok && r.members.find((m) => m.nick === 'บี').role === 'mod', 'info roles');
r = await A.req({ t: 'g_leave', room: g }); ok(r.ok, 'owner leaves');
r = await B.req({ t: 'g_info', room: g }); ok(r.ok && r.role === 'owner', 'ownership passed to mod');
// history: older pagination
r = await A.req({ t: 'open', room: 'c:X1' }); ok(r.ok && r.items.length > 0, 'history today count ' + r.items.length);
console.log('done');
process.exit();
