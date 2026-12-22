import { checkText } from './chatfilter.ts';

// ไฟล์แนบจากหน้าเว็บ (base64) ใช้ร่วมกัน: ใบงาน/งานที่ส่งของ "แก้ 0 ร มส." (gradefix) และใบงานการบ้าน (announcements)
// ตรวจชนิดจากเนื้อไฟล์จริง ไม่เชื่อนามสกุล · รูป/PDF/Word/PowerPoint/Excel ไม่เกิน 5 MB · งานที่นักเรียนส่ง (work) ไม่รับ PowerPoint/Excel
export const FILE_MAX = 5 * 1024 * 1024;
export const MIMES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
// คืนชื่อไฟล์ที่ล้างแล้ว หรือรหัสผิดพลาด 'file_type' | 'file_big'
// deno-lint-ignore no-explicit-any
export function fileIn(b: any, work: boolean): { bin: Uint8Array; mime: string; ext: string; name: string } | string {
  const mime = typeof b.mime === 'string' ? b.mime : '', ext = MIMES[mime];
  if (!ext || (work && ext === 'pptx') || (work && ext === 'xlsx')) return 'file_type';
  if (typeof b.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data) || b.data.length > Math.ceil(FILE_MAX / 3) * 4) return 'file_big';
  let bin: Uint8Array;
  try { bin = Uint8Array.from(atob(b.data), (c) => c.charCodeAt(0)); } catch { return 'file_type'; }
  if (!bin.length || bin.length > FILE_MAX) return 'file_big';
  const head = (n: number[]) => n.every((x, i) => bin[i] === x);
  const sniff = ext === 'pdf' ? head([0x25, 0x50, 0x44, 0x46]) : ext === 'jpg' ? head([0xff, 0xd8, 0xff]) : ext === 'png' ? head([0x89, 0x50, 0x4e, 0x47]) : head([0x50, 0x4b, 0x03, 0x04]);   // Office = zip
  if (!sniff) return 'file_type';
  const raw = (typeof b.name === 'string' ? b.name : '').split(/[\\/]/).pop()!.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[\u0000-\u001f<>:"|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || (work ? 'งานที่ส่ง' : 'ใบงาน');
  // ชื่อไฟล์จากกล้องเป็นเลขยาวๆ ตัวกรองมองเป็นเบอร์โทร: ไม่ปฏิเสธไฟล์ แต่ตั้งชื่อกลางๆ แทน
  const base = checkText(raw) === null ? raw : (work ? 'งาน' : 'ใบงาน');
  return { bin, mime, ext, name: base + '.' + ext };
}
export const randomId = () => [...crypto.getRandomValues(new Uint8Array(9))].map((x) => x.toString(16).padStart(2, '0')).join('');
// เปิดไฟล์ด้วยลิงก์ชั่วคราว 10 นาที: รูป/PDF เปิดดูในเบราว์เซอร์ได้ ไฟล์ Office บังคับดาวน์โหลดพร้อมชื่อไฟล์
// deno-lint-ignore no-explicit-any
export async function signedFileUrl(db: any, bucket: string, path: string, name: string): Promise<string | null> {
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, 600, /\.(pdf|jpg|png)$/i.test(name) ? undefined : { download: name });
  if (error || !data?.signedUrl) { console.error('signed url', bucket, error?.message); return null; }
  return data.signedUrl;
}
