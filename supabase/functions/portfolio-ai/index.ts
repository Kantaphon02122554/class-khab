import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyToken } from '../_shared/token.ts';
import { studentOf } from '../_shared/student.ts';
import { checkText, hasBlockedWord } from '../_shared/chatfilter.ts';
import { STYLE_GUIDE } from './style-guide.ts';
import { charge, overBudget } from '../_shared/aiPrice.ts';

// ผู้ช่วย AI ทำพอร์ตโฟลิโอ (Claude Haiku) — เว็บเรียกด้วย anon key + โทเค็นห้อง + โทเค็นนักเรียน (sid)
// {action:'quota'|'run', mode:'write'|'page'|'review', lang:'th'|'en', ...ฟิลด์ของแต่ละโหมด}
// ความปลอดภัยด้านเงิน: คีย์ Anthropic อยู่ใน secret ANTHROPIC_API_KEY ฝั่งเซิร์ฟเวอร์เท่านั้น; ต้องล็อกอินด้วยอีเมลโรงเรียน (มี sid) จึงนับโควตารายคนได้
// เพดาน: ต่อคนต่อเดือน, ทั้งระบบต่อวัน, ผ่านฟังก์ชัน ai_reserve ในฐานข้อมูล · งบเงินตามบทบาท student ใน _shared/aiPrice.ts
// ไม่เก็บเนื้อหาที่นักเรียนพิมพ์หรือที่ AI ตอบ
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MODEL = 'claude-haiku-5-5';
const PER_STUDENT = Number(Deno.env.get('AI_PER_STUDENT') ?? 6);     // ครั้งต่อคนต่อเดือน
const DAILY_CAP = Number(Deno.env.get('AI_DAILY_CAP') ?? 120);       // ครั้งต่อวันทั้งระบบ
const MAX_FIELD = 900;

const bkk = () => {
  const d = new Date(Date.now() + 7 * 3600_000).toISOString();
  return { day: d.slice(0, 10), month: d.slice(0, 7) };
};

// deno-lint-ignore no-explicit-any
const str = (v: any, max: number) => (typeof v === 'string' ? v.replace(/\s+\n/g, '\n').trim().slice(0, max) : '');

const COMMON = `คุณช่วยนักเรียนมัธยมไทยเขียนพอร์ตโฟลิโอ (แฟ้มสะสมผลงาน) เพื่อสมัครเรียนต่อ ทุน หรือแนะนำตัว
กติกาสำคัญ:
- ใช้เฉพาะข้อมูลที่นักเรียนให้มาเท่านั้น ห้ามแต่งหรือเดาชื่อรางวัล ชื่อสถาบัน ตัวเลข คะแนน เกรด วันที่ หรือผลงานที่ไม่ได้ให้ ถ้าข้อมูลที่ต้องใช้ขาด ให้เว้นไว้หรือใส่ "[ใส่เอง: ...]"
- ห้ามใส่เบอร์โทร อีเมล ที่อยู่ เลขบัตร หรือข้อมูลส่วนตัวอื่นที่นักเรียนไม่ได้ให้
- เขียนด้วยน้ำเสียงจริงใจ กระชับ เป็นธรรมชาติของนักเรียน ไม่โอ้อวดเกินจริง ไม่ใช้คำโฆษณา
- ตอบเฉพาะงานที่ขอ ไม่ต้องอธิบายว่าตัวเองเป็น AI`;

const LANG = (l: string) => (l === 'en' ? 'ภาษาอังกฤษ' : 'ภาษาไทย');

// แนวทางการเขียนไม่ให้อ่านแล้วเหมือน AI (ตรงกับรายการตรวจ slopCheck ด้านล่าง)
const STYLE = `สไตล์การเขียน:
- เฉพาะเจาะจง บอกสิ่งที่ทำจริง ตัวเลขหรือผลลัพธ์เท่าที่ให้มา ประโยคสั้น-ยาวสลับกันเหมือนคนเขียนเอง
- ห้ามคำคุณศัพท์ลอยๆ แบบ "มุ่งมั่น ทุ่มเท หลงใหล ใฝ่เรียนรู้ ศักยภาพ" และ "passionate, dedicated, driven, innovative, leverage, journey" ห้ามประโยคสูตรสำเร็จ เช่น "ด้วยความมุ่งมั่น...", "ไม่เพียง...แต่ยัง..."
- ห้ามอีโมจิ ห้ามเครื่องหมายตกใจ ห้ามขีดยาว (—) คั่นประโยค ห้ามขึ้นต้นด้วย "ฉันคือ"/"ผมคือ" ซ้ำทุกย่อหน้า
- ถ้าข้อมูลน้อย ให้เขียนสั้น อย่าเติมให้ยาว`;
// คู่มือสไตล์เรียบเรียงแนวเว็บนำเสนองานคุณภาพดี (จาก portfolio-style.md) ใช้เฉพาะโหมด page/prompt ซึ่งออก JSON สั้น กติกาความจริงใน COMMON ชนะเสมอ
const STYLE_PLUS = `${STYLE}

${STYLE_GUIDE}

หากคู่มือนี้ขัดกับกติกาสำคัญข้างต้น ให้ยึดกติกาสำคัญก่อน (ห้ามแต่งข้อมูลเด็ดขาด)`;

const SLOP_WORDS = ['มุ่งมั่น', 'ทุ่มเท', 'หลงใหล', 'ใฝ่เรียนรู้', 'ศักยภาพ', 'ไม่หยุดนิ่ง', 'ก้าวสู่', 'ปลดล็อก', 'passionate', 'dedicated', 'driven', 'innovative', 'leverage', 'unlock', 'journey', 'cutting-edge', 'seamless', 'delve'];

// ตรวจข้อความที่ AI เขียน: คำสูตรสำเร็จ อีโมจิ เครื่องหมายตกใจ ขีดยาว และตัวเลขที่นักเรียนไม่ได้ให้มา (กันแต่งข้อมูล)
function slopCheck(text: string, source: string): { hits: string[]; invented: string[] } {
  const t = text.toLowerCase();
  const hits = SLOP_WORDS.filter((w) => t.includes(w));
  if (/[!！]/.test(text)) hits.push('!');
  if (/—|–/.test(text)) hits.push('—');
  if (/\p{Extended_Pictographic}/u.test(text)) hits.push('emoji');
  const th = (s: string) => s.replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
  const src = th(source);
  const invented = [...new Set((th(text).match(/\d[\d,.]*\d|\d/g) ?? []).filter((n) => n.length >= 2 && !src.includes(n)))];
  return { hits, invented };
}

const PAGE_LIMITS = { tagline: 70, intro: 420, wsum: 200, atitle: 60, asum: 140, award: 100, skill: 30 };
// deno-lint-ignore no-explicit-any
function normalizePage(raw: string, nWorks: number): any | null {
  const s = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  // deno-lint-ignore no-explicit-any
  let o: any; try { o = JSON.parse(s.slice(i, j + 1)); } catch { return null; }
  const c = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    tagline: c(o.tagline, PAGE_LIMITS.tagline), intro: c(o.intro, PAGE_LIMITS.intro),
    // deno-lint-ignore no-explicit-any
    works: Array.from({ length: nWorks }, (_, k) => ({ summary: c((arr(o.works)[k] as any)?.summary ?? arr(o.works)[k], PAGE_LIMITS.wsum) })),
    // deno-lint-ignore no-explicit-any
    activities: arr(o.activities).slice(0, 8).map((a: any) => ({ title: c(a?.title, PAGE_LIMITS.atitle), summary: c(a?.summary, PAGE_LIMITS.asum) })).filter((a) => a.title),
    awards: arr(o.awards).slice(0, 8).map((a) => c(a, PAGE_LIMITS.award)).filter(Boolean),
    skills: arr(o.skills).slice(0, 12).map((a) => c(a, PAGE_LIMITS.skill)).filter(Boolean),
  };
}

// รายการผลงานที่นักเรียนกรอก (เฉพาะข้อความ รูปและลิงก์ไม่ส่งมา)
// deno-lint-ignore no-explicit-any
function pageWorks(b: any): { title: string; role: string; year: string; desc: string }[] {
  if (!Array.isArray(b.works)) return [];
  // deno-lint-ignore no-explicit-any
  return b.works.slice(0, 6).map((w: any) => ({ title: str(w?.title, 80), role: str(w?.role, 80), year: str(w?.year, 12), desc: str(w?.desc, 400) })).filter((w: { title: string }) => w.title);
}

// deno-lint-ignore no-explicit-any
function buildPrompt(mode: string, b: any): { system: string; user: string; max: number } | { error: string } {
  const lang = b.lang === 'en' ? 'en' : 'th';
  const f = (k: string) => str(b[k], MAX_FIELD);
  const profile = () => {
    const rows = [
      ['เป้าหมาย (สมัครอะไร/ที่ไหน)', f('goal')], ['แนะนำตัว/ความสนใจ', f('about')], ['กิจกรรม/ผลงาน', f('activities')],
      ['รางวัล/ใบประกาศ', f('awards')], ['ทักษะ', f('skills')],
    ].filter(([, v]) => v);
    return rows.map(([k, v]) => `## ${k}\n${v}`).join('\n\n');
  };
  if (mode === 'write') {
    if (!f('about') && !f('activities') && !f('awards')) return { error: 'empty' };
    return {
      system: `${COMMON}\nงานของคุณ: เรียบเรียงข้อมูลเป็นเนื้อหาพอร์ตโฟลิโอ เป็นข้อความธรรมดา (ไม่ใช่ HTML) แบ่งหัวข้อชัดเจน ได้แก่ แนะนำตัว, กิจกรรมและผลงาน, รางวัล, ทักษะ (ข้ามหัวข้อที่ไม่มีข้อมูล) ตอบเป็น${LANG(lang)}`,
      user: profile(), max: 1800,
    };
  }
  if (mode === 'page') {
    const works = pageWorks(b);
    if (!f('about') && !f('activities') && !f('awards') && !works.length) return { error: 'empty' };
    // หน้าพอร์ตวาดโดยเทมเพลตที่ออกแบบไว้แล้วฝั่งเว็บ (ชื่อ รูป ลิงก์อยู่ในเครื่องนักเรียนเท่านั้น ไม่ส่งมาที่นี่) AI เขียนเฉพาะ "ข้อความ" เป็น JSON
    const lines = (k: string) => f(k).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8);
    const part = (h: string, v: string) => (v ? `## ${h}\n${v}\n\n` : '');
    const user = part('เป้าหมาย', f('goal')) + part('แนะนำตัว/ความสนใจ', f('about')) +
      (works.length ? `## ผลงาน\n${works.map((w, i) => `${i + 1}. ชื่อ: ${w.title}${w.role ? ` | บทบาท: ${w.role}` : ''}${w.year ? ` | ปี: ${w.year}` : ''}${w.desc ? ` | รายละเอียด: ${w.desc}` : ''}`).join('\n')}\n\n` : '') +
      part('กิจกรรม (บรรทัดละหนึ่งรายการ)', lines('activities').join('\n')) + part('รางวัล (บรรทัดละหนึ่งรายการ)', lines('awards').join('\n')) + part('ทักษะ', f('skills'));
    return {
      system: `${COMMON}\n${STYLE_PLUS}
งานของคุณ: เขียนข้อความสำหรับหน้าพอร์ตโฟลิโอ ตอบเป็น JSON อย่างเดียว ไม่มี markdown ไม่มีคำอธิบาย ตามรูปแบบนี้:
{"tagline": "ประโยคเดียว ไม่เกิน 70 ตัวอักษร บอกว่าเป็นใครและทำอะไร จากข้อมูลที่ให้เท่านั้น (ถ้าข้อมูลไม่พอ ให้เป็น \\"\\")",
 "intro": "แนะนำตัว 2-4 ประโยค ไม่เกิน 420 ตัวอักษร ใช้ข้อมูลที่ให้เท่านั้น",
 "works": [{"summary": "สรุปผลงานข้อละไม่เกิน 200 ตัวอักษร บอกว่าทำอะไร บทบาทอะไร ผลเป็นอย่างไร ตามลำดับเดียวกับที่ให้มา จำนวนเท่ากัน"}],
 "activities": [{"title": "ชื่อกิจกรรมสั้นๆ", "summary": "หนึ่งประโยค ไม่เกิน 140 ตัวอักษร บอกบทบาทและสิ่งที่ทำ"}],
 "awards": ["รางวัลละหนึ่งบรรทัด คงชื่อและปีตามที่ให้ ไม่ปรับแต่ง"],
 "skills": ["ทักษะละไม่กี่คำ"]}
ถ้าหมวดไหนไม่มีข้อมูล ให้เป็นอาร์เรย์ว่าง ตอบเป็น${LANG(lang)}`,
      user, max: 3000,
    };
  }
  if (mode === 'review') {
    const t = str(b.text, 2500);
    if (t.length < 40) return { error: 'empty' };
    return {
      system: `${COMMON}\nงานของคุณ: อ่านพอร์ตโฟลิโอของนักเรียนแล้วให้คำแนะนำ เป็นข้อความธรรมดา ตอบเป็น${LANG(lang)} โครงสร้าง: 1) จุดเด่น 2-3 ข้อ 2) สิ่งที่ควรปรับ 3-5 ข้อ (บอกจุดที่ชัดเจนและวิธีแก้) 3) ตัวอย่างการเขียนใหม่ของย่อหน้าที่อ่อนที่สุดหนึ่งย่อหน้า (ใช้ข้อมูลเดิมเท่านั้น) ห้ามเขียนทั้งฉบับใหม่`,
      user: `พอร์ตโฟลิโอของฉัน:\n\n${t}` + (f('goal') ? `\n\nเป้าหมาย: ${f('goal')}` : ''), max: 1500,
    };
  }
  if (mode === 'prompt') {
    const ins = str(b.instruction, 300);
    if (ins.length < 3) return { error: 'empty' };
    const works = pageWorks(b);
    const lines = (k: string) => f(k).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8);
    const part = (h: string, v: string) => (v ? `## ${h}\n${v}\n\n` : '');
    const user = `# คำสั่งของนักเรียน\n${ins}\n\n# ข้อความปัจจุบันบนพอร์ต\n` + part('ประโยคแนะนำ', str(b.tagline, 120)) + part('เป้าหมาย', f('goal')) + part('แนะนำตัว', f('about')) +
      (works.length ? `## ผลงาน\n${works.map((w, i) => `${i + 1}. ชื่อ: ${w.title}${w.role ? ` | บทบาท: ${w.role}` : ''}${w.year ? ` | ปี: ${w.year}` : ''}${w.desc ? ` | รายละเอียด: ${w.desc}` : ''}`).join('\n')}\n\n` : '') +
      part('กิจกรรม', lines('activities').join('\n')) + part('รางวัล', lines('awards').join('\n')) + part('ทักษะ', f('skills'));
    return {
      system: `${COMMON}\n${STYLE_PLUS}
งานของคุณ: ปรับข้อความพอร์ตตามคำสั่งของนักเรียน โดยใช้ข้อเท็จจริงเดิมเท่านั้น ถ้าคำสั่งขอให้เพิ่มผลงาน รางวัล ตัวเลข หรือข้อมูลที่ไม่มีในข้อความปัจจุบัน ห้ามแต่งเพิ่ม ให้คงเดิมแล้วอธิบายสั้นๆ ในช่อง note
ถ้าคำสั่งเกี่ยวกับหน้าตา ให้เลือก template จาก: white (เรียบขาว), dark (เรียบเข้ม), warm (ครีม), bold (ดำแดงตัวใหญ่), gallery (3 มิติ), badge (บัตรห้อยคอ), doc (เอกสาร A4), apple (ขาว/เทาอ่อนโปร่ง ตัวใหญ่กลางหน้า การ์ดมุมโค้ง), fastwork (แคปซูล ปุ่มดำ การ์ดขอบบาง) และ/หรือ accent เป็นสีหลักรูปแบบ #RRGGBB ถ้าไม่เกี่ยวให้เป็น ""
ตอบเป็น JSON อย่างเดียว ไม่มี markdown:
{"tagline":"...","intro":"...","works":[{"summary":"... ตามลำดับเดิม จำนวนเท่าเดิม"}],"activities":[{"title":"...","summary":"..."}],"awards":["..."],"skills":["..."],"template":"","accent":"","note":"สรุปสั้นๆ ว่าปรับอะไร ไม่เกิน 80 ตัวอักษร"}
ตอบเป็น${LANG(b.lang === 'en' ? 'en' : 'th')}`,
      user, max: 3000,
    };
  }
  return { error: 'mode' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);

  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }

  const classId = await verifyToken(b?.token);
  if (!classId) return json({ ok: false, error: 'auth' }, 401);
  const sid = await studentOf(db, b.sid, classId);
  if (!sid) return json({ ok: false, error: 'need_email_login' }, 403);   // ต้องล็อกอินด้วยอีเมลโรงเรียน เพื่อนับโควตารายคน
  const { day, month } = bkk();

  const left = async () => {
    const { data } = await db.from('ai_usage').select('n').eq('student_id', sid).eq('month', month).maybeSingle();
    return Math.max(0, PER_STUDENT - (data?.n ?? 0));
  };
  if (b.action === 'quota') return json({ ok: true, left: await left(), total: PER_STUDENT });
  if (b.action !== 'run') return json({ ok: false }, 400);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ ok: false, error: 'not_configured' }, 503);

  const p = buildPrompt(String(b.mode), b);
  if ('error' in p) return json({ ok: false, error: p.error }, 400);

  // ไม่ส่งข้อมูลติดต่อ/ถ้อยคำรุนแรงไปให้ AI
  const all = ['goal', 'about', 'activities', 'awards', 'skills', 'text', 'instruction', 'tagline'].map((k) => str(b[k], 2500)).filter(Boolean).concat(pageWorks(b).flatMap((w) => [w.title, w.role, w.desc])).join('\n');
  const bad = checkText(all);
  if (bad === 'contact') return json({ ok: false, error: 'filter_contact' }, 422);
  if (hasBlockedWord(all)) return json({ ok: false, error: 'filter_word' }, 422);

  if (await overBudget(db, 'student', month)) return json({ ok: false, error: 'budget', left: await left() }, 429);
  // p_budget เป็นค่าสูงไว้เฉยๆ: เช็กงบตามบทบาทด้านบนแล้ว ยอดรวมทุกบทบาทไม่ใช้ตัดสินที่นี่
  const r = await db.rpc('ai_reserve', { p_student: sid, p_month: month, p_day: day, p_per_student: PER_STUDENT, p_daily: DAILY_CAP, p_budget: 1_000_000_000_000 });
  if (r.error) { console.error(r.error); return json({ ok: false }, 500); }
  if (r.data !== 'ok') return json({ ok: false, error: r.data, left: await left() }, 429);

  const refund = () => db.rpc('ai_refund', { p_student: sid, p_month: month, p_day: day });
  // เรียก Claude หนึ่งครั้ง คืนข้อความ + สถานะ แล้วหักค่าใช้จ่ายจริงจากจำนวนโทเค็น
  // deno-lint-ignore no-explicit-any
  const ask = async (messages: any[], max: number): Promise<{ text: string; stop: string; err?: string }> => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: max, system: p.system, thinking: { type: 'disabled' }, output_config: { effort: 'low' }, messages }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      console.error('anthropic', res.status, (await res.text()).slice(0, 300));
      return { text: '', stop: '', err: res.status === 429 || res.status === 529 ? 'busy' : 'ai_error' };
    }
    const j = await res.json();
    // deno-lint-ignore no-explicit-any
    const text = (j.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('').trim();
    await charge(db, 'student', j.usage, month);
    console.log('anthropic ok', JSON.stringify({ stop: j.stop_reason, in: j.usage?.input_tokens, out: j.usage?.output_tokens, blocks: (j.content ?? []).map((c: { type: string }) => c.type) }));   // ไม่ log เนื้อหา
    return { text, stop: j.stop_reason ?? '' };
  };
  const fail = async (error: string, status: number) => { await refund(); return json({ ok: false, error, left: await left() }, status); };

  try {
    const first = await ask([{ role: 'user', content: p.user }], p.max);
    if (first.err) return await fail(first.err, 502);
    if (first.stop === 'refusal') return await fail('refused', 422);
    if (!first.text) { console.error('empty text', first.stop); return await fail('ai_error', 502); }

    if (b.mode !== 'page' && b.mode !== 'prompt') return json({ ok: true, mode: b.mode, text: first.text, truncated: first.stop === 'max_tokens', left: await left() });

    // โหมดหน้าพอร์ต: AI เขียนข้อความเป็น JSON → ตรวจความเหมือน AI/ตัวเลขที่แต่งเอง → แก้หนึ่งรอบ → ล้างที่เหลือด้วยโค้ด
    const nWorks = pageWorks(b).length;
    const textOf = (d: { tagline: string; intro: string; works: { summary: string }[]; activities: { title: string; summary: string }[]; awards: string[]; skills: string[] }) =>
      [d.tagline, d.intro, ...d.works.map((w) => w.summary), ...d.activities.flatMap((a) => [a.title, a.summary]), ...d.awards, ...d.skills].join('\n');
    let data = normalizePage(first.text, nWorks);
    if (!data) { console.error('page json parse failed', first.stop, first.text.length); return await fail('ai_error', 502); }
    let chk = slopCheck(textOf(data), p.user);
    if (chk.hits.length || chk.invented.length) {
      const fix = `ตรวจพบปัญหาในข้อความที่เขียน แก้แล้วตอบ JSON รูปแบบเดิมทั้งหมดอีกครั้ง:\n` +
        (chk.hits.length ? `- มีคำ/เครื่องหมายที่ห้ามใช้: ${chk.hits.join(', ')} เขียนใหม่ให้เฉพาะเจาะจง ไม่ใช้คำเหล่านี้\n` : '') +
        (chk.invented.length ? `- มีตัวเลขที่นักเรียนไม่ได้ให้มา: ${chk.invented.join(', ')} ลบออกหรือเขียนโดยไม่ใช้ตัวเลขเหล่านี้\n` : '');
      const second = await ask([{ role: 'user', content: p.user }, { role: 'assistant', content: first.text }, { role: 'user', content: fix }], p.max);
      const d2 = second.err || !second.text ? null : normalizePage(second.text, nWorks);
      if (d2) { data = d2; chk = slopCheck(textOf(data), p.user); }
    }
    // ล้างที่ยังเหลือด้วยโค้ด: เครื่องหมายตกใจ ขีดยาว อีโมจิ
    const clean = (s: string) => s.replace(/[!！]/g, '').replace(/\s*[—–]\s*/g, ' ').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s{2,}/g, ' ').trim();
    data = {
      tagline: clean(data.tagline), intro: clean(data.intro),
      works: data.works.map((w: { summary: string }) => ({ summary: clean(w.summary) })),
      activities: data.activities.map((a: { title: string; summary: string }) => ({ title: clean(a.title), summary: clean(a.summary) })),
      awards: data.awards.map(clean), skills: data.skills.map(clean),
    };
    let style: { template: string; accent: string; note: string } | null = null;
    if (b.mode === 'prompt') {
      // deno-lint-ignore no-explicit-any
      let raw: any = {}; try { const s = first.text, i = s.indexOf('{'), j = s.lastIndexOf('}'); raw = JSON.parse(s.slice(i, j + 1)); } catch { /* ใช้ค่าว่าง */ }
      const tpl = ['white', 'dark', 'warm', 'bold', 'gallery', 'badge', 'doc', 'apple', 'fastwork'].includes(raw.template) ? raw.template : '';
      const acc = typeof raw.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accent) ? raw.accent : '';
      style = { template: tpl, accent: acc, note: typeof raw.note === 'string' ? raw.note.replace(/\s+/g, ' ').trim().slice(0, 100) : '' };
    }
    return json({ ok: true, mode: 'page', style, data, warnings: { invented: chk.invented, words: chk.hits.filter((h) => h.length > 1 && !['emoji'].includes(h)) }, truncated: first.stop === 'max_tokens', left: await left() });
  } catch (e) {
    console.error(e);
    return await fail('ai_error', 502);
  }
});