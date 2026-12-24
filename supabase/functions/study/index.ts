import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken, verifyTeacherToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText } from '../_shared/chatfilter.ts';
import { teacherDisplayName } from '../_shared/tname.ts';
import { recordStrike } from '../_shared/strikes.ts';
import { isServiceRole } from '../_shared/auth.ts';

// คลังสรุป/ชีทรายห้อง — เว็บเรียกด้วย anon key + โทเค็นห้อง + รหัสอุปกรณ์สุ่ม
// {action:'list'|'post'|'report'|'delete', token, device, ...}  และ {action:'cleanup'} (cron, service role)
// หมวด kind: 'sheet' ชีทสรุป | 'exam' แนวข้อสอบ · ครูใช้ {ttoken, room, tname?} แทน token/device: โพสต์ข้อความ+ลิงก์ได้ (ไม่แนบไฟล์) ขึ้นป้าย "ครู" ห้องต้องเปิดคลังไว้
// เปิดเฉพาะห้องที่แอดมินเปิดแชตไว้ (chat_rooms.enabled); ไฟล์อยู่ใน bucket ส่วนตัว 'study' ส่งคืนเป็นลิงก์ชั่วคราว
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const BUCKET = 'study';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const REPORT_HIDE = 3;
const MAX_IMAGE = 700_000;      // ไบต์ (ฝั่งเว็บย่อรูปเป็น JPEG ราว 300 KB ก่อนส่ง)
const MAX_PDF = 1_500_000;
const MAX_POSTS_PER_HOUR_USER = 3;
const MAX_POSTS_PER_HOUR_ROOM = 10;
const MAX_FILES_PER_ROOM = 60;  // ไฟล์ที่ยังอยู่ในคลังของห้อง (กันเต็มโควตา)
const KEEP_DAYS = 365;   // เก็บชีทประมาณ 1 ปีการศึกษา (ปันขอ 13 ธ.ค. 2569 เดิม 90 วัน)
const LINK_HOSTS = ['drive.google.com', 'docs.google.com', 'sites.google.com', 'youtube.com', 'youtu.be', 'canva.com', 'notion.so', 'notion.site', 'quizlet.com', 'wordwall.net', 'niets.or.th', 'mytcas.com'];   // niets.or.th = สทศ. (O-NET/A-Level) · mytcas.com = TCAS

const anon = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).slice(0, 6)
    .map((x) => x.toString(16).padStart(2, '0')).join('');
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// ตรวจชนิดไฟล์จากไบต์แรก ไม่เชื่อนามสกุล/ชนิดที่ไคลเอนต์บอก
function sniff(b: Uint8Array): { kind: 'image' | 'pdf'; ext: string; type: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', ext: 'jpg', type: 'image/jpeg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { kind: 'image', ext: 'png', type: 'image/png' };
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return { kind: 'pdf', ext: 'pdf', type: 'application/pdf' };
  return null;
}

function okLink(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    return LINK_HOSTS.some((x) => h === x || h.endsWith('.' + x)) ? u.toString().slice(0, 300) : null;
  } catch { return null; }
}

async function removeFiles(paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  if (b?.action === 'cleanup') {   // cron รายวัน: ลบชีทเก่ากว่า KEEP_DAYS พร้อมไฟล์
    if (!(await isServiceRole(req))) return json({ ok: false }, 401);
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    const { data } = await db.from('study_posts').select('id, file_path').lt('created_at', cutoff).limit(500);
    const files = (data ?? []).map((r) => r.file_path).filter(Boolean) as string[];
    if (files.length) await removeFiles(files);
    if (data?.length) await db.from('study_posts').delete().in('id', data.map((r) => r.id));
    return json({ ok: true, removed: data?.length ?? 0, files: files.length });
  }

  const tid = typeof b?.ttoken === 'string' ? await verifyTeacherToken(b.ttoken) : null;
  let classId: string | null = null, teacherName = '';
  if (tid) {   // ครู: ระบุห้องเอง (ต้องเป็นห้องจริง) ชื่อที่แสดงทำเหมือนระบบนัดหมาย
    const [{ data: c }, { data: t }] = await Promise.all([
      db.from('classes').select('id').eq('id', String(b.room ?? '')).maybeSingle(),
      db.from('teachers').select('name').eq('code_id', tid).maybeSingle(),
    ]);
    if (!t) return json({ ok: false, error: 'auth' }, 401);
    if (!c) return json({ ok: false, error: 'room' }, 422);
    classId = c.id;
    const full = String(t.name).replace(/\s+/g, ' ').trim(), tn = clean(b.tname, 20);
    teacherName = teacherDisplayName(full, tn, checkText);
  } else classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const dev = tid ? 'teacher' : (typeof b.device === 'string' && /^[a-z0-9]{16,64}$/.test(b.device) ? b.device : null);
  if (!dev) return json({ ok: false, error: 'device' }, 400);
  const sid = tid ? null : await studentOf(db, b.sid, classId);
  const me = await anon(tid ? `${classId}|t:${tid}` : sid ? `${classId}|s:${sid}` : `${classId}|${dev}`);

  const [{ data: room }, { data: ban }] = await Promise.all([
    db.from('chat_rooms').select('enabled').eq('class_id', classId).maybeSingle(),
    db.from('chat_bans').select('until').eq('class_id', classId).eq('poster', me).maybeSingle(),
  ]);
  if (!room?.enabled) return b.action === 'list' ? json({ ok: true, enabled: false }) : json({ ok: false, error: 'closed' }, 403);
  const banned = !!ban && new Date(ban.until).getTime() > Date.now();

  if (b.action === 'list') {
    const { data, error } = await db.from('study_posts')
      .select('id, subject, poster, title, body, link_url, file_path, file_kind, file_name, created_at, kind, teacher_id, teacher_name')
      .eq('class_id', classId).eq('hidden', false).order('id', { ascending: false }).limit(80);
    if (error) { console.error(error); return json({ ok: false }, 500); }
    const rows = data ?? [];
    const ids = rows.map((r) => r.id);
    const [{ data: reps }, { data: mem }] = await Promise.all([
      ids.length ? db.from('study_reports').select('post_id, reporter').in('post_id', ids) : Promise.resolve({ data: [] }),
      rows.length ? db.from('chat_members').select('poster, nick').eq('class_id', classId).in('poster', [...new Set(rows.map((r) => r.poster))]) : Promise.resolve({ data: [] }),
    ]);
    const count = new Map<number, number>(), mine = new Set<number>();
    for (const r of reps ?? []) { count.set(r.post_id, (count.get(r.post_id) ?? 0) + 1); if (r.reporter === me) mine.add(r.post_id); }
    const nick = new Map((mem ?? []).map((m) => [m.poster, m.nick]));
    const shown = rows.filter((r) => (count.get(r.id) ?? 0) < REPORT_HIDE);
    const withFile = shown.filter((r) => r.file_path);
    const urls = new Map<string, string>();
    if (withFile.length) {
      const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(withFile.map((r) => r.file_path as string), 3600);
      for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
    }
    const subjects = await roomSubjects(classId);
    return json({
      ok: true, enabled: true, banned, subjects,
      items: shown.map((r) => ({
        id: r.id, subject: r.subject, title: r.title, body: r.body, link_url: r.link_url, file_kind: r.file_kind, file_name: r.file_name,
        file_url: r.file_path ? urls.get(r.file_path) ?? null : null, nick: r.teacher_id ? r.teacher_name : (nick.get(r.poster) ?? 'เพื่อนในห้อง'), created_at: r.created_at,
        kind: r.kind, teacher: !!r.teacher_id,
        own: r.poster === me, reported: mine.has(r.id),
      })),
    });
  }

  if (banned) return json({ ok: false, error: 'banned' }, 403);

  if (b.action === 'post') {
    const subjects = await roomSubjects(classId);
    const subject = clean(b.subject, 30);
    if (!subjects.includes(subject)) return json({ ok: false, error: 'subject' }, 400);
    const title = clean(b.title, 80), body = clean(b.body, 1000);
    if (!title) return json({ ok: false, error: 'title' }, 400);
    for (const text of [title, body]) {
      if (!text) continue;
      const bad = checkText(text);
      if (!bad) continue;
      if (bad !== 'word') return json({ ok: false, error: 'filter_' + bad }, 422);
      const st = await recordStrike(db, classId, me).catch((e) => { console.error(e); return null; });
      if (st?.ban) return json({ ok: false, error: 'banned', hours: st.hours, auto: true }, 403);
      return json({ ok: false, error: 'filter_word', left: st?.left }, 422);
    }
    let link: string | null = null;
    if (typeof b.link === 'string' && b.link.trim()) {
      link = okLink(b.link.trim());
      if (!link) return json({ ok: false, error: 'link_host' }, 422);
    }
    if (!body && !link && !b.file) return json({ ok: false, error: 'empty' }, 400);
    if (tid && b.file) return json({ ok: false, error: 'teacher_file' }, 400);   // ครูแนบเป็นลิงก์ (Google Drive ฯลฯ) ไม่อัปโหลดไฟล์
    const kind = b.kind === 'exam' ? 'exam' : 'sheet';

    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const [{ count: mineN }, { count: roomN }, { count: filesN }] = await Promise.all([
      db.from('study_posts').select('id', { count: 'exact', head: true }).eq('class_id', classId).eq('poster', me).gte('created_at', hourAgo),
      db.from('study_posts').select('id', { count: 'exact', head: true }).eq('class_id', classId).gte('created_at', hourAgo),
      db.from('study_posts').select('id', { count: 'exact', head: true }).eq('class_id', classId).not('file_path', 'is', null),
    ]);
    if ((mineN ?? 0) >= (tid ? 8 : MAX_POSTS_PER_HOUR_USER)) return json({ ok: false, error: 'rate' }, 429);
    if ((roomN ?? 0) >= MAX_POSTS_PER_HOUR_ROOM) return json({ ok: false, error: 'busy' }, 429);

    let path: string | null = null, fkind: string | null = null, fname: string | null = null;
    if (b.file) {
      if ((filesN ?? 0) >= MAX_FILES_PER_ROOM) return json({ ok: false, error: 'full' }, 429);
      if (typeof b.file.data !== 'string' || b.file.data.length > 2_200_000) return json({ ok: false, error: 'too_big' }, 413);
      let bytes: Uint8Array;
      try { bytes = Uint8Array.from(atob(b.file.data), (c) => c.charCodeAt(0)); } catch { return json({ ok: false, error: 'file' }, 400); }
      const t = sniff(bytes);
      if (!t) return json({ ok: false, error: 'file_type' }, 415);
      if (bytes.length > (t.kind === 'image' ? MAX_IMAGE : MAX_PDF)) return json({ ok: false, error: 'too_big' }, 413);
      path = `${crypto.randomUUID()}.${t.ext}`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: t.type, upsert: false });
      if (up.error) { console.error(up.error); return json({ ok: false }, 500); }
      fkind = t.kind; fname = clean(b.file.name, 80) || null;
    }
    const { data, error } = await db.from('study_posts')
      .insert({ class_id: classId, subject, poster: me, title, body: body || null, link_url: link, file_path: path, file_kind: fkind, file_name: fname, student_id: sid, kind, teacher_id: tid, teacher_name: tid ? teacherName : null }).select('id').single();
    if (error) { console.error(error); if (path) await removeFiles([path]); return json({ ok: false }, 500); }
    return json({ ok: true, id: data.id });
  }

  if (b.action === 'report') {
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: p } = await db.from('study_posts').select('id, poster').eq('id', id).eq('class_id', classId).maybeSingle();
    if (!p || p.poster === me) return json({ ok: false }, 400);
    await db.from('study_reports').upsert({ post_id: id, reporter: me }, { onConflict: 'post_id,reporter', ignoreDuplicates: true });
    return json({ ok: true });
  }

  if (b.action === 'delete') {   // ลบได้เฉพาะโพสต์ของตัวเอง
    const id = Number(b.id);
    if (!Number.isInteger(id)) return json({ ok: false }, 400);
    const { data: p } = await db.from('study_posts').select('id, file_path').eq('id', id).eq('class_id', classId).eq('poster', me).maybeSingle();
    if (p) { if (p.file_path) await removeFiles([p.file_path]); await db.from('study_posts').delete().eq('id', id); }
    return json({ ok: true });
  }

  return json({ ok: false }, 400);
});

// วิชาที่มีในตารางของห้อง (ไม่รวมพักกลางวัน/กิจกรรม) + "ทั่วไป"
async function roomSubjects(classId: string): Promise<string[]> {
  const { data } = await db.from('schedule_items').select('subject').eq('class_id', classId);
  const skip = /^(พักกลางวัน|กิจกรรม|ชุมนุม|ค้นคว้า|อบรมจริยธรรม|เพิ่มเวลารู้|แนะแนว)/;
  const set = new Set((data ?? []).map((r) => r.subject as string).filter((s) => s && !skip.test(s)));
  return [...[...set].sort((a, b) => a.localeCompare(b, 'th')), 'ทั่วไป'];
}
