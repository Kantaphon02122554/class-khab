// จับคู่ชื่อนักเรียนภาษาไทย (ฟังก์ชันล้วน ใช้ได้ทั้ง Deno และ node --test)
// ใช้ normalize() ตัวเดียวทั้งฝั่งทะเบียนและฝั่ง ndlp (21 ธ.ค. 2569)

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00A0\u00AD\s]/gu;
const UPPER_LOWER_VOWEL = '\u0E31\u0E34\u0E35\u0E36\u0E37\u0E38\u0E39\u0E3A';   // ั ิ ี ึ ื ุ ู ฺ
const TONE = '\u0E48\u0E49\u0E4A\u0E4B';   // ่ ้ ๊ ๋

// NFC → ลบอักขระที่มองไม่เห็นและช่องว่างทุกแบบ → ํา เป็น ำ → เเ เป็น แ → วรรณยุกต์อยู่หลังสระบน/ล่างเสมอ → ตัดเครื่องหมายซ้ำ
// ไม่ตัดคำนำหน้า (ใช้ nameKeys() ถ้าต้องการตัด)
export function normalize(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let s = raw.normalize('NFC').replace(INVISIBLE, '');
  s = s.replace(new RegExp(`\u0E4D([${TONE}])\u0E32`, 'g'), '$1\u0E33');   // นํ้า (นิคหิต+ไม้โท+สระอา) → น้ำ
  s = s.replace(/\u0E4D\u0E32/g, '\u0E33');                                  // ํา → ำ
  s = s.replace(/\u0E40\u0E40/g, '\u0E41');                                  // เเ (สระเอสองตัว) → แ
  s = s.replace(new RegExp(`([${TONE}])([${UPPER_LOWER_VOWEL}])`, 'g'), '$2$1');   // ไม้เอกก่อนสระบน → หลังสระบน
  s = s.replace(/([\u0E31\u0E34-\u0E3A\u0E47-\u0E4E])\1+/g, '$1');            // เครื่องหมายเดียวกันพิมพ์ซ้ำ
  return s;
}

// คำนำหน้าที่ไม่กำกวม (ไม่มีชื่อจริงขึ้นต้นแบบนี้) กับคำนำหน้าที่กำกวม (มีชื่อจริงที่ขึ้นต้นด้วย นาย/นาง เช่น นางรอง)
const TITLE_SURE = /^(?:เด็กชาย|เด็กหญิง|นางสาว|ด\.\s*ช\.?|ด\.\s*ญ\.?|น\.\s*ส\.?|ดช\.|ดญ\.|นส\.)\s*/u;
const TITLE_AMBIG = /^(?:นาย|นาง)\s*/u;

// คืนคีย์ที่เป็นไปได้ของชื่อนี้ (ตัดคำนำหน้าแค่ครั้งเดียวที่ต้นชื่อ)
//  mode 'roster': ชื่อในทะเบียนอาจมีหรือไม่มีคำนำหน้า → คำนำหน้าที่ไม่กำกวมตัดเลย, นาย/นาง คืนทั้งแบบตัดและไม่ตัด
//  mode 'ndlp': คำนำหน้าอยู่อีกคอลัมน์แล้ว → ห้ามตัด นาย/นาง (ชื่อ นาง... จะเพี้ยน) ตัดเฉพาะแบบที่ไม่กำกวมที่หลุดมาในช่องชื่อ
export function nameKeys(raw: unknown, mode: 'roster' | 'ndlp'): string[] {
  if (typeof raw !== 'string') return [];
  const t = raw.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/[\s\u00A0]+/gu, ' ').trim();
  const out = new Set<string>();
  const sure = t.match(TITLE_SURE);
  if (sure) out.add(normalize(t.slice(sure[0].length)));
  else {
    out.add(normalize(t));
    const amb = mode === 'roster' ? t.match(TITLE_AMBIG) : null;
    if (amb && t.length - amb[0].length >= 2) out.add(normalize(t.slice(amb[0].length)));
  }
  out.delete('');
  return [...out];
}

// แยก "ชื่อ นามสกุล" จากชื่อในทะเบียน (หลังตัดคำนำหน้า) คำแรก = ชื่อ คำสุดท้าย = นามสกุล คำกลางรวมเข้าชื่อ
export function splitName(raw: string, mode: 'roster' | 'ndlp'): { first: string; last: string }[] {
  const t = raw.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/[\s\u00A0]+/gu, ' ').trim();
  const bodies: string[] = [];
  const sure = t.match(TITLE_SURE);
  if (sure) bodies.push(t.slice(sure[0].length));
  else {
    bodies.push(t);
    const amb = mode === 'roster' ? t.match(TITLE_AMBIG) : null;
    if (amb && t.length - amb[0].length >= 2) bodies.push(t.slice(amb[0].length));
  }
  return bodies.map((b) => {
    const w = b.trim().split(' ');
    return w.length < 2 ? { first: normalize(b), last: '' } : { first: normalize(w.slice(0, -1).join('')), last: normalize(w[w.length - 1]) };
  });
}

export function lev(a: string, b: string): number {
  const A = [...a], B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}

// คะแนนความใกล้ 0–1 ของชื่อเต็ม (หลัง normalize)
export function similarity(a: string, b: string): number {
  const n = Math.max([...a].length, [...b].length);
  return n ? 1 - lev(a, b) / n : 0;
}

export type RosterRow = { student_id: string; name: string; class_id?: string | null };
export type Candidate = { student_id: string; name: string; class_id: string | null; score: number; why: string };
export type MatchResult = { tier: 'A' | 'B' | 'C'; student_id?: string; candidates: Candidate[] };

// ดัชนีทะเบียน: คีย์เต็ม → เลขประจำตัว
export function indexRoster(rows: RosterRow[]) {
  const byKey = new Map<string, Set<string>>();
  const parts = rows.map((r) => ({ r, keys: nameKeys(r.name, 'roster'), split: splitName(r.name, 'roster') }));
  for (const p of parts) for (const k of p.keys) { if (!byKey.has(k)) byKey.set(k, new Set()); byKey.get(k)!.add(p.r.student_id); }
  return { byKey, parts };
}

// จับคู่ชื่อจาก ndlp (ชื่อ, นามสกุล แยกคอลัมน์) กับทะเบียน
//  A = ตรงกันหลัง normalize และในทะเบียนมีคนเดียว
//  B = นามสกุลตรง + ชื่อต่าง ≤ 2 ตัว หรือ ชื่อตรง + นามสกุลต่าง ≤ 2 ตัว และมีผู้สมัครคนเดียว (ห้ามผูกเอง ต้องให้คนยืนยัน)
//  C = ผู้สมัครเกิน 1 คน หรือไม่เจอเลย
export function matchName(first: string, last: string, idx: ReturnType<typeof indexRoster>): MatchResult {
  const f = normalize(first), l = normalize(last);
  const full = f + l;
  const exact = idx.byKey.get(full);
  const cand = new Map<string, Candidate>();
  const add = (p: (typeof idx.parts)[number], score: number, why: string) => {
    const old = cand.get(p.r.student_id);
    if (!old || old.score < score) cand.set(p.r.student_id, { student_id: p.r.student_id, name: p.r.name, class_id: p.r.class_id ?? null, score: Math.round(score * 1000) / 1000, why });
  };
  if (exact && exact.size === 1) {
    const id = [...exact][0];
    const p = idx.parts.find((x) => x.r.student_id === id)!;
    add(p, 1, 'exact');
    return { tier: 'A', student_id: id, candidates: [...cand.values()] };
  }
  const near: Candidate[] = [];
  for (const p of idx.parts) {
    let best = 0;
    for (const k of p.keys) best = Math.max(best, similarity(full, k));
    let why = '';
    for (const s of p.split) {
      if (exact?.has(p.r.student_id)) why = 'exact-dup';
      else if (s.last && s.last === l && lev(s.first, f) <= 2) why = 'last=,first~' + lev(s.first, f);
      else if (s.first && s.first === f && s.last && lev(s.last, l) <= 2) why = 'first=,last~' + lev(s.last, l);
      if (why) break;
    }
    if (why || best >= 0.6) add(p, best, why || 'fuzzy');
    if (why) near.push(cand.get(p.r.student_id)!);
  }
  const top = [...cand.values()].sort((a, b) => b.score - a.score).slice(0, 3);
  if (!exact && near.length === 1) return { tier: 'B', student_id: near[0].student_id, candidates: top };
  return { tier: 'C', candidates: top };
}
