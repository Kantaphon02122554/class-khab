// การมาเรียนวันนี้ทั้งห้องจาก Smart School (API.md 7.2) · เก็บในหน่วยความจำ 5 นาที ไม่เขียนลงฐานข้อมูล · ใช้ร่วมกันโดย advisor และ attend
import { type DayAtt, parseDay, roomPath } from './advisor.ts';
import { noRoute, ssConfigured, ssFetch } from './smartschool.ts';
const cache = new Map<string, { at: number; v: Map<string, DayAtt> }>();
// rooms = ห้องหลัก + ห้องกลุ่มภาษา (ถ้ามี) ผลของทุกห้องรวมกัน
export async function roomsDay(rooms: string[], date: string): Promise<{ status: string; by?: Map<string, DayAtt> }> {
  if (!ssConfigured()) return { status: 'off' };
  const list = [...new Set(rooms)], key = list.join() + '|' + date, hit = cache.get(key);
  if (hit && Date.now() - hit.at < 300_000) return { status: 'ok', by: hit.v };
  const res = await Promise.all(list.map((c) => ssFetch(`/classes/${roomPath(c)}/attendance?date=${date}`, { timeoutMs: 8000 })));
  const got = res.filter((r) => r.status === 200).map((r) => parseDay(r.body, date));
  // กลุ่มใดกลุ่มหนึ่งล่ม = ไม่แสดงเลย ดีกว่าแสดงครึ่งห้อง · 404 บางกลุ่มได้ (Smart School อาจไม่มีห้องกลุ่มนั้น)
  if (!got.length || got.includes(null) || res.some((r) => r.status !== 200 && r.status !== 404)) {
    if (got.includes(null)) console.error('ssday: รูปแบบไม่ตรงเอกสาร');
    return { status: res.every((r) => r.status === 404) && res.some((r) => r.body?.error === 'class_not_found') ? 'no_class' : res.every((r) => noRoute(r)) ? 'not_live' : res.some((r) => r.status === 403) ? 'no_permission' : 'error' };
  }
  const by = new Map<string, DayAtt>();
  for (const m of got) for (const [k, v] of m!) if (!by.has(k) || by.get(k)!.status === 'NO_DATA') by.set(k, v);
  for (const [k, v] of cache) if (Date.now() - v.at >= 300_000) cache.delete(k);
  cache.set(key, { at: Date.now(), v: by });
  return { status: 'ok', by };
}
