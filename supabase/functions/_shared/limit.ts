// ตัวจำกัดจำนวนครั้ง: จองสิทธิ์ก่อนทำงาน (คำขอที่มาพร้อมกันนับครบทุกคำขอ) สำเร็จแล้วคืนสิทธิ์ได้
// ใช้ RPC auth_take / auth_give (migration 20261225_auth_take) · ถ้ายังไม่ได้รัน migration จะใช้ auth_blocked / auth_fail แบบเดิม
export type Slot = { ok: boolean; fail: () => Promise<void>; pass: () => Promise<void> };
const nothing = async () => {};

// ครอบ handler: ถ้ามีข้อผิดพลาดหลุดออกมา (เช่น ตัวนับอ่านฐานข้อมูลไม่ได้) ตอบ 503 พร้อม CORS แทนการล้มเงียบ
export const safe = (h: (req: Request) => Promise<Response>) => async (req: Request): Promise<Response> => {
  try { return await h(req); }
  catch (e) {
    console.error('unhandled', String(e).slice(0, 120));
    return new Response('{"ok":false,"error":"server"}', { status: 503, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
};

// deno-lint-ignore no-explicit-any
export async function reserve(db: any, key: string, max: number, windowSecs: number): Promise<Slot> {
  const { data, error } = await db.rpc('auth_take', { p_key: key, p_max: max, p_window_secs: windowSecs });
  if (!error && typeof data === 'boolean') {
    if (!data) return { ok: false, fail: nothing, pass: nothing };
    // นับไปแล้วตอนจอง: ผิด = ไม่ต้องทำอะไรเพิ่ม · ถูก = คืนสิทธิ์
    return { ok: true, fail: nothing, pass: async () => { await db.rpc('auth_give', { p_key: key }); } };
  }
  if (error && error.code !== 'PGRST202') throw new Error('auth_take ' + error.code);
  const { data: blocked, error: be } = await db.rpc('auth_blocked', { p_key: key, p_max: max, p_window_secs: windowSecs });
  if (be) throw new Error('auth_blocked ' + be.code);
  return { ok: !blocked, pass: nothing, fail: async () => { await db.rpc('auth_fail', { p_key: key, p_window_secs: windowSecs }); } };
}
