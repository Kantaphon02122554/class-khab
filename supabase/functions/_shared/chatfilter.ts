export const BLOCKED_WORDS = [
  'ควย', 'เย็ด', 'ส้นตีน', 'ไอ้สัตว์', 'อีสัตว์', 'ชาติหมา', 'อีดอก', 'ไอ้ห่า', 'อีห่า', 'ไปตาย', 'ตายห่า', 'ฆ่ามึง', 'fuck', 'bitch',
];
const CONTACT_WORDS = ['ไอดีไลน์', 'ไลน์ไอดี', 'lineid', 'line:', 'idline', 'แอดไลน์', 'ทักไลน์', 'ทักไอจี'];
export function normalize(s) {
  return s
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/[\u0E47-\u0E4E]/g, '')
    .toLowerCase();
}
export function checkText(raw) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return 'empty';
  const n = normalize(text);
  const dense = n.replace(/[\s._\-*+,/\\|()[\]{}'"`~^]+/g, '');
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(n)) return 'contact';
  const digits = n.replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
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
export function hasBlockedWord(raw) {
  const dense = normalize(raw.replace(/\s+/g, ' ').trim()).replace(/[\s._\-*+,/\\|()[\]{}'"`~^]+/g, '');
  return BLOCKED_WORDS.some((w) => dense.includes(normalize(w)));
}
export function checkNick(raw) {
  const nick = raw.replace(/\s+/g, ' ').trim();
  if (nick.length < 2 || nick.length > 16) return 'length';
  if (!/^[\u0E00-\u0E7Fa-zA-Z0-9 ]+$/.test(nick)) return 'chars';
  const d = normalize(nick).replace(/\s+/g, '');
  if (/(admin|แอดมิน|ผู้ดูแล|ครู|อาจารย์|โรงเรียน|ระบบ|classkhab)/i.test(d)) return 'reserved';
  if (checkText(nick)) return 'word';
  return null;
}
