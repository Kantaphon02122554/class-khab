// คีย์ของแชท: ใช้ CHAT_SECRET ถ้าตั้งไว้ ไม่งั้นแตกจาก GAME_SECRET (ค่าเดียวกับใน Supabase) ด้วย HMAC
// คีย์คนละตัวกับตั๋วเกม: ตั๋วเกมใช้เข้าแชทไม่ได้ และกลับกัน
import { createHmac } from 'node:crypto';
export const CHAT_SECRET = process.env.CHAT_SECRET || (process.env.GAME_SECRET ? createHmac('sha256', process.env.GAME_SECRET).update('classkhab-chat-v1').digest('hex') : '');
