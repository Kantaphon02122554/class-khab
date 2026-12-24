// ตรวจข้อความใน QR พร้อมเพย์ (มาตรฐาน EMVCo) รับเฉพาะโอนเข้าเบอร์โทรหรืออีวอลเล็ต
// ไม่รับ: ลิงก์, QR อย่างอื่น, พร้อมเพย์แบบเลขบัตรประชาชน (เลขบัตรอยู่ใน QR แบบอ่านได้ ผู้ซื้อจะเห็น)
function crc16(s: string): string {
  let c = 0xffff;
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i) << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(s: string): Map<string, string> | null {
  const out = new Map<string, string>();
  let i = 0;
  while (i < s.length) {
    const head = s.slice(i, i + 4);
    if (!/^\d{4}$/.test(head)) return null;
    const len = Number(head.slice(2));
    const value = s.slice(i + 4, i + 4 + len);
    if (value.length !== len || out.has(head.slice(0, 2))) return null;
    out.set(head.slice(0, 2), value);
    i += 4 + len;
  }
  return out;
}

export function promptPayError(payload: unknown): 'format' | 'type' | 'national_id' | null {
  if (typeof payload !== 'string' || payload.length < 30 || payload.length > 300 || !/^[\x20-\x7e]+$/.test(payload)) return 'format';
  if (payload.slice(-8, -4) !== '6304' || crc16(payload.slice(0, -4)) !== payload.slice(-4).toUpperCase()) return 'format';
  const top = tlv(payload);
  if (!top || top.get('00') !== '01' || top.get('53') !== '764' || top.get('58') !== 'TH') return 'format';
  // อนุญาตเฉพาะช่องที่จำเป็น: ไม่มีช่องรับเงินอื่น ยอดเงินตายตัว ทิป หรือค่าธรรมเนียม ที่แอปธนาคารอาจหยิบไปใช้
  for (const tag of top.keys()) if (!['00', '01', '29', '53', '58', '63'].includes(tag)) return 'type';
  const acc = tlv(top.get('29') ?? '');
  if (!acc || acc.get('00') !== 'A000000677010111') return 'type';
  if (acc.has('02')) return 'national_id';
  // บัญชีปลายทางมีได้ช่องเดียว: เบอร์โทร (01) หรืออีวอลเล็ต (03) เท่านั้น
  if (acc.size !== 2) return 'type';
  if (!/^0066\d{9}$/.test(acc.get('01') ?? '') && !/^\d{15}$/.test(acc.get('03') ?? '')) return 'type';
  return null;
}
