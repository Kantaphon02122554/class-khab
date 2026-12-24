import { createClient } from 'npm:@supabase/supabase-js@2';
import { isServiceRole } from '../_shared/auth.ts';
import { bangkok, isReal, periodTimes } from '../_shared/schedule.ts';
import { pollUpdates, replayRecent, retrySubs, sendNotices, ssConfigured, ssFetch, syncSub } from '../_shared/smartschool.ts';
import { roomsOfLabel } from '../_shared/teacher.ts';
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// ส่งข้อมูลครู + ตารางเรียน (ตารางสอนคำนวณจากตารางเรียน) ไป Smart School (API.md ข้อ 4) · ClassKhab เป็นต้นฉบับ
// ⚠️ ไฟล์นี้อ่านตารางของ ClassKhab อย่างเดียว ไม่เขียน schedule_items / teachers / teacher_emails เลย (ตารางที่โหลดจาก PDF ไม่ถูกแตะ)
// เรียกได้เฉพาะ service role (deploy แบบเปิด verify_jwt ตามปกติ ห้ามใส่ --no-verify-jwt): cron ทุกคืน + ทุก 10 นาที (poll) และ admin-status (ปุ่มในหน้าแอดมิน)
// actions: status · test · push {dry_run, create_missing, only?: 'teachers'|'timetable', cron?} · auto {on} · poll · sub {id}
// สอนแทนที่มีคนรับแล้ว (substitutes) ส่งเป็นตารางเปลี่ยนเฉพาะวันผ่าน syncSub ทันทีตอนรับ/ยกเลิก/คืนคาบ + ส่งซ้ำทุกคืน
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

// ห้องแยกกลุ่มภาษา เช่น ม.4/9(JAP) ม.4/9(KOR) ม.4/9(CHI): Smart School ใช้ชื่อห้องแบบ ม.4/9 ห้องเดียว จะส่งสามกลุ่มรวมกันไม่ได้ (คาบชนกัน)
// 'skip' = ไม่ส่งห้องกลุ่ม (ค่าเริ่มต้น รอปันเลือก) · 'separate' = ส่งเป็นห้องแยกตามชื่อเดิม (Smart School จะสร้างห้องใหม่ให้)
const GROUP_ROOMS: 'skip' | 'separate' = 'separate';   // ปันเลือก 12 ธ.ค. 2569: ส่งครบทุกห้อง
const ROOM_RE = /^ม\.[1-6]\/\d{1,2}$/;
const GROUP_RE = /^ม\.[1-6]\/\d{1,2}\([A-Z]{2,4}\)$/;

const TITLE = /^(ว่าที่ร้อยตรี|ว่าที่ร\.ต\.|นางสาว|นาย|นาง|น\.ส\.|ดร\.|ผศ\.|รศ\.|ศ\.|ครู|อาจารย์|อ\.)+/;
const firstName = (n: string) => (n.replace(/\s+/g, ' ').trim().split(' ').map((w) => w.replace(TITLE, '')).find((w) => w.length >= 2) ?? '');
const noName = (n: string) => n.replace(/\s+/g, '').replace(/^(ครู)+/, '').length < 2;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

type Teacher = { code_id: string; name: string; schedule: { day: number; period: number; class?: string }[] | null };
type Row = { class_id: string; day: number; period: number; subject: string; subject_name: string | null; room: string | null; teacher: string | null };

async function allRows(): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from('schedule_items').select('class_id, day, period, subject, subject_name, room, teacher')
      .order('class_id').order('day').order('period').range(from, from + 999);
    if (error) throw new Error('schedule_items ' + error.message);
    out.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function build() {
  const [{ data: ts, error: e1 }, { data: hs, error: e2 }, rows] = await Promise.all([
    db.from('teachers').select('code_id, name, schedule').limit(2000),
    db.from('teacher_emails').select('email_hash, code_id, created_at').not('code_id', 'is', null).order('created_at', { ascending: false }).limit(5000),
    allRows(),
  ]);
  if (e1 || e2) throw new Error('teachers ' + (e1 ?? e2)!.message);

  // hash อีเมลของครูแต่ละคน: ใช้แถวล่าสุด (อีเมลโรงเรียนที่นำเข้า 10–12 ธ.ค. ใหม่กว่าอีเมลเดิม)
  const hashOf = new Map<string, string>();
  for (const h of hs ?? []) if (!hashOf.has(h.code_id) && /^[0-9a-f]{64}$/.test(h.email_hash)) hashOf.set(h.code_id, h.email_hash);

  const teachers: { code: string; name: string; email_hash?: string }[] = [];
  const skippedTeachers: string[] = [];
  const rowRooms = new Set(rows.map((r) => r.class_id));
  // 'ห้อง|วัน|คาบ' → ครูที่ตารางสอนของตัวเองลงคาบนี้ (exact = ลงชื่อห้องนี้ตรงๆ ไม่ใช่ได้มาจากการแตกทั้งห้องเป็นกลุ่ม)
  const bySlot = new Map<string, { code: string; exact: boolean }[]>();
  const byFirst = new Map<string, string[]>();       // ชื่อต้น → code_id[]
  const nameOf = new Map<string, string>();
  for (const t of (ts ?? []) as Teacher[]) {
    const name = String(t.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    nameOf.set(t.code_id, name);
    // ชื่อห้องในตารางสอนครูมีคำต่อท้าย ("ม.4/2 talent") หรือเป็นทั้งห้องของห้องแยกกลุ่ม ("ม.5/9") → แปลงเป็นห้องจริงก่อนจับคู่
    for (const s of t.schedule ?? []) {
      const rs = roomsOfLabel(s?.class, rowRooms);
      for (const c of rs) {
        const k = `${c}|${s.day}|${s.period}`;
        const l = bySlot.get(k) ?? [];
        if (!l.some((x) => x.code === t.code_id)) l.push({ code: t.code_id, exact: rs.length === 1 });
        bySlot.set(k, l);
      }
    }
    if (noName(name)) { skippedTeachers.push(t.code_id); continue; }   // ชื่อเป็นแค่ "ครู" ส่งไปจะทับชื่อจริงใน Smart School
    const fn = firstName(name);
    if (fn) byFirst.set(fn, [...(byFirst.get(fn) ?? []), t.code_id]);
    teachers.push({ code: t.code_id, name, ...(hashOf.has(t.code_id) ? { email_hash: hashOf.get(t.code_id) } : {}) });
  }
  const sent = new Set(teachers.map((t) => t.code));
  // หาครูจากชื่อในตาราง (ชื่อใน PDF บางคนถูกตัดท้าย): ตรงชื่อต้นคนเดียว หรือขึ้นต้นตรงกันคนเดียว (อย่างน้อย 4 ตัวอักษร)
  const codeByName = (raw: string | null): string | null => {
    const n = firstName(String(raw ?? ''));
    if (!n || n === '-') return null;
    const exact = byFirst.get(n);
    if (exact?.length === 1) return exact[0];
    if (n.length < 4) return null;
    const pre = [...byFirst.entries()].filter(([k]) => k.startsWith(n)).flatMap(([, v]) => v);
    return pre.length === 1 ? pre[0] : null;
  };

  // เลือกครูของคาบ: ตารางสอนครูที่ลงห้องนี้ตรงๆ ก่อน · มีหลายคน/ได้มาจากการแตกทั้งห้อง → ใช้คนที่ชื่อตรงกับชื่อในตารางห้อง
  // ไม่มีใครตรงชื่อ → เรียงตาม code_id (ผลเหมือนเดิมทุกคืน ไม่ขึ้นกับลำดับที่ฐานข้อมูลส่งมา)
  const pickCode = (cands: { code: string; exact: boolean }[] | undefined, byName: string | null): string | null => {
    const l = cands ?? [];
    const exact = l.filter((x) => x.exact).map((x) => x.code).sort();
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return byName && exact.includes(byName) ? byName : exact[0];
    if (byName) return byName;
    const any = l.map((x) => x.code).sort();
    return any[0] ?? null;
  };

  const { date } = bangkok(new Date());
  const times = await periodTimes(db, date);
  const periods: Record<string, [string, string]> = {};
  for (let p = 1; p <= 10; p++) if (times.start[p] != null && times.end[p] != null) periods[String(p)] = [hhmm(times.start[p]), hhmm(times.end[p])];

  const classes: Record<string, Record<string, unknown>[]> = {};
  const skippedClasses: { class: string; why: string }[] = [];
  let noTeacherCode = 0;
  for (const r of rows) {
    const cid = r.class_id;
    let target: string | null = null;
    if (ROOM_RE.test(cid)) target = cid;
    else if (GROUP_RE.test(cid)) target = GROUP_ROOMS === 'separate' ? cid : null;
    if (!target) {
      if (!skippedClasses.some((x) => x.class === cid)) skippedClasses.push({ class: cid, why: GROUP_RE.test(cid) ? 'ห้องแยกกลุ่มภาษา' : 'ชื่อห้องไม่ใช่รูปแบบ ม.1/1' });
      continue;
    }
    if (!isReal(r) || !r.subject || r.subject === '-') continue;
    const code = pickCode(bySlot.get(`${cid}|${r.day}|${r.period}`), codeByName(r.teacher));
    const item: Record<string, unknown> = { day: r.day, period: r.period, subject: String(r.subject).trim().slice(0, 20) };
    if (r.subject_name) item.subject_name = String(r.subject_name).trim().slice(0, 120);
    if (r.room && r.room !== '-') item.room = String(r.room).trim().slice(0, 40);
    if (code && sent.has(code)) {
      item.teacher_code = code;
      if (hashOf.has(code)) item.teacher_email_hash = hashOf.get(code);
    } else if (r.teacher && r.teacher !== '-') noTeacherCode++;
    if (r.teacher && r.teacher !== '-') item.teacher = String(r.teacher).trim().slice(0, 120);
    else if (code && nameOf.get(code)) item.teacher = nameOf.get(code);
    (classes[target] ??= []).push(item);
  }
  for (const [c, items] of Object.entries(classes)) {
    if (items.length > 150) { skippedClasses.push({ class: c, why: `มี ${items.length} คาบ เกิน 150` }); delete classes[c]; }
  }
  return {
    teachers, periods, classes,
    local: {
      teachers_total: (ts ?? []).length, teachers_sent: teachers.length, teachers_with_hash: teachers.filter((t) => t.email_hash).length,
      teachers_skipped_no_name: skippedTeachers.length, classes_sent: Object.keys(classes).length,
      slots_sent: Object.values(classes).reduce((a, x) => a + x.length, 0), slots_without_teacher_code: noTeacherCode,
      skipped_classes: skippedClasses, group_rooms: GROUP_ROOMS,
    },
  };
}

// เก็บผลแบบย่อ (ไม่เก็บอีเมลหรือข้อมูลนักเรียน)
// deno-lint-ignore no-explicit-any
function sumTeachers(b: any) {
  const items = Array.isArray(b?.items) ? b.items : [];
  const by: Record<string, number> = {};
  for (const i of items) by[i?.matched_by ?? '?'] = (by[i?.matched_by ?? '?'] ?? 0) + 1;
  return {
    matched: b?.matched, updated: b?.updated, created: (b?.created ?? []).slice(0, 300), matched_by: by,
    not_matched_by_code_or_hash: items.filter((i: { matched_by?: string }) => i?.matched_by === 'name' || i?.matched_by === 'created')
      .slice(0, 300).map((i: { code?: string; name?: string; matched_by?: string; username?: string }) => ({ code: i.code, name: i.name, matched_by: i.matched_by, username: i.username })),
    not_in_classkhab: b?.not_in_classkhab, message: b?.message, errors: b?.errors,
  };
}
// deno-lint-ignore no-explicit-any
function sumTimetable(b: any) {
  return {
    classes: b?.classes, created_classes: b?.created_classes, created_subjects: (b?.created_subjects ?? []).slice(0, 300), renamed_subjects: b?.renamed_subjects,
    slots: b?.slots, teacher_changes: b?.teacher_changes, unknown_teachers: (b?.unknown_teachers ?? []).slice(0, 300), warnings: (b?.warnings ?? []).slice(0, 300),
    message: b?.message, errors: b?.errors,
  };
}
async function log(kind: string, dry: boolean, http: number, summary: unknown) {
  await db.from('smartschool_sync_log').insert({ kind, dry_run: dry, ok: http >= 200 && http < 300, http, summary });
}

async function push(b: { dry_run?: boolean; create_missing?: boolean; only?: string; cron?: boolean }) {
  if (!ssConfigured()) return json({ ok: false, error: 'not_configured' }, 400);
  if (b.cron) {   // ทุกคืน: ทำเฉพาะเมื่อแอดมินเปิดส่งอัตโนมัติแล้ว + ล้างของเก่า
    await db.from('smartschool_sync_log').delete().lt('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString());
    await db.from('smartschool_events').delete().lt('processed_at', new Date(Date.now() - 60 * 86_400_000).toISOString());
    const { data } = await db.from('smartschool_state').select('value').eq('key', 'auto_push').maybeSingle();
    if (data?.value !== true) { await subRetry(); return json({ ok: true, skipped: 'auto_push_off' }); }
  }
  const dry = b.dry_run === true;
  const built = await build();
  const out: Record<string, unknown> = { ok: true, dry_run: dry, local: built.local };
  if (b.only !== 'timetable') {
    const r = await ssFetch('/teachers', { method: 'PUT', body: { teachers: built.teachers, create_missing: b.create_missing !== false, dry_run: dry }, timeoutMs: 45000 });
    const s = { ...sumTeachers(r.body), local: built.local };
    await log('teachers', dry, r.status, s);
    out.teachers = { http: r.status, ...s };
    if (r.status < 200 || r.status >= 300) return json({ ...out, ok: false, error: 'teachers' });
  }
  if (b.only !== 'teachers') {
    if (!Object.keys(built.classes).length) return json({ ...out, ok: false, error: 'no_classes' });
    const r = await ssFetch('/timetable', { method: 'PUT', body: { periods: built.periods, classes: built.classes, dry_run: dry }, timeoutMs: 55000 });
    const s = { ...sumTimetable(r.body), local: built.local };
    await log('timetable', dry, r.status, s);
    out.timetable = { http: r.status, ...s };
    if (r.status < 200 || r.status >= 300) return json({ ...out, ok: false, error: 'timetable' });
  }
  if (b.cron) await subRetry();   // หลังส่งครูแล้ว: ครูสอนแทนที่เพิ่งมีใน Smart School จะจับคู่ได้
  return json(out);
}
// ส่งคาบสอนแทนที่ยังไม่สำเร็จซ้ำ (cron ทุกคืน)
async function subRetry() {
  try { const sb = await retrySubs(db, bangkok(new Date()).date); if (Object.keys(sb).length) console.log('sub retry', JSON.stringify(sb)); } catch (e) { console.error('sub retry', String(e).slice(0, 120)); }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  if (!(await isServiceRole(req))) return json({ ok: false }, 401);
  // deno-lint-ignore no-explicit-any
  let b: any = {};
  try { b = await req.json(); } catch { /* ว่าง */ }
  try {
    switch (b?.action) {
      case 'status': {   // บอกแค่ว่าตั้ง secret แล้วหรือยัง (ไม่ส่งค่า) + log ล่าสุด + จำนวนคำขอ
        const [{ data: logs }, { data: st }, tr, pe] = await Promise.all([
          db.from('smartschool_sync_log').select('id, kind, dry_run, ok, http, summary, created_at').order('id', { ascending: false }).limit(6),
          db.from('smartschool_state').select('key, value, updated_at'),
          db.from('transcript_requests').select('status').gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString()).limit(5000),
          db.from('grade_fix_petitions').select('status').gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString()).limit(5000),
        ]);
        const count = (rows: { status: string }[] | null) => (rows ?? []).reduce((a: Record<string, number>, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
        const state = Object.fromEntries((st ?? []).map((x) => [x.key, x.value]));
        return json({
          ok: true,
          configured: { url: !!Deno.env.get('SMARTSCHOOL_URL'), token: !!Deno.env.get('SMARTSCHOOL_TOKEN'), webhook_secret: !!Deno.env.get('SMARTSCHOOL_WEBHOOK_SECRET') },
          webhook_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/smartschool-webhook`,
          auto_push: state.auto_push === true, updates_last_id: state.updates_last_id ?? 0, group_rooms: GROUP_ROOMS,
          logs: logs ?? [], transcripts: count(tr.data), petitions: count(pe.data),
        });
      }
      case 'test': {     // GET /school (ชื่อโรงเรียน ปีการศึกษา) ใช้ทดสอบ token
        const r = await ssFetch('/school');
        await log('test', false, r.status, { message: r.body?.message });
        const s = r.body?.data ?? r.body;
        const sch = typeof s?.school === 'object' && s.school ? s.school : {};
        const name = [s?.name, s?.school_name, typeof s?.school === 'string' ? s.school : null, sch.name, sch.name_th].find((x) => typeof x === 'string' && x.trim());
        // Smart School v1.17.5+ ส่ง permissions และ webhook {url_set, secret_set} มาด้วย (ค่าเป็น boolean เท่านั้น)
        const bools = (o: unknown) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean').slice(0, 12)) : null);
        const perms = bools(s?.permissions), hook = bools(s?.webhook);
        // v1.17.11+: สถานะการส่ง webhook ฝั่ง Smart School (ไม่มีข้อมูลนักเรียน) · ตัดเป็นข้อความสั้น
        const w = s?.webhook && typeof s.webhook === 'object' ? s.webhook : {};
        const sstr = (v: unknown, n = 80) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : null);
        const pick = (o: any, keys: string[]) => (o && typeof o === 'object' ? Object.fromEntries(keys.map((k) => [k, sstr(o[k])]).filter(([, v]) => v !== null)) : null);
        const hookDiag = { pending: sstr(w.pending), last_event_id: sstr(w.last_event_id), last_delivered: pick(w.last_delivered, ['event_id', 'type', 'at']), last_failure: pick(w.last_failure, ['event_id', 'type', 'attempts', 'error', 'at', 'next_attempt_at']) };
        // ดึงสถานะคำขอที่ค้าง (GET /updates) ทันที ไม่ต้องรอ cron 10 นาที
        let poll: unknown = null, replay: unknown = null;
        if (r.status === 200) {
          const pr = await pollUpdates(db);
          const notices = 'notices' in pr ? pr.notices ?? [] : [];
          // ย้อนดู 100 เหตุการณ์ล่าสุดด้วย (กรณีเคยถูกข้ามเพราะโค้ดเก่า) · ไม่แจ้งเตือนซ้ำถ้าสถานะไม่เปลี่ยน
          const lastId = 'last_id' in pr && typeof pr.last_id === 'number' ? pr.last_id : 0;
          if (lastId > 0) { const rp = await replayRecent(db, lastId); notices.push(...rp.notices); replay = { done: rp.done, skipped: rp.skipped, items: 'items' in rp ? rp.items : 0 }; }
          if (notices.length) EdgeRuntime.waitUntil(sendNotices(db, notices).catch((e) => console.error('ss notice', String(e).slice(0, 120))));
          poll = { ok: pr.ok, done: 'done' in pr ? pr.done : 0, skipped: 'skipped' in pr ? pr.skipped : 0, notices: notices.length, last_id: 'last_id' in pr ? pr.last_id : null, http: 'http' in pr ? pr.http : undefined };
        }
        // ตรวจว่าไฟร์วอลล์ของโฮสต์บล็อกคำขอแบบไหน ใช้เลขนักเรียนปลอม 00000000 (ไม่มีจริง Smart School ตอบ 404/422 ไม่สร้างข้อมูล)
        const probes: { name: string; http: number; json: boolean }[] = [];
        if (b.probe === true && r.status === 200) {
          const F = '/students/00000000';
          const list: [string, string, string, unknown][] = [
            ['GET pp1', 'GET', F + '/pp1-requests', undefined],
            ['POST pp1 ไม่มี body', 'POST', F + '/pp1-requests', undefined],
            ['POST pp1 {}', 'POST', F + '/pp1-requests', {}],
            ['POST pp1 ข้อมูลจริง', 'POST', F + '/pp1-requests', { purpose: 'FURTHER_STUDY', copies: 1, external_id: 'ck-t-0' }],
            ['PUT pp1 ข้อมูลจริง', 'PUT', F + '/pp1-requests', { purpose: 'FURTHER_STUDY', copies: 1, external_id: 'ck-t-0' }],
            ['POST /probe ข้อมูลจริง', 'POST', '/probe', { purpose: 'FURTHER_STUDY', copies: 1, external_id: 'ck-t-0' }],
            ['PUT /probe ข้อมูลจริง', 'PUT', '/probe', { purpose: 'FURTHER_STUDY', copies: 1, external_id: 'ck-t-0' }],
            ['POST คำร้อง {}', 'POST', F + '/grade-petitions', {}],
            ['POST /school {}', 'POST', '/school', {}],
          ];
          for (const [name, method, path, body] of list) {
            const x = await ssFetch(path, { method, body, timeoutMs: 8000 });
            probes.push({ name, http: x.status, json: x.body?.error !== 'not_json' });
          }
          console.error('ss probe', probes.map((p) => `${p.name}=${p.http}${p.json ? '' : '(html)'}`).join(' | '));
        }
        return json({ poll, replay, hook_diag: hookDiag, probes: probes.length ? probes : undefined, ok: r.status === 200, http: r.status, school: r.status === 200 ? { name: name ?? null, academic_year: s?.academic_year ?? s?.current_academic_year ?? sch.academic_year ?? null, term: s?.term ?? s?.current_term ?? null, today: s?.today ?? null } : undefined, permissions: perms, webhook: hook, version: typeof s?.version === 'string' ? s.version.slice(0, 20) : null, client: typeof s?.client === 'string' ? s.client.slice(0, 40) : null });
      }
      case 'push': return await push(b);
      case 'auto': {
        await db.from('smartschool_state').upsert({ key: 'auto_push', value: b.on === true, updated_at: new Date().toISOString() });
        return json({ ok: true, auto_push: b.on === true });
      }
      case 'sub': {   // ส่งคาบสอนแทนหนึ่งรายการ (id แถว substitutes) ใช้ตรวจ/ส่งซ้ำด้วยมือ
        const id = Number(b.id);
        if (!Number.isInteger(id)) return json({ ok: false }, 400);
        return json({ ok: true, result: await syncSub(db, id) });
      }
      case 'poll': {
        const r = await pollUpdates(db);
        const notices = 'notices' in r ? r.notices ?? [] : [];
        if (notices.length) EdgeRuntime.waitUntil(sendNotices(db, notices).catch((e) => console.error('ss notice', String(e).slice(0, 120))));
        return json({ ...r, notices: notices.length });
      }
      default: return json({ ok: false }, 400);
    }
  } catch (e) {
    console.error('smartschool-push', String(e).slice(0, 200));
    return json({ ok: false, error: 'server' }, 500);
  }
});
