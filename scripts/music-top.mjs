// สร้าง music-top.json (300 เพลงแรกของ music-hits.json) ให้หน้าเพลงแสดงได้ทันทีก่อนรายการเต็มโหลดเสร็จ
// รันทุกครั้งที่แก้ music-hits.json:  node scripts/music-top.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const d = JSON.parse(readFileSync(new URL('music-hits.json', root), 'utf8'));
const seen = new Set(), ok = (d.items || []).filter((x) => x && /^[\w-]{11}$/.test(x.yt) && typeof x.t === 'string' && x.t.trim() && !seen.has(x.yt) && seen.add(x.yt));
const top = { v: 1, updated: d.updated, n: ok.length, items: ok.slice(0, 300) };
writeFileSync(new URL('music-top.json', root), JSON.stringify(top));
console.log('music-top.json:', top.items.length, 'of', top.n, 'songs');
