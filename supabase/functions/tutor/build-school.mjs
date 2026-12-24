// สร้าง school.ts จาก school.md (ฟังก์ชันบนเซิร์ฟเวอร์อ่านไฟล์ .md ไม่ได้) · รัน: node supabase/functions/tutor/build-school.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const md = readFileSync(new URL('./school.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
writeFileSync(new URL('./school.ts', import.meta.url),
  `// สร้างจาก school.md ด้วย build-school.mjs ห้ามแก้ไฟล์นี้ตรงๆ\nexport const SCHOOL_MD = ${JSON.stringify(md)};\n`);
