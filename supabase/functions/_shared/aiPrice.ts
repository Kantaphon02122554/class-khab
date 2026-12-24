// ราคาและงบ AI จุดเดียว (ไม่พึ่ง Deno ตอนทดสอบด้วย node)
// ราคา claude-haiku-5-5 ดอลลาร์ต่อล้านโทเค็น (พรอมต์ไม่เกิน 100K) ตรวจกับหน้า pricing เมื่อ 24 ธ.ค. 2569 · เปลี่ยนโมเดลต้องเปลี่ยนที่นี่
export const PRICE = { input: 0.10, cacheWrite: 0.125, cacheRead: 0.01, output: 0.50 };
export type Role = 'student' | 'teacher' | 'admin' | 'moderation' | 'game';
export const CAPPED: Role[] = ['student', 'teacher', 'admin', 'moderation'];   // game มีเพดานของตัวเอง (game_reserve)
const DEFAULT_USD: Record<Role, number> = { student: 5, teacher: 3, admin: 0.5, moderation: 3.5, game: 0 };

export type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } | null | undefined;

// ดอลลาร์ต่อล้านโทเค็น × จำนวนโทเค็น = ไมโครดอลลาร์พอดี
export const microUsd = (u: Usage): number => Math.round(
  (u?.input_tokens ?? 0) * PRICE.input + (u?.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
  (u?.cache_read_input_tokens ?? 0) * PRICE.cacheRead + (u?.output_tokens ?? 0) * PRICE.output);

// deno-lint-ignore no-explicit-any
const env = (k: string): string | undefined => (globalThis as any).Deno?.env.get(k);
export function capMicro(role: Role): number {
  const v = Number(env('AI_USD_' + role.toUpperCase()) ?? DEFAULT_USD[role]);
  return Math.round((Number.isFinite(v) && v >= 0 ? v : DEFAULT_USD[role]) * 1_000_000);
}

export const bkkMonth = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);

// true = งบบทบาทนี้หมด (อ่านไม่ได้หรือยังไม่มีตาราง ก็ถือว่าหมด กันจ่ายเกิน → ต้องรัน migration ก่อน deploy)
// share = ใช้ได้ไม่เกินสัดส่วนนี้ของเพดาน (กันงานหนึ่งกินงบจนงานอื่นไม่เหลือ)
// deno-lint-ignore no-explicit-any
export async function overBudget(db: any, role: Role, month = bkkMonth(), share = 1): Promise<boolean> {
  try {
    const { data, error } = await db.from('ai_budget_role').select('micro_usd').eq('month', month).eq('role', role).maybeSingle();
    if (error) { console.error('ai budget', error.code); return true; }
    if (Number(data?.micro_usd ?? 0) >= capMicro(role) * share) return true;
    // ด่านสำรอง: ถ้าการบันทึกแยกบทบาทพัง ยอดจะลงแค่ยอดรวมเดิม จึงหยุดเมื่อยอดรวมถึงเพดานรวมทุกบทบาทด้วย
    const { data: all, error: aerr } = await db.from('ai_budget').select('micro_usd').eq('month', month).maybeSingle();
    if (aerr) { console.error('ai budget total', aerr.code); return true; }
    return Number(all?.micro_usd ?? 0) >= CAPPED.reduce((sum, r) => sum + capMicro(r), 0);
  } catch (e) { console.error('ai budget', (e as Error).name); return true; }
}

// บันทึกค่าใช้จ่ายจริง · ฟังก์ชันใหม่ยังไม่มี ให้ลงยอดรวมเดิมไว้ก่อน จะได้ไม่หาย
// deno-lint-ignore no-explicit-any
export async function charge(db: any, role: Role, usage: Usage, month = bkkMonth()): Promise<void> {
  const micro = microUsd(usage);
  const { error } = await db.rpc('ai_charge_role', { p_month: month, p_micro: micro, p_role: role });
  if (!error) return;
  console.error('ai_charge_role', error.code);
  if (role !== 'game') await db.rpc('ai_charge', { p_month: month, p_micro: micro });
}
