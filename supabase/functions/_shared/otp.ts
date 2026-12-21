// ตัวช่วย OTP (ฟังก์ชันล้วน ทดสอบด้วย node --test ได้)
const enc = new TextEncoder();

// รับ "29468@thaboschool.ac.th" หรือพิมพ์แค่ "29468" → คืนเลขประจำตัว ไม่งั้น null (โดเมนต้องตรงเป๊ะ)
export function parseStudentId(raw: unknown, domain: string): string | null {
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const s = raw.trim().toLowerCase();
  const m = s.match(/^(\d{4,8})(?:@(.+))?$/);
  if (!m) return null;
  if (m[2] !== undefined && m[2] !== domain.toLowerCase()) return null;
  return m[1];
}

// อีเมลครู (ไม่ใช่เลขประจำตัวนักเรียน): รูปแบบอีเมลทั่วไป ตัวพิมพ์เล็ก ไม่เกิน 80 ตัวอักษร ไม่งั้น null
export function parseTeacherEmail(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const s = raw.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s) ? s : null;
}

// อีเมล @ndlp.go.th ของนักเรียน → คืนแบบตัวพิมพ์เล็ก ไม่งั้น null
export const NDLP_RE = /^[a-z0-9._%+-]+@ndlp\.go\.th$/;
export function parseNdlpEmail(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const s = raw.trim().toLowerCase();
  return NDLP_RE.test(s) ? s : null;
}

const sha256hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');

// แฮชอีเมลครูที่เก็บในตาราง teacher_emails (ต้องตรงกับสคริปต์ที่ใช้ตอนนำเข้ารายชื่อ)
export const teacherHash = (email: string) => sha256hex('classkhab-teacher|' + email);
// แฮชอีเมล ndlp ที่ยังไม่ได้ผูก (ตาราง ndlp_unlinked_hits) prefix ต่างจากครู
export const ndlpHash = (email: string) => sha256hex('classkhab-ndlp|' + email);

export function genCode(): string {
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= 4_294_000_000);   // กัน modulo bias
  return String(a[0] % 1_000_000).padStart(6, '0');
}

export async function hashCode(code: string, studentId: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(`otp:${studentId}:${code}`)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function mailContent(code: string) {
  return {
    subject: `รหัสเข้า ClassKhab: ${code}`,
    text: `รหัสเข้าใช้งาน ClassKhab ของคุณคือ ${code}\nใช้ได้ภายใน 10 นาที และใช้ได้ครั้งเดียว\nถ้าไม่ได้เป็นคนขอรหัส ไม่ต้องทำอะไร ห้ามบอกรหัสนี้กับใคร`,
    html: `<div style="font-family:Sarabun,Arial,sans-serif;font-size:16px;color:#111"><p>รหัสเข้าใช้งาน <b>ClassKhab</b> ของคุณคือ</p><p style="font-size:34px;font-weight:800;letter-spacing:6px;margin:8px 0">${code}</p><p>ใช้ได้ภายใน 10 นาที และใช้ได้ครั้งเดียว<br>ถ้าไม่ได้เป็นคนขอรหัส ไม่ต้องทำอะไร ห้ามบอกรหัสนี้กับใคร</p></div>`,
  };
}

// รหัสยืนยันตอนผูกอีเมล ndlp กับบัญชีนักเรียน (หน้าตั้งค่า)
export function linkMailContent(code: string) {
  return {
    subject: `รหัสผูกอีเมลกับ ClassKhab: ${code}`,
    text: `มีคนขอผูกอีเมลนี้กับบัญชีนักเรียนใน ClassKhab รหัสยืนยันคือ ${code}\nใช้ได้ภายใน 10 นาที ถ้าไม่ได้เป็นคนขอ ไม่ต้องทำอะไร ห้ามบอกรหัสนี้กับใคร`,
    html: `<div style="font-family:Sarabun,Arial,sans-serif;font-size:16px;color:#111"><p>มีคนขอผูกอีเมลนี้กับบัญชีนักเรียนใน <b>ClassKhab</b> รหัสยืนยันคือ</p><p style="font-size:34px;font-weight:800;letter-spacing:6px;margin:8px 0">${code}</p><p>ใช้ได้ภายใน 10 นาที<br>ถ้าไม่ได้เป็นคนขอ ไม่ต้องทำอะไร ห้ามบอกรหัสนี้กับใคร</p></div>`,
  };
}

// แจ้งว่าแอดมินอนุมัติคำขอผูกแล้ว (คำขอจากเซสชันรหัสห้อง)
export function linkedMailContent() {
  return {
    subject: 'ผูกอีเมล ndlp กับ ClassKhab แล้ว',
    text: 'แอดมินอนุมัติให้อีเมลนี้เข้า ClassKhab ได้แล้ว พิมพ์อีเมลนี้ในหน้าเข้าสู่ระบบแล้วกด "ส่งรหัสเข้าอีเมล"\nถ้าไม่ได้เป็นคนขอ แจ้งแอดมินในแอปหรือครูประจำชั้น',
    html: '<div style="font-family:Sarabun,Arial,sans-serif;font-size:16px;color:#111"><p>แอดมินอนุมัติให้อีเมลนี้เข้า <b>ClassKhab</b> ได้แล้ว</p><p>พิมพ์อีเมลนี้ในหน้าเข้าสู่ระบบแล้วกด "ส่งรหัสเข้าอีเมล"</p><p>ถ้าไม่ได้เป็นคนขอ แจ้งแอดมินในแอปหรือครูประจำชั้น</p></div>',
  };
}

// เลือกทางล็อกอินจากอีเมลที่พิมพ์ (ใช้ทั้ง otp-request และ otp-verify ให้ตรงกัน)
//  อีเมลโรงเรียน/เลขประจำตัว → นักเรียน · @ndlp.go.th ที่ผูกแล้ว → นักเรียนคนนั้น (ส่งรหัสไปอีเมล ndlp)
//  @ndlp.go.th ที่ยังไม่ผูก → 'ndlp_unlinked' (ห้ามไหลไปทางครู: เดิมตอบ ok แต่ไม่ส่งอีเมล นักเรียนเลยรอเก้อ) · อื่นๆ → ครู
export type LoginRoute =
  | { kind: 'student'; sid: string; mailTo: string | null }
  | { kind: 'ndlp_unlinked'; email: string }
  | { kind: 'teacher'; email: string }
  | { kind: 'format' };
//  ครูที่ใช้อีเมล @ndlp.go.th และอยู่ใน teacher_emails (เทียบแฮช) ยังไปทางครูได้เหมือนเดิม
export async function routeLogin(raw: unknown, domain: string, findNdlp: (email: string) => Promise<string | null>, isTeacher: (email: string) => Promise<boolean> = async () => false): Promise<LoginRoute> {
  const sid = parseStudentId(raw, domain);
  if (sid) return { kind: 'student', sid, mailTo: null };
  const nd = parseNdlpEmail(raw);
  if (nd) {
    const s = await findNdlp(nd);
    if (s) return { kind: 'student', sid: s, mailTo: nd };
    return (await isTeacher(nd)) ? { kind: 'teacher', email: nd } : { kind: 'ndlp_unlinked', email: nd };
  }
  const t = parseTeacherEmail(raw);
  return t ? { kind: 'teacher', email: t } : { kind: 'format' };
}
