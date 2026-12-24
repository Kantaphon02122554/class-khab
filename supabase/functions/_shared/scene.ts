// ฉากจากโหมดสร้างแมพ: ข้อมูลมาจากเครื่องผู้ใช้ ถือว่าไม่น่าเชื่อถือ
// เก็บเฉพาะชนิดรูปทรง สี และตัวเลขในช่วง · ไม่เก็บชื่อหรือข้อความใดๆ
const TYPES = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'hemi'];
const PRESET: Record<string, string> = { 'p-tree': 'ต้นไม้', 'p-house': 'บ้าน', 'p-lamp': 'เสาไฟ' };
type Part = { t: string; c: string; p: number[]; r: number[]; s: number[] };
export type Scene = { v: 1; models: Record<string, { parts: Part[] }>; items: { m: string; x: number; z: number; r: number; s: number }[] };

const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000 : def);
const three = (a: unknown, lo: number, hi: number) => [0, 1, 2].map((i) => num(Array.isArray(a) ? a[i] : 0, lo, hi, 0));

// คืน null ถ้าไม่มีของที่ใช้ได้
// deno-lint-ignore no-explicit-any
export function cleanScene(raw: any): Scene | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items) || !raw.models || typeof raw.models !== 'object') return null;
  const out: Scene = { v: 1, models: {}, items: [] };
  for (const d of raw.items.slice(0, 100)) {
    const id = d?.m;
    if (typeof id !== 'string' || !/^[\w-]{1,24}$/.test(id) || id.startsWith('__') || !Object.prototype.hasOwnProperty.call(raw.models, id)) continue;
    if (!Object.prototype.hasOwnProperty.call(out.models, id)) {
      if (Object.keys(out.models).length >= 23) continue;
      const list = raw.models[id]?.parts;
      if (!Array.isArray(list)) continue;
      // deno-lint-ignore no-explicit-any
      const parts: Part[] = list.slice(0, 50).filter((p: any) => p && TYPES.includes(p.t)).map((p: any) => ({
        t: p.t, c: /^#[0-9a-f]{6}$/i.test(p.c) ? p.c : '#9ca3af', p: three(p.p, -16, 16), r: three(p.r, -360, 360), s: three(p.s, 0.1, 16).map((v) => v || 0.1),
      }));
      if (!parts.length) continue;
      out.models[id] = { parts };
    }
    out.items.push({ m: id, x: num(d.x, -250, 250, 0), z: num(d.z, -250, 250, 0), r: num(d.r, -360, 360, 0), s: num(d.s, 0.5, 12, 3) });
  }
  return out.items.length ? out : null;
}

// สรุปให้ AI: id ตรงกับที่ mapgame.js ตั้ง (my1, my2, … ตามลำดับ)
export function sceneText(sc: Scene): string {
  return sc.items.slice(0, 60).map((o, i) => {
    const parts = sc.models[o.m]?.parts ?? [];
    const r = Math.max(0.5, ...parts.map((p) => Math.hypot(p.p[0], p.p[2]) + Math.max(p.s[0], p.s[2]) / 2)) * o.s;
    return `my${i + 1} ${PRESET[o.m] ?? 'โมเดลที่ปั้นเอง'} (${Math.round(o.x)},${Math.round(o.z)}) r=${Math.ceil(r)}`;
  }).join('\n');
}
