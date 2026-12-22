// เชื่อม Smart School (เอกสาร API.md ของ smart-school v1.17.1)
// - ssFetch: เรียก /api/v1/integrations/* ด้วย SMARTSCHOOL_TOKEN (อยู่ใน secret เท่านั้น ห้ามส่งออกไปหน้าเว็บ ห้าม log)
// - applyEvents: ประมวลผลสถานะกลับ (transcript.status / petition.status) ใช้ร่วมกันทั้ง webhook และการดึง /updates
// - verifySignature: ตรวจลายเซ็น HMAC ของ webhook
import { pushToPerson, type PushPayload } from './push.ts';

const enc = new TextEncoder();
const API = '/api/v1/integrations';

export const ssConfigured = () => !!(Deno.env.get('SMARTSCHOOL_URL') && Deno.env.get('SMARTSCHOOL_TOKEN'));

// ซ่อนเลขประจำตัวใน path ก่อน log
const maskPath = (p: string) => p.split('?')[0].replace(/\/students\/[^/]+/, '/students/*');

// deno-lint-ignore no-explicit-any
export type SsRes = { status: number; body: any };
export async function ssFetch(path: string, opt: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<SsRes> {
  const base = (Deno.env.get('SMARTSCHOOL_URL') ?? '').trim().replace(/\/+$/, '');
  const token = (Deno.env.get('SMARTSCHOOL_TOKEN') ?? '').trim();
  if (!base || !token) return { status: 0, body: { error: 'not_configured' } };
  try {
    const res = await fetch(base + API + path, {
      method: opt.method ?? 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json',
        ...(opt.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined,
      signal: AbortSignal.timeout(opt.timeoutMs ?? 15000),
    });
    const text = await res.text().catch(() => '');
    // deno-lint-ignore no-explicit-any
    let body: any = {}; let isJson = true;
    try { body = text ? JSON.parse(text) : {}; } catch { isJson = false; }
    if (res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 429) {
      // 401/403: บอกว่าเป็น JSON ของ Smart School หรือหน้า HTML ของ WAF/โฮสต์ · ตัดตัวเลขยาว (รหัสนักเรียน) ออก
      const peek = text.replace(/\s+/g, ' ').slice(0, 200).replace(/\d{4,}/g, '*');
      console.error('smartschool', opt.method ?? 'GET', maskPath(path), res.status, res.headers.get('content-type') ?? '-', isJson ? 'json' : 'NOT_JSON', peek);
      if (!isJson) body = { error: 'not_json', http_ct: (res.headers.get('content-type') ?? '').slice(0, 40) };
    }
    return { status: res.status, body };
  } catch (e) {
    console.error('smartschool fetch', opt.method ?? 'GET', maskPath(path), String(e).slice(0, 120));
    return { status: 0, body: {} };
  }
}

// API อาจห่อผลไว้ใน {data: ...} (แบบ Laravel resource) หรือไม่ห่อ รับได้ทั้งสองแบบ
// deno-lint-ignore no-explicit-any
// โฮสต์ของ Smart School บางแห่ง (ModSecurity/Imunify) บล็อก POST จากเซิร์ฟเวอร์ แต่ให้ PUT ผ่าน
// Smart School v1.17.7+ รับ PUT ได้ทุก route ที่เคยเป็น POST จึงลอง PUT ก่อน ถ้ายังไม่มี route (405/404 ไม่ใช่ข้อความไทย) ค่อยใช้ POST
// ส่วน ปพ.1 ใช้ /pp1-requests (v1.17.6+) แล้วถอยไป /transcript-requests ถ้าโรงเรียนยังไม่อัปเดต
export const thaiMsg = (b: { message?: unknown } | null) => typeof b?.message === 'string' && /[\u0E00-\u0E7F]/.test(b.message);
// 404 ที่ไม่ใช่ "ไม่มี route": error=student_not_found (v1.17.8+), ข้อความไทย, หรือ "No query results" ของ Laravel (v1.17.7 ไม่พบนักเรียน)
// deno-lint-ignore no-explicit-any
export const studentMissing = (b: any) => b?.error === 'student_not_found' || thaiMsg(b) || (typeof b?.message === 'string' && b.message.startsWith('No query results'));
export const noRoute = (r: { status: number; body: { message?: unknown } | null }) => r.status === 405 || (r.status === 404 && !studentMissing(r.body));
export async function ssWrite(path: string, body: unknown) {
  const r = await ssFetch(path, { method: 'PUT', body });
  if (!noRoute(r)) return r;
  console.error('smartschool PUT', r.status, 'fallback POST (Smart School ต่ำกว่า v1.17.7?)');
  return await ssFetch(path, { method: 'POST', body });
}
// ปีการศึกษา/ภาคเรียนจาก Smart School: which = 'cur' ภาคนี้ · 'prev' ภาคก่อนหน้า (ภาค 1 → ภาค 2 ของปีก่อน) · ปีเป็น พ.ศ.
export async function ssTerm(which: 'cur' | 'prev'): Promise<{ academic_year: string; term: number } | null> {
  const r = await ssFetch('/school', { timeoutMs: 8000 });
  if (r.status !== 200) return null;
  const s = r.body?.data ?? r.body;
  const ay = s?.academic_year && typeof s.academic_year === 'object' ? s.academic_year : {};
  let year = Number(ay.year ?? s?.year), term = Number(ay.term ?? s?.term);
  if (!Number.isInteger(year) || !Number.isInteger(term)) {
    const m = String(ay.name ?? s?.academic_year ?? '').match(/([1-3])\s*\/\s*(25\d{2}|20\d{2})/);
    if (!m) return null;
    term = Number(m[1]); year = Number(m[2]);
  }
  if (year < 2400) year += 543;
  if (term < 1 || term > 3) return null;
  if (which === 'prev') { if (term >= 2) term = term === 3 ? 2 : 1; else { term = 2; year -= 1; } }
  return { academic_year: String(year), term };
}
export const unwrapOne = (b: any) => (b && typeof b === 'object' && b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : b);
// deno-lint-ignore no-explicit-any
export const unwrapList = (b: any): any[] => (Array.isArray(b) ? b : Array.isArray(b?.data) ? b.data : Array.isArray(b?.items) ? b.items : []);

const hex = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ลายเซ็น webhook: "sha256=" + hex(HMAC_SHA256(secret, timestamp + "." + rawBody)) และ timestamp ห่างจากตอนนี้ไม่เกิน 5 นาที
// คืนเหตุผลที่ไม่ผ่าน (ไม่มีความลับในข้อความ) หรือ null ถ้าผ่าน · ts รับทั้งวินาทีและมิลลิวินาที (เซ็นด้วยสตริง ts ตามที่ส่งมา)
export async function signatureProblem(secret: string, ts: string, raw: string, sig: string, nowSec = Date.now() / 1000): Promise<string | null> {
  ts = ts.trim(); sig = sig.trim();
  if (!secret) return 'no_secret';
  if (!ts || !sig) return 'no_headers';
  if (!/^\d{9,13}$/.test(ts)) return 'bad_ts';
  const sec = ts.length >= 12 ? Number(ts) / 1000 : Number(ts);
  if (Math.abs(nowSec - sec) > 300) return 'expired';
  if (!/^sha256=[0-9a-f]{64}$/i.test(sig)) return 'bad_format';
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${raw}`)));
  return safeEqual('sha256=' + hex(mac), sig.toLowerCase()) ? null : 'mismatch';
}
export async function verifySignature(secret: string, ts: string, raw: string, sig: string, nowSec = Date.now() / 1000): Promise<boolean> {
  return (await signatureProblem(secret, ts, raw, sig, nowSec)) === null;
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : v == null ? null : String(v).slice(0, n));
const isoOrNull = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const dateOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const intOrNull = (v: unknown) => (Number.isSafeInteger(Number(v)) && v !== null && v !== '' ? Number(v) : null);

// แปลงผลจาก Smart School เป็นคอลัมน์ของเรา (ใช้ทั้งตอนยื่น ตอนยกเลิก และตอนได้สถานะกลับ)
// deno-lint-ignore no-explicit-any
export function transcriptCols(d: any) {
  const c: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (intOrNull(d?.id)) c.ss_id = intOrNull(d.id);
  if (typeof d?.status === 'string') c.status = d.status.slice(0, 20);
  if ('status_label' in (d ?? {})) c.status_label = str(d.status_label, 80);
  if ('purpose_label' in (d ?? {})) c.purpose_label = str(d.purpose_label, 80);
  if ('queue_no' in (d ?? {})) c.queue_no = intOrNull(d.queue_no);
  if ('request_date' in (d ?? {})) c.request_date = dateOrNull(d.request_date);
  if ('photo_note' in (d ?? {})) c.photo_note = str(d.photo_note, 300);
  if ('note' in (d ?? {})) c.note = str(d.note, 500);
  const up = isoOrNull(d?.updated_at);
  if (up) c.ss_updated_at = up;
  return c;
}
// deno-lint-ignore no-explicit-any
export function petitionCols(d: any) {
  const c: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (intOrNull(d?.id)) c.ss_id = intOrNull(d.id);
  if (typeof d?.status === 'string') c.status = d.status.slice(0, 20);
  if ('status_label' in (d ?? {})) c.status_label = str(d.status_label, 80);
  if ('note' in (d ?? {})) c.note = str(d.note, 500);
  if ('reviewed_at' in (d ?? {})) c.reviewed_at = isoOrNull(d.reviewed_at);
  const up = isoOrNull(d?.updated_at);
  if (up) c.ss_updated_at = up;
  return c;
}

export type Notice = { student: string; payload: PushPayload; key: string };
type Ev = { id?: unknown; type?: unknown; occurred_at?: unknown; data?: Record<string, unknown> };

// ข้อความแจ้งเตือน (ขึ้นบนหน้าจอล็อกได้: ไม่ใส่เหตุผลของวิชาการ ให้เปิดแอปดูเอง)
function noticeFor(kind: 'transcript' | 'petition', status: string, row: Record<string, unknown>): PushPayload | null {
  const base = { url: './?ss=1', tag: 'ss-' + kind };
  if (kind === 'transcript') {
    if (status === 'received') return { ...base, title: 'ClassKhab · ปพ.1', body: 'วิชาการรับรูปแล้ว กำลังทำ ปพ.1' };
    if (status === 'ready') return { ...base, title: 'ClassKhab · ปพ.1', body: 'ปพ.1 เสร็จแล้ว มารับได้ที่ห้องวิชาการ' };
    if (status === 'cancelled') return { ...base, title: 'ClassKhab · ปพ.1', body: 'คำขอ ปพ.1 ถูกยกเลิก เปิดแอปเพื่อดูรายละเอียด' };
    return null;
  }
  const what = `คำร้องแก้ ${row.grade} วิชา ${row.subject_code}`;
  if (status === 'approved') return { ...base, title: 'ClassKhab · คำร้องแก้ 0 ร มส.', body: what + ' ได้รับอนุมัติ' };
  if (status === 'rejected') return { ...base, title: 'ClassKhab · คำร้องแก้ 0 ร มส.', body: what + ' ไม่อนุมัติ เปิดแอปเพื่อดูเหตุผล' };
  if (status === 'pending') return { ...base, title: 'ClassKhab · คำร้องแก้ 0 ร มส.', body: what + ' กลับไปรอพิจารณาอีกครั้ง' };
  if (status === 'cancelled') return { ...base, title: 'ClassKhab · คำร้องแก้ 0 ร มส.', body: what + ' ถูกยกเลิก' };
  return null;
}

// ประมวลผลเหตุการณ์จาก Smart School: ข้ามที่เคยทำแล้ว · หาคำขอด้วย external_id (หรือ id ฝั่งโน้น) · รหัสนักเรียนต้องตรงกับเจ้าของคำขอ
// ข้ามเหตุการณ์ที่เก่ากว่าสถานะที่มีอยู่ · คืนรายการแจ้งเตือนให้ผู้เรียกส่งต่อเบื้องหลัง (webhook ต้องตอบภายใน 5 วินาที)
// ถ้าเขียนฐานข้อมูลไม่สำเร็จจะ throw ให้ผู้เรียกตอบ 500 → Smart School ส่งซ้ำเอง
// deno-lint-ignore no-explicit-any
export async function applyEvents(db: any, events: Ev[], opt: { ignoreSeen?: boolean } = {}): Promise<{ done: number; skipped: number; notices: Notice[] }> {
  let done = 0, skipped = 0;
  const notices: Notice[] = [];
  for (const ev of events.slice(0, 200)) {
    const id = intOrNull(ev?.id);
    const type = typeof ev?.type === 'string' ? ev.type : '';
    if (!id || id <= 0) { skipped++; continue; }
    const { data: seen } = await db.from('smartschool_events').select('id').eq('id', id).maybeSingle();
    if (seen && !opt.ignoreSeen) { skipped++; continue; }
    if (seen && type === 'notify') { skipped++; continue; }   // ไม่ส่งแจ้งเตือนทั่วไปซ้ำตอนย้อนประมวลผล
    const markSeen = async () => {
      const { error } = await db.from('smartschool_events').upsert({ id, type: type.slice(0, 40) || 'unknown' }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw new Error('mark ' + error.message);
    };
    const d = ev.data ?? {};
    if (type === 'notify') {   // แจ้งเตือนทั่วไปจาก Smart School (แทน Telegram) → push เข้า ClassKhab
      notices.push(...(await notifyTargets(db, id, d)));
      await markSeen(); done++; continue;
    }
    const kind = type === 'transcript.status' ? 'transcript' : type === 'petition.status' ? 'petition' : null;
    // type ที่ไม่รู้จัก / หาคำขอไม่เจอ: ไม่บันทึกว่าเคยทำ (ถ้าแก้โค้ดภายหลังจะได้ประมวลผลซ้ำได้) · log แค่ id/type/เหตุผล
    if (!kind) { console.error('ss event skip', id, type.slice(0, 40), 'unknown_type'); skipped++; continue; }

    // ผลแก้ 0 ร มส. ที่ครูส่งจากหน้าแก้ 0 ร มส. (grade_fix_results, external_id ck-r-<id>)
    const rm = kind === 'petition' && typeof d.external_id === 'string' ? d.external_id.match(/^ck-r-(\d{1,15})$/) : null;
    if (rm) {
      const { data: res } = await db.from('grade_fix_results').select('id, work_id, student_id, subject, teacher_code, status').eq('id', Number(rm[1])).maybeSingle();
      if (!res) { console.error('ss event skip', id, type, 'no_result_row'); skipped++; continue; }
      if (String(d.student_code ?? '') !== res.student_id) { console.error('ss event skip', id, type, 'student_mismatch'); await markSeen(); skipped++; continue; }
      const st = typeof d.status === 'string' ? d.status : '';
      const now = new Date().toISOString();
      // approved = วิชาการลงผลแล้ว · rejected/cancelled = ไม่รับผลนี้ (ครูแก้แล้วส่งใหม่ได้) · pending = วิชาการกดแก้ผล กลับไปรอ
      let next: Record<string, unknown> | null = null;
      if (st === 'approved' && res.status !== 'recorded') next = { status: 'recorded', recorded_at: now, cancelled_at: null };
      else if ((st === 'rejected' || st === 'cancelled') && res.status !== 'cancelled') next = { status: 'cancelled', cancelled_at: now, recorded_at: null };
      else if (st === 'pending' && res.status !== 'sent') {
        const { count } = await db.from('grade_fix_results').select('id', { count: 'exact', head: true }).eq('work_id', res.work_id).neq('status', 'cancelled').neq('id', res.id);
        if (!count) next = { status: 'sent', recorded_at: null, cancelled_at: null };   // ครูส่งผลใหม่ไปแล้ว = ไม่ดึงอันเก่ากลับ
      }
      if (next) {
        const { error } = await db.from('grade_fix_results').update(next).eq('id', res.id);
        if (error) throw new Error('update result ' + error.message);
        const subj = String(res.subject ?? '').slice(0, 60);
        if (next.status === 'recorded') {
          notices.push({ student: res.student_id, payload: { title: 'ClassKhab · แก้ 0 ร มส.', body: 'ฝ่ายวิชาการลงผลการแก้ ' + subj + ' แล้ว', url: './?gf=1', tag: 'gf-result' }, key: `ssev:${id}` });
          notices.push({ student: 'T:' + res.teacher_code, payload: { title: 'ClassKhab · แก้ 0 ร มส.', body: 'วิชาการอนุมัติผลแก้ ' + subj + ' ของ ' + res.student_id + ' แล้ว', url: './?gf=1', tag: 'gf-result' }, key: `ssev:${id}:t` });
        } else if (next.status === 'cancelled' && st === 'rejected') {
          const why = str(d.note, 120);
          notices.push({ student: 'T:' + res.teacher_code, payload: { title: 'ClassKhab · แก้ 0 ร มส.', body: 'วิชาการไม่อนุมัติผลแก้ ' + subj + ' ของ ' + res.student_id + (why ? ': ' + why : '') + ' (แก้แล้วส่งใหม่ได้)', url: './?gf=1', tag: 'gf-result' }, key: `ssev:${id}:t` });
        }
      }
      await markSeen(); done++; continue;
    }
    const table = kind === 'transcript' ? 'transcript_requests' : 'grade_fix_petitions';
    const cols = kind === 'transcript'
      ? 'id, student_id, status, ss_updated_at'
      : 'id, student_id, status, ss_updated_at, grade, subject_code';
    const m = typeof d.external_id === 'string' ? d.external_id.match(kind === 'transcript' ? /^ck-t-(\d{1,15})$/ : /^ck-p-(\d{1,15})$/) : null;
    // deno-lint-ignore no-explicit-any
    let row: any = null;
    if (m) row = (await db.from(table).select(cols).eq('id', Number(m[1])).maybeSingle()).data;
    if (!row && intOrNull(d.id)) row = (await db.from(table).select(cols).eq('ss_id', intOrNull(d.id)).maybeSingle()).data;
    if (!row) { console.error('ss event skip', id, type, 'no_row', typeof d.external_id === 'string' ? d.external_id.slice(0, 20) : '-', Object.keys(d).slice(0, 15).join(',')); skipped++; continue; }
    if (String(d.student_code ?? '') !== row.student_id) {   // รหัสนักเรียนไม่ตรงเจ้าของคำขอ: ไม่แตะ
      console.error('ss event skip', id, type, 'student_mismatch', 'has_student_code', 'student_code' in d);
      await markSeen(); skipped++; continue;
    }
    const upd = isoOrNull(d.updated_at) ?? isoOrNull(ev.occurred_at);
    if (upd && row.ss_updated_at && Date.parse(upd) < Date.parse(row.ss_updated_at)) { await markSeen(); skipped++; continue; }

    const c = kind === 'transcript' ? transcriptCols(d) : petitionCols(d);
    if (upd) c.ss_updated_at = upd;
    const { error } = await db.from(table).update(c).eq('id', row.id);
    if (error) throw new Error('update ' + error.message);
    await markSeen(); done++;
    const status = typeof c.status === 'string' ? c.status : row.status;
    if (status !== row.status) {
      const p = noticeFor(kind, status, row);
      if (p) notices.push({ student: row.student_id, payload: p, key: `ssev:${id}` });
    }
  }
  return { done, skipped, notices };
}

// type "notify": data = {to: [{student_code}|{teacher_code}|{teacher_email_hash}] (≤200), title ≤60, body ≤200, url? (https โดเมน Smart School), category?}
// ข้อความขึ้นหน้าจอล็อกได้ ฝั่ง Smart School ตกลงจะไม่ใส่รายละเอียดอ่อนไหว · ผู้รับที่ไม่มีเครื่องเปิดแจ้งเตือนถูกข้ามเงียบๆ
// deno-lint-ignore no-explicit-any
async function notifyTargets(db: any, evId: number, d: Record<string, unknown>): Promise<Notice[]> {
  const title = str(d.title, 60), body = str(d.body, 200);
  if (!title || !body) return [];
  const tag = 'ss-' + (typeof d.category === 'string' && /^[a-z0-9_-]{1,30}$/i.test(d.category) ? d.category : 'notify');
  let url = './';
  try {
    const base = new URL(Deno.env.get('SMARTSCHOOL_URL') ?? '');
    const u = typeof d.url === 'string' ? new URL(d.url) : null;
    if (u && u.protocol === 'https:' && u.hostname === base.hostname) url = u.toString().slice(0, 300);
  } catch { /* ใช้หน้าแรก ClassKhab */ }
  const to = Array.isArray(d.to) ? d.to.slice(0, 200) : [];
  const who = new Set<string>();
  const hashes: string[] = [];
  for (const t of to) {
    if (!t || typeof t !== 'object') continue;
    const r = t as Record<string, unknown>;
    if (typeof r.student_code === 'string' && /^\d{4,8}$/.test(r.student_code)) who.add(r.student_code);
    else if (typeof r.teacher_code === 'string' && /^[A-Z0-9]{4}$/.test(r.teacher_code)) who.add('T:' + r.teacher_code);
    else if (typeof r.teacher_email_hash === 'string' && /^[0-9a-f]{64}$/.test(r.teacher_email_hash)) hashes.push(r.teacher_email_hash);
  }
  if (hashes.length) {
    const { data } = await db.from('teacher_emails').select('code_id').in('email_hash', hashes).not('code_id', 'is', null);
    for (const x of data ?? []) who.add('T:' + x.code_id);
  }
  return [...who].map((w) => ({ student: w, payload: { title: title.startsWith('ClassKhab') ? title : 'ClassKhab · ' + title, body, url, tag }, key: `ssev:${evId}:${w}` }));
}

// ส่งแจ้งเตือนทีละชุด (ล้มเหลวเงียบๆ ไม่กระทบสถานะที่บันทึกแล้ว)
// deno-lint-ignore no-explicit-any
export async function sendNotices(db: any, notices: Notice[]) {
  for (let i = 0; i < notices.length; i += 20) {
    await Promise.allSettled(notices.slice(i, i + 20).map((n) => pushToPerson(db, n.student, n.payload, n.key, 86400)));
  }
}

// ดึงเหตุการณ์ที่ค้าง (สำรองกรณี webhook ตกหล่น) ต่อจาก updates_last_id
// deno-lint-ignore no-explicit-any
// ย้อนประมวลผลเหตุการณ์ล่าสุด (สูงสุด 100) แม้เคยทำแล้ว: ใช้แก้กรณีเหตุการณ์ถูกข้ามเพราะโค้ดเก่า
// ปลอดภัย: สถานะเดิมซ้ำไม่แจ้งเตือนซ้ำ · เหตุการณ์เก่ากว่าสถานะปัจจุบันถูกข้าม · notify ไม่ส่งซ้ำ
// deno-lint-ignore no-explicit-any
export async function replayRecent(db: any, lastId: number, count = 100) {
  const after = Math.max(0, lastId - count);
  const r = await ssFetch(`/updates?after=${after}&limit=100`);
  if (r.status !== 200) return { ok: false, http: r.status, done: 0, skipped: 0, notices: [] as Notice[] };
  const items = unwrapList(r.body);
  const res = await applyEvents(db, items, { ignoreSeen: true });
  return { ok: true, items: items.length, ...res };
}
// deno-lint-ignore no-explicit-any
export async function pollUpdates(db: any, maxPages = 5) {
  if (!ssConfigured()) return { ok: true, skipped: 'not_configured' };
  const { data: st } = await db.from('smartschool_state').select('value').eq('key', 'updates_last_id').maybeSingle();
  let after = Number(st?.value ?? 0) || 0;
  let done = 0, skipped = 0;
  const notices: Notice[] = [];
  for (let page = 0; page < maxPages; page++) {
    const r = await ssFetch(`/updates?after=${after}&limit=100`);
    if (r.status !== 200) return { ok: false, http: r.status, done, skipped, notices };
    const items = unwrapList(r.body);
    if (!items.length) break;
    const res = await applyEvents(db, items);
    done += res.done; skipped += res.skipped; notices.push(...res.notices);
    const last = intOrNull(r.body?.last_id) ?? Math.max(...items.map((x: Ev) => intOrNull(x?.id) ?? 0));
    if (!last || last <= after) break;
    after = last;
    await db.from('smartschool_state').upsert({ key: 'updates_last_id', value: after, updated_at: new Date().toISOString() });
    if (items.length < 100) break;
  }
  return { ok: true, done, skipped, notices, last_id: after };
}

// ---------- สอนแทน → Smart School (ตารางเปลี่ยนเฉพาะวัน, 13 ธ.ค. 2569) ----------
// ครูรับสอนแทนบนกระดาน (substitutes มี taker) = คาบนั้นของห้องนั้นเปลี่ยนครูเฉพาะวันนั้น · ส่งไปเส้น PUT /timetable/day-changes
// (สเปก: classkhab-features/smartschool-day-changes.md) หนึ่งคาบ = หนึ่งรายการ external_id 'ck-sub-<id>' reason 'sub' (upsert ส่งซ้ำได้)
// ยกเลิก/คืนคาบหลังส่งไปแล้ว = cancelled true · Smart School ยังไม่มีเส้นนี้ (404/405) = ss_status 'unsupported' ส่งซ้ำทุกคืนใน smartschool-push
const SS_ROOM = /^ม\.[1-6]\/\d{1,2}(\([A-Z]{2,4}\))?$/;
// deno-lint-ignore no-explicit-any
export async function syncSub(db: any, id: number): Promise<string> {
  if (!ssConfigured()) return 'not_configured';
  const { data: s } = await db.from('substitutes').select('id, class_id, day, period, subject, requester_id, taker_id, taker_name, cancelled, ss_status').eq('id', id).maybeSingle();
  if (!s) return 'skip';
  if (!SS_ROOM.test(s.class_id)) { await db.from('substitutes').update({ ss_status: 'skip' }).eq('id', id); return 'skip'; }
  const off = s.cancelled === true || !s.taker_id;
  // ไม่เคยส่งถึงแน่ๆ (ยังไม่ส่ง/ไม่มีเส้น) ไม่ต้องยกเลิก · 'error' อาจส่งถึงแล้วแต่ครูไม่ตรง (teacher_matched:false) ต้องส่งยกเลิกด้วย (แก้ 14 ธ.ค. 2569)
  if (off && (s.ss_status == null || s.ss_status === 'unsupported' || s.ss_status === 'skip')) { await db.from('substitutes').update({ ss_status: 'ok' }).eq('id', id); return 'ok'; }
  const dow = new Date(s.day + 'T00:00:00Z').getUTCDay();
  const { data: it } = await db.from('schedule_items').select('subject, subject_name, room').eq('class_id', s.class_id).eq('day', dow).eq('period', s.period).maybeSingle();
  const subject = String(it?.subject ?? s.subject ?? '').trim().slice(0, 20);
  const change = {
    external_id: 'ck-sub-' + s.id, date: s.day, class: s.class_id, period: s.period,
    subject, subject_name: it?.subject_name ?? undefined, room: it?.room && it.room !== '-' ? it.room : undefined,
    teacher_code: s.taker_id ?? undefined, teacher: s.taker_name ?? undefined, original_teacher_code: s.requester_id, original_subject: subject || undefined,
    reason: 'sub', cancelled: off,
  };
  const r = await ssFetch('/timetable/day-changes', { method: 'PUT', body: { changes: [change], dry_run: false }, timeoutMs: 20000 });
  // ครูสอนแทนที่ Smart School ยังไม่รู้จัก ได้ 200 แต่ teacher_matched:false = ยังไม่ตั้งครูแทน ให้ cron ส่งซ้ำหลังซิงก์ครู
  const unmatched = !off && Array.isArray(r.body?.items) && r.body.items.some((x: { teacher_matched?: boolean }) => x?.teacher_matched === false);
  const st = r.status >= 200 && r.status < 300 ? (unmatched ? 'error' : 'ok') : noRoute(r) ? 'unsupported' : 'error';
  await db.from('substitutes').update({ ss_status: st }).eq('id', id);
  await db.from('smartschool_sync_log').insert({
    kind: 'sub', dry_run: false, ok: st === 'ok', http: r.status,
    summary: { sub_id: id, result: st, cancelled: off, teacher_unmatched: unmatched || undefined, message: typeof r.body?.message === 'string' ? r.body.message.slice(0, 200) : undefined, errors: r.body?.errors },
  });
  return st;
}
// ส่งซ้ำ (cron ทุกคืน): คาบสอนแทนที่มีคนรับแล้วและยังไม่ถึงวัน ที่ยังส่งไม่สำเร็จ
// deno-lint-ignore no-explicit-any
export async function retrySubs(db: any, today: string, max = 40): Promise<Record<string, number>> {
  if (!ssConfigured()) return {};
  const { data } = await db.from('substitutes').select('id').eq('cancelled', false).not('taker_id', 'is', null)
    .gte('day', today).or('ss_status.is.null,ss_status.in.(error,unsupported)').order('id').limit(max);
  // คาบที่ยกเลิก/คืนแล้วแต่ส่งยกเลิกไม่สำเร็จ ก็ส่งซ้ำด้วย (ไม่งั้น Smart School ค้างครูสอนแทนผิด)
  const { data: offs } = await db.from('substitutes').select('id').eq('ss_status', 'error').gte('day', today)
    .or('cancelled.eq.true,taker_id.is.null').order('id').limit(max);
  const out: Record<string, number> = {};
  for (const r of [...(data ?? []), ...(offs ?? [])] as { id: number }[]) {
    const st = await syncSub(db, r.id);
    out[st] = (out[st] ?? 0) + 1;
    if (st === 'unsupported') break;   // Smart School ยังไม่มีเส้นนี้ ไม่ต้องลองตัวอื่น
  }
  return out;
}
