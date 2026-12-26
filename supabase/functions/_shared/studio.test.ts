// รัน: node --test supabase/functions/_shared/studio.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cleanOps, cleanStudioScene, parseStudioReply, renameIds, studioSystem, studioText, PROPS } from './studio.ts';

const scene = () => cleanStudioScene({
  base: 'school', next: 9, spawn: { x: 5, z: -24, r: 90 },
  items: [{ id: 'my1', m: 'p-tree', x: 1, z: 2, y: 0, r: 0, s: 3, c: '#22c55e' }, { id: 'my4', m: 'star', x: 3, z: 4, y: 0, r: 0, s: 1 }],
});

test('ฉากจากเครื่องผู้ใช้: เก็บ id เดิมแม้เลขไม่ต่อกัน ตัดของแปลกและค่านอกช่วง', () => {
  const s = cleanStudioScene({ items: [{ id: 'my7', m: 'block', x: 1e9, z: 'a', s: 99 }, { id: 'my7', m: 'wall' }, { id: 'x', m: 'block' }, { id: 'my2', m: '__proto__' }, { id: 'my3', m: 'nope' }] });
  assert.deepEqual(s.items, [{ id: 'my7', m: 'block', x: 250, z: 0, y: 0, r: 0, s: 12 }]);
  assert.equal(s.next, 8);
  assert.equal(s.base, 'blank');
  assert.ok(studioText(s).includes('next free id: my8'));
});

test('แยกคำตอบ: ข้อความ บล็อกฉาก และบล็อกโค้ด', () => {
  const r = parseStudioReply('วางให้แล้ว\n```json\n{"add":[]}\n```\nและโค้ด\n```javascript\nCKMap.on("start", function(){});\n```\nลองดูนะ');
  assert.deepEqual(r.ops, { add: [] });
  assert.ok(r.code!.startsWith('<script>'));
  assert.ok(!r.reply.includes('```') && r.reply.includes('วางให้แล้ว') && r.reply.includes('ลองดูนะ'));
  assert.equal(r.cut, false); assert.equal(r.bad, false);
  assert.equal(parseStudioReply('```json\n{bad}\n```').bad, true);
  assert.equal(parseStudioReply('```html\n<script>var a=1').cut, true);
  const two = parseStudioReply('```json\n{"add":[1],"spawn":{"x":1}}\n```\n```json\n{"add":[2],"del":["my1"]}\n```');
  assert.deepEqual(two.ops, { add: [1, 2], spawn: { x: 1 }, del: ['my1'] });
  for (const wrong of ['[{"m":"star"}]', '{"objects":[]}', '{"add":{"m":"star"}}', '5']) assert.equal(parseStudioReply('```json\n' + wrong + '\n```').bad, true, wrong);
});

test('คำสั่งวางของ: id ที่ชนได้เลขใหม่ ของที่ไม่รู้จักถูกตัด โมเดลใหม่ใช้ได้', () => {
  const { ops, dropped } = cleanOps({
    models: { car: { name: '<b>รถ', parts: [{ t: 'box', s: [99, 1, 2], p: [0, 1, 0], c: 'red' }] }, block: { parts: [{ t: 'box' }] }, constructor: { parts: [{ t: 'box' }] } },
    add: [{ id: 'my1', m: 'car', x: 0, z: 0 }, { id: 'my9', m: 'p-tree', x: 1, z: 1 }, { m: 'dragon', x: 0, z: 0 }, { m: 'star', x: 'a', z: 0 }],
    set: [{ id: 'my4', x: 8, c: '#ff0000' }, { id: 'my99', x: 1 }],
    del: ['my1', 'my50'],
    spawn: { r: 180 },
  }, scene());
  assert.deepEqual(ops!.add.map((i) => [i.id, i.m, i.s]), [['my1', 'car', 1], ['my9', 'p-tree', 3]]);   // my1 ถูกลบในคำสั่งเดียวกัน ใช้เลขเดิมได้
  assert.deepEqual(Object.keys(ops!.models), ['car']);
  assert.equal(ops!.models.car.name, 'bรถ');
  assert.deepEqual(ops!.models.car.parts[0].s, [16, 1, 2]);
  assert.deepEqual(ops!.set, [{ id: 'my4', x: 8, c: '#ff0000' }]);
  assert.deepEqual(ops!.del, ['my1']);
  assert.deepEqual(ops!.spawn, { x: 5, z: -24, r: 180 });
  assert.equal(dropped, 4);
  const clash = cleanOps({ add: [{ id: 'my4', m: 'ghost', x: 0, z: 0 }, { id: 'ผี 1', m: 'ghost', x: 1, z: 0 }, { id: 'my9', m: 'star', x: 2, z: 0 }] }, scene());
  assert.deepEqual(clash.ops!.add.map((i) => i.id), ['my10', 'my11', 'my9']);
  assert.deepEqual({ ...clash.rename }, { my4: 'my10', 'ผี 1': 'my11' });
  assert.equal(renameIds(`a('my4'); b("ผี 1"); c('my9', 'my40', my4)`, clash.rename), `a('my10'); b("my11"); c('my9', 'my40', my4)`);
  assert.equal(renameIds(`f('a.b', "a+b", 'axb')`, { 'a.b': 'my1', 'a+b': 'my2' }), `f('my1', "my2", 'axb')`);
});

test('คำสั่งว่างหรือใช้ไม่ได้ = null · รวมแล้วไม่เกิน 100 ชิ้น', () => {
  assert.equal(cleanOps(null, scene()).ops, null);
  assert.equal(cleanOps([1, 2], scene()).ops, null);
  const { ops, dropped } = cleanOps({ add: Array.from({ length: 150 }, () => ({ m: 'star', x: 0, z: 0 })) }, scene());
  assert.equal(ops!.add.length, 98); assert.equal(dropped, 52);
  assert.equal(new Set(ops!.add.map((i) => i.id)).size, 98);
});

test('คำสั่งระบบ: ใช้คำสั่ง CKMap ชุดเดียวกับเกมแผนที่ แต่ตัดส่วนที่ขัดกับสตูดิโอ', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = (await readFile(new URL('../game-ai/index.ts', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');   // template literal ตอนรันเป็น LF เสมอ
  const map = src.slice(src.indexOf('const MAP_SYSTEM = `') + 20, src.indexOf('const REVIEW = `')).replace(/`;\s*$/, '');
  for (const base of ['blank', 'school'] as const) {
    const s = studioSystem(base, map);
    for (const want of ['CKMap.follow', 'CKMap.move', '\nRULES\n', 'SCENE OPERATIONS']) assert.ok(s.includes(want), base + ' ' + want);
    for (const gone of ['START POINT: pick', 'By default the player starts', 'MAKE IT LIVELY', 'never at the centre', "CKMap.make('step", "CKMap.spawn('goal'", 'You are not limited', 'start point or checkpoint', 'Build big levels', 'make does not move out', 'unless you set a start point']) assert.ok(!s.includes(gone), base + ' ' + gone);
    assert.ok(s.includes('DURING PLAY') && s.includes('CKMap.make(id'), base);
  }
  assert.ok(studioSystem('school', map).includes('b1 อาคาร 1'));
  for (const gone of ['b1', 'plaza6', 'CKMap.building(']) assert.ok(!studioSystem('blank', map).includes(gone), gone);
});

test('ตัวตรวจโค้ดในหน้าสร้างแมพใช้กฎชุดเดียวกับฝั่งเซิร์ฟเวอร์', async () => {
  const { readFile } = await import('node:fs/promises');
  const rules = async (f: string) => (await readFile(new URL(f, import.meta.url), 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(\['(url|nav|net|input|obfuscation|import|phish)'|const TAGS|const ATTRS|var TAGS|var ATTRS)/.test(l)).map((l) => l.replace(/^const /, 'var '));
  const server = await rules('./gamescan.ts');
  assert.ok(server.length > 15);
  assert.deepEqual(await rules('../../../studio.js'), server);
});

// คลังของใน studio.js กับรายการฝั่งเซิร์ฟเวอร์ต้องตรงกัน ไม่งั้นของที่วางจะหายตอนบันทึก
const win: any = { THREE: {} };
win.window = win;
vm.runInNewContext(readFileSync(new URL('../../../studio.js', import.meta.url), 'utf8'), win);
const { models, cats, extent } = win.CKStudio;

test('คลังของ: id ชื่อ ขนาด และการเดินทะลุ ตรงกันทั้งหน้าเว็บกับเซิร์ฟเวอร์', () => {
  const rows = PROPS.flatMap(([, r]) => r);
  assert.deepEqual(rows.map((r) => r[0]).sort(), Object.keys(models).sort());
  for (const [id, name, size, pass] of rows) {
    const m = models[id], e = extent(m.parts);
    assert.equal(name, m.name, id);
    assert.equal(!!pass, m.solid === false, id);
    assert.equal(size, [0, 1, 2].map((i) => Math.round((e.max[i] - e.min[i]) * 10) / 10).join('×'), id);
  }
});

test('คลังของ: ฐานอยู่บนพื้น ชิ้นส่วนไม่เกินลิมิต สีถูกรูปแบบ ชื่อไม่ซ้อนกัน ทุกชิ้นมีหมวด', () => {
  const names: string[] = Object.values(models).map((m: any) => m.name);
  for (const [id, m] of Object.entries<any>(models)) {
    const e = extent(m.parts);
    assert.ok(e.min[1] > -0.06 && (!m.solid || e.min[1] < 0.06), `${id} base ${e.min[1]}`);
    assert.ok(m.parts.length <= 15, id);
    for (const p of m.parts) assert.ok(/^#[0-9a-f]{6}$/i.test(p.c) && p.s.every((v: number) => v > 0 && v <= 16), `${id} ${JSON.stringify(p)}`);
    assert.ok(!names.some((n) => n !== m.name && m.name.startsWith(n)), `ชื่อ ${m.name} ขึ้นต้นด้วยชื่อของชิ้นอื่น`);
    assert.ok(cats.slice(1).some((c: any) => c[2].includes(id)), id + ' ไม่มีหมวด');
  }
  for (const c of cats) for (const id of c[2]) assert.ok(models[id], `${c[0]}: ${id}`);
});

test('คลังของ: โมเดลที่ตั้งเองใช้ id ขึ้นต้น p- ไม่ได้ · ช่างเกมลืม p- ก็ยังได้ของในคลัง', () => {
  const sc = cleanStudioScene({ models: { 'p-fake': { parts: [{ t: 'box' }] } }, items: [{ id: 'my1', m: 'p-fake' }, { id: 'my2', m: 'p-car' }] });
  assert.deepEqual(Object.keys(sc.models), []);
  assert.deepEqual(sc.items.map((i) => i.m), ['p-car']);
  const r = cleanOps({ add: [{ m: 'car', x: 0, z: 0 }, { m: 'windmill', x: 1, z: 1 }], set: [{ id: 'my2', m: 'bus' }] }, sc);
  assert.deepEqual(r.ops!.add.map((i) => i.m), ['p-car']);
  assert.equal(r.ops!.set[0].m, 'p-bus');
  const own = cleanOps({ models: { car: { name: 'รถฉัน', parts: [{ t: 'box' }] } }, add: [{ m: 'car', x: 0, z: 0 }] }, sc);
  assert.equal(own.ops!.add[0].m, 'car');
  const sys = studioSystem('blank', 'THE ONLY WAY\nPLACES (id name\nMAKE IT LIVELY\nRULES\n');
  assert.ok(sys.includes('p-car รถเก๋ง') && sys.includes('p-coin เหรียญ'));
});
