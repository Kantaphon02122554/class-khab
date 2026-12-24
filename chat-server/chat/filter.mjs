// สำเนาของ supabase/functions/_shared/chatfilter.ts (ชุดเดิม) แปลงเป็น JS สำหรับเซิร์ฟเวอร์แชท
// ห้ามแก้ที่นี่ฝั่งเดียว: ถ้าแก้คำในไฟล์ต้นฉบับ ให้แก้ตรงนี้ให้ตรงกันด้วย
// คืน null ถ้าผ่าน หรือรหัสเหตุผลที่ไม่ผ่าน: 'link' | 'contact' | 'word' | 'empty'

export const BLOCKED_WORDS = [
  'ควย', 'เย็ด', 'ส้นตีน', 'ไอ้สัตว์', 'อีสัตว์', 'ชาติหมา', 'อีดอก', 'ไอ้ห่า', 'อีห่า', 'ไปตาย', 'ตายห่า', 'ฆ่ามึง', 'fuck', 'bitch',
];

const CONTACT_WORDS = ['ไอดีไลน์', 'ไลน์ไอดี', 'lineid', 'line:', 'idline', 'แอดไลน์', 'ทักไลน์', 'ทักไอจี'];

// โควตาส่งเนื้อหาให้ AI ตรวจ ต่อคนต่อวัน (วันไทย) · จองก่อนเรียก คืนได้เมื่อผ่าน · จำในหน่วยความจำ
const aiUsed = new Map();
let aiDay = '';
export function aiTake(uid, kind, max, now = Date.now()) {
  const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  if (day !== aiDay) { aiDay = day; aiUsed.clear(); }
  const k = kind + ':' + uid, n = aiUsed.get(k) || 0;
  if (n >= max) return null;
  aiUsed.set(k, n + 1);
  return () => { const c = aiUsed.get(k); if (c) aiUsed.set(k, c - 1); };
}

export function normalize(s) {
  return s
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\u0e47-\u0e4e]/g, '')
    .toLowerCase();
}

export function checkText(raw) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return 'empty';
  const n = normalize(text);
  const dense = n.replace(/[\s._\-*+,/\\|()[\]{}'"`~^]+/g, '');

  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(n)) return 'contact';
  const digits = n.replace(/[\u0e50-\u0e59]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
  if (/(?<!\d)0(?:[\s.\-]?\d){8,9}(?!\d)/.test(digits) || /\d{9,}/.test(digits)) return 'contact';
  if (CONTACT_WORDS.some((w) => dense.includes(normalize(w)))) return 'contact';

  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|th|me|io|co|gg|ly|app|xyz|link)\b)/i.test(n)) return 'link';
  if (/(t\.me|line\.me|discord\.gg|bit\.ly)/i.test(dense)) return 'link';

  for (const w of BLOCKED_WORDS) if (dense.includes(normalize(w))) return 'word';
  return null;
}

const OPEN_EXTRA_WORDS = ['เหี้ย', 'สัส', 'เชี่ย', 'ระยำ', 'ไอ้เวร', 'ไอ้ควาย', 'อีควาย', 'ตอแหล', 'ไอ้โง่', 'อีโง่'];
const OPEN_SAFE_WORDS = ['เชี่ยว', 'สัสดี', 'เหี้ยม'];
export function checkOpenText(raw) {
  const base = checkText(raw);
  if (base) return base;
  let n = normalize(raw.replace(/\s+/g, ' ').trim());
  for (const s of OPEN_SAFE_WORDS) n = n.split(normalize(s)).join('');
  const dense = n.replace(/[\s._\-*+,/\\|()[\]{}'"`~^]+/g, '');
  return OPEN_EXTRA_WORDS.some((w) => dense.includes(normalize(w))) ? 'word' : null;
}

export function checkNick(raw) {
  const nick = raw.replace(/\s+/g, ' ').trim();
  if (nick.length < 2 || nick.length > 16) return 'length';
  if (!/^[\u0e00-\u0e7fa-zA-Z0-9 ]+$/.test(nick)) return 'chars';
  const d = normalize(nick).replace(/\s+/g, '');
  if (/(admin|แอดมิน|ผู้ดูแล|ครู|อาจารย์|โรงเรียน|ระบบ|classkhab)/i.test(d)) return 'reserved';
  if (checkText(nick)) return 'word';
  return null;
}

// ลิงก์ YouTube ในข้อความ: ดึงออกมาเป็นตัวอย่างคลิป (ข้อความที่เหลือยังต้องผ่านตัวกรองตามปกติ)
const YT_RE = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s]*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})[^\s]*/i;
export function takeYouTube(body) {
  const m = body.match(YT_RE);
  if (!m) return { id: null, rest: body };
  return { id: m[1], rest: (body.slice(0, m.index) + ' ' + body.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
}
