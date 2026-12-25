// ตรวจรูปที่ผู้ใช้แนบให้ AI (ใช้ร่วมกันทั้ง Khabind และช่างเกม): JPEG ที่หน้าเว็บย่อและวาดใหม่แล้วเท่านั้น
export const IMG_MAX = 300 * 1024;          // ไบต์ (หน้าเว็บย่อให้แล้ว)

// รูปจากหน้าเว็บ: base64 ของ JPEG ไม่เกิน IMG_MAX · มี EXIF = ไม่ได้ผ่านการวาดใหม่ (อาจมีตำแหน่งที่ถ่าย) ไม่รับ
export function imageError(v: unknown): 'image' | 'image_big' | null {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return 'image';
  if (v.length > Math.ceil(IMG_MAX / 3) * 4) return 'image_big';
  let bin: string;
  try { bin = atob(v); } catch { return 'image'; }
  if (bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8 || bin.charCodeAt(2) !== 0xff) return 'image';
  // ไล่ทีละ segment จนถึงข้อมูลภาพ (SOS)
  for (let i = 2; i + 4 <= bin.length && bin.charCodeAt(i) === 0xff;) {
    const m = bin.charCodeAt(i + 1);
    if (m === 0xda) break;
    if (m === 0xe1) return 'image';
    i += 2 + bin.charCodeAt(i + 2) * 256 + bin.charCodeAt(i + 3);
  }
  return null;
}
