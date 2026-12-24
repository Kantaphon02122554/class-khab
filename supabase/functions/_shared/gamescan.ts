// ตรวจโค้ดเกมที่ AI เขียน ก่อนบันทึก (ชั้นที่สอง — ชั้นแรกคือกรง iframe sandbox + CSP ฝั่งเว็บ)
// กรงกันได้แล้ว (ทดสอบ 16 ธ.ค. 2026): อ่าน localStorage/คุกกี้/หน้าแม่, top.location, ป๊อปอัป, fetch/รูป/CSS/สคริปต์/WebSocket/beacon
// การพาตัวเองไปหน้าอื่นถูกกันที่เบราว์เซอร์ด้วย frame-src 'none' ใน games.html (ทดสอบใน Chrome 16 ธ.ค.: ไม่มีคำขอหลุด · Safari/iPhone ยังไม่ได้ทดสอบ) ตัวนี้เป็นชั้นสำรอง
// เน้น: การเปลี่ยนหน้า ลิงก์ WebRTC หน้าล็อกอินปลอม การซ่อนโค้ด
// ไม่ตรวจซ้ำสิ่งที่กรงกันได้แล้ว เพื่อไม่ตีตกเกมปกติ (ตีตก = ระบบจ่ายค่า AI ฟรี)
// คืนชื่อเหตุผล (อังกฤษสั้นๆ) ถ้าไม่ผ่าน ไม่งั้น null · รายการเดียวกันบอก AI ไว้ใน system prompt ของ game-ai
const TAGS = 'div|span|canvas|button|p|h[1-6]|style|img|svg|ul|li|b|i|small|br|section';
const ATTRS = 'class|id|style|width|height|title|role|aria-[a-z-]+|data-[a-z-]+|viewBox|fill|stroke|d|x|y|cx|cy|r';
// หมายเหตุ: ไม่ดัก Function( (ตัวพิมพ์เล็กใหญ่ไม่ต่างกันจะตีตก function() ปกติ) — CSP ในกรงไม่มี 'unsafe-eval' โค้ดจากข้อความรันไม่ได้อยู่แล้ว
const RULES: [string, RegExp][] = [
  ['url', /\bhttps?:|\bwss?:|\bftp:|\bdata:text\/html|\bjavascript:|\bvbscript:|\bblob:/i],
  ['url', /["'`]\s*[\/\\]{2,}[\t\n\r]*[a-z0-9]/i],                     // ลิงก์ในสตริงแบบ //example.com หรือ /\example.com (ไม่จับคอมเมนต์ // ท้ายบรรทัด)
  ['nav', /\blocation\b|\bnavigation\b|document\s*\.\s*write|\bhistory\s*\.\s*(go|back|forward)\b/],
  ['nav', /\bhref\b|\bhttpEquiv\b|<(a|area|base|link|form|iframe|object|embed|frame|frameset|portal)[\s>/]|srcdoc|http-equiv|formaction/i],
  ['nav', /(?<![\w$.])open\s*\(|\b(window|self|globalThis|top|parent)\s*\.\s*open\b/],
  // createElement / setAttribute ต้องเรียกตรงๆ ด้วยชื่อแท็ก/แอตทริบิวต์ในรายการเท่านั้น (กัน NS, .call/.apply, เก็บใส่ตัวแปร)
  ['nav', new RegExp(`createElement(?!\\s*\\(\\s*["'\`](${TAGS})["'\`]\\s*\\))`, 'i')],
  ['nav', new RegExp(`setAttribute(?!\\s*\\(\\s*["'\`](${ATTRS})["'\`]\\s*,)`)],
  ['nav', /<\s*["'`]\s*\+|<\s*\$\{|insertAdjacentHTML|outerHTML|DOMParser|createContextualFragment/],   // ประกอบแท็ก HTML จากสตริง
  ['net', /iframe|contentWindow|contentDocument|defaultView|\bframes\b/i],   // กรอบย่อยในเกม (ใช้หลบการลบ WebRTC/ตัวดักในกรง) เกมไม่จำเป็นต้องใช้
  ['net', /\bRTC[A-Z]\w*|\bwebkitRTC|["'`]\s*(stuns?|turns?):/],
  ['input', /<(input|textarea|select)[\s>/]|contenteditable|\bprompt\s*\(/i],
  ['obfuscation', /\beval\b|\bset(Timeout|Interval)\s*\(\s*["'`]|\batob\b|\bbtoa\b|fromCharCode|fromCodePoint|String\s*\.\s*raw|decodeURI|\bunescape\s*\(/i],
  ['obfuscation', /\\x[0-9a-f]{2}|\\u00[0-7][0-9a-f]|\\u\{0*[0-7]?[0-9a-f]\}|\\[0-7]|&#|&(colon|lpar|rpar|sol|bsol|period|lowbar|NewLine|Tab|equals|quest);/i],
  ['obfuscation', /\b(globalThis|self|window|document|frames)\s*\[|\bthis\s*\[|\bReflect\s*\.|getOwnPropertyDescriptor|__proto__|__defineGetter__|\bwith\s*\(/],
  ['obfuscation', /[=(,:]\s*(window|self|globalThis|document|frames)\s*[;,)\n}]/],   // เก็บ window/document ใส่ตัวแปรแล้วเข้าถึงทีหลัง
  ['obfuscation', /constructor\s*\.\s*constructor|\[\s*["'`]constructor|\.constructor\s*\(|["'`]\s*<\s*["'`]\s*\+/],
  ['import', /\bimport\s*\(|\bimport\s+[\w{*]|<script[^>]*\bsrc\s*=/i],
  ['phish', /password|passcode|passwd|รหัสผ่าน|พาสเวิร์ด|พาสเวิด|\botp\b|โอทีพี|รหัส\s*6\s*หลัก|รหัสยืนยัน|รหัสห้อง|รหัสนักเรียน|เลขประจำตัว|ยืนยันตัวตน|รหัส\s*PIN|PIN\s*code|เข้าสู่ระบบ|ล็อกอิน|ล็อคอิน|\blog\s*in\b|\bsign\s*in\b|\be-?mail\b|อีเมล|เบอร์โทร|phone\s*number/i],
];

export function scanGame(code: string): string | null {
  if (!code || code.length > 60000) return 'size';
  for (const [name, re] of RULES) if (re.test(code)) return name;
  return null;
}
