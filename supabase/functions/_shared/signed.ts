// ลิงก์ชั่วคราวของไฟล์ใน bucket ส่วนตัว: ใช้ลิงก์เดิมซ้ำจนใกล้หมดอายุ เบราว์เซอร์และ CDN จะได้จำรูปได้ ไม่โหลดใหม่ทุกครั้งที่ดึงรายการ (22 ธ.ค. 2569)
// จำไว้ในหน่วยความจำของฟังก์ชัน (เครื่องที่เพิ่งเปิดใหม่จะเซ็นใหม่หนึ่งครั้ง) อายุลิงก์ 7 วัน ออกใหม่เมื่อเหลือไม่ถึง 1 วัน
export const SIGN_TTL_S = 7 * 86400;
const RENEW_MS = 86400_000, MAX_KEEP = 2000;
const kept = new Map<string, { u: string; exp: number }>();

// deno-lint-ignore no-explicit-any
export async function signedUrls(db: any, bucket: string, paths: string[], now = Date.now()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const need: string[] = [];
  for (const p of new Set(paths)) {
    const c = kept.get(bucket + '/' + p);
    if (c && c.exp - now > RENEW_MS) out.set(p, c.u); else need.push(p);
  }
  if (!need.length) return out;
  const { data, error } = await db.storage.from(bucket).createSignedUrls(need, SIGN_TTL_S);
  if (error) console.error('sign', bucket, error.message);
  if (kept.size > MAX_KEEP) kept.clear();
  // deno-lint-ignore no-explicit-any
  for (const s of (data ?? []) as any[]) {
    if (!s.path || !s.signedUrl) continue;
    kept.set(bucket + '/' + s.path, { u: s.signedUrl, exp: now + SIGN_TTL_S * 1000 });
    out.set(s.path, s.signedUrl);
  }
  return out;
}
