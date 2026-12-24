// ตรวจผลที่ AI ส่งกลับให้ครูก่อนเติมลงฟอร์ม (ไม่พึ่ง Deno ทดสอบด้วย node ได้)
// กติกาของข้อสอบตรงกับฟังก์ชัน quiz action 'create': คำถาม 3–150 ตัว, ตัวเลือก 2–4 ไม่ซ้ำ ยาวไม่เกิน 60, คำอธิบายไม่เกิน 100
import { checkText } from '../_shared/chatfilter.ts';

export type Question = { q: string; o: string[]; a: number; why: string };

const one = (v: unknown, n: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function jsonIn(text: string): unknown {
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(text.slice(i, j + 1)); } catch { return null; }
}

// คำตอบถูกตัดกลางคัน (ชน max_tokens) → เก็บเฉพาะวัตถุที่ครบในอาร์เรย์แรก
function objectsIn(text: string): unknown[] {
  const out: unknown[] = [], from = text.indexOf('[');
  let depth = 0, start = 0, str = false, esc = false;
  for (let i = from + 1; from >= 0 && i < text.length; i++) {
    const c = text[i];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{') { if (!depth++) start = i; }
    else if (c === '}' && depth && !--depth) { try { out.push(JSON.parse(text.slice(start, i + 1))); } catch { /* ข้ามข้อที่เสีย */ } }
  }
  return out;
}

export function parseDraft(text: string): { title: string; body: string } | null {
  const o = jsonIn(text) as { title?: unknown; body?: unknown } | null;
  if (!o) return null;
  const title = one(o.title, 80);
  const body = typeof o.body === 'string' ? o.body.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000) : '';
  if (title.length < 2 || checkText(title) || (body && checkText(body))) return null;
  return { title, body };
}

export function parseQuiz(text: string, max: number): Question[] {
  const o = jsonIn(text) as { questions?: unknown } | null;
  const out: Question[] = [];
  const list = Array.isArray(o?.questions) ? o!.questions : objectsIn(text);
  for (const raw of list as { q?: unknown; o?: unknown; a?: unknown; why?: unknown }[]) {
    if (out.length >= max) break;
    const q = one(raw?.q, 150), opts = Array.isArray(raw?.o) ? raw.o.map((x: unknown) => one(x, 60)) : [], a = Number(raw?.a), why = one(raw?.why, 100);
    if (q.length < 3 || opts.length < 2 || opts.length > 4 || opts.some((x) => !x) || new Set(opts).size !== opts.length) continue;
    if (!Number.isInteger(a) || a < 0 || a >= opts.length) continue;
    if ([q, ...opts, why].some((s) => s && checkText(s) !== null)) continue;
    out.push({ q, o: opts, a, why });
  }
  return out;
}
