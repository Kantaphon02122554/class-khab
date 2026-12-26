// หน้าสร้างแมพแบบสตูดิโอ (map.html?game=studio) · วางของ ลาก หมุน ย่อขยาย จุดเกิด วางโค้ดแล้วรันในกรง · แชทกับช่างเกมให้วางของ/เขียนโค้ด (game-ai action 'studio')
// ร่างเก็บในเครื่อง · กด "บันทึก" จึงเก็บลงบัญชี (ตาราง games) และ "เผยแพร่" ต้องผ่าน AI ตรวจแล้วรอแอดมินอนุมัติ
// แผนที่ กล้องตอนเดิน การชน และกรงรันโค้ด ใช้ของ map.html / mapgame.js / mapworld.js ชุดเดียวกับเกมจริง
(function (g) {
  'use strict';
  var T = g.THREE, RAD = Math.PI / 180, MAX_ITEMS = 100, MAX_PARTS = 1000, MAX_CODE = 60000;
  var box = function (c, p, s, k) { return { t: 'box', c: c, p: p, r: [0, 0, 0], s: s, k: k }; };
  var part = function (t, c, p, s, r, k, glow) { return { t: t, c: c, p: p, r: r || [0, 0, 0], s: s, k: k, glow: glow }; };
  function star() {
    var out = [part('sphere', '#facc15', [0, 1.2, 0], [0.6, 0.6, 0.3], null, 1, true)];
    for (var i = 0; i < 5; i++) { var a = i * 72; out.push(part('cone', '#facc15', [Math.sin(a * RAD) * 0.45, 1.2 + Math.cos(a * RAD) * 0.45, 0], [0.36, 0.6, 0.2], [0, 0, -a], 1, true)); }
    return out;
  }
  function finish() {
    var out = [part('cylinder', '#475569', [-1.7, 1.4, 0], [0.16, 2.8, 0.16]), part('cylinder', '#475569', [1.7, 1.4, 0], [0.16, 2.8, 0.16])];
    for (var i = 0; i < 12; i++) out.push(box((i % 6 + Math.floor(i / 6)) % 2 ? '#111827' : '#f8fafc', [-1.375 + (i % 6) * 0.55, 2.6 - Math.floor(i / 6) * 0.35, 0], [0.55, 0.35, 0.08]));
    return out;
  }
  var SW = ['#94a3b8', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#f8fafc'];
  // k = ชิ้นที่เปลี่ยนสีได้ · solid = เดินชน/ยืนได้ (ของพวกนี้ไม่ส่ง touch ให้โค้ด) · p-tree / p-lamp / p-house ตรงกับโหมดสร้างแมพเดิม
  var MODELS = {
    block: { name: 'บล็อก', size: 1, solid: true, sw: SW, label: 'สี', parts: [box('#94a3b8', [0, 1, 0], [2, 2, 2], 1)] },
    wall: { name: 'กำแพง', size: 1, solid: true, sw: SW, label: 'สี', parts: [box('#e2e8f0', [0, 1.5, 0], [6, 3, 0.4], 1)] },
    'p-tree': { name: 'ต้นไม้', size: 3, solid: true, label: 'สีใบ', sw: ['#15803d', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ec4899'], parts: [part('cylinder', '#5b3a1a', [0, 0.5, 0], [0.3, 1, 0.3]), part('sphere', '#15803d', [0, 1.45, 0], [1.4, 1.3, 1.4], null, 1)] },
    bench: { name: 'ม้านั่ง', size: 1, solid: true, label: 'สี', sw: ['#a16207', '#7c2d12', '#475569', '#2563eb', '#16a34a', '#f8fafc'], parts: [box('#a16207', [0, 0.45, 0], [1.8, 0.1, 0.55], 1), box('#a16207', [0, 0.85, -0.24], [1.8, 0.45, 0.08], 1), box('#374151', [-0.75, 0.2, 0], [0.1, 0.4, 0.5]), box('#374151', [0.75, 0.2, 0], [0.1, 0.4, 0.5])] },
    'p-lamp': { name: 'เสาไฟ', size: 2, solid: true, label: 'สีไฟ', sw: ['#facc15', '#f8fafc', '#38bdf8', '#f472b6', '#4ade80', '#fb923c'], parts: [part('cylinder', '#374151', [0, 1, 0], [0.12, 2, 0.12]), part('sphere', '#facc15', [0, 2.1, 0], [0.4, 0.4, 0.4], null, 1, true)] },
    star: { name: 'ดาว', size: 1, solid: false, face: true, spin: 90, label: 'สี', sw: SW.slice(1), parts: star() },
    ghost: { name: 'ผี', size: 1, solid: false, face: true, label: 'สี', sw: ['#e0e7ff', '#a5f3fc', '#f5d0fe', '#bbf7d0', '#fecaca', '#64748b'], parts: [part('cylinder', '#e0e7ff', [0, 0.9, 0], [1, 1, 1], null, 1), part('hemi', '#e0e7ff', [0, 1.4, 0], [1, 1, 1], null, 1), part('sphere', '#111827', [-0.2, 1.45, 0.47], [0.16, 0.2, 0.1]), part('sphere', '#111827', [0.2, 1.45, 0.47], [0.16, 0.2, 0.1])] },
    finish: { name: 'เส้นชัย', size: 1, solid: false, face: true, parts: finish() },
    'p-house': { name: 'บ้าน', size: 3, solid: true, face: true, parts: [box('#f4f4f5', [0, 0.5, 0], [1.6, 1, 1.2]), part('cone', '#ef4444', [0, 1.4, 0], [2, 0.8, 1.6]), box('#5b3a1a', [0, 0.3, 0.6], [0.35, 0.6, 0.05])] }
  };
  // ---------- คลังของสำเร็จรูป ----------
  // ขนาดจริงเป็นเมตร (size 1) · ฐานอยู่ y=0 กึ่งกลาง x/z · ด้านหน้าหัน +z · id ขึ้นต้น p- ห้ามเปลี่ยน (แมพที่บันทึกแล้วอ้างถึง)
  // เพิ่ม/แก้ของ ต้องแก้ PROPS ใน supabase/functions/_shared/studio.ts ให้ตรงกัน (มีเทสต์เทียบ) · ชื่อไทยห้ามขึ้นต้นด้วยชื่อของชิ้นอื่น
  var cyl = function (c, p, s, k, r) { return part('cylinder', c, p, s, r, k); };
  var ball = function (c, p, s, k) { return part('sphere', c, p, s, null, k); };
  var cone = function (c, p, s, k, r) { return part('cone', c, p, s, r, k); };
  var glow = function (t, c, p, s, r, k) { return part(t, c, p, s, r, k, true); };
  var each = function (list, fn) { return list.reduce(function (all, v) { return all.concat(fn(v)); }, []); };
  var four = function (x, z, fn) { return each([[-x, -z], [x, -z], [-x, z], [x, z]], function (v) { return fn(v[0], v[1]); }); };
  var wheel = function (x, y, z, d, w) { return cyl('#1f2937', [x, y, z], [d, w, d], 0, [0, 0, 90]); };
  var PAINT = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#f8fafc', '#334155'];
  var WOOD = ['#a16207', '#7c2d12', '#d6a35c', '#475569', '#2563eb', '#f8fafc'];
  var LEAF = ['#15803d', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ec4899'];
  function lib(id, name, sw, parts, more) { MODELS[id] = Object.assign({ name: name, size: 1, solid: true, parts: parts }, sw ? { sw: sw, label: 'สี' } : null, more); }
  var FRONT = { face: true }, PASS = { solid: false, face: true }, SPIN = { solid: false, spin: 90 };
  // พื้นฐาน
  lib('p-ball', 'ลูกกลม', SW, [ball('#3b82f6', [0, 1, 0], [2, 2, 2], 1)]);
  lib('p-pillar', 'เสากลม', SW, [cyl('#e2e8f0', [0, 2, 0], [1, 4, 1], 1), cyl('#94a3b8', [0, 0.15, 0], [1.4, 0.3, 1.4]), cyl('#94a3b8', [0, 3.85, 0], [1.4, 0.3, 1.4])]);
  lib('p-cone', 'กรวย', SW, [cone('#f97316', [0, 1, 0], [2, 2, 2], 1)]);
  lib('p-stairs', 'บันได', SW, [0, 1, 2, 3, 4].map(function (i) { return box('#94a3b8', [0, 0.2 * (i + 1), 1.2 - 0.6 * i], [2, 0.4 * (i + 1), 0.6], 1); }), FRONT);
  lib('p-floor', 'แผ่นพื้น', SW, [box('#94a3b8', [0, 0.1, 0], [6, 0.2, 6], 1)]);
  lib('p-arch', 'ซุ้มประตู', SW, [box('#e2e8f0', [-1.75, 1.5, 0], [0.5, 3, 0.5]), box('#e2e8f0', [1.75, 1.5, 0], [0.5, 3, 0.5]), box('#ef4444', [0, 3.25, 0], [4, 0.5, 0.6], 1)]);
  lib('p-fence', 'รั้ว', WOOD, [-1.45, 0, 1.45].map(function (x) { return box('#a16207', [x, 0.5, 0], [0.15, 1, 0.15], 1); }).concat([0.4, 0.8].map(function (y) { return box('#a16207', [0, y, 0], [3, 0.12, 0.08], 1); })));
  // ธรรมชาติ
  lib('p-pine', 'ต้นสน', LEAF, [cyl('#5b3a1a', [0, 0.4, 0], [0.4, 0.8, 0.4]), cone('#15803d', [0, 1.5, 0], [2.4, 1.6, 2.4], 1), cone('#15803d', [0, 2.4, 0], [1.9, 1.4, 1.9], 1), cone('#15803d', [0, 3.2, 0], [1.3, 1.2, 1.3], 1)], { label: 'สีใบ' });
  lib('p-palm', 'ต้นมะพร้าว', LEAF, [cyl('#a16207', [0, 1.75, 0], [0.35, 3.5, 0.35])].concat([0, 60, 120, 180, 240, 300].map(function (a) {
    return part('sphere', '#22c55e', [Math.sin(a * RAD) * 0.85, 3.5, Math.cos(a * RAD) * 0.85], [0.5, 0.16, 1.8], [0, a, 0], 1);
  }), [ball('#5b3a1a', [-0.22, 3.25, 0.1], [0.34, 0.34, 0.34]), ball('#5b3a1a', [0.22, 3.25, 0.1], [0.34, 0.34, 0.34])]), { label: 'สีใบ' });
  lib('p-bush', 'พุ่มไม้', LEAF, [ball('#15803d', [0, 0.5, 0], [1.2, 1, 1.2], 1), ball('#15803d', [-0.6, 0.35, 0.2], [0.8, 0.7, 0.8], 1), ball('#15803d', [0.6, 0.38, -0.1], [0.9, 0.76, 0.9], 1)]);
  lib('p-flower', 'ดอกไม้', PAINT, [cyl('#15803d', [0, 0.2, 0], [0.07, 0.4, 0.07]), ball('#facc15', [0, 0.44, 0], [0.2, 0.14, 0.2])].concat([0, 72, 144, 216, 288].map(function (a) {
    return ball('#ec4899', [Math.sin(a * RAD) * 0.17, 0.42, Math.cos(a * RAD) * 0.17], [0.22, 0.09, 0.22], 1);
  })));
  lib('p-rock', 'ก้อนหิน', null, [ball('#9ca3af', [0, 0.5, 0], [1.6, 1, 1.3]), ball('#78716c', [0.65, 0.3, 0.4], [0.8, 0.6, 0.7]), ball('#a8a29e', [-0.65, 0.28, -0.2], [0.7, 0.56, 0.8])]);
  lib('p-mushroom', 'เห็ด', PAINT, [cyl('#fef3c7', [0, 0.35, 0], [0.4, 0.7, 0.4]), part('hemi', '#ef4444', [0, 0.62, 0], [1.3, 1.1, 1.3], null, 1),
    ball('#f8fafc', [0, 1.16, 0], [0.24, 0.08, 0.24]), ball('#f8fafc', [0.34, 0.99, 0.24], [0.2, 0.1, 0.2]), ball('#f8fafc', [-0.36, 0.97, 0.2], [0.18, 0.1, 0.18])]);
  lib('p-cactus', 'กระบองเพชร', null, [cyl('#16a34a', [0, 1, 0], [0.5, 2, 0.5]), part('hemi', '#16a34a', [0, 2, 0], [0.5, 0.5, 0.5]),
    cyl('#16a34a', [0.4, 1.1, 0], [0.28, 0.5, 0.28], 0, [0, 0, 90]), cyl('#16a34a', [0.62, 1.45, 0], [0.28, 0.75, 0.28]),
    cyl('#16a34a', [-0.4, 0.75, 0], [0.28, 0.5, 0.28], 0, [0, 0, 90]), cyl('#16a34a', [-0.62, 1.05, 0], [0.28, 0.65, 0.28])]);
  lib('p-pond', 'บ่อน้ำ', null, [cyl('#38bdf8', [0, 0.03, 0], [4, 0.06, 4])].concat([0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(function (a) {
    return ball(a % 60 ? '#a8a29e' : '#9ca3af', [Math.sin(a * RAD) * 2.05, 0.15, Math.cos(a * RAD) * 2.05], [0.8, 0.3, 0.8]);
  })));
  // บ้านและเมือง
  lib('p-tower', 'ตึกสูง', ['#e2e8f0', '#fde68a', '#fecaca', '#bfdbfe', '#bbf7d0', '#94a3b8'], [box('#e2e8f0', [0, 5, 0], [4, 10, 4], 1), box('#475569', [0, 10.15, 0], [4.3, 0.3, 4.3])]
    .concat([2.4, 4.6, 6.8, 9].map(function (y) { return box('#1e3a8a', [0, y, 0], [4.04, 0.9, 4.04]); }), [box('#5b3a1a', [0, 0.8, 2.03], [1, 1.6, 0.06])]), FRONT);
  lib('p-shop', 'ร้านค้า', PAINT, [box('#a16207', [0, 0.55, 0.8], [3, 1.1, 0.6]), box('#fef3c7', [0, 1.4, -0.9], [3, 2.8, 0.2]), box('#5b3a1a', [-1.4, 1.4, 0.9], [0.15, 2.8, 0.15]), box('#5b3a1a', [1.4, 1.4, 0.9], [0.15, 2.8, 0.15])]
    .concat([0, 1, 2, 3, 4, 5].map(function (i) { return box(i % 2 ? '#f8fafc' : '#ef4444', [-1.375 + i * 0.55, 2.86, 0], [0.55, 0.16, 2.3], i % 2 ? 0 : 1); }), [ball('#f97316', [-0.6, 1.28, 0.8], [0.36, 0.36, 0.36]), ball('#22c55e', [0.5, 1.28, 0.8], [0.36, 0.36, 0.36])]), FRONT);
  lib('p-tent', 'เต็นท์', PAINT, [cone('#f97316', [0, 1, 0], [3.2, 2, 3.2], 1), cone('#431407', [0, 0.65, 1.3], [1.2, 1.3, 0.5]), cyl('#475569', [0, 2.2, 0], [0.06, 0.5, 0.06]), box('#facc15', [0.22, 2.34, 0], [0.4, 0.22, 0.03])], FRONT);
  lib('p-road', 'ถนน', null, [box('#374151', [0, 0.02, 0], [4, 0.04, 8]), box('#f8fafc', [-1.8, 0.045, 0], [0.12, 0.02, 8]), box('#f8fafc', [1.8, 0.045, 0], [0.12, 0.02, 8])]
    .concat([-3, -1, 1, 3].map(function (z) { return box('#facc15', [0, 0.045, z], [0.18, 0.02, 1]); })));
  lib('p-bridge', 'สะพาน', WOOD, [box('#a16207', [0, 1.2, 0], [2.4, 0.2, 4.1], 1)].concat(each([-1, 1], function (d) {
    return [box('#7c2d12', [0, 0.45, d * 2.35], [2.4, 0.9, 0.65]), box('#7c2d12', [0, 0.225, d * 2.95], [2.4, 0.45, 0.55])];
  }), each([-1.15, 1.15], function (x) { return [box('#5b3a1a', [x, 2.05, 0], [0.1, 0.1, 4], 0), box('#5b3a1a', [x, 1.65, -1.8], [0.1, 0.7, 0.1]), box('#5b3a1a', [x, 1.65, 1.8], [0.1, 0.7, 0.1])]; })));
  lib('p-flagpole', 'เสาธง', null, [box('#a8a29e', [0, 0.15, 0], [1, 0.3, 1]), cyl('#cbd5e1', [0, 3.3, 0], [0.12, 6, 0.12]), ball('#facc15', [0, 6.36, 0], [0.22, 0.22, 0.22]),
    box('#dc2626', [0.66, 5.75, 0], [1.2, 0.8, 0.04]), box('#f8fafc', [0.66, 5.75, 0], [1.21, 0.53, 0.05]), box('#1e3a8a', [0.66, 5.75, 0], [1.22, 0.27, 0.06])]);
  lib('p-fountain', 'น้ำพุ', null, [cyl('#a8a29e', [0, 0.2, 0], [3.2, 0.4, 3.2]), cyl('#38bdf8', [0, 0.42, 0], [2.8, 0.06, 2.8]), cyl('#d6d3d1', [0, 0.95, 0], [0.4, 1.1, 0.4]), cyl('#d6d3d1', [0, 1.55, 0], [1.3, 0.15, 1.3]), cone('#bae6fd', [0, 2.07, 0], [0.4, 0.9, 0.4])]
    .concat([[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]].map(function (v) { return ball('#bae6fd', [v[0], 1.3, v[1]], [0.14, 0.26, 0.14]); })));
  lib('p-sign', 'ป้าย', PAINT, [cyl('#5b3a1a', [0, 0.7, 0], [0.12, 1.4, 0.12]), box('#3b82f6', [0, 1.65, 0], [1.6, 0.9, 0.1], 1), box('#f8fafc', [0, 1.8, 0.06], [1.2, 0.1, 0.02]), box('#f8fafc', [0, 1.52, 0.06], [0.9, 0.1, 0.02])], FRONT);
  lib('p-bin', 'ถังขยะ', ['#16a34a', '#2563eb', '#facc15', '#ef4444', '#475569'], [cyl('#16a34a', [0, 0.45, 0], [0.7, 0.9, 0.7], 1), cyl('#334155', [0, 0.94, 0], [0.8, 0.08, 0.8]), cyl('#334155', [0, 1.02, 0], [0.22, 0.08, 0.22])]);
  // ของใช้
  lib('p-table', 'โต๊ะ', WOOD, [box('#a16207', [0, 0.76, 0], [1.4, 0.08, 0.8], 1)].concat(four(0.62, 0.32, function (x, z) { return box('#475569', [x, 0.36, z], [0.08, 0.72, 0.08]); })));
  lib('p-chair', 'เก้าอี้', WOOD, [box('#a16207', [0, 0.45, 0], [0.5, 0.06, 0.5], 1), box('#a16207', [0, 0.78, -0.22], [0.5, 0.6, 0.06], 1)].concat(four(0.2, 0.2, function (x, z) { return box('#475569', [x, 0.21, z], [0.06, 0.42, 0.06]); })), FRONT);
  lib('p-sofa', 'โซฟา', PAINT, [box('#3b82f6', [0, 0.22, 0], [2, 0.44, 0.9], 1), box('#3b82f6', [0, 0.75, -0.34], [2, 0.65, 0.22], 1), box('#3b82f6', [-0.9, 0.58, 0.06], [0.22, 0.3, 0.76], 1), box('#3b82f6', [0.9, 0.58, 0.06], [0.22, 0.3, 0.76], 1),
    box('#e2e8f0', [-0.4, 0.5, 0.08], [0.76, 0.14, 0.66]), box('#e2e8f0', [0.4, 0.5, 0.08], [0.76, 0.14, 0.66])], FRONT);
  lib('p-bed', 'เตียง', PAINT, [box('#7c2d12', [0, 0.25, 0], [1.4, 0.3, 2.2]), box('#f8fafc', [0, 0.5, 0], [1.3, 0.2, 2.1]), box('#e2e8f0', [0, 0.66, -0.75], [0.9, 0.14, 0.45]), box('#3b82f6', [0, 0.62, 0.38], [1.34, 0.07, 1.36], 1), box('#7c2d12', [0, 0.6, -1.12], [1.4, 1, 0.1])]
    .concat(four(0.62, 1, function (x, z) { return box('#5b3a1a', [x, 0.05, z], [0.12, 0.1, 0.12]); })), FRONT);
  lib('p-board', 'กระดานดำ', null, [box('#14532d', [0, 1.4, 0], [3, 1.4, 0.08]), box('#a16207', [0, 2.14, 0], [3.1, 0.08, 0.14]), box('#a16207', [0, 0.66, 0], [3.1, 0.08, 0.2]), box('#475569', [-1.55, 1.09, 0], [0.1, 2.18, 0.1]), box('#475569', [1.55, 1.09, 0], [0.1, 2.18, 0.1]),
    box('#f8fafc', [-0.5, 1.7, 0.05], [1.3, 0.06, 0.01]), box('#f8fafc', [-0.75, 1.45, 0.05], [0.8, 0.06, 0.01]), box('#fde047', [0.7, 1.2, 0.05], [0.6, 0.06, 0.01])], FRONT);
  lib('p-bookshelf', 'ตู้หนังสือ', WOOD, [box('#a16207', [0, 1, -0.19], [1.4, 2, 0.04], 1), box('#a16207', [-0.68, 1, 0], [0.06, 2, 0.42], 1), box('#a16207', [0.68, 1, 0], [0.06, 2, 0.42], 1)]
    .concat([0.03, 0.68, 1.33, 1.97].map(function (y) { return box('#a16207', [0, y, 0], [1.4, 0.06, 0.42], 1); }), [box('#ef4444', [-0.2, 0.32, 0.02], [0.85, 0.52, 0.3]), box('#3b82f6', [0.15, 0.97, 0.02], [0.9, 0.52, 0.3]), box('#22c55e', [-0.08, 1.62, 0.02], [1.05, 0.52, 0.3])]), FRONT);
  lib('p-computer', 'คอมพิวเตอร์', WOOD, [box('#a16207', [0, 0.72, 0], [1.2, 0.06, 0.7], 1), box('#475569', [-0.57, 0.35, 0], [0.04, 0.7, 0.65]), box('#475569', [0.57, 0.35, 0], [0.04, 0.7, 0.65]), box('#111827', [0, 1.2, -0.15], [0.8, 0.5, 0.05]),
    glow('box', '#7dd3fc', [0, 1.2, -0.12], [0.72, 0.42, 0.05]), box('#111827', [0, 0.87, -0.16], [0.08, 0.24, 0.06]), box('#e2e8f0', [0, 0.77, 0.17], [0.6, 0.05, 0.2])], FRONT);
  lib('p-tv', 'จอทีวี', WOOD, [box('#a16207', [0, 0.25, 0], [1.6, 0.5, 0.45], 1), box('#111827', [0, 0.6, 0], [0.12, 0.2, 0.08]), box('#111827', [0, 1.15, 0], [1.5, 0.9, 0.08]), glow('box', '#38bdf8', [0, 1.15, 0.03], [1.4, 0.8, 0.05])], FRONT);
  // ยานพาหนะ (หัวรถหัน +z)
  lib('p-car', 'รถเก๋ง', PAINT, [box('#ef4444', [0, 0.66, 0], [1.8, 0.6, 4], 1), box('#ef4444', [0, 1.22, -0.2], [1.7, 0.55, 2], 1), box('#bae6fd', [0, 1.24, -0.2], [1.72, 0.34, 1.7]), box('#bae6fd', [0, 1.24, 0.81], [1.5, 0.34, 0.03]),
    box('#fef08a', [-0.6, 0.72, 2.01], [0.36, 0.18, 0.04]), box('#fef08a', [0.6, 0.72, 2.01], [0.36, 0.18, 0.04])].concat(four(0.9, 1.3, function (x, z) { return wheel(x, 0.36, z, 0.72, 0.28); })), FRONT);
  lib('p-bus', 'รถบัส', PAINT, [box('#facc15', [0, 1.65, 0], [2.5, 2.3, 8], 1), box('#bae6fd', [0, 2.1, -0.4], [2.52, 0.8, 6.4]), box('#bae6fd', [0, 2.05, 4.01], [2.2, 1, 0.03]), box('#334155', [0, 1.2, 0], [2.53, 0.18, 8.02]), box('#334155', [1.26, 1.35, 3.3], [0.03, 1.6, 0.8]),
    box('#fef9c3', [-0.85, 0.85, 4.01], [0.4, 0.2, 0.04]), box('#fef9c3', [0.85, 0.85, 4.01], [0.4, 0.2, 0.04])].concat(four(1.2, 2.7, function (x, z) { return wheel(x, 0.5, z, 1, 0.36); })), FRONT);
  lib('p-truck', 'รถกระบะ', PAINT, [box('#3b82f6', [0, 1.2, 0.8], [1.9, 1.2, 1.6], 1), box('#3b82f6', [0, 0.86, 2.05], [1.9, 0.55, 0.9], 1), box('#bae6fd', [0, 1.46, 1.61], [1.7, 0.5, 0.03]), box('#334155', [0, 0.7, -0.6], [1.9, 0.16, 3.6]),
    box('#3b82f6', [-0.9, 1.02, -1.2], [0.1, 0.5, 2.4], 1), box('#3b82f6', [0.9, 1.02, -1.2], [0.1, 0.5, 2.4], 1), box('#3b82f6', [0, 1.02, -2.35], [1.9, 0.5, 0.1], 1)].concat(four(0.95, 1.65, function (x, z) { return wheel(x, 0.42, z, 0.84, 0.32); })), FRONT);
  lib('p-bike', 'จักรยาน', PAINT, [part('torus', '#1f2937', [0, 0.36, -0.56], [0.72, 0.72, 0.4], [0, 90, 0]), part('torus', '#1f2937', [0, 0.36, 0.56], [0.72, 0.72, 0.4], [0, 90, 0]), box('#ef4444', [0, 0.55, 0], [0.07, 0.07, 1.12], 1),
    box('#ef4444', [0, 0.66, -0.3], [0.06, 0.36, 0.06], 1), box('#111827', [0, 0.87, -0.32], [0.16, 0.07, 0.3]), box('#94a3b8', [0, 0.66, 0.52], [0.06, 0.6, 0.06]), box('#111827', [0, 0.97, 0.52], [0.56, 0.06, 0.06])], FRONT);
  lib('p-boat', 'เรือ', PAINT, [box('#ef4444', [0, 0.35, 0], [1.8, 0.7, 3.6], 1), cone('#ef4444', [0, 0.35, 2.4], [1.8, 1.2, 0.7], 1, [90, 0, 0]), box('#a16207', [0, 0.72, 0], [1.6, 0.06, 3.4]), cyl('#5b3a1a', [0, 2, 0], [0.1, 2.6, 0.1]),
    box('#f8fafc', [0, 2.2, -0.56], [0.06, 1.8, 1.02]), box('#facc15', [0, 3.2, 0.24], [0.04, 0.22, 0.4])], FRONT);
  lib('p-plane', 'เครื่องบิน', PAINT, [cyl('#f8fafc', [0, 1.1, 0], [1.2, 5, 1.2], 0, [90, 0, 0]), ball('#f8fafc', [0, 1.1, 2.5], [1.2, 1.2, 1.4]), ball('#7dd3fc', [0, 1.45, 2.55], [0.8, 0.6, 0.9]), box('#3b82f6', [0, 1.02, 0.3], [7, 0.12, 1.2], 1),
    box('#3b82f6', [0, 1.3, -2.2], [2.6, 0.1, 0.7], 1), box('#3b82f6', [0, 2.05, -2.25], [0.12, 1.3, 0.8], 1)].concat(each([[-0.6, 0.3], [0.6, 0.3], [0, 2]], function (v) {
    return [box('#475569', [v[0], 0.45, v[1]], [0.1, 0.6, 0.1]), wheel(v[0], 0.18, v[1], 0.36, 0.16)];
  })), FRONT);
  lib('p-rocket', 'จรวด', PAINT, [cyl('#f8fafc', [0, 3, 0], [1.4, 4, 1.4]), cone('#ef4444', [0, 5.8, 0], [1.4, 1.6, 1.4], 1), part('torus', '#64748b', [0, 3.8, 0.7], [0.75, 0.75, 0.3]), ball('#7dd3fc', [0, 3.8, 0.66], [0.46, 0.46, 0.16]),
    box('#ef4444', [-0.9, 0.9, 0], [0.5, 1.8, 0.1], 1), box('#ef4444', [0.9, 0.9, 0], [0.5, 1.8, 0.1], 1), box('#ef4444', [0, 0.9, -0.9], [0.1, 1.8, 0.5], 1), box('#ef4444', [0, 0.9, 0.9], [0.1, 1.8, 0.5], 1),
    cyl('#475569', [0, 0.78, 0], [0.8, 0.45, 0.8]), glow('cone', '#f97316', [0, 0.3, 0], [0.6, 0.5, 0.6], [180, 0, 0])]);
  // สนามเด็กเล่นและกีฬา
  lib('p-slide', 'สไลเดอร์', PAINT, [1, 2, 3].map(function (i) { return box('#94a3b8', [0, 0.2 * i, -3.05 + 0.4 * i], [1.2, 0.4 * i, 0.4]); }).concat([box('#f97316', [0, 1.46, -1], [1.2, 0.14, 1]), box('#475569', [-0.55, 0.7, -0.6], [0.1, 1.4, 0.1]), box('#475569', [0.55, 0.7, -0.6], [0.1, 1.4, 0.1])],
    [0, 1, 2, 3, 4].map(function (i) { return box('#facc15', [0, 1.36 - 0.27 * i, -0.3 + 0.4 * i], [1, 0.28, 0.42], 1); })), FRONT);
  lib('p-swing', 'ชิงช้า', PAINT, [box('#475569', [-1.5, 1.25, 0], [0.14, 2.5, 0.14]), box('#475569', [1.5, 1.25, 0], [0.14, 2.5, 0.14]), box('#ef4444', [0, 2.52, 0], [3.2, 0.14, 0.14], 1)].concat(each([-0.7, 0.7], function (x) {
    return [box('#a8a29e', [x - 0.26, 1.48, 0], [0.04, 2, 0.04]), box('#a8a29e', [x + 0.26, 1.48, 0], [0.04, 2, 0.04]), box('#ef4444', [x, 0.46, 0], [0.62, 0.08, 0.32], 1)];
  })), FRONT);
  lib('p-seesaw', 'กระดานหก', PAINT, [cone('#475569', [0, 0.25, 0], [0.7, 0.5, 0.7]), box('#22c55e', [0, 0.53, 0], [0.45, 0.09, 3.2], 1)].concat(each([-1.25, 1.25], function (z) {
    return [box('#334155', [0, 0.68, z], [0.06, 0.22, 0.06]), box('#334155', [0, 0.8, z], [0.42, 0.06, 0.06])];
  })));
  lib('p-goal', 'โกลฟุตบอล', null, [box('#f8fafc', [-2, 1.1, 0], [0.14, 2.2, 0.14]), box('#f8fafc', [2, 1.1, 0], [0.14, 2.2, 0.14]), box('#f8fafc', [0, 2.22, 0], [4.14, 0.14, 0.14]), box('#cbd5e1', [0, 1.1, -1.2], [4, 0.05, 0.05]),
    box('#cbd5e1', [-2, 1.1, -0.6], [0.05, 0.05, 1.2]), box('#cbd5e1', [2, 1.1, -0.6], [0.05, 0.05, 1.2])].concat([-2, -1, 0, 1, 2].map(function (x) { return box('#cbd5e1', [x, 0.55, -1.2], [0.05, 1.1, 0.05]); })), FRONT);
  lib('p-hoop', 'แป้นบาส', null, [box('#334155', [0, 0.1, 0], [0.8, 0.2, 0.8]), cyl('#475569', [0, 1.6, 0], [0.16, 3.1, 0.16]), box('#f8fafc', [0, 3.2, 0.14], [1.6, 1, 0.08]), box('#ef4444', [0, 3.05, 0.19], [0.55, 0.4, 0.02]), part('torus', '#f97316', [0, 2.86, 0.52], [0.7, 0.7, 0.25], [90, 0, 0])], FRONT);
  lib('p-football', 'ลูกบอล', ['#f8fafc', '#f97316', '#facc15', '#3b82f6', '#ec4899'], [ball('#f8fafc', [0, 0.3, 0], [0.6, 0.6, 0.6], 1), ball('#111827', [0, 0.3, 0.27], [0.22, 0.22, 0.09]), ball('#111827', [-0.27, 0.36, 0], [0.09, 0.22, 0.22]), ball('#111827', [0.27, 0.36, 0], [0.09, 0.22, 0.22]), ball('#111827', [0, 0.57, 0], [0.22, 0.08, 0.22])], { solid: false });
  // ของเกม (เดินชนได้ โค้ดรับ touch)
  lib('p-coin', 'เหรียญ', null, [glow('cylinder', '#facc15', [0, 1, 0], [0.7, 0.1, 0.7], [90, 0, 0]), glow('cylinder', '#ca8a04', [0, 1, 0], [0.42, 0.14, 0.42], [90, 0, 0])], SPIN);
  lib('p-gem', 'เพชร', ['#22d3ee', '#a855f7', '#22c55e', '#ef4444', '#3b82f6'], [glow('cone', '#22d3ee', [0, 1.2, 0], [0.62, 0.28, 0.62], null, 1), glow('cone', '#22d3ee', [0, 0.82, 0], [0.62, 0.48, 0.62], [180, 0, 0], 1)], SPIN);
  lib('p-key', 'กุญแจ', null, [glow('torus', '#facc15', [0, 1.36, 0], [0.52, 0.52, 0.4]), glow('box', '#facc15', [0, 0.9, 0], [0.1, 0.55, 0.1]), glow('box', '#facc15', [0.13, 0.68, 0], [0.2, 0.09, 0.09]), glow('box', '#facc15', [0.1, 0.86, 0], [0.14, 0.09, 0.09])], SPIN);
  lib('p-heart', 'หัวใจ', ['#ef4444', '#ec4899', '#f97316', '#a855f7'], [glow('sphere', '#ef4444', [-0.17, 1.18, 0], [0.42, 0.42, 0.3], null, 1), glow('sphere', '#ef4444', [0.17, 1.18, 0], [0.42, 0.42, 0.3], null, 1), glow('cone', '#ef4444', [0, 0.87, 0], [0.72, 0.52, 0.3], [180, 0, 0], 1)], SPIN);
  lib('p-chest', 'หีบสมบัติ', null, [box('#92400e', [0, 0.35, 0], [1.2, 0.7, 0.8]), cyl('#a16207', [0, 0.7, 0], [0.8, 1.2, 0.8], 0, [0, 0, 90]), box('#facc15', [-0.4, 0.56, 0], [0.12, 0.84, 0.84]), box('#facc15', [0.4, 0.56, 0], [0.12, 0.84, 0.84]), box('#fde047', [0, 0.66, 0.42], [0.22, 0.24, 0.06])], PASS);
  lib('p-spikes', 'หนาม', null, [box('#334155', [0, 0.05, 0], [2, 0.1, 2])].concat(each([-0.65, 0, 0.65], function (x) { return [-0.65, 0, 0.65].map(function (z) { return cone('#cbd5e1', [x, 0.34, z], [0.36, 0.5, 0.36]); }); })), { solid: false });
  lib('p-flag', 'ธงเซฟ', PAINT, [box('#475569', [0, 0.05, 0], [0.5, 0.1, 0.5]), cyl('#cbd5e1', [0, 1, 0], [0.08, 2, 0.08]), box('#22c55e', [0.36, 1.76, 0], [0.66, 0.42, 0.04], 1)], PASS);
  lib('p-portal', 'ประตูวาร์ป', ['#a855f7', '#3b82f6', '#22c55e', '#ef4444', '#facc15'], [part('torus', '#a855f7', [0, 1.5, 0], [3, 3, 0.8], null, 1), glow('cylinder', '#e9d5ff', [0, 1.5, 0], [2.2, 0.06, 2.2], [90, 0, 0]), box('#475569', [0, 0.05, 0], [2, 0.1, 0.8])], PASS);
  // ตัวละครและสัตว์
  lib('p-person', 'คน', PAINT, [box('#334155', [-0.14, 0.4, 0], [0.2, 0.8, 0.22]), box('#334155', [0.14, 0.4, 0], [0.2, 0.8, 0.22]), box('#3b82f6', [0, 1.12, 0], [0.55, 0.66, 0.32], 1), box('#3b82f6', [-0.37, 1.12, 0], [0.14, 0.64, 0.18], 1), box('#3b82f6', [0.37, 1.12, 0], [0.14, 0.64, 0.18], 1),
    ball('#f3c9a0', [0, 1.66, 0], [0.42, 0.44, 0.42]), part('hemi', '#1c1917', [0, 1.72, -0.01], [0.46, 0.4, 0.46]), ball('#111827', [-0.09, 1.68, 0.2], [0.06, 0.07, 0.04]), ball('#111827', [0.09, 1.68, 0.2], [0.06, 0.07, 0.04])], PASS);
  lib('p-robot', 'หุ่นยนต์', PAINT, [box('#64748b', [-0.18, 0.3, 0], [0.22, 0.6, 0.25]), box('#64748b', [0.18, 0.3, 0], [0.22, 0.6, 0.25]), box('#f97316', [0, 0.95, 0], [0.75, 0.7, 0.5], 1), box('#94a3b8', [-0.49, 0.95, 0], [0.16, 0.6, 0.2]), box('#94a3b8', [0.49, 0.95, 0], [0.16, 0.6, 0.2]),
    box('#cbd5e1', [0, 1.55, 0], [0.55, 0.45, 0.45]), glow('box', '#22d3ee', [-0.12, 1.58, 0.22], [0.12, 0.1, 0.05]), glow('box', '#22d3ee', [0.12, 1.58, 0.22], [0.12, 0.1, 0.05]), box('#475569', [0, 1.88, 0], [0.05, 0.22, 0.05]), glow('sphere', '#ef4444', [0, 2.03, 0], [0.12, 0.12, 0.12])], PASS);
  lib('p-dog', 'หมา', ['#b45309', '#f8fafc', '#44403c', '#facc15', '#d6a35c'], [box('#b45309', [0, 0.52, 0], [0.4, 0.38, 0.85], 1), ball('#b45309', [0, 0.84, 0.5], [0.42, 0.4, 0.42], 1), box('#fde68a', [0, 0.77, 0.73], [0.2, 0.16, 0.2]), ball('#111827', [0, 0.82, 0.84], [0.09, 0.07, 0.06]),
    cone('#7c2d12', [-0.14, 1.07, 0.45], [0.14, 0.22, 0.12]), cone('#7c2d12', [0.14, 1.07, 0.45], [0.14, 0.22, 0.12]), ball('#111827', [-0.1, 0.92, 0.69], [0.06, 0.06, 0.04]), ball('#111827', [0.1, 0.92, 0.69], [0.06, 0.06, 0.04]), part('cylinder', '#b45309', [0, 0.8, -0.48], [0.09, 0.36, 0.09], [-35, 0, 0], 1)]
    .concat(four(0.14, 0.3, function (x, z) { return box('#92400e', [x, 0.18, z], [0.11, 0.36, 0.11]); })), PASS);
  lib('p-cat', 'แมว', ['#f97316', '#f8fafc', '#44403c', '#9ca3af', '#fde68a'], [box('#f97316', [0, 0.36, 0], [0.28, 0.28, 0.55], 1), ball('#f97316', [0, 0.6, 0.32], [0.34, 0.3, 0.3], 1), cone('#f97316', [-0.1, 0.79, 0.32], [0.13, 0.15, 0.09], 1), cone('#f97316', [0.1, 0.79, 0.32], [0.13, 0.15, 0.09], 1),
    ball('#16a34a', [-0.07, 0.62, 0.46], [0.06, 0.07, 0.04]), ball('#16a34a', [0.07, 0.62, 0.46], [0.06, 0.07, 0.04]), part('cylinder', '#f97316', [0, 0.62, -0.32], [0.08, 0.46, 0.08], [-20, 0, 0], 1)].concat(four(0.09, 0.19, function (x, z) { return box('#f97316', [x, 0.12, z], [0.08, 0.24, 0.08], 1); })), PASS);
  lib('p-chicken', 'ไก่', ['#f8fafc', '#b45309', '#facc15', '#44403c'], [ball('#f8fafc', [0, 0.46, 0], [0.46, 0.42, 0.6], 1), box('#f97316', [-0.1, 0.14, 0], [0.05, 0.28, 0.05]), box('#f97316', [0.1, 0.14, 0], [0.05, 0.28, 0.05]), ball('#f8fafc', [0, 0.76, 0.25], [0.27, 0.27, 0.27], 1),
    cone('#f97316', [0, 0.74, 0.43], [0.11, 0.15, 0.11], 0, [90, 0, 0]), box('#ef4444', [0, 0.92, 0.25], [0.05, 0.12, 0.14]), cone('#f8fafc', [0, 0.62, -0.32], [0.2, 0.32, 0.1], 1, [-45, 0, 0]), ball('#111827', [-0.1, 0.8, 0.35], [0.05, 0.05, 0.05]), ball('#111827', [0.1, 0.8, 0.35], [0.05, 0.05, 0.05])], PASS);
  lib('p-elephant', 'ช้าง', ['#94a3b8', '#f9a8d4', '#93c5fd', '#a8a29e'], [ball('#94a3b8', [0, 1.5, 0], [1.8, 1.7, 2.4], 1), ball('#94a3b8', [0, 2, 1.3], [1.2, 1.2, 1.1], 1), ball('#94a3b8', [-0.76, 2.05, 1.1], [0.2, 1.1, 0.9], 1), ball('#94a3b8', [0.76, 2.05, 1.1], [0.2, 1.1, 0.9], 1), cyl('#94a3b8', [0, 1.3, 1.85], [0.3, 1.3, 0.3], 1),
    ball('#111827', [-0.28, 2.18, 1.82], [0.11, 0.11, 0.08]), ball('#111827', [0.28, 2.18, 1.82], [0.11, 0.11, 0.08]), cone('#f8fafc', [-0.27, 1.55, 1.92], [0.13, 0.55, 0.13], 0, [115, 0, 0]), cone('#f8fafc', [0.27, 1.55, 1.92], [0.13, 0.55, 0.13], 0, [115, 0, 0]), box('#64748b', [0, 1.35, -1.2], [0.08, 0.8, 0.08])]
    .concat(four(0.55, 0.7, function (x, z) { return cyl('#94a3b8', [x, 0.5, z], [0.46, 1, 0.46], 1); })), PASS);
  lib('p-snowman', 'ตุ๊กตาหิมะ', PAINT, [ball('#f8fafc', [0, 0.5, 0], [1.1, 1, 1.1]), ball('#f8fafc', [0, 1.25, 0], [0.8, 0.75, 0.8]), ball('#f8fafc', [0, 1.85, 0], [0.56, 0.56, 0.56]), ball('#111827', [-0.1, 1.93, 0.25], [0.07, 0.07, 0.05]), ball('#111827', [0.1, 1.93, 0.25], [0.07, 0.07, 0.05]),
    cone('#f97316', [0, 1.83, 0.39], [0.11, 0.3, 0.11], 0, [90, 0, 0]), cyl('#1f2937', [0, 2.09, 0], [0.62, 0.06, 0.62]), cyl('#ef4444', [0, 2.26, 0], [0.4, 0.3, 0.4], 1), box('#7c2d12', [-0.6, 1.32, 0], [0.5, 0.07, 0.07]), box('#7c2d12', [0.6, 1.32, 0], [0.5, 0.07, 0.07])], FRONT);
  // หมวดในคลัง · หมวดแรกคือที่เห็นตอนเปิด
  var CATS = [
    ['rec', 'แนะนำ', ['block', 'wall', 'p-tree', 'bench', 'p-lamp', 'star', 'ghost', 'finish']],
    ['basic', 'พื้นฐาน', ['block', 'wall', 'p-ball', 'p-pillar', 'p-cone', 'p-stairs', 'p-floor', 'p-arch', 'p-fence']],
    ['nature', 'ธรรมชาติ', ['p-tree', 'p-pine', 'p-palm', 'p-bush', 'p-flower', 'p-rock', 'p-mushroom', 'p-cactus', 'p-pond']],
    ['town', 'บ้านเมือง', ['p-house', 'p-tower', 'p-shop', 'p-tent', 'p-road', 'p-bridge', 'p-lamp', 'p-flagpole', 'p-fountain', 'p-sign', 'p-bin']],
    ['room', 'ของใช้', ['bench', 'p-table', 'p-chair', 'p-sofa', 'p-bed', 'p-board', 'p-bookshelf', 'p-computer', 'p-tv']],
    ['ride', 'ยานพาหนะ', ['p-car', 'p-bus', 'p-truck', 'p-bike', 'p-boat', 'p-plane', 'p-rocket']],
    ['play', 'สนามเล่น', ['p-slide', 'p-swing', 'p-seesaw', 'p-goal', 'p-hoop', 'p-football']],
    ['game', 'ของเกม', ['star', 'finish', 'p-coin', 'p-gem', 'p-key', 'p-heart', 'p-chest', 'p-spikes', 'p-flag', 'p-portal']],
    ['char', 'ตัวละคร', ['ghost', 'p-person', 'p-robot', 'p-dog', 'p-cat', 'p-chicken', 'p-elephant', 'p-snowman']]
  ];
  // กล่องครอบชิ้นส่วน (หมุนแล้ว) · ใช้หาขนาดพื้นที่ของของ และจัดกล้องถ่ายภาพย่อ
  function extent(parts) {
    var min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    parts.forEach(function (d) {
      var a = d.r[0] * RAD, b = d.r[1] * RAD, c = d.r[2] * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
      var m = [[cb * cc, -cb * sc, sb], [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb], [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb]];
      var h = [d.s[0] / 2, d.s[1] / 2, d.s[2] / 2], mid = d.p;
      if (d.t === 'hemi') { h = [d.s[0] / 2, d.s[1] / 4, d.s[2] / 2]; mid = [d.p[0], d.p[1] + d.s[1] / 4, d.p[2]]; }
      if (d.t === 'torus') h[2] = d.s[2] / 8;
      for (var i = 0; i < 3; i++) {
        var w = Math.abs(m[i][0]) * h[0] + Math.abs(m[i][1]) * h[1] + Math.abs(m[i][2]) * h[2];
        min[i] = Math.min(min[i], mid[i] - w); max[i] = Math.max(max[i], mid[i] + w);
      }
    });
    return { min: min, max: max };
  }
  // ภาพย่อ 3 มิติในคลัง: เรนเดอร์ครั้งเดียวตอนเปิดหน้าแก้ แล้วคืนตัวเรนเดอร์ · ทำไม่ได้ก็เหลือไอคอนเดิม
  function thumbs(ui) {
    var ren;
    try { ren = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return; }
    ren.setSize(96, 96);
    var sc = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.1, 200);
    var sun = new T.DirectionalLight(0xffffff, 0.75); sun.position.set(3, 6, 4); sc.add(sun, new T.HemisphereLight(0xffffff, 0x8a8a8a, 0.7));
    ui.querySelectorAll('.sx-lib [data-add]').forEach(function (b) {
      var md = MODELS[b.dataset.add]; if (!md) return;
      var parts = g.CKWorld.parts(md.parts), e = extent(parts), meshes = [false, true].map(function (lit) {
        var sub = parts.filter(function (d) { return d.glow === lit; }); if (!sub.length) return null;
        var mesh = new T.Mesh(g.CKWorld.merge(sub).geo, lit ? new T.MeshBasicMaterial({ vertexColors: true }) : new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
        sc.add(mesh); return mesh;
      });
      var size = [0, 1, 2].map(function (i) { return e.max[i] - e.min[i]; }), mid = new T.Vector3((e.min[0] + e.max[0]) / 2, (e.min[1] + e.max[1]) / 2, (e.min[2] + e.max[2]) / 2);
      var dist = Math.hypot(size[0], size[1], size[2]) / 2 / Math.sin(15 * RAD) * 0.95;
      cam.position.copy(new T.Vector3(0.65, size[1] < 0.25 * Math.max(size[0], size[2]) ? 1.2 : 0.5, 1).normalize().multiplyScalar(dist).add(mid)); cam.lookAt(mid);
      ren.render(sc, cam);
      var img = new Image(); img.alt = ''; img.src = ren.domElement.toDataURL(); b.querySelector('i').replaceChildren(img);
      meshes.forEach(function (o) { if (o) { sc.remove(o); o.geometry.dispose(); o.material.dispose(); } });
    });
    ren.dispose(); ren.forceContextLoss();
  }
  var EXAMPLE = '// ตัวอย่าง: เดินเก็บดาว (ดาวที่วางในฉากก็นับด้วย)\n' +
    "var got = 0, stars = ['s1', 's2'];\n" +
    "// ดาวที่ลากมาวางเองอยู่ใน CKMap.places ชื่อ 'ดาว 1', 'ดาว 2', …\n" +
    'CKMap.places.forEach(function (p) {\n' +
    "  if (p.id.indexOf('my') === 0 && p.name.indexOf('ดาว') === 0) stars.push(p.id);\n" +
    '});\n' +
    "CKMap.on('start', function () {\n" +
    "  CKMap.say('เดินไปเก็บดาวให้ครบ');\n" +
    "  CKMap.spawn('s1', 'star', 'marble', 0, 0);\n" +
    "  CKMap.spawn('s2', 'star', 'marble', 0, 8);\n" +
    "  CKMap.status('ดาว 0');\n" +
    '});\n' +
    "CKMap.on('touch', function (id) {\n" +
    '  if (stars.indexOf(id) < 0) return; // ชนของอย่างอื่น (ผี เส้นชัย) ยังไม่ทำอะไร\n' +
    '  stars.splice(stars.indexOf(id), 1);\n' +
    '  got++;\n' +
    '  CKMap.remove(id);\n' +
    '  CK.score(got * 100);\n' +
    "  CKMap.status('ดาว ' + got);\n" +
    '});\n';
  // รายงานข้อผิดพลาดจากในกรง (ข้อความจากกรงไม่น่าเชื่อถือ แสดงด้วย textContent เท่านั้น)
  var ERR = '<script>(function(){var p=window.parent,n=0;function r(m,l){if(n++<5)p.postMessage({ck:"err",t:String(m).slice(0,200),l:l|0},"*")}' +
    'window.addEventListener("error",function(e){r(e.message,e.lineno)});window.addEventListener("unhandledrejection",function(e){r(e.reason&&e.reason.message||e.reason,0)})})();<\/script>';

  var I = {
    block: '<path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    wall: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 10h18M3 14h18M9 5v5M15 10v4M9 14v5"/>',
    'p-tree': '<path d="M12 22v-6"/><path d="M12 3a6 6 0 0 0-4 10.5A4 4 0 0 0 12 16a4 4 0 0 0 4-2.5A6 6 0 0 0 12 3Z"/>',
    bench: '<path d="M4 8h16M4 13h16M6 13v7M18 13v7M6 8v5M18 8v5"/>',
    'p-lamp': '<path d="M12 22V9M8 22h8"/><circle cx="12" cy="5.5" r="3.5"/>',
    star: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.500l6.3-.8Z"/>',
    ghost: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-3-2-2 2-2-2-2 2-2-2Z"/><path d="M9.5 10.5h.01M14.5 10.500h.01"/>',
    finish: '<path d="M5 22V3h13l-3 4.500 3 4.500H5"/>',
    spawn: '<path d="M12 21s7-5.700 7-11a7 7 0 0 0-14 0c0 5.300 7 11 7 11Z"/><circle cx="12" cy="10" r="2.500"/>',
    select: '<path d="m5 3 14 8-6 1.500-3 6.500Z"/>',
    move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
    rotate: '<path d="M21 12a9 9 0 1 1-3-6.700L21 8"/><path d="M21 3v5h-5"/>',
    scale: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    dup: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
    play: '<path d="M7 5v14l11-7Z" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    send: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  // โค้ดในช่องต้องผ่านกฎชุดเดียวกับเกมที่ AI เขียนก่อนรัน (คัดจาก supabase/functions/_shared/gamescan.ts · เทสต์คอยเช็กว่าตรงกัน)
  var TAGS = 'div|span|canvas|button|p|h[1-6]|style|img|svg|ul|li|b|i|small|br|section';
  var ATTRS = 'class|id|style|width|height|title|role|aria-[a-z-]+|data-[a-z-]+|viewBox|fill|stroke|d|x|y|cx|cy|r';
  // หมายเหตุ: ไม่ดัก Function( (ตัวพิมพ์เล็กใหญ่ไม่ต่างกันจะตีตก function() ปกติ) — CSP ในกรงไม่มี 'unsafe-eval' โค้ดจากข้อความรันไม่ได้อยู่แล้ว
  var SCAN = [
    ['url', /\bhttps?:|\bwss?:|\bftp:|\bdata:text\/html|\bjavascript:|\bvbscript:|\bblob:/i],
    ['url', /["'`]\s*[\/\\]{2,}[\t\n\r]*[a-z0-9]/i],                     // ลิงก์ในสตริงแบบ //example.com หรือ /\example.com (ไม่จับคอมเมนต์ // ท้ายบรรทัด)
    ['nav', /\blocation\b|\bnavigation\b|document\s*\.\s*write|\bhistory\s*\.\s*(go|back|forward)\b/],
    ['nav', /\bhref\b|\bhttpEquiv\b|<(a|area|base|link|form|iframe|object|embed|frame|frameset|portal)[\s>/]|srcdoc|http-equiv|formaction/i],
    ['nav', /(?<![\w$.])open\s*\(|\b(window|self|globalThis|top|parent)\s*\.\s*open\b/],
    // createElement / setAttribute ต้องเรียกตรงๆ ด้วยชื่อแท็ก/แอตทริบิวต์ในรายการเท่านั้น (กัน NS, .call/.apply, เก็บใส่ตัวแปร)
    ['nav', new RegExp(`createElement(?!\\s*\\(\\s*["'\`](${TAGS})["'\`]\\s*\\))`, 'i')],
    ['nav', new RegExp(`setAttribute(?!\\s*\\(\\s*["'\`](${ATTRS})["'\`]\\s*,)`)],
    ['nav', /<\s*["'`]\s*\+|<\s*\$\{|insertAdjacentHTML|outerHTML|DOMParser|createContextualFragment/],   // ประกอบแท็ก HTML จากสตริง
    ['net', /iframe|contentWindow|contentDocument|defaultView|\bframes\b/i],   // กรอบย่อยในเกม (ใช้หลบการลบ WebRTC/ตัวดักในกรง) เกมไม่จำเป็นต้องใช้
    ['net', /\bRTC[A-Z]\w*|\bwebkitRTC|["'`]\s*(stuns?|turns?):/],
    ['input', /<(input|textarea|select)[\s>/]|contenteditable|\bprompt\s*\(/i],
    ['obfuscation', /\beval\b|\bset(Timeout|Interval)\s*\(\s*["'`]|\batob\b|\bbtoa\b|fromCharCode|fromCodePoint|String\s*\.\s*raw|decodeURI|\bunescape\s*\(/i],
    ['obfuscation', /\\x[0-9a-f]{2}|\\u00[0-7][0-9a-f]|\\u\{0*[0-7]?[0-9a-f]\}|\\[0-7]|&#|&(colon|lpar|rpar|sol|bsol|period|lowbar|NewLine|Tab|equals|quest);/i],
    ['obfuscation', /\b(globalThis|self|window|document|frames)\s*\[|\bthis\s*\[|\bReflect\s*\.|getOwnPropertyDescriptor|__proto__|__defineGetter__|\bwith\s*\(/],
    ['obfuscation', /[=(,:]\s*(window|self|globalThis|document|frames)\s*[;,)\n}]/],   // เก็บ window/document ใส่ตัวแปรแล้วเข้าถึงทีหลัง
    ['obfuscation', /constructor\s*\.\s*constructor|\[\s*["'`]constructor|\.constructor\s*\(|["'`]\s*<\s*["'`]\s*\+/],
    ['import', /\bimport\s*\(|\bimport\s+[\w{*]|<script[^>]*\bsrc\s*=/i],
    ['phish', /password|passcode|passwd|รหัสผ่าน|พาสเวิร์ด|พาสเวิด|\botp\b|โอทีพี|รหัส\s*6\s*หลัก|รหัสยืนยัน|รหัสห้อง|รหัสนักเรียน|เลขประจำตัว|ยืนยันตัวตน|รหัส\s*PIN|PIN\s*code|เข้าสู่ระบบ|ล็อกอิน|ล็อคอิน|\blog\s*in\b|\bsign\s*in\b|\be-?mail\b|อีเมล|เบอร์โทร|phone\s*number/i],
  ];
  var WHY = { url: 'มีลิงก์หรือที่อยู่เว็บ', nav: 'มีคำสั่งเปลี่ยนหน้าหรือสร้างแท็ก', net: 'มีคำสั่งต่อเน็ตหรือกรอบย่อย', input: 'มีช่องกรอกข้อความ', obfuscation: 'มีโค้ดแบบซ่อนความหมาย', import: 'ดึงไฟล์จากภายนอก', phish: 'มีคำเกี่ยวกับรหัสผ่านหรือการเข้าสู่ระบบ' };
  function scan(code) { for (var i = 0; i < SCAN.length; i++) if (SCAN[i][1].test(code)) return SCAN[i][0]; return null; }

  function icon(k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + I[k] + '</svg>'; }

  var CSS = 'body.sx{max-width:none;margin:0;padding:0;overflow:hidden;background:#fff}' +
    'body.sx>header,body.sx #views,body.sx #where,body.sx #out,body.sx #list,body.sx #qzPanel,body.sx #legend,body.sx #gExit,body.sx #gWhere,body.sx #gHint,body.sx #gEnter{display:none!important}' +
    'body.sx #stage{position:fixed;left:256px;right:368px;top:56px;bottom:0;width:auto;height:auto;min-height:0;border:0;border-radius:0;z-index:50}' +
    'body.sx.sx-edit #stage .tools,body.sx.sx-edit #hud,body.sx.sx-edit #joy,body.sx.sx-edit #mini,body.sx.sx-edit #mgTop{display:none!important}' +
    'body.sx.game .tools{top:126px;right:12px}' +
    '#sxPick{position:absolute;inset:0;z-index:25;touch-action:none;outline:none}body.sx:not(.sx-edit) #sxPick{display:none}' +
    '#sxTip{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:26;white-space:nowrap;background:rgba(15,23,42,.78);color:#fff;border-radius:999px;padding:4px 12px;font-size:12px;pointer-events:none;max-width:96%;overflow:hidden;text-overflow:ellipsis}' +
    '#sx{color:#0f172a;font-size:13px;line-height:1.45}#sx svg{width:18px;height:18px;flex:none}' +
    '#sx button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer}#sx button:disabled{opacity:.38;cursor:default}' +
    '#sx button:focus-visible,#sx a:focus-visible,#sx textarea:focus-visible,#sx input:focus-visible{outline:2px solid #2563eb;outline-offset:2px}' +
    '.sx-pane{position:fixed;z-index:60;background:#fff}' +
    '#sxTop{left:0;right:0;top:0;height:56px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:12px;padding:0 12px}' +
    '#sxTop a{display:flex;align-items:center;gap:4px;color:#475569;text-decoration:none;white-space:nowrap}#sxTop b{font-size:15px;font-weight:600;white-space:nowrap}' +
    '.sx-tools{display:flex;align-items:center;gap:2px;margin:0 auto}.sx-tools button{display:flex!important;flex-direction:column;align-items:center;gap:1px;min-width:46px;padding:5px 4px!important;border-radius:8px;font-size:11px!important}' +
    '.sx-tools button:hover:not(:disabled){background:#f1f5f9!important}.sx-tools button[aria-pressed="true"]{background:#dbeafe!important;color:#1d4ed8!important}.sx-tools i{width:1px;height:28px;background:#e2e8f0;margin:0 6px}' +
    '.sx-seg{display:flex;background:#f1f5f9;border-radius:10px;padding:3px}.sx-seg button{padding:6px 10px!important;border-radius:8px;white-space:nowrap}.sx-seg button[aria-pressed="true"]{background:#fff!important;font-weight:600!important;box-shadow:0 1px 2px rgba(15,23,42,.12)}' +
    '#sx #sxPlay{display:flex;align-items:center;gap:6px;background:#0f172a;color:#fff;border-radius:10px;padding:8px 16px;font-weight:600;white-space:nowrap}#sx #sxPlay svg{width:14px;height:14px}' +
    '#sxLeft{left:0;top:56px;bottom:0;width:256px;border-right:1px solid #e2e8f0;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:12px}' +
    'body.sx:not(.sx-edit) #sxLeft>section{opacity:.45;pointer-events:none}' +
    '#sxLeft h2{font-size:12px;font-weight:600;color:#475569;margin:0 0 8px}' +
    '#sxFind{width:100%;box-sizing:border-box;font:inherit;border:1px solid #e2e8f0;border-radius:10px;padding:7px 10px;margin-bottom:8px;color:#0f172a;background:#fff}' +
    '.sx-cats{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px}#sx .sx-cats button{border:1px solid #e2e8f0;border-radius:999px;padding:2px 9px;font-size:12px}#sx .sx-cats button[aria-pressed="true"]{background:#0f172a;border-color:#0f172a;color:#fff}' +
    '#sx .sx-lib button[hidden]{display:none}#sx .sx-lib i{display:flex;align-items:center;justify-content:center;width:48px;height:40px}#sx .sx-lib i img{width:48px;height:48px;pointer-events:none}' +
    '.sx-lib{max-height:clamp(228px,calc(100vh - 430px),560px);overflow-y:auto;align-content:start;display:grid;grid-template-columns:repeat(3,1fr);gap:6px}#sx .sx-lib button{display:flex;flex-direction:column;align-items:center;gap:2px;border:1px solid #e2e8f0;border-radius:10px;padding:6px 2px;font-size:12px;line-height:1.3;text-align:center;touch-action:none;user-select:none}#sx .sx-lib button:hover{border-color:#2563eb;background:#eff6ff}' +
    '#sxList{list-style:none;margin:0;padding:0;max-height:180px;overflow-y:auto}#sx #sxList button{display:flex;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:5px 8px;border-radius:8px}#sx #sxList button:hover{background:#f1f5f9}#sx #sxList button[aria-pressed="true"]{background:#dbeafe;color:#1d4ed8}#sxList code{font-size:11px;color:#64748b}' +
    '#sxProps{border-top:1px solid #e2e8f0;padding-top:12px}#sxProps label{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;gap:8px;margin-top:6px}#sxProps input{width:100%;accent-color:#2563eb}#sxProps output{text-align:right;font-variant-numeric:tabular-nums;color:#475569}' +
    '.sx-sw{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}#sx .sx-sw button{width:22px;height:22px;border-radius:6px;border:1px solid #cbd5e1}#sx .sx-sw button[aria-pressed="true"]{outline:2px solid #2563eb;outline-offset:1px}' +
    '.sx-note{border:1px dashed #cbd5e1;border-radius:10px;padding:8px 10px;color:#475569;font-size:12px}.sx-note:empty{display:none}' +
    '#sxRight{right:0;top:56px;bottom:0;width:368px;border-left:1px solid #e2e8f0;display:flex;flex-direction:column}' +
    '.sx-tabs{display:flex;border-bottom:1px solid #e2e8f0}#sx .sx-tabs button{flex:1;padding:10px;border-bottom:2px solid transparent;color:#64748b}#sx .sx-tabs button[aria-selected="true"]{color:#0f172a;font-weight:600;border-bottom-color:#2563eb}' +
    '.sx-tab{flex:1;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px}.sx-tab[hidden]{display:none}' +
    '.sx-ed{flex:1;min-height:0;display:flex;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#f8fafc}' +
    '#sxNums,#sxCode{font:12px/18px Consolas,ui-monospace,monospace;padding:8px}#sxNums{margin:0;width:40px;overflow:hidden;text-align:right;color:#94a3b8;border-right:1px solid #e2e8f0;user-select:none}' +
    '#sxCode{flex:1;min-width:0;border:0;resize:none;background:#fff;color:#0f172a;white-space:pre;tab-size:2}' +
    '.sx-row{display:flex;gap:8px;flex-wrap:wrap}#sx .sx-main{flex:1;background:#2563eb;color:#fff;border-radius:10px;padding:10px;font-weight:600}#sx .sx-sub{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px}' +
    '#sxOut{font-size:12px;max-height:120px;overflow-y:auto}#sxOut p{margin:0 0 4px;border-radius:8px;padding:6px 8px;background:#f1f5f9;word-break:break-word}#sxOut p.bad{background:#fef2f2;color:#b91c1c}' +
    '.sx-hint{color:#64748b;font-size:12px;margin:0}' +
    '#sx .sx-tabs button{display:flex;align-items:center;justify-content:center;gap:6px}' +
    '.sx-chat{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:8px}.sx-chat p{background:#f1f5f9;border-radius:12px;padding:8px 12px;margin:0;max-width:90%;align-self:flex-start;white-space:pre-wrap;word-break:break-word;flex:none}' +
    '.sx-chat p.u{background:#0f172a;color:#fff;align-self:flex-end}.sx-chat p img{display:block;max-height:120px;border-radius:8px;margin-top:6px}.sx-chat p a{color:#1d4ed8}.sx-chat p.wait{color:#64748b}' +
    '#sx .sx-back{display:flex;align-items:center;gap:6px;align-self:flex-start;border:1px solid #cbd5e1;border-radius:999px;padding:4px 12px;flex:none}#sx .sx-back[hidden]{display:none}#sx .sx-back svg{width:14px;height:14px}' +
    '#sx .sx-btn{border:1px solid #cbd5e1;border-radius:10px;padding:7px 12px;font-weight:600;white-space:nowrap}#sx .sx-btn:hover:not(:disabled){background:#f1f5f9}#sx .sx-btn:disabled{cursor:default}' +
    '#sxState{color:#64748b;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:220px}@media (max-width:1240px){#sxState{display:none}}@media (max-width:1100px){#sxTop b{display:none}}' +
    '#sxToast{position:fixed;left:50%;top:68px;transform:translateX(-50%);z-index:150;background:#0f172a;color:#fff;border-radius:10px;padding:8px 14px;width:max-content;max-width:min(560px,90vw);text-align:center}#sxToast.bad{background:#b91c1c}#sxToast[hidden]{display:none}' +
    '#sxLoad{position:fixed;inset:56px 0 0 0;z-index:140;background:rgba(255,255,255,.8);display:flex;align-items:center;justify-content:center;font-weight:600}#sxLoad[hidden]{display:none}' +
    '.sx-mine{margin-top:auto;display:flex;flex-direction:column;gap:8px}#sx #sxDelete{color:#b91c1c}#sx #sxDelete[hidden],#sx #sxRename[hidden]{display:none}' +
    '.sx-chips{display:flex;flex-wrap:wrap;gap:8px}#sx .sx-chips button{border:1px solid #cbd5e1;border-radius:999px;padding:5px 12px}#sx .sx-chips button:hover:not(:disabled){border-color:#2563eb;background:#eff6ff}' +
    '.sx-say{display:flex;align-items:center;gap:8px;border:1px solid #e2e8f0;border-radius:12px;padding:6px 6px 6px 10px}.sx-say:focus-within{border-color:#2563eb}#sxIn{flex:1;min-width:0;font:inherit;border:0;outline:0;background:none;color:#0f172a;padding:4px 0}' +
    '#sx #sxAttach{display:flex;color:#64748b}#sx #sxSend{display:flex;background:#0f172a;color:#fff;border-radius:8px;padding:8px}' +
    '#sxPic{display:flex;align-items:center;gap:8px}#sxPic[hidden]{display:none}#sxPic img{height:48px;border-radius:8px;border:1px solid #e2e8f0}' +
    '#sxGhost{position:fixed;z-index:200;transform:translate(-50%,-50%);pointer-events:none;background:#0f172a;color:#fff;border-radius:8px;padding:4px 10px;font-size:12px}' +
    '#sxSmall{display:none}@media (max-width:900px){#sxSmall{display:flex;position:fixed;inset:0;z-index:300;background:#fff;color:#0f172a;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}#sxSmall a{color:#2563eb}}';

  var HTML = '<div id="sxTop" class="sx-pane">' +
    '<a href="games.html">' + icon('back') + 'หน้าเกม</a><b>ClassKhab สร้างแมพ</b><span id="sxState"></span>' +
    '<div class="sx-tools" role="toolbar" aria-label="เครื่องมือ">' +
    ['select:เลือก', 'move:ย้าย', 'rotate:หมุน', 'scale:ย่อขยาย'].map(function (s) { var a = s.split(':'); return '<button type="button" data-tool="' + a[0] + '" aria-pressed="false">' + icon(a[0]) + a[1] + '</button>'; }).join('') + '<i></i>' +
    ['dup:ก๊อป', 'del:ลบ', 'undo:ย้อน', 'redo:ทำซ้ำ'].map(function (s) { var a = s.split(':'); return '<button type="button" data-act="' + a[0] + '">' + icon(a[0]) + a[1] + '</button>'; }).join('') + '</div>' +
    '<div class="sx-seg" role="group" aria-label="ฐาน"><button type="button" data-base="blank">พื้นว่าง</button><button type="button" data-base="school">แผนที่โรงเรียน</button></div>' +
    '<button type="button" class="sx-btn" id="sxSave">บันทึก</button><button type="button" class="sx-btn" id="sxPublish">เผยแพร่</button><button type="button" id="sxPlay"></button></div>' +
    '<div id="sxLeft" class="sx-pane"><section><h2>คลังของ (ลากลงแมพ)</h2>' +
    '<input type="search" id="sxFind" placeholder="ค้นหาของ เช่น รถ" aria-label="ค้นหาของในคลัง" autocomplete="off">' +
    '<div class="sx-cats" role="group" aria-label="หมวดของ">' + CATS.map(function (c, i) { return '<button type="button" data-cat="' + c[0] + '" aria-pressed="' + !i + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    '<div class="sx-lib">' + Object.keys(MODELS).map(function (k) { return '<button type="button" data-add="' + k + '"' + (CATS[0][2].indexOf(k) < 0 ? ' hidden' : '') + '><i>' + (I[k] ? icon(k) : '') + '</i>' + MODELS[k].name + '</button>'; }).join('') +
    '<button type="button" data-add="spawn"><i>' + icon('spawn') + '</i>จุดเกิด</button></div><p class="sx-hint" id="sxNone" hidden>ไม่เจอของชื่อนี้ ลองบอกช่างเกมให้ปั้นให้ได้</p></section>' +
    '<section><h2>ของในฉาก <span id="sxCount"></span></h2><ul id="sxList"></ul></section><section id="sxProps" hidden></section><div class="sx-note" id="sxNote"></div><div class="sx-mine"><button type="button" class="sx-sub" id="sxRename" hidden>เปลี่ยนชื่อแมพ</button><button type="button" class="sx-sub" id="sxDelete" hidden>ลบแมพนี้</button></div></div>' +
    '<div id="sxRight" class="sx-pane"><div class="sx-tabs" role="tablist"><button type="button" role="tab" data-tab="chat">' + icon('chat') + 'แชทช่างเกม</button><button type="button" role="tab" data-tab="code">' + icon('code') + 'โค้ด</button></div>' +
    '<div class="sx-tab" id="sxChat"><div class="sx-chat" id="sxLog" aria-live="polite"></div><div class="sx-chips" id="sxChips"></div><div id="sxPic" hidden><img id="sxPicImg" alt="รูปที่แนบ"><button type="button" class="sx-sub" id="sxPicOff">เอารูปออก</button></div>' +
    '<form class="sx-say" id="sxForm"><button type="button" id="sxAttach" aria-label="แนบรูปอ้างอิง" title="แนบรูปอ้างอิง">' + icon('image') + '</button><input id="sxIn" maxlength="800" autocomplete="off" placeholder="บอกช่างเกมว่าอยากได้อะไร" aria-label="ข้อความถึงช่างเกม"><button type="submit" id="sxSend" aria-label="ส่ง">' + icon('send') + '</button><input type="file" id="sxFile" accept="image/*" hidden></form><p class="sx-hint" id="sxQuota"></p></div>' +
    '<div class="sx-tab" id="sxCodeTab"><p class="sx-hint">วางโค้ด CKMap แล้วกดรันได้เลย ใช้ id ในรายการของในฉาก (my1, my2, …) สั่งของที่วางไว้ได้</p>' +
    '<div class="sx-ed"><pre id="sxNums" aria-hidden="true">1</pre><textarea id="sxCode" spellcheck="false" autocomplete="off" wrap="off" aria-label="โค้ดเกม" placeholder="วางโค้ดตรงนี้"></textarea></div>' +
    '<div id="sxOut" role="status"></div><div class="sx-row"><button type="button" class="sx-main" id="sxRun">รันเลย (ไม่ใช้โทเคน)</button><button type="button" class="sx-sub" id="sxFix">ให้ช่างเกมช่วยแก้</button></div>' +
    '<div class="sx-row"><button type="button" class="sx-sub" id="sxSample">ใส่โค้ดตัวอย่าง</button></div></div></div>' +
    '<div id="sxToast" role="status" hidden></div><div id="sxLoad" hidden>กำลังเปิดแมพ…</div>' +
    '<div id="sxSmall"><b>หน้าสร้างแมพนี้ทำสำหรับจอคอมครับ</b><span>บนมือถือใช้หน้าเดิมได้</span><a href="build.html">โหมดสร้างแมพ</a><a href="games.html">หน้าเกม</a></div>';

  function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function num(v, lo, hi, def) { v = typeof v === 'number' && isFinite(v) ? v : def; return Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000; }
  function hex(v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------- ใช้ร่วมกันระหว่างหน้าแก้ กับการเล่นแมพที่บันทึกแล้ว (map.html?game=<id>) ----------
  // โค้ดที่วางมาอาจมีรั้ว ``` จาก AI หรือเป็น JS ล้วน: ลอกรั้ว แล้วครอบ <script>
  function prepare(src) {
    var s = String(src || '').trim(), f = /```[a-z]*[ \t]*\r?\n([\s\S]*?)```/i.exec(s);
    if (f) s = f[1].trim();
    var wrap = !!s && s.charAt(0) !== '<';
    var skip = s ? String(src).slice(0, Math.max(0, String(src).indexOf(s))).split('\n').length - 1 : 0;   // บรรทัดในช่องก่อนถึงตัวโค้ด
    return { code: wrap ? '<script>\n' + s + '\n<\/script>' : s, wrap: wrap, src: s, skip: skip };
  }
  // โมเดลเอง: กฎ id และช่วงตัวเลขตรงกับฝั่งเซิร์ฟเวอร์ (_shared/studio.ts) จะได้บันทึกแล้วหน้าตาไม่เปลี่ยน
  function ownModelId(id) { return /^[a-z][\w-]{0,23}$/i.test(id) && !/^(my\d+$|p-)/.test(id) && id !== 'spawn' && !(id in {}); }   // p- = ของในคลัง ช่างเกมตั้งชื่อซ้ำไม่ได้
  function fit16(d) {
    var box3 = function (a, lo, hi) { return a.map(function (v) { return num(v, lo, hi, 0); }); };
    return { t: d.t, c: d.c, p: box3(d.p, -16, 16), s: box3(d.s, 0.05, 16), r: d.r, glow: d.glow };
  }
  // ฉากที่มาจากเครื่อง เซิร์ฟเวอร์ หรือช่างเกม ผ่านตัวกรองนี้เสมอ
  function cleanData(raw, marble) {
    var out = { v: 1, next: 1, items: [], models: {}, spawn: { x: num(marble.x - 9, -250, 250, 0), z: num(marble.z, -250, 250, 0), r: 90 } }, seen = {}, parts = 0;
    if (!raw || typeof raw !== 'object') return out;
    var wanted = {};
    (Array.isArray(raw.items) ? raw.items : []).forEach(function (d) { if (d && typeof d.m === 'string') wanted[d.m] = 1; });
    // เรียง id: ฐานข้อมูลสลับลำดับคีย์ได้ ถ้าไม่เรียงจะเห็นว่า "ยังไม่บันทึก" ทั้งที่ไม่ได้แก้
    Object.keys(raw.models || {}).sort().filter(function (id) { return own(wanted, id) && !own(MODELS, id) && ownModelId(id); }).slice(0, 23).forEach(function (id) {
      var d = raw.models[id] || {}, p = g.CKWorld.parts(d.parts).slice(0, 50).map(fit16);
      if (p.length) out.models[id] = { name: typeof d.name === 'string' ? d.name.slice(0, 20) : '', solid: d.solid !== false, parts: p };
    });
    (Array.isArray(raw.items) ? raw.items : []).forEach(function (d) {
      if (!d || typeof d.m !== 'string' || !(own(MODELS, d.m) || own(out.models, d.m)) || out.items.length >= MAX_ITEMS) return;
      var n = (own(MODELS, d.m) ? MODELS[d.m] : out.models[d.m]).parts.length; if (parts + n > MAX_PARTS) return; parts += n;
      var id = /^my[1-9]\d{0,3}$/.test(d.id) && !seen[d.id] ? d.id : null;
      var it = { id: id, m: d.m, x: num(d.x, -250, 250, 0), z: num(d.z, -250, 250, 0), y: num(d.y, 0, 100, 0), r: num(d.r, -360, 360, 0), s: num(d.s, 0.5, 12, 1) };
      if (hex(d.c)) it.c = d.c;
      if (id) { seen[id] = 1; out.next = Math.max(out.next, +id.slice(2) + 1); }
      out.items.push(it);
    });
    out.next = Math.max(out.next, num(raw.next, 1, 9999, 1));
    out.items.forEach(function (it) { if (!it.id) it.id = 'my' + out.next++; });
    var sp = raw.spawn; if (sp) out.spawn = { x: num(sp.x, -250, 250, out.spawn.x), z: num(sp.z, -250, 250, out.spawn.z), r: num(sp.r, -360, 360, 90) };
    return out;
  }
  function modelOf(data, it) { return own(MODELS, it.m) ? MODELS[it.m] : data.models[it.m]; }
  function partsFor(data, it) { return modelOf(data, it).parts.map(function (d) { return d.k && it.c ? Object.assign({}, d, { c: it.c }) : d; }); }
  function nameFor(data, it) { return own(MODELS, it.m) ? MODELS[it.m].name : data.models[it.m].name || 'โมเดลที่ปั้นเอง'; }
  // ตำแหน่งเป็นเมตร · ความสูงพื้นที่ได้กลับมาเป็นหน่วยฉากแล้ว (ลานยกพื้น ฯลฯ)
  // แผนที่โรงเรียน: ลานและสนามเป็นแผ่นหนา 40 ซม. แต่พื้นเดินนับเป็น 0 → วางของบนผิวที่มองเห็น ไม่ให้จม
  function groundOf(x) {
    var m = x.m, S = x.S, flats = [], down = new T.Raycaster(), DOWN = new T.Vector3(0, -1, 0), from3 = new T.Vector3();
    function floor(px, pz) { return m.floorAt(px * S, pz * S) || 0; }
    return {
      floor: floor,
      find: function () { flats = []; m.scene().traverse(function (o) { if (o.isMesh && o.userData.role === 'flat') flats.push(o); }); },
      at: function (px, pz, base) {
        var f = floor(px, pz); if (base !== 'school') return f;
        down.set(from3.set(px * S, f + 0.3, pz * S), DOWN);
        var hit = down.intersectObjects(flats, false)[0];
        return hit && hit.point.y > f ? hit.point.y : f;
      }
    };
  }
  function baseWorld(W, base, editing) {
    W.reset();
    if (base === 'blank') W.world({ empty: true, ground: '#64804a', sky: ['#a9d3f7', '#e3f0fb'], labels: false, map: false });
    if (editing) W.world({ fog: false });
  }
  function dropPlaces(places, list) {
    Object.keys(places).forEach(function (k) { if (/^my\d+$/.test(k)) delete places[k]; });
    for (var i = list.length - 1; i >= 0; i--) if (/^my\d+$/.test(list[i].id)) list.splice(i, 1);
  }
  // วางของในฉากลงตัวรันเกมและตั้งจุดเกิด · คืน id ของของแข็ง (ของพวกนี้ไม่ส่ง touch ให้โค้ด)
  function placeScene(x, data, base, gnd) {
    var S = x.S, walk = x.walk, marble = x.places.marble, quiet = {}, count = {};
    dropPlaces(x.places, x.list); gnd.find();
    data.items.forEach(function (it) {
      var md = modelOf(data, it), solid = md.solid !== false, n = nameFor(data, it);
      var e = extent(partsFor(data, it)), turn = Math.abs(Math.sin(it.r * RAD)) > 0.7, wx = Math.max(1, (e.max[0] - e.min[0]) * it.s), wz = Math.max(1, (e.max[2] - e.min[2]) * it.s);
      if (solid) quiet[it.id] = 1;
      x.W.make(it.id, { place: 'marble', at: [it.x - marble.x, it.y + (gnd.at(it.x, it.z, base) - gnd.floor(it.x, it.z)) / S, it.z - marble.z], parts: partsFor(data, it), solid: solid, rot: it.r, scale: it.s, spin: md.spin || 0 });
      x.places[it.id] = { x: it.x, z: it.z, r: 0, l: turn ? wz : wx, w: turn ? wx : wz };
      count[n] = (count[n] || 0) + 1; x.list.push({ id: it.id, name: n + ' ' + count[n], x: it.x, z: it.z });
    });
    var sp = data.spawn, p = x.free(sp.x * S, sp.z * S);
    if (p) { walk.x = p[0]; walk.z = p[1]; walk.y = walk.yv = p[2]; }
    walk.h = walk.bh = sp.r * RAD; walk.snap = true;
    return quiet;
  }
  // เล่นแมพที่บันทึกแล้ว: ตัวจัดฉากชุดเดียวกับปุ่ม "เล่น" ในหน้าแก้ แต่ไม่มีเครื่องมือแก้
  function player(x, saved) {
    var raw = saved.scene || {}, base = raw.base === 'school' ? 'school' : 'blank';
    var data = cleanData(raw, x.places.marble), gnd = groundOf(x), quiet = {};
    return { code: prepare(saved.code).code, hooks: {
      extra: '',
      setup: function () { baseWorld(x.W, base, false); quiet = placeScene(x, data, base, gnd); },
      quiet: function (id) { return !!quiet[id]; },
      error: function () {}
    } };
  }

  function init(x) {
    var m = x.m, S = x.S, walk = x.walk, W = x.W, places = x.places, list = x.list, scene = m.scene();
    var stage = document.getElementById('stage'), marble = places.marble;
    var prefs = read('ck-studio') || {}, base = prefs.base === 'school' ? 'school' : 'blank', data, undo = [], redo = [];
    // มาจาก สร้างเกมใหม่ › แมพ 3 มิติ ในหน้าเกม: เริ่มที่พื้นว่าง และเติมชื่อที่ตั้งไว้ให้ตอนบันทึกครั้งแรก
    var newTitle = '';
    try { newTitle = sessionStorage.getItem('ck-studio-title') || ''; sessionStorage.removeItem('ck-studio-title'); } catch (e) { /* ปิดที่เก็บไว้ */ }
    if (newTitle) base = 'blank';
    var sel = null, tool = 'move', playing = false, codeCount = 0, noteT = 0, errBase = 0;
    var doc = blankDoc(), saving = false, loading = false, toastT = 0;   // doc.id = แมพที่บันทึกในบัญชี (null = ร่างในเครื่อง)

    function $(id) { return document.getElementById(id); }
    var css = document.createElement('style'); css.textContent = CSS; document.head.appendChild(css);
    var ui = document.createElement('div'); ui.id = 'sx'; ui.innerHTML = HTML; document.body.appendChild(ui);
    document.body.classList.add('sx', 'sx-edit'); document.title = 'สร้างแมพ · ClassKhab';
    var pick = document.createElement('div'); pick.id = 'sxPick'; pick.tabIndex = -1;
    var tip = document.createElement('div'); tip.id = 'sxTip';
    stage.append(pick, tip);

    // ---------- ข้อมูลฉาก (หน่วยเมตร) · ทุกการแก้ผ่าน clean() ----------
    function clean(raw) { return cleanData(raw, marble); }
    // ฉากโรงเรียนจากโหมดสร้างแมพเดิม: คัดลอกมาครั้งแรกครั้งเดียว ไม่เขียนกลับไปที่ของเดิม
    function fromOld() {
      var old = read('ck-scene-school'); if (!old || !Array.isArray(old.items) || !old.items.length) return null;
      var models = {};
      Object.keys(old.models || {}).forEach(function (id) {
        if (own(MODELS, id)) return;
        var p = g.CKWorld.parts(old.models[id] && old.models[id].parts).slice(0, 50); if (!p.length) return;
        var r = g.CKWorld.merge(p), b = r.boxes; r.geo.dispose();   // ของเดิมวางโดยยึดกึ่งกลางฐาน: เลื่อนชิ้นส่วนให้ตรงกัน
        var mn = function (i) { return Math.min.apply(null, b.map(function (q) { return q[i]; })); }, mx = function (i) { return Math.max.apply(null, b.map(function (q) { return q[i]; })); };
        var ox = -(mn(0) + mx(1)) / 2, oy = -mn(2), oz = -(mn(4) + mx(5)) / 2;
        p.forEach(function (d) { d.p = [d.p[0] + ox, d.p[1] + oy, d.p[2] + oz]; });
        models[id] = { parts: p };
      });
      return { items: old.items.map(function (d) { return { m: d.m, x: d.x, z: d.z, r: d.r, s: d.s }; }), models: models };
    }
    function load() {
      var raw = read('ck-studio-' + base);
      data = clean(raw || (base === 'school' ? fromOld() : null));
      undo = []; redo = []; sel = null; codeCount = 0;
    }
    function save() { if (!(doc.id ? writeDoc() : write('ck-studio-' + base, data))) say('บันทึกในเครื่องไม่สำเร็จ (พื้นที่เบราว์เซอร์เต็มหรือปิดอยู่)', true); }
    function savePrefs() {
      if (doc.id) writeDoc(); else prefs.code = $('sxCode').value.slice(0, MAX_CODE);
      write('ck-studio', { base: base, code: prefs.code || '', tab: prefs.tab });
    }
    function item(id) { return data.items.filter(function (i) { return i.id === id; })[0]; }
    function model(it) { return modelOf(data, it); }
    function partsOf(it) { return partsFor(data, it); }
    function nameOf(it) { return nameFor(data, it); }
    var gnd = groundOf(x), floor = gnd.floor, findFlats = gnd.find;
    function surface(px, pz) { return gnd.at(px, pz, base); }
    function snap() { return JSON.stringify(data); }
    function commit(before) { if (before === snap()) return; undo.push(before); if (undo.length > 60) undo.shift(); redo = []; save(); refresh(); }
    function change(fn) { var before = snap(); fn(); commit(before); rebuild(); }
    function travel(from, to) { if (playing || !from.length) return; if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); to.push(snap()); data = clean(JSON.parse(from.pop())); if (sel && sel !== 'spawn' && !item(sel)) sel = null; save(); rebuild(); }

    // ---------- ฉาก 3 มิติของตัวแก้ (ทุกอย่างอยู่ใต้ root ที่ติดป้าย game จะได้ไม่ถูกซ่อนตอนพื้นว่าง) ----------
    var root = new T.Group(); root.userData.game = true; scene.add(root);
    var meshes = {}, geos = {};
    var mats = [new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x1a1a1a }), new T.MeshBasicMaterial({ vertexColors: true })];
    var grid = new T.GridHelper(120 * S, 24, 0x3f5530, 0x56704a); grid.position.set(marble.x * S, 0.004, marble.z * S); root.add(grid);
    function geosOf(it) {
      var k = it.m + '|' + (it.c || '') + (own(MODELS, it.m) ? '' : JSON.stringify(data.models[it.m].parts));   // โมเดลเองถูกแก้รูปได้
      if (!geos[k]) { var p = g.CKWorld.parts(partsOf(it)); geos[k] = [false, true].map(function (glow) { var sub = p.filter(function (d) { return d.glow === glow; }); return sub.length ? g.CKWorld.merge(sub).geo : null; }); }
      return geos[k];
    }
    function pose(gr, it) { gr.position.set(it.x * S, surface(it.x, it.z) + it.y * S, it.z * S); gr.rotation.set(0, it.r * RAD, 0); gr.scale.setScalar(it.s * S); }
    function makeSpawn() {
      var gr = new T.Group(), flat = function (geo, c, y) { var o = new T.Mesh(geo, new T.MeshBasicMaterial({ color: c })); o.rotation.x = -Math.PI / 2; o.position.y = y; gr.add(o); return o; };
      flat(new T.CircleGeometry(1.4, 32), 0xffffff, 0.06); flat(new T.RingGeometry(1.4, 1.75, 40), 0x2563eb, 0.07);
      var sh = new T.Shape(); sh.moveTo(0, -1); sh.lineTo(0.75, 0.6); sh.lineTo(-0.75, 0.6); sh.closePath(); flat(new T.ShapeGeometry(sh), 0x2563eb, 0.08);   // หัวลูกศรชี้ +z = ทิศที่หัน
      var cv = document.createElement('canvas'); cv.width = 192; cv.height = 64;
      var c = cv.getContext('2d'); c.fillStyle = '#0f172a'; c.beginPath(); c.arc(44, 32, 24, Math.PI / 2, Math.PI * 1.5); c.arc(148, 32, 24, -Math.PI / 2, Math.PI / 2); c.fill(); c.fillStyle = '#fff'; c.font = '600 30px Anuphan, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('จุดเกิด', 96, 33);
      var tag = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), depthTest: false })); tag.scale.set(6, 2, 1); tag.position.y = 3.4; gr.add(tag);
      gr.userData.sid = 'spawn'; return gr;
    }
    var pad = makeSpawn(); root.add(pad);
    function posePad() { var sp = data.spawn; pad.position.set(sp.x * S, surface(sp.x, sp.z), sp.z * S); pad.rotation.set(0, sp.r * RAD, 0); pad.scale.setScalar(S); }
    function rebuild() {
      findFlats();
      Object.keys(meshes).forEach(function (k) { root.remove(meshes[k]); }); meshes = {};
      data.items.forEach(function (it) {
        var gr = new T.Group(); gr.userData.sid = it.id;
        geosOf(it).forEach(function (geo, i) { if (!geo) return; var o = new T.Mesh(geo, mats[i]); o.castShadow = o.receiveShadow = !i; gr.add(o); });
        pose(gr, it); meshes[it.id] = gr; root.add(gr);
      });
      posePad(); attach(); refresh();
    }

    // ---------- กล้องหมุนรอบ + กิซโม ----------
    var cam = new T.PerspectiveCamera(55, 1, 0.05, 600), orbit = null;
    var giz = new T.TransformControls(cam, pick); giz.userData.game = true; giz.setSize(0.8); scene.add(giz);
    var frame = new T.Box3(), outline = new T.Box3Helper(frame, 0x2563eb); outline.userData.game = true; outline.visible = false; outline.material.depthTest = false; outline.renderOrder = 10; scene.add(outline);   // เห็นกรอบแม้ของอยู่ใต้หลังคา
    var rc = new T.Raycaster(), ndc = new T.Vector2(), drag = null, before = null, s0 = 1;
    function ray(cx, cy) { var r = pick.getBoundingClientRect(); ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); rc.setFromCamera(ndc, cam); return rc.ray; }
    function ground(cx, cy, h) { return ray(cx, cy).intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -h), new T.Vector3()); }
    function hitAt(cx, cy) {
      ray(cx, cy); var all = Object.keys(meshes).map(function (k) { return meshes[k]; }).concat([pad]), h = rc.intersectObjects(all, true)[0];
      for (var o = h && h.object; o; o = o.parent) if (o.userData.sid) return o.userData.sid;
      return null;
    }
    function selected() { return sel === 'spawn' ? pad : sel ? meshes[sel] : null; }
    function attach() {
      var o = selected();
      if (!o || tool === 'select' || (sel === 'spawn' && tool === 'scale')) giz.detach(); else {
        giz.attach(o); giz.setMode(tool === 'move' ? 'translate' : tool);
        giz.showX = giz.showZ = tool !== 'rotate'; giz.showY = !(tool === 'move' && sel === 'spawn');
      }
    }
    function select(id) { sel = id; attach(); refresh(); }
    function setTool(t) { tool = t; attach(); refresh(); }
    giz.addEventListener('dragging-changed', function (e) { if (orbit) orbit.enabled = !e.value; });
    giz.addEventListener('mouseDown', function () { before = snap(); s0 = sel && sel !== 'spawn' ? item(sel).s : 1; });
    giz.addEventListener('objectChange', function () {
      var o = selected(); if (!o) return;
      var t = sel === 'spawn' ? data.spawn : item(sel);
      if (tool === 'move') {
        t.x = num(o.position.x / S, -250, 250, t.x); t.z = num(o.position.z / S, -250, 250, t.z);
        if (sel !== 'spawn' && /Y/.test(giz.axis || '')) t.y = num((o.position.y - surface(t.x, t.z)) / S, 0, 100, t.y);
      } else if (tool === 'rotate') {
        var v = new T.Vector3(0, 0, 1).applyQuaternion(o.quaternion); t.r = Math.round(Math.atan2(v.x, v.z) / RAD);
      } else if (sel !== 'spawn') {
        var f = [o.scale.x, o.scale.y, o.scale.z].map(function (n) { return Math.abs(n) / (S * s0); }).sort(function (a, b) { return Math.abs(b - 1) - Math.abs(a - 1); })[0];
        t.s = num(s0 * f, 0.5, 12, s0); o.scale.setScalar(t.s * S);
      }
      if (sel === 'spawn') posePad(); else if (tool === 'move') pose(o, t);
      props();
    });
    giz.addEventListener('mouseUp', function () { if (before) commit(before); before = null; });
    // ต้องผูกก่อน OrbitControls: จะได้ปิดการหมุนกล้องทันเวลาที่ลากของ
    pick.addEventListener('pointerdown', function (e) {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      if (giz.axis && e.button === 0) { orbit.enabled = false; return; }
      var id = e.button === 0 ? hitAt(e.clientX, e.clientY) : null;
      orbit.enabled = !id;
      if (e.button !== 0) return;
      if (!id) { drag = { empty: true, x: e.clientX, y: e.clientY }; return; }
      select(id);
      var o = selected(), p = ground(e.clientX, e.clientY, o.position.y);   // ลากบนระนาบความสูงเดียวกับของ
      if (p) { drag = { id: id, dx: o.position.x - p.x, dz: o.position.z - p.z, h: o.position.y, before: snap(), x: e.clientX, y: e.clientY, live: false }; pick.setPointerCapture(e.pointerId); }
    });
    pick.addEventListener('pointermove', function (e) {
      if (!drag || drag.empty || giz.dragging) return;
      if (!drag.live && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.live = true;
      var p = ground(e.clientX, e.clientY, drag.h); if (!p) return;
      var t = drag.id === 'spawn' ? data.spawn : item(drag.id);
      t.x = num((p.x + drag.dx) / S, -250, 250, t.x); t.z = num((p.z + drag.dz) / S, -250, 250, t.z);
      if (drag.id === 'spawn') posePad(); else pose(meshes[drag.id], t);
    });
    function dragEnd(e) {
      if (drag && drag.empty && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) select(null);
      else if (drag && !drag.empty) commit(drag.before);
      drag = null; if (orbit && !giz.dragging) orbit.enabled = true;
    }
    pick.addEventListener('pointerup', dragEnd); pick.addEventListener('pointercancel', dragEnd);
    orbit = new T.OrbitControls(cam, pick);
    orbit.screenSpacePanning = false; orbit.maxPolarAngle = 1.5; orbit.minDistance = 0.6; orbit.maxDistance = 60;
    orbit.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.ROTATE };
    function aim() {
      var tx = marble.x * S, tz = marble.z * S, d = 4.5;
      orbit.target.set(tx, 0, tz); cam.position.set(tx - d * 0.62, d * 0.62, tz + d * 0.48); orbit.update();
    }
    function fit() { var w = stage.clientWidth, h = stage.clientHeight; if (w && h && Math.abs(cam.aspect - w / h) > 1e-4) { cam.aspect = w / h; cam.updateProjectionMatrix(); } }
    var settle = 0;
    function editFrame() {   // รันหลัง stepWalk ก่อน draw: ใช้มุมกล้องของตัวแก้แทนกล้องเดิน
      fit(); cam.updateMatrixWorld(true);
      if (base === 'school' && !drag && !giz.dragging && Date.now() - settle > 1500) {   // โมเดลอาคาร (พื้นยกสูง) โหลดช้ากว่าหน้า
        settle = Date.now(); findFlats(); data.items.forEach(function (it) { if (meshes[it.id]) pose(meshes[it.id], it); }); posePad(); m.req();
      }
      var p = m.cam(); p.position.copy(cam.position); p.quaternion.copy(cam.quaternion);
      if (p.near !== cam.near || p.far !== cam.far) { p.near = cam.near; p.far = cam.far; p.updateProjectionMatrix(); }
      walk.body.visible = false;
      var o = selected(); outline.visible = !!o;
      if (o) { frame.makeEmpty(); o.updateMatrixWorld(true); o.traverse(function (c) { if (c.isMesh) frame.expandByObject(c); }); }
    }

    // ---------- ฐาน ----------
    function applyBase(editing) { baseWorld(W, base, editing); grid.visible = base === 'blank'; }
    function openDraft(b) {
      base = b; $('sxCode').value = prefs.code || ''; load(); lines(); $('sxNote').textContent = ''; $('sxOut').replaceChildren(); savePrefs();
      applyBase(true); aim(); rebuild(); loadChat();
    }
    function setBase(b) {
      if (playing || busy || saving || loading || b === base) return;
      if (doc.id) { writeDoc(); toast('เปิดร่างใหม่ แมพ “' + doc.title + '” ยังอยู่ใน “เกมของฉัน”'); leaveDoc(); } else savePrefs();
      openDraft(b);
    }

    // ---------- วาง/แก้ของ ----------
    function room(n) {
      var used = data.items.reduce(function (sum, it) { return sum + model(it).parts.length; }, 0);
      if (data.items.length < MAX_ITEMS && used + n <= MAX_PARTS) return true;
      say('ของในฉากเต็มแล้ว ลบบางชิ้นก่อน (สูงสุด ' + MAX_ITEMS + ' ชิ้น ของที่มีรายละเอียดมากจะวางได้น้อยกว่า)', true); tab('code'); return false;
    }
    function add(kind, px, pz) {
      if (playing) return;
      px = num(px, -250, 250, marble.x); pz = num(pz, -250, 250, marble.z);
      if (kind === 'spawn') { change(function () { data.spawn.x = px; data.spawn.z = pz; }); select('spawn'); return; }
      if (!room(MODELS[kind].parts.length)) return;
      var id = 'my' + data.next;
      var yaw = MODELS[kind].face ? Math.round(Math.atan2(cam.position.x - px * S, cam.position.z - pz * S) / RAD / 45) * 45 : 0;   // ของที่มีด้านหน้า หันเข้าหาคนที่กำลังวาง
      change(function () { data.next++; data.items.push({ id: id, m: kind, x: px, z: pz, y: 0, r: yaw, s: MODELS[kind].size }); });
      select(id);
    }
    function remove() { if (!playing && sel && sel !== 'spawn') { var id = sel; sel = null; change(function () { data.items = data.items.filter(function (i) { return i.id !== id; }); }); } }
    function duplicate() {
      var it = !playing && sel && sel !== 'spawn' && item(sel); if (!it) return;
      if (!room(model(it).parts.length)) return;
      var id = 'my' + data.next;
      change(function () { data.next++; data.items.push(Object.assign({}, it, { id: id, x: num(it.x + 2, -250, 250, it.x), z: num(it.z + 2, -250, 250, it.z) })); });
      select(id);
    }

    // ---------- แผงซ้าย ----------
    var propsFor = null;
    function props() {
      var box2 = $('sxProps'), t = sel === 'spawn' ? data.spawn : sel ? item(sel) : null;
      if (!t) { box2.hidden = true; box2.replaceChildren(); propsFor = null; return; }
      box2.hidden = false;
      var key = sel + '|' + base;
      var md = sel === 'spawn' ? null : model(t);
      if (propsFor !== key) {
        propsFor = key; box2.replaceChildren();
        var h = document.createElement('h2'); h.textContent = sel === 'spawn' ? 'จุดเกิด' : nameOf(t) + ' · ' + sel; box2.appendChild(h);
        if (md && md.sw) {
          var lab = document.createElement('div'); lab.textContent = md.label; box2.appendChild(lab);
          var sw = document.createElement('div'); sw.className = 'sx-sw';
          md.sw.forEach(function (c) {
            var b = document.createElement('button'); b.type = 'button'; b.style.background = c; b.dataset.c = c; b.setAttribute('aria-label', md.label + ' ' + c);
            b.onclick = function () { change(function () { item(sel).c = c; }); };
            sw.appendChild(b);
          });
          box2.appendChild(sw);
        }
        (sel === 'spawn' ? [['r', 'หมุน', 0, 359, 1]] : [['s', 'ขนาด', 0.5, 12, 0.1], ['r', 'หมุน', 0, 359, 1], ['y', 'สูง', 0, 30, 0.1]]).forEach(function (f) {
          var row = document.createElement('label'), input = document.createElement('input'), out = document.createElement('output'), name = document.createElement('span');
          name.textContent = f[1]; input.type = 'range'; input.min = f[2]; input.max = f[3]; input.step = f[4]; input.dataset.f = f[0];
          var was = null;
          input.oninput = function () {
            var cur = sel === 'spawn' ? data.spawn : item(sel); if (!cur) return;
            if (was === null) was = snap();
            cur[f[0]] = +input.value; if (sel === 'spawn') posePad(); else pose(meshes[sel], cur); props();
          };
          input.onchange = function () { if (was !== null) commit(was); was = null; };
          row.append(name, input, out); box2.appendChild(row);
        });
      }
      box2.querySelectorAll('.sx-sw button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.c === t.c ? 'true' : 'false'); });
      box2.querySelectorAll('input').forEach(function (input) {
        var f = input.dataset.f, v = t[f]; if (f === 'r') v = ((Math.round(v) % 360) + 360) % 360;
        if (document.activeElement !== input) input.value = v;
        input.nextSibling.textContent = f === 'r' ? v + '°' : f === 'y' ? (+v).toFixed(1) + ' ม.' : '×' + (+v).toFixed(1);
      });
    }
    function refresh() {
      if (!data) return;
      var listEl = $('sxList'), count = {};
      listEl.replaceChildren.apply(listEl, [{ id: 'spawn', label: 'จุดเกิด' }].concat(data.items.map(function (it) { var n = nameOf(it); count[n] = (count[n] || 0) + 1; return { id: it.id, label: n + ' ' + count[n] }; })).map(function (row) {
        var li = document.createElement('li'), b = document.createElement('button'), a = document.createElement('span'), c = document.createElement('code');
        b.type = 'button'; b.setAttribute('aria-pressed', row.id === sel ? 'true' : 'false'); a.textContent = row.label; c.textContent = row.id === 'spawn' ? '' : row.id;
        b.onclick = function () { select(row.id); }; b.append(a, c); li.appendChild(b); return li;
      }));
      $('sxCount').textContent = data.items.length;
      ui.querySelectorAll('[data-tool]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.tool === tool ? 'true' : 'false'); b.disabled = playing; });
      ui.querySelectorAll('[data-base]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.base === base ? 'true' : 'false'); b.disabled = playing || busy; });
      syncBack(); lockChat(); syncDoc();
      var isItem = !!sel && sel !== 'spawn', act = { dup: isItem, del: isItem, undo: undo.length, redo: redo.length };
      ui.querySelectorAll('[data-act]').forEach(function (b) { b.disabled = playing || !act[b.dataset.act]; });
      $('sxPlay').innerHTML = icon(playing ? 'stop' : 'play') + (playing ? 'หยุด' : 'เล่น');
      $('sxRun').textContent = playing ? 'รันใหม่ (ไม่ใช้โทเคน)' : 'รันเลย (ไม่ใช้โทเคน)';
      tip.textContent = playing ? 'W A S D เพื่อเดิน · ลากเมาส์เพื่อหันมอง · กด “หยุด” เพื่อกลับไปจัดฉาก' : 'ลากพื้นเพื่อเลื่อน · คลิกขวาลากเพื่อหมุนกล้อง · ล้อเมาส์เพื่อซูม';
      props();
    }

    // ---------- โค้ดและปุ่มเล่น ----------
    function say(text, bad) { var p = document.createElement('p'); p.textContent = text; if (bad) p.className = 'bad'; $('sxOut').appendChild(p); $('sxOut').scrollTop = 1e6; }
    var wrapped = false, skipped = 0, errCount = 0, ran = null;   // โค้ดที่รันล่าสุด (ข้อความผิดพลาดเป็นของโค้ดนี้)
    function play() {
      var p = prepare($('sxCode').value);
      $('sxOut').replaceChildren(); ran = $('sxCode').value;
      if (p.code.length > MAX_CODE) { say('โค้ดยาวเกิน ' + MAX_CODE.toLocaleString() + ' ตัวอักษร', true); return; }
      var why = p.src && scan(p.src);
      if (why) { say('โค้ดนี้ยังรันไม่ได้ เพราะ' + WHY[why], true); tab('code'); return; }
      if (p.src && !/\bCKMap\b/.test(p.src)) say('โค้ดนี้ไม่ได้ใช้ CKMap จึงจะไม่เห็นอะไรในแมพ (โค้ดวาดจอแบบ 2 มิติเล่นได้ในหน้าเกม) ลองกด “ใส่โค้ดตัวอย่าง” ดูได้', true);
      wrapped = p.wrap; skipped = p.skip;
      if (document.activeElement) document.activeElement.blur();
      drag = null; giz.detach(); outline.visible = false; root.visible = false;
      playing = true; document.body.classList.remove('sx-edit'); noteT = 0; codeCount = 0;
      walk.fwd = walk.side = walk.turn = 0; walk.key.f = walk.key.s = walk.key.t = 0; walk.eye = false; walk.dist = 0.95;
      x.play(p.code);
      var cm = m.cam(); cm.near = 0.02; cm.far = 400; cm.updateProjectionMatrix();
      refresh();
    }
    function stop() {
      if (!playing) return;
      playing = false; x.stop(); dropPlaces(places, list);
      document.body.classList.add('sx-edit'); walk.fwd = walk.side = walk.turn = 0; walk.key.f = walk.key.s = walk.key.t = 0;
      applyBase(true); root.visible = true; rebuild();
      $('sxNote').textContent = codeCount ? 'รอบล่าสุดมีของที่สร้างจากโค้ด ' + codeCount + ' ชิ้น เห็นตอนเล่นเท่านั้น ลากไม่ได้ ต้องแก้ที่โค้ด' : '';
    }
    var quietIds = {};
    var hooks = {
      extra: ERR,
      setup: function () {   // เรียกจาก start() ของ mapgame.js ทุกครั้งที่เริ่มเล่น ก่อนโค้ดในกรงทำงาน
        applyBase(false); errCount = 0;
        quietIds = placeScene(x, data, base, gnd);
        errBase = (g.CKSandbox.buildDoc('', ERR + g.CKMapGame.bridge(list)).match(/\n/g) || []).length;   // บรรทัดก่อนโค้ดผู้ใช้
      },
      quiet: function (id) { return !!quietIds[id]; },
      error: function (d) {
        if (typeof d.t !== 'string' || errCount >= 5) return;
        errCount++;
        var line = typeof d.l === 'number' && isFinite(d.l) ? Math.round(d.l) - errBase - (wrapped ? 1 : 0) : 0;
        say('โค้ดมีข้อผิดพลาด' + (line > 0 && line < 1e5 ? ' บรรทัด ' + (line + skipped) : '') + ': ' + d.t.slice(0, 200), true);
      },
      exit: stop
    };
    x.bind(hooks);

    // ---------- บันทึกลงบัญชี เผยแพร่ ลบ ----------
    function blankDoc() { return { id: null, rev: 0, title: '', status: 'draft', pending: false, note: '', saved: '' }; }
    function writeDoc() { return write('ck-studio-g-' + doc.id, { rev: doc.rev, data: data, code: $('sxCode').value.slice(0, MAX_CODE) }); }
    function chatKey() { return 'ck-studio-chat-' + (doc.id ? 'g-' + doc.id : base); }
    function sig(d, b, code) { return JSON.stringify([d, b, code]); }
    function unsaved() { return !!doc.id && sig(data, base, $('sxCode').value) !== doc.saved; }
    function syncDoc() {
      var changed = unsaved(), off = saving || loading;
      $('sxSave').disabled = off || (!!doc.id && !changed);
      $('sxPublish').disabled = off || doc.status === 'hidden';
      $('sxPublish').textContent = !changed && doc.status === 'published' ? 'เลิกเผยแพร่' : !changed && doc.pending ? 'ยกเลิกคำขอ' : 'เผยแพร่';
      var state = !doc.id ? 'ยังไม่บันทึก' : doc.title + ' · ' + (doc.status === 'hidden' ? 'ถูกซ่อน' : changed ? 'แก้แล้วยังไม่บันทึก' : doc.status === 'published' ? 'เผยแพร่อยู่' : doc.pending ? 'รออนุมัติ' : 'บันทึกแล้ว');
      $('sxState').textContent = state; $('sxState').title = doc.note ? state + ' · ' + doc.note : state;
      $('sxDelete').hidden = $('sxRename').hidden = !doc.id; $('sxDelete').disabled = $('sxRename').disabled = off;
    }
    function toast(text, bad) {
      var el = $('sxToast'); el.textContent = text; el.className = bad ? 'bad' : ''; el.hidden = false;
      clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, bad ? 8000 : 5000);
    }
    function call(action, body) { return x.api(Object.assign({ action: action }, x.who(), body)); }
    function docError(r) { return r.error === 'max_games' ? 'มีเกมและแมพครบ ' + r.max + ' อันแล้ว ลบของเก่าก่อน' : errorText(r); }
    function offline() { saving = false; syncDoc(); toast('ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง', true); }
    function draftUrl(id) { history.replaceState(history.state, '', 'map.html?game=studio' + (id ? '&id=' + id : '')); }
    function leaveDoc() { doc = blankDoc(); draftUrl(); }
    // บันทึกครั้งแรก: ร่างในเครื่องกลายเป็นแมพนี้ ร่างของฐานนี้เริ่มใหม่ จะได้ไม่บันทึกซ้ำเป็นอีกอัน
    function keepAsSaved(id) {
      write('ck-studio-' + base, { v: 1, next: 1, items: [], models: {} }); write('ck-studio-chat-' + base, []);
      doc.id = id; prefs.code = ''; write('ck-studio-chat-g-' + id, chat); draftUrl(id);
    }
    function renameMap() {
      if (saving || loading || !doc.id) return;
      var name = String(g.prompt('ชื่อแมพใหม่', doc.title) || '').trim();
      if (name && name !== doc.title) saveMap(null, name);
    }
    function saveMap(then, rename) {
      if (saving || loading) return;
      if (!x.who()) { toast('ต้องเข้าสู่ระบบก่อน ถึงจะบันทึกลงบัญชีได้', true); return; }
      if (doc.id && !unsaved() && !rename) { if (then) then(); else toast('บันทึกแล้ว'); return; }
      if ((doc.status === 'published' || doc.pending) && !g.confirm(doc.pending ? 'บันทึกแล้วคำขอเผยแพร่จะถูกยกเลิก ต้องส่งใหม่ บันทึกเลยไหม' : 'บันทึกแล้วแมพจะออกจากหน้าเกม จนกว่าจะตรวจและอนุมัติใหม่ บันทึกเลยไหม')) return;
      var id = doc.id, title = id ? rename || doc.title : String(g.prompt('ตั้งชื่อแมพ', newTitle) || '').trim();
      if (!title) return;
      var code = $('sxCode').value.slice(0, MAX_CODE), sent = sig(data, base, code);
      saving = true; syncDoc();
      call('studio_save', { id: id, rev: doc.rev, title: title, scene: Object.assign({}, data, { base: base }), code: code }).then(function (r) {
        saving = false;
        if (!r || !r.ok) { syncDoc(); toast(docError(r || {}), true); return; }
        if (!id) keepAsSaved(r.id);
        doc.title = r.title; doc.rev = r.rev; doc.status = r.game_status; doc.pending = false; doc.note = ''; doc.saved = sent;
        savePrefs(); refresh(); toast('บันทึกแล้ว'); if (then) then();
      }, offline);
    }
    function submit() {
      if (!g.confirm('ส่งแมพ “' + doc.title + '” ให้ตรวจ\n\nAI ตรวจก่อน ผ่านแล้วรอแอดมินอนุมัติ คนอื่นจึงจะเล่นได้')) return;
      saving = true; syncDoc(); toast('AI กำลังตรวจแมพ อาจใช้เวลาครู่หนึ่ง…');
      call('publish', { id: doc.id }).then(function (r) {
        saving = false;
        if (r && r.ok) {
          if (r.pending) doc.pending = true; else doc.status = 'published';
          doc.note = ''; toast(r.pending ? 'AI ตรวจผ่านแล้ว รอแอดมินอนุมัติ' : 'แมพนี้เผยแพร่อยู่แล้ว');
        } else { if (r && r.error === 'review') doc.note = r.message; toast(r && r.error === 'review' ? 'ยังเผยแพร่ไม่ได้: ' + r.message : docError(r || {}), true); }
        syncDoc();
      }, offline);
    }
    function withdraw() {
      var live = doc.status === 'published';
      if (!g.confirm(live ? 'เลิกเผยแพร่แมพนี้ ถ้าจะเผยแพร่อีกต้องตรวจและอนุมัติใหม่' : 'ยกเลิกคำขอเผยแพร่แมพนี้')) return;
      saving = true; syncDoc();
      call('unpublish', { id: doc.id }).then(function (r) {
        saving = false;
        if (r && r.ok) { doc.status = 'draft'; doc.pending = false; }
        syncDoc(); toast(r && r.ok ? (live ? 'เลิกเผยแพร่แล้ว' : 'ยกเลิกคำขอแล้ว') : docError(r || {}), !(r && r.ok));
      }, offline);
    }
    function publishClick() {
      if (saving || loading) return;
      if (!x.who()) { toast('ต้องเข้าสู่ระบบก่อน ถึงจะเผยแพร่ได้', true); return; }
      if (doc.id && !unsaved() && (doc.status === 'published' || doc.pending)) withdraw(); else saveMap(submit);
    }
    function deleteMap() {
      if (saving || loading || !doc.id || !g.confirm('ลบแมพ “' + doc.title + '” ถาวร ย้อนกลับไม่ได้')) return;
      if (playing) stop();
      var id = doc.id; saving = true; syncDoc();
      call('delete', { id: id }).then(function (r) {
        saving = false;
        if (!r || !r.ok) { syncDoc(); toast(docError(r || {}), true); return; }
        try { localStorage.removeItem('ck-studio-g-' + id); localStorage.removeItem('ck-studio-chat-g-' + id); } catch (e) { /* ปิดที่เก็บไว้ */ }
        leaveDoc(); openDraft(base); toast('ลบแมพแล้ว');
      }, offline);
    }
    // เปิดแมพที่บันทึกไว้ (map.html?game=studio&id=…) · ถ้าในเครื่องมีที่แก้ค้างจากรุ่นเดียวกัน ใช้ของในเครื่อง
    function adopt(game) {
      if (playing) stop();
      savePrefs();   // เก็บโค้ดของร่างก่อนสลับไปแมพ
      var local = read('ck-studio-g-' + game.id), server = clean(game.scene), code = game.code || '';
      base = game.scene && game.scene.base === 'school' ? 'school' : 'blank';
      doc = { id: game.id, rev: game.rev, title: game.title, status: game.status, pending: !!game.pending, note: game.review_note || '', saved: sig(server, base, code) };
      var mine = local && local.rev === game.rev && local.data;
      data = mine ? clean(local.data) : server;
      $('sxCode').value = mine && typeof local.code === 'string' ? local.code : code;
      undo = []; redo = []; sel = null; codeCount = 0; lines(); $('sxOut').replaceChildren(); $('sxNote').textContent = '';
      applyBase(true); aim(); rebuild(); loadChat();
      if (doc.note) toast('หมายเหตุจากการตรวจ: ' + doc.note, true);
    }
    function openSaved(id) {
      if (!x.who()) { draftUrl(); toast('ต้องเข้าสู่ระบบก่อน ถึงจะเปิดแมพที่บันทึกไว้ได้', true); return; }
      loading = true; $('sxLoad').hidden = false; syncDoc();
      var done = function () { loading = false; $('sxLoad').hidden = true; syncDoc(); };
      call('get', { id: id }).then(function (r) {
        done();
        if (!r || !r.ok || !r.game || !r.game.studio) { draftUrl(); toast('เปิดแมพนี้ไม่ได้ อาจถูกลบหรือเป็นของบัญชีอื่น', true); return; }
        adopt(r.game);
      }, function () { done(); toast('ต่ออินเทอร์เน็ตไม่ได้ โหลดหน้าใหม่เพื่อเปิดแมพ', true); });
    }

    // ---------- แชทกับช่างเกม ----------
    var busy = false, chat = [], back = null, pic = '', picSeq = 0, quotaPct = null;
    var CHIPS = { school: ['ทำสวนตรงลานหินอ่อน', 'ทำด่านกระโดดเก็บดาว', 'เกมหนีผีตอนกลางคืน'], blank: ['ทำสวนเล็ก ๆ ตรงกลาง', 'ทำด่านกระโดดเก็บดาว', 'เกมหนีผีตอนกลางคืน'] };
    function bubble(role, text, img) {
      var p = document.createElement('p'); p.className = role; p.textContent = text;
      if (img) { var im = document.createElement('img'); im.src = img; im.alt = 'รูปที่แนบ'; p.appendChild(im); }
      $('sxLog').appendChild(p); $('sxLog').scrollTop = 1e6; return p;
    }
    function loginBubble() { var p = bubble('a', 'ต้องเข้าสู่ระบบก่อน ถึงจะคุยกับช่างเกมได้ (ส่วนการวางของและรันโค้ดใช้ได้เลย) '); var a = document.createElement('a'); a.href = './?login=1'; a.textContent = 'เข้าสู่ระบบ'; p.appendChild(a); }
    function loadChat() {
      var raw = read(chatKey());
      chat = (Array.isArray(raw) ? raw : []).filter(function (m2) { return m2 && (m2.r === 'u' || m2.r === 'a') && typeof m2.t === 'string'; }).slice(-20);
      back = null; $('sxLog').replaceChildren();
      bubble('a', 'อยากสร้างอะไรครับ ลากของจากซ้ายมาวาง หรือพิมพ์บอกผมก็ได้');
      chat.forEach(function (m2) { bubble(m2.r, m2.t); });
      if (!x.who()) loginBubble();
      lockChat();
    }
    function remember(q, a) { chat.push({ r: 'u', t: q.slice(0, 800) }, { r: 'a', t: a.slice(0, 1500) }); chat = chat.slice(-20); write(chatKey(), chat); }
    function lockChat() {
      if (!$('sxForm')) return;
      var off = busy || !x.who();
      $('sxIn').disabled = $('sxSend').disabled = $('sxAttach').disabled = $('sxPicOff').disabled = off;
      $('sxFix').disabled = off || !$('sxCode').value.trim();
      var box3 = $('sxChips'), want = !off && !chat.length ? base : '';
      if (box3.dataset.base === want) return;
      box3.dataset.base = want;
      box3.replaceChildren.apply(box3, (want ? CHIPS[want] : []).map(function (t) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = function () { send(t); }; return b; }));
    }
    function showQuota(q) { if (!q || typeof q.pct !== 'number') return; quotaPct = q.pct; $('sxQuota').textContent = 'โควตาสร้างเกมเดือนนี้เหลือ ' + q.pct + '%'; }
    // ย้อนสิ่งที่ช่างเกมเพิ่งทำ (ทั้งฉากและโค้ด): ปุ่มเห็นเฉพาะตอนที่ยังไม่มีใครแก้ต่อ
    function syncBack() { if (back) back.el.hidden = !(base === back.base && !playing && !busy && snap() === back.after && $('sxCode').value === back.codeAfter); }
    function setCode(v) { $('sxCode').value = v; lines(); savePrefs(); }
    function offerBack(before, codeBefore) {
      var sceneChanged = snap() !== before, codeChanged = $('sxCode').value !== codeBefore;
      if (back) back.el.remove(); back = null;
      if (!sceneChanged && !codeChanged) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'sx-back';
      b.innerHTML = icon('undo') + (sceneChanged && codeChanged ? 'ย้อนของและโค้ดที่เพิ่งใส่' : sceneChanged ? 'ย้อนของที่เพิ่งวาง' : 'ย้อนโค้ดที่เพิ่งใส่');
      var mine = back = { el: b, base: base, before: before, after: snap(), codeBefore: codeBefore, codeAfter: $('sxCode').value };
      b.onclick = function () {
        var now = snap(); data = clean(JSON.parse(mine.before)); sel = null; setCode(mine.codeBefore); b.remove(); back = null; commit(now); rebuild();
        bubble('a', 'ย้อนให้แล้วครับ');
      };
      $('sxLog').appendChild(b); $('sxLog').scrollTop = 1e6;
    }
    // ฉากพื้นว่าง: ช่างเกมคิดตำแหน่งจากกลางตาราง · ฉากโรงเรียน: ใช้เมตรของแผนที่
    function origin() { return base === 'blank' ? { x: marble.x, z: marble.z } : { x: 0, z: 0 }; }
    function sceneOut() {
      var o = origin(), at = function (t) { return Object.assign({}, t, { x: num(t.x - o.x, -250, 250, 0), z: num(t.z - o.z, -250, 250, 0) }); };
      return { base: base, next: data.next, items: data.items.map(at), models: data.models, spawn: at(data.spawn) };
    }
    // ใส่คำสั่งวางของจากช่างเกม (เซิร์ฟเวอร์ตรวจมาแล้ว แต่ผ่าน clean() อีกชั้น) · คืนโค้ดที่แก้เลขตามแล้ว กับจำนวนที่ใส่ไม่ได้
    function applyOps(ops, code) {
      var o = origin(), cand = JSON.parse(snap()), map = {}, used = {};
      var put = function (t, from) { if (typeof from.x === 'number') t.x = from.x + o.x; if (typeof from.z === 'number') t.z = from.z + o.z; };
      Object.assign(cand.models, ops.models);
      cand.items = cand.items.filter(function (i) { return ops.del.indexOf(i.id) < 0; });
      ops.set.forEach(function (e) {
        var t = cand.items.filter(function (i) { return i.id === e.id; })[0]; if (!t) return;
        ['m', 'y', 'r', 's', 'c'].forEach(function (f) { if (e[f] !== undefined) t[f] = e[f]; }); put(t, e);
      });
      cand.items.concat(ops.add).forEach(function (i) { used[i.id] = 1; });
      var free = function () { while (used['my' + cand.next]) cand.next++; used['my' + cand.next] = 1; return 'my' + cand.next; };
      var have = {}; cand.items.forEach(function (i) { have[i.id] = 1; });
      var added = ops.add.map(function (e) {
        var it = Object.assign({}, e); put(it, e);
        if (have[it.id]) it.id = map[e.id] = free();   // ระหว่างรอ ผู้ใช้วางของเองจนเลขชนกัน
        cand.items.push(it); return it.id;
      });
      if (ops.spawn) { put(cand.spawn, ops.spawn); cand.spawn.r = ops.spawn.r; }
      data = clean(cand);
      if (code) code = code.replace(/\bmy\d+\b/g, function (id) { return own(map, id) ? map[id] : id; });
      return { code: code, lost: added.filter(function (id) { return !item(id); }).length };
    }
    function apply(r) {
      var wasPlaying = playing; if (playing) stop();
      var before = snap(), codeBefore = $('sxCode').value, code = typeof r.code === 'string' ? r.code : null, lost = r.dropped || 0;
      if (r.ops) { var res = applyOps(r.ops, code); code = res.code; lost += res.lost; }
      if (code !== null) setCode(code.slice(0, MAX_CODE));
      if (sel && sel !== 'spawn' && !item(sel)) sel = null;
      commit(before); rebuild();
      var notes = [];
      if (wasPlaying) notes.push('หยุดเกมให้ก่อนแล้ว');
      if (lost) notes.push('มี ' + lost + ' รายการที่ใส่ไม่ได้');
      if (code !== null) notes.push('มีโค้ดใหม่ในแท็บโค้ด กด “เล่น” เพื่อลอง');
      return { before: before, codeBefore: codeBefore, notes: notes };
    }
    function errorText(r) {
      if (r.error === 'auth' || r.error === 'login') return 'ต้องเข้าสู่ระบบใหม่ก่อนนะ';
      if (r.error === 'id') return 'ช่างเกมในหน้านี้ยังไม่เปิดใช้';
      if (/^filter_/.test(r.error || '')) return 'ข้อความนี้ใช้ไม่ได้ ลองพิมพ์ใหม่แบบสุภาพ ๆ';
      return r.message || 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง';
    }
    function send(text) {
      var who = x.who(), msg = String(text || '').trim(), image = pic;
      if (!who || busy || (msg.length < 2 && !image)) return;
      var sentBase = base, shown = msg || 'ทำฉากโดยใช้รูปนี้เป็นแบบอ้างอิง';
      var body = Object.assign({ action: 'studio', message: msg, scene: sceneOut(), code: $('sxCode').value.slice(0, MAX_CODE), history: chat.slice(-8), errors: $('sxCode').value === ran ? Array.prototype.map.call(ui.querySelectorAll('#sxOut p.bad'), function (p) { return p.textContent; }) : [], image: image ? image.slice(image.indexOf(',') + 1) : undefined }, who);
      busy = true; if (back) { back.el.remove(); back = null; }
      var said = bubble('u', shown, image); $('sxIn').value = ''; $('sxChips').replaceChildren(); $('sxChips').dataset.base = '';
      var wait = bubble('a', 'ช่างเกมกำลังคิด… อาจใช้เวลาถึง 1 นาที'); wait.classList.add('wait');
      refresh();
      var done = function (r) {
        wait.remove(); busy = false;
        if (!r || !r.ok) {
          said.remove(); bubble('a', errorText(r || {})); if (!$('sxIn').value) $('sxIn').value = msg; showQuota(r && r.quota); refresh(); return;
        }
        if (pic === image && (r.ops || r.code)) setPic('');
        showQuota(r.quota);
        var reply = String(r.reply || ''), res = null;
        if (base !== sentBase) { bubble('a', 'สลับฐานระหว่างรอ เลยไม่ได้ใส่ให้ ลองสั่งใหม่อีกครั้ง'); refresh(); return; }
        try { res = apply(r); } catch (e) { console.error(e); bubble('a', 'ใส่ของลงฉากไม่สำเร็จ ลองสั่งใหม่อีกครั้ง'); refresh(); return; }
        var full = [reply].concat(res.notes).filter(Boolean).join('\n');
        bubble('a', full); remember((image ? '[แนบรูป] ' : '') + shown, reply); offerBack(res.before, res.codeBefore); refresh();
      };
      x.api(body).then(done, function () { done({ ok: false, message: 'ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง' }); });
    }
    // รูปอ้างอิง: ย่อและวาดใหม่ในเครื่องก่อนส่ง (ข้อมูลตำแหน่งจากกล้องไม่ติดไป) แบบเดียวกับ games.html
    function setPic(d) { pic = d; $('sxPic').hidden = !d; if (d) $('sxPicImg').src = d; else $('sxPicImg').removeAttribute('src'); }
    function shrink(file) {
      return g.createImageBitmap(file).then(function (img) {
        var k = Math.min(1, 1024 / img.width, 1536 / img.height);
        for (var n = 0; n < 4; n++, k *= 0.75) {
          var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
          var cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
          var q = [0.82, 0.68, 0.54];
          for (var i = 0; i < q.length; i++) { var d = c.toDataURL('image/jpeg', q[i]); if ((d.length - 23) * 0.75 <= 300 * 1024) return d; }
        }
        throw new Error('image_big');
      });
    }
    $('sxForm').addEventListener('submit', function (e) { e.preventDefault(); send($('sxIn').value); });
    $('sxAttach').onclick = function () { $('sxFile').click(); };
    $('sxPicOff').onclick = function () { picSeq++; setPic(''); };
    $('sxFile').onchange = function () {
      var file = this.files[0], seq = ++picSeq; this.value = ''; if (!file) return;
      shrink(file).then(function (d) { if (seq === picSeq) setPic(d); }, function () { if (seq === picSeq) bubble('a', 'ใช้รูปนี้ไม่ได้ ลองรูปอื่น'); });
    };
    $('sxFix').onclick = function () { this.blur(); tab('chat'); send('ช่วยแก้โค้ดในช่องให้ใช้งานได้หน่อย'); };

    // ---------- ช่องโค้ด แท็บ ปุ่ม ----------
    var ta = $('sxCode'), nums = $('sxNums'), saveT = 0;
    function lines() { var n = ta.value.split('\n').length, s = ''; for (var i = 1; i <= n; i++) s += i + '\n'; nums.textContent = s; nums.scrollTop = ta.scrollTop; }
    ta.value = typeof prefs.code === 'string' ? prefs.code : '';
    ta.addEventListener('input', function () { lines(); syncBack(); lockChat(); syncDoc(); clearTimeout(saveT); saveT = setTimeout(savePrefs, 400); });
    ta.addEventListener('scroll', function () { nums.scrollTop = ta.scrollTop; });
    g.addEventListener('pagehide', savePrefs);
    function tab(t) {
      prefs.tab = t;
      ui.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'); });
      $('sxChat').hidden = t !== 'chat'; $('sxCodeTab').hidden = t !== 'code';
    }
    ui.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { tab(b.dataset.tab); savePrefs(); }; });
    ui.querySelectorAll('[data-tool]').forEach(function (b) { b.onclick = function () { setTool(b.dataset.tool); b.blur(); }; });
    ui.querySelectorAll('[data-base]').forEach(function (b) { b.onclick = function () { setBase(b.dataset.base); b.blur(); }; });
    var acts = { dup: duplicate, del: remove, undo: function () { travel(undo, redo); }, redo: function () { travel(redo, undo); } };
    ui.querySelectorAll('[data-act]').forEach(function (b) { b.onclick = function () { acts[b.dataset.act](); b.blur(); }; });
    $('sxSave').onclick = function () { this.blur(); saveMap(); };
    $('sxPublish').onclick = function () { this.blur(); publishClick(); };
    $('sxRename').onclick = function () { this.blur(); renameMap(); };
    $('sxDelete').onclick = function () { this.blur(); deleteMap(); };
    $('sxPlay').onclick = function () { this.blur(); if (playing) stop(); else play(); };
    $('sxRun').onclick = function () { this.blur(); if (playing) stop(); play(); };
    $('sxSample').onclick = function () {
      if (ta.value.trim() && ta.value !== EXAMPLE && !g.confirm('แทนที่โค้ดในช่องด้วยโค้ดตัวอย่าง?')) return;
      ta.value = EXAMPLE; lines(); savePrefs(); syncBack(); lockChat();
    };
    // ลากจากคลังลงแมพ (คลิกเฉยๆ = วางกลางจอ)
    thumbs(ui);
    var cat = CATS[0];
    function filterLib() {
      var q = $('sxFind').value.trim().toLowerCase(), found = 0;
      ui.querySelectorAll('.sx-lib [data-add]').forEach(function (b) {
        var k = b.dataset.add, hit = k === 'spawn' || (q ? (MODELS[k].name + ' ' + k).toLowerCase().indexOf(q) >= 0 : cat[2].indexOf(k) >= 0);
        b.hidden = !hit; if (hit && k !== 'spawn') found++;
      });
      ui.querySelectorAll('[data-cat]').forEach(function (b) { b.setAttribute('aria-pressed', String(!q && b.dataset.cat === cat[0])); });
      $('sxNone').hidden = found > 0; ui.querySelector('.sx-lib').scrollTop = 0;
    }
    $('sxFind').addEventListener('input', filterLib);
    ui.querySelectorAll('[data-cat]').forEach(function (b) { b.addEventListener('click', function () { $('sxFind').value = ''; cat = CATS.filter(function (c) { return c[0] === b.dataset.cat; })[0]; filterLib(); }); });
    ui.querySelectorAll('[data-add]').forEach(function (b) {
      var from = null, ghost = null, kind = b.dataset.add;
      function end() { from = null; if (ghost) { ghost.remove(); ghost = null; } }
      b.addEventListener('pointerdown', function (e) { if (e.button !== 0) return; from = { x: e.clientX, y: e.clientY }; b.setPointerCapture(e.pointerId); });
      b.addEventListener('pointermove', function (e) {
        if (!from || (!ghost && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6)) return;
        if (!ghost) { ghost = document.createElement('div'); ghost.id = 'sxGhost'; ghost.textContent = b.textContent; document.body.appendChild(ghost); }
        ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
      });
      b.addEventListener('pointerup', function (e) {
        if (!from) return;
        var dragged = !!ghost, r = pick.getBoundingClientRect(); end();
        fit(); cam.updateMatrixWorld(true);
        if (!dragged) { add(kind, orbit.target.x / S, orbit.target.z / S); return; }
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
        var p = ground(e.clientX, e.clientY, 0); if (!p) return;
        var p2 = ground(e.clientX, e.clientY, surface(p.x / S, p.z / S)) || p;
        add(kind, p2.x / S, p2.z / S);
      });
      b.addEventListener('pointercancel', end);
      b.addEventListener('click', function (e) { if (e.detail === 0) add(kind, orbit.target.x / S, orbit.target.z / S); });   // กด Enter/Space ที่ปุ่ม
    });
    // คีย์ลัด · ดักตั้งแต่ชั้นนอกสุด: พิมพ์ในช่องข้อความหรือตอนจัดฉาก ปุ่ม WASD จะไม่ไปถึงตัวเดินของแผนที่
    g.addEventListener('keydown', function (e) {
      var el = e.target, typing = el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'range'));
      if (loading) { e.stopPropagation(); return; }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); e.stopPropagation(); saveMap(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (playing) stop(); play(); return; }
      if (typing) { e.stopPropagation(); return; }
      if (playing) return;
      e.stopPropagation();
      var c = e.ctrlKey || e.metaKey, k = e.code;
      if (c && k === 'KeyZ') { e.preventDefault(); if (e.shiftKey) acts.redo(); else acts.undo(); }
      else if (c && k === 'KeyY') { e.preventDefault(); acts.redo(); }
      else if (c && k === 'KeyD') { e.preventDefault(); duplicate(); }
      else if (c) return;
      else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); remove(); }
      else if (k === 'Escape') select(null);
      else if (/^Digit[1-4]$/.test(k)) setTool(['select', 'move', 'rotate', 'scale'][+k.slice(5) - 1]);
      else if (k === 'KeyR' && sel) change(function () { var t = sel === 'spawn' ? data.spawn : item(sel); t.r = (Math.round(t.r) + 45) % 360; });
      else if (k === 'KeyF' && selected()) { var d = cam.position.clone().sub(orbit.target); orbit.target.copy(selected().position); cam.position.copy(orbit.target).add(d); orbit.update(); }
    }, true);

    var game = g.CKMapGame.step;
    g.CKMapGame.step = function (dt) {
      game(dt);
      if (!playing) { editFrame(); return; }
      noteT -= dt; if (noteT > 0) return; noteT = 1;
      var n = Math.max(0, W.debug().made - data.items.length) + x.spawned();
      if (n > codeCount) codeCount = n;
      $('sxNote').textContent = n ? 'กำลังเล่น · มีของที่สร้างจากโค้ด ' + n + ' ชิ้น ลากไม่ได้ ต้องแก้ที่โค้ด' : 'กำลังเล่น';
    };

    load(); applyBase(true); aim(); lines(); tab(prefs.tab === 'code' ? 'code' : 'chat'); rebuild(); loadChat();
    var want = new URLSearchParams(location.search).get('id');
    if (want && /^[0-9a-f-]{36}$/i.test(want)) openSaved(want);
    if (x.who()) x.api(Object.assign({ action: 'quota' }, x.who())).then(function (r) { if (r && r.ok) showQuota(r); }, function () {});
    g.dispatchEvent(new Event('resize'));
    g.CKStudio.test = { doc: function () { return doc; }, data: function () { return data; }, add: add, select: select, play: play, stop: stop, playing: function () { return playing; }, sel: function () { return sel; }, surface: surface, y: function (id) { var o = id === 'spawn' ? pad : meshes[id]; return o ? o.position.y : null; }, screen: function (id, up) { var o = id === 'spawn' ? pad : meshes[id]; if (!o) return null; var v = o.position.clone(); v.y += (up || 0) * S; v.project(cam); var r = pick.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; } };
  }

  g.CKStudio = { init: init, scan: scan, player: player, models: MODELS, cats: CATS, extent: extent };
})(window);
