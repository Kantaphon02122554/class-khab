// ชื่อครูที่แสดงให้นักเรียนเห็น (สอนแทน/นัดหมาย/ชีท): ครูพิมพ์ชื่อเองได้ (ชื่อในระบบอาจถูกตัดท้ายหรือครูอยากใช้ชื่อเล่น)
// แต่ต้องมี "ชื่อหรือนามสกุลจริงบางส่วน" ของตัวเองอยู่ในนั้น กันครูคนหนึ่งปลอมชื่อเป็นครูท่านอื่น ถ้าไม่ตรงใช้ชื่อจากระบบแทน
const TITLE = /^(ว่าที่ร้อยตรี|ว่าที่ร\.ต\.|นางสาว|นาย|นาง|น\.ส\.|ดร\.|ผศ\.|รศ\.|ศ\.|ครู|อาจารย์|อ\.)+/;

export function teacherDisplayName(full: string, typed: string, bad: (s: string) => string | null): string {
  const tokens = full.split(' ').map((w) => w.replace(TITLE, '').trim()).filter((w) => w.length >= 2);
  const fallback = tokens.length ? 'ครู' + tokens[0] : 'ครู';
  typed = typed.replace(/[<>]/g, '').trim();
  if (!typed || bad(typed) !== null) return fallback;
  if (!tokens.length) return typed;   // ไม่มีชื่อจริงให้เทียบ (ชื่อในระบบเป็นแค่ "ครู") ยอมรับตามที่พิมพ์
  return tokens.some((w) => typed.includes(w) || (w.length > 4 && typed.includes(w.slice(0, 4)))) ? typed : fallback;
}
