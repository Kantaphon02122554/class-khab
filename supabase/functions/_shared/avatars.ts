// รูปโปรไฟล์ของนักเรียน (ตาราง profiles ผูกเลขประจำตัว) ใช้แนบกับรายการแชต/โซเชียลตอนตอบ list
// คืน Map เลขประจำตัว -> { k:'p', n:เลขอวตารสำเร็จรูป 0-35 } หรือ { k:'u', u:ลิงก์ชั่วคราว 1 ชม. }
// คนที่ไม่มีโปรไฟล์ หรือรูปถูกแอดมินซ่อน จะไม่มีรายการใน Map (หน้าเว็บวาดตัวอักษรแรกของชื่อเล่นแทน)
// o = ชุดแต่งตัว "หมวก:แว่น:กรอบ:เอฟเฟกต์" (ไม่มี = ไม่ได้แต่ง) · k:'n' = ไม่มีอวตาร/รูป แต่มีชุดแต่ง (หน้าเว็บวาดตัวอักษรแรกของชื่อเล่นแล้วซ้อนชุด)
export type Ava = { k: 'p'; n: number; o?: string } | { k: 'u'; u: string; key: string; o?: string } | { k: 'n'; o: string };

// deno-lint-ignore no-explicit-any
export async function avatarsFor(db: any, studentIds: (string | null | undefined)[]): Promise<Map<string, Ava>> {
  const out = new Map<string, Ava>();
  const ids = [...new Set(studentIds.filter((x): x is string => !!x))];
  if (!ids.length) return out;
  const { data } = await db.from('profiles').select('student_id, kind, preset, img_path, hidden, outfit').in('student_id', ids);
  const photos: { id: string; path: string; o?: string }[] = [];
  for (const p of data ?? []) {
    const o: string | undefined = p.outfit || undefined;
    if (p.kind === 'photo' && p.img_path && !p.hidden) photos.push({ id: p.student_id, path: p.img_path, o });
    else if (Number.isInteger(p.preset)) out.set(p.student_id, { k: 'p', n: p.preset, ...(o ? { o } : {}) });
    else if (o) out.set(p.student_id, { k: 'n', o });
  }
  if (photos.length) {
    const { data: signed } = await db.storage.from('avatars').createSignedUrls(photos.map((x) => x.path), 3600);
    // deno-lint-ignore no-explicit-any
    for (const s of (signed ?? []) as any[]) {
      const hit = photos.find((x) => x.path === s.path);
      if (hit && s.signedUrl) out.set(hit.id, { k: 'u', u: s.signedUrl, key: hit.path, ...(hit.o ? { o: hit.o } : {}) });
    }
  }
  return out;
}
