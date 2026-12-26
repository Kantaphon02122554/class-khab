// โหมดสร้างแมพ (ต้นแบบ): จัดฉากจากมุมบน แล้วลงไปเดินดู · เก็บในเครื่องเท่านั้น เห็นเฉพาะคนสร้าง
// ใช้สองที่: build.html (พื้นว่าง) และ map.html?game=build (แผนที่โรงเรียน)
(function (g) {
  'use strict';
  var T = g.THREE, S = 0.1, MAX = 100;   // 1 เมตร = 0.1 หน่วยโลก (เท่ากับ map.html)
  var box = function (c, p, s) { return { t: 'box', c: c, p: p, r: [0, 0, 0], s: s }; };
  var shape = function (t, c, p, s, r) { return { t: t, c: c, p: p, r: r || [0, 0, 0], s: s }; };
  var PRESETS = [
    { id: 'p-tree', name: 'ต้นไม้', parts: [shape('cylinder', '#5b3a1a', [0, 0.5, 0], [0.3, 1, 0.3]), shape('sphere', '#15803d', [0, 1.45, 0], [1.4, 1.3, 1.4])] },
    { id: 'p-house', name: 'บ้าน', parts: [box('#f4f4f5', [0, 0.5, 0], [1.6, 1, 1.2]), shape('cone', '#ef4444', [0, 1.4, 0], [2, 0.8, 1.6]), box('#5b3a1a', [0, 0.3, 0.6], [0.35, 0.6, 0.05])] },
    { id: 'p-lamp', name: 'เสาไฟ', parts: [shape('cylinder', '#374151', [0, 1, 0], [0.12, 2, 0.12]), shape('sphere', '#facc15', [0, 2.1, 0], [0.4, 0.4, 0.4])] }
  ];
  var GEO = {
    box: function () { return new T.BoxGeometry(1, 1, 1); },
    sphere: function () { return new T.SphereGeometry(0.5, 16, 12); },
    cylinder: function () { return new T.CylinderGeometry(0.5, 0.5, 1, 16); },
    cone: function () { return new T.ConeGeometry(0.5, 1, 16); },
    torus: function () { return new T.TorusGeometry(0.375, 0.125, 8, 20); },
    hemi: function () { return new T.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); }
  };
  function num(v, lo, hi, def) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; }
  function parts(raw) {
    if (!Array.isArray(raw)) return [];
    var three = function (a, lo, hi) { return [0, 1, 2].map(function (i) { return num(Array.isArray(a) ? a[i] : 0, lo, hi, 0); }); };
    return raw.slice(0, 50).filter(function (d) { return d && Object.prototype.hasOwnProperty.call(GEO, d.t); }).map(function (d) {
      return { t: d.t, c: /^#[0-9a-f]{6}$/i.test(d.c) ? d.c : '#9ca3af', p: three(d.p, -16, 16), r: three(d.r, -360, 360), s: three(d.s, 0.1, 16) };
    });
  }
  // รวมทุกชิ้นเป็นรูปเดียว (สีติดจุดยอด) ฐานอยู่ที่ y = 0 กึ่งกลางอยู่ที่แกนกลาง
  function merge(list) {
    var pos = [], nor = [], col = [], boxes = [], rad = Math.PI / 180;
    list.forEach(function (d) {
      var base = GEO[d.t](), geo = base.toNonIndexed();
      geo.applyMatrix4(new T.Matrix4().compose(new T.Vector3(d.p[0], d.p[1], d.p[2]), new T.Quaternion().setFromEuler(new T.Euler(d.r[0] * rad, d.r[1] * rad, d.r[2] * rad)), new T.Vector3(d.s[0], d.s[1], d.s[2])));
      geo.computeBoundingBox(); var g3 = geo.boundingBox; boxes.push([g3.min.x, g3.max.x, g3.min.y, g3.max.y, g3.min.z, g3.max.z]);
      var c = new T.Color(d.c), a = geo.attributes.position.array, n = geo.attributes.normal.array;
      for (var i = 0; i < a.length; i += 3) { pos.push(a[i], a[i + 1], a[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
      base.dispose(); geo.dispose();
    });
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    out.computeBoundingBox();
    var bb = out.boundingBox;
    var ox = -(bb.min.x + bb.max.x) / 2, oy = -bb.min.y, oz = -(bb.min.z + bb.max.z) / 2;
    out.translate(ox, oy, oz);
    out.userData.boxes = boxes.map(function (b) { return [b[0] + ox, b[1] + ox, b[2] + oy, b[3] + oy, b[4] + oz, b[5] + oz]; });
    out.userData.radius = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2;
    return out;
  }
  // การชน: เช็กทีละชิ้นส่วน จึงลอดใต้หลังคา/ซุ้ม/พุ่มไม้ได้ · list = [{x,z,r,s,boxes}] หน่วยเมตร
  function solid(list) {
    var P = 0.35;   // รัศมีตัวผู้เล่น
    function hit(x, z) {
      return list().some(function (o) {
        var a = o.r * Math.PI / 180, dx = x - o.x, dz = z - o.z;
        var lx = (dx * Math.cos(a) - dz * Math.sin(a)) / o.s, lz = (dx * Math.sin(a) + dz * Math.cos(a)) / o.s, p = P / o.s;
        return o.boxes.some(function (b) {
          if (b[3] * o.s < 0.35 || b[2] * o.s > 1.6) return false;   // แบนติดพื้น หรืออยู่เหนือหัว
          return lx > b[0] - p && lx < b[1] + p && lz > b[4] - p && lz < b[5] + p;
        });
      });
    }
    // คืนตำแหน่งที่ไปได้ (ลื่นไถลไปตามผนัง) · ถ้าเดิมอยู่ในของอยู่แล้ว ปล่อยให้เดินออก
    function slide(px, pz, x, z) {
      if (!hit(x, z) || hit(px, pz)) return [x, z];
      if (!hit(x, pz)) return [x, pz];
      if (!hit(px, z)) return [px, z];
      return [px, pz];
    }
    // ใช้กับตัวเดินของ map.html (หน่วยโลก = เมตร x S)
    var last = null;
    function walk(w) {
      if (last && Math.hypot(w.x - last[0], w.z - last[1]) < 1) {
        var p = slide(last[0] / S, last[1] / S, w.x / S, w.z / S); w.x = p[0] * S; w.z = p[1] * S;
      }
      last = [w.x, w.z];
    }
    return { hit: hit, slide: slide, walk: walk };
  }

  function stored(key, def) { try { var v = JSON.parse(localStorage.getItem(key)); return v || def; } catch (e) { return def; } }

  // host: { key, scene, floor(x,z) หน่วยโลก -> y หรือ null, start {x,z} เมตร, walk(x,z), stopWalk(), sky }
  function editor(host) {
    var scene = host.scene, models = {}, items = [], steps = [], at = -1, armed = null, sel = null, walking = false;
    var mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x1a1a1a });
    var geos = {};
    function geo(id) { return geos[id] || (geos[id] = merge(models[id].parts)); }

    var saved = stored(host.key, {});
    Object.keys(saved.models || {}).forEach(function (id) { var p = parts(saved.models[id].parts); if (p.length) models[id] = { name: String(saved.models[id].name).slice(0, 30), parts: p }; });
    // ของในคลังตอนนี้ (ทับของเก่าที่จำไว้ในฉาก เพื่อให้แก้โมเดลแล้วฉากอัปเดตตาม)
    var palette = [];
    var lib = stored('ck-models', []);
    (Array.isArray(lib) ? lib : []).slice(0, 20).concat(PRESETS).forEach(function (m) {
      var p = parts(m && m.parts); if (!p.length || typeof m.id !== 'string') return;
      models[m.id] = { name: String(m.name).slice(0, 30), parts: p }; palette.push(m.id);
    });

    var css = document.createElement('style');
    css.textContent = '#bd{position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;font:14px Anuphan,system-ui,sans-serif;color:#111827;background:#fff}' +
      '#bd.walking{pointer-events:none;background:none}#bd.walking>*{display:none}#bd.walking #bdBack{display:block;pointer-events:auto}' +
      '#bd button{font:inherit;font-weight:500;min-height:40px;padding:0 12px;border:1px solid #e5e7eb;border-radius:8px;background:#fff;color:#111827;cursor:pointer;white-space:nowrap;touch-action:manipulation}' +
      '#bd button:disabled{opacity:.4}#bd button[aria-pressed="true"]{background:#111827;border-color:#111827;color:#fff}#bd button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}' +
      '.bdBar{display:flex;gap:4px;padding:8px;overflow-x:auto;flex:none;align-items:center}#bdView{flex:1;min-height:0;position:relative}#bdView canvas{display:block;width:100%;height:100%;touch-action:none}' +
      '#bdMsg{position:absolute;left:50%;top:8px;transform:translateX(-50%);width:max-content;max-width:90%;background:#111827;color:#fff;border-radius:8px;padding:8px 12px;pointer-events:none}#bdMsg:empty{display:none}' +
      '#bd #bdBack{display:none;position:fixed;right:8px;bottom:24px;z-index:2;background:#111827;color:#fff}';
    document.head.appendChild(css);
    var ui = document.createElement('div'); ui.id = 'bd';
    function el(tag, id, cls, text, parent) { var e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; if (text) e.textContent = text; (parent || ui).appendChild(e); return e; }
    var top = el('div', 'bdTop', 'bdBar'), viewBox = el('div', 'bdView'), msg = el('div', 'bdMsg', null, null, viewBox), tools = el('div', 'bdTools', 'bdBar'), pal = el('div', 'bdPal', 'bdBar'), back = el('button', 'bdBack', null, 'กลับไปจัดฉาก');
    function button(parent, text, fn) { var b = el('button', null, null, text, parent); b.type = 'button'; b.onclick = fn; return b; }

    button(top, 'หน้าปั้น', function () { location.href = 'modeler.html'; });
    button(top, 'เปลี่ยนฐาน', function () { location.href = 'build.html'; });
    var bUndo = button(top, 'ย้อน', function () { go(-1); }), bRedo = button(top, 'ทำซ้ำ', function () { go(1); });
    button(top, 'ลงไปเดินดู', walkIn);
    var bLeft = button(tools, 'หมุนซ้าย', function () { change(function (o) { o.r = (o.r + 345) % 360; }); });
    var bRight = button(tools, 'หมุนขวา', function () { change(function (o) { o.r = (o.r + 15) % 360; }); });
    var bSmall = button(tools, 'เล็กลง', function () { change(function (o) { o.s = Math.max(0.5, o.s - 0.5); }); });
    var bBig = button(tools, 'ใหญ่ขึ้น', function () { change(function (o) { o.s = Math.min(12, o.s + 0.5); }); });
    var bCopy = button(tools, 'ก๊อป', function () { if (sel) place(sel.m, sel.x + 2, sel.z + 2, sel.r, sel.s); });
    var bDel = button(tools, 'ลบ', function () { if (!sel) return; drop(sel); items.splice(items.indexOf(sel), 1); sel = null; commit(); });
    var count = el('span', null, null, '', tools);
    var picks = [null].concat(palette).map(function (id) {
      var b = button(pal, id ? models[id].name : 'เลือก/ย้าย', function () { armed = id; if (id) select(null); refresh(); if (id) say('แตะพื้นเพื่อวาง ' + models[id].name); });
      return { id: id, b: b };
    });
    document.body.appendChild(ui);

    var renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(g.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(host.sky);
    viewBox.appendChild(renderer.domElement);
    var cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 600), cx = host.start.x, cz = host.start.z, span = 30;   // เมตร: ครึ่งความสูงของจอ
    cam.up.set(0, 0, -1);
    var ring = new T.Mesh(new T.RingGeometry(0.9, 1, 40), new T.MeshBasicMaterial({ color: 0xf97316, side: T.DoubleSide, depthTest: false }));
    ring.rotation.x = -Math.PI / 2; ring.renderOrder = 9; ring.visible = false; scene.add(ring);

    var queued = false;
    function render() {
      if (queued) return; queued = true;
      requestAnimationFrame(function () {
        queued = false; if (walking) return;
        var w = viewBox.clientWidth, h = viewBox.clientHeight; if (!w || !h) return;
        var size = renderer.getSize(new T.Vector2()); if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
        var hh = span * S, hw = hh * w / h;
        cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
        cam.position.set(cx * S, 25, cz * S); cam.lookAt(cx * S, 0, cz * S);
        var fog = scene.fog; scene.fog = null; renderer.render(scene, cam); scene.fog = fog;   // มุมบนไม่ใช้หมอกของมุมเดิน
      });
    }
    var walls = solid(function () { return items.map(function (o) { return { x: o.x, z: o.z, r: o.r, s: o.s, boxes: geo(o.m).userData.boxes }; }); });
    function sync(o) {
      o.mesh.position.set(o.x * S, (host.floor(o.x * S, o.z * S) || 0) * S, o.z * S);
      o.mesh.rotation.y = o.r * Math.PI / 180;
      o.mesh.scale.setScalar(o.s * S);
    }
    function radius(o) { return geo(o.m).userData.radius * o.s; }   // เมตร
    function add(m, x, z, r, s) {
      var o = { m: m, x: x, z: z, r: r, s: s, mesh: new T.Mesh(geo(m), mat) };
      o.mesh.userData.placed = true; o.mesh.castShadow = true; scene.add(o.mesh); items.push(o); sync(o); return o;
    }
    function drop(o) { scene.remove(o.mesh); }
    function data() {
      var used = {}; items.forEach(function (o) { used[o.m] = models[o.m]; });
      return JSON.stringify({ v: 1, models: used, items: items.map(function (o) { return { m: o.m, x: o.x, z: o.z, r: o.r, s: o.s }; }) });
    }
    function loadItems(list) {
      items.forEach(drop); items = []; sel = null;
      (Array.isArray(list) ? list : []).slice(0, MAX).forEach(function (d) {
        if (!d || !Object.prototype.hasOwnProperty.call(models, d.m)) return;
        add(d.m, num(d.x, -250, 250, 0), num(d.z, -250, 250, 0), num(d.r, -360, 360, 0), num(d.s, 0.5, 12, 3));
      });
    }
    function commit() {
      var s = data();
      if (steps[at] !== s) {
        steps.length = at + 1; steps.push(s); if (steps.length > 60) steps.shift(); at = steps.length - 1;
        try { localStorage.setItem(host.key, s); } catch (e) { say('บันทึกในเครื่องไม่ได้'); }
      }
      refresh();
    }
    function go(step) {
      if (!steps[at + step]) return;
      at += step; loadItems(JSON.parse(steps[at]).items);
      try { localStorage.setItem(host.key, steps[at]); } catch (e) { /* ค่อยบันทึกครั้งหน้า */ }
      refresh();
    }
    function place(m, x, z, r, s) {
      if (items.length >= MAX) return say('ครบ ' + MAX + ' ชิ้นแล้ว');
      if (host.floor(x * S, z * S) === null) return say('ตรงนี้วางไม่ได้ (เป็นตึกหรือนอกแผนที่)');
      if (host.covered && host.covered(x * S, z * S)) return say('ตรงนี้มีหลังคาหรือของบังอยู่ เลือกที่โล่ง');
      var o = add(m, x, z, r, s); if (!armed) sel = o; commit();
    }
    function change(fn) { if (!sel) return; fn(sel); sync(sel); commit(); }
    function select(o) { sel = o; refresh(); }
    var timer;
    function say(t) { msg.textContent = t; clearTimeout(timer); timer = setTimeout(function () { msg.textContent = ''; }, 2400); }
    function refresh() {
      [bLeft, bRight, bSmall, bBig, bCopy, bDel].forEach(function (b) { b.disabled = !sel; });
      bUndo.disabled = at <= 0; bRedo.disabled = at >= steps.length - 1;
      count.textContent = items.length + '/' + MAX;
      picks.forEach(function (p) { p.b.setAttribute('aria-pressed', String(p.id === armed)); });
      ring.visible = !!sel && !walking;
      if (sel) { var r = (radius(sel) + 0.4) * S; ring.position.set(sel.x * S, sel.mesh.position.y + 0.05, sel.z * S); ring.scale.set(r, r, r); }
      render();
    }

    // ตำแหน่งบนจอ -> เมตรบนพื้น (กล้องมองลงตรงๆ)
    function ground(e) {
      var b = renderer.domElement.getBoundingClientRect(), k = 2 * span / b.height;
      return { x: cx + (e.clientX - b.left - b.width / 2) * k, z: cz + (e.clientY - b.top - b.height / 2) * k, k: k };
    }
    function hit(p) {
      var best = null, bd = 1e9;
      items.forEach(function (o) { var d = Math.hypot(o.x - p.x, o.z - p.z); if (d <= Math.max(radius(o), 14 * p.k) && d < bd) { best = o; bd = d; } });
      return best;
    }
    var ptr = {}, drag = null, pinch = null;
    var cv = renderer.domElement;
    cv.addEventListener('pointerdown', function (e) {
      cv.setPointerCapture(e.pointerId);
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(ptr);
      if (ids.length === 2) { pinch = { d: Math.hypot(ptr[ids[0]].x - ptr[ids[1]].x, ptr[ids[0]].y - ptr[ids[1]].y), span: span }; if (drag && drag.obj && drag.moved) commit(); drag = null; return; }
      var p = ground(e), o = hit(p);
      drag = { from: o && { x: o.x, z: o.z }, x: e.clientX, y: e.clientY, obj: o && o === sel ? o : null, under: o, moved: false, dx: o ? o.x - p.x : 0, dz: o ? o.z - p.z : 0 };
    });
    cv.addEventListener('pointermove', function (e) {
      var q = ptr[e.pointerId]; if (!q) return;
      var px = q.x, py = q.y; q.x = e.clientX; q.y = e.clientY;
      var ids = Object.keys(ptr);
      if (pinch && ids.length >= 2) { var d = Math.hypot(ptr[ids[0]].x - ptr[ids[1]].x, ptr[ids[0]].y - ptr[ids[1]].y); if (d > 10) { span = Math.max(8, Math.min(200, pinch.span * pinch.d / d)); render(); } return; }
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.moved = true;
      var p = ground(e);
      if (drag.obj) {
        var x = p.x + drag.dx, z = p.z + drag.dz;
        if (host.floor(x * S, z * S) !== null) { drag.obj.x = Math.round(x * 2) / 2; drag.obj.z = Math.round(z * 2) / 2; sync(drag.obj); refresh(); }
      } else { cx -= (e.clientX - px) * p.k; cz -= (e.clientY - py) * p.k; render(); }
    });
    function up(e) {
      if (!ptr[e.pointerId]) return;
      delete ptr[e.pointerId];
      if (pinch) { if (!Object.keys(ptr).length) pinch = null; return; }
      if (!drag) return;
      if (drag.moved) {
        var m = drag.obj;
        if (m && host.covered && host.covered(m.x * S, m.z * S)) { m.x = drag.from.x; m.z = drag.from.z; sync(m); say('ตรงนั้นมีหลังคาบัง ย้ายกลับที่เดิม'); }
        if (m) commit();
      }
      else if (e.type === 'pointerup') {
        var p = ground(e);
        if (drag.under) { armed = null; select(drag.under); }
        else if (armed) place(armed, Math.round(p.x * 2) / 2, Math.round(p.z * 2) / 2, 0, 3);
        else select(null);
      }
      drag = null;
    }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (e) { e.preventDefault(); span = Math.max(8, Math.min(200, span * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); render(); }, { passive: false });
    g.addEventListener('resize', render);

    function walkIn() {
      walking = true; ui.classList.add('walking'); ring.visible = false;
      // เกิดห่างจากของที่วางไว้อย่างน้อย 6 ม. (กล้องตามหลังจะได้ไม่จมในโมเดล)
      var sx = cx, sz = cz;
      search: for (var d = 0; d <= 60; d += 2) for (var a = 0; a < 6.28; a += d ? 0.4 : 7) {
        var x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
        if (host.floor(x * S, z * S) !== null && !walls.hit(x, z) && items.every(function (o) { return Math.hypot(o.x - x, o.z - z) > radius(o) + 6; })) { sx = x; sz = z; break search; }
      }
      host.walk(sx, sz);
    }
    back.onclick = function () { walking = false; ui.classList.remove('walking'); host.stopWalk(); refresh(); };

    loadItems(saved.items); commit(); render();
    return { walls: walls, redraw: render, walking: function () { return walking; }, state: function () { return { items: items.length, sel: sel && { x: sel.x, z: sel.z, r: sel.r, s: sel.s }, span: span, cx: cx, cz: cz }; }, data: data };
  }

  // เกมที่มีฉาก (ข้อมูลจากเซิร์ฟเวอร์ เห็นเฉพาะเจ้าของ): วางของลงแผนที่ และเพิ่มเป็นสถานที่ my1, my2, …
  function mount(m, raw, places, list) {
    var models = (raw && raw.models) || {}, geos = {}, objs = [], n = 0;
    var mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x1a1a1a });
    ((raw && Array.isArray(raw.items)) ? raw.items : []).slice(0, MAX).forEach(function (d) {
      if (!d || !Object.prototype.hasOwnProperty.call(models, d.m)) return;
      if (!geos[d.m]) { var p = parts(models[d.m] && models[d.m].parts); if (!p.length) return; geos[d.m] = merge(p); }
      var geo = geos[d.m], o = { x: num(d.x, -250, 250, 0), z: num(d.z, -250, 250, 0), r: num(d.r, -360, 360, 0), s: num(d.s, 0.5, 12, 3), boxes: geo.userData.boxes };
      var mesh = new T.Mesh(geo, mat); mesh.position.set(o.x * S, (m.floorAt(o.x * S, o.z * S) || 0) * S, o.z * S); mesh.rotation.y = o.r * Math.PI / 180; mesh.scale.setScalar(o.s * S);
      mesh.castShadow = true; mesh.userData.placed = true; m.scene().add(mesh); objs.push(o);
      var id = 'my' + (++n), size = Math.max(1, geo.userData.radius * o.s * 2);
      places[id] = { x: o.x, z: o.z, r: 0, l: size, w: size };
      list.push({ id: id, name: 'ของที่สร้าง ' + n, x: o.x, z: o.z });
    });
    m.req();
    return solid(function () { return objs; });
  }

  g.CKBuild = {
    mount: mount,
    editor: editor,
    // แผนที่โรงเรียน: เดินดูใช้ระบบเดินของ map.html เอง
    school: function (m) {
      m.enter();
      var home = null;
      Object.keys(m.CAMPUS_BY).forEach(function (k) { if (m.CAMPUS_BY[k].id === 'marble') home = m.CAMPUS_BY[k]; });
      // มีหลังคา/ต้นไม้บังไหม: ยิงเส้นลงจากด้านบน (floorAt นับใต้ชายคาเป็นพื้นเดินได้)
      var down = new T.Raycaster(), from = new T.Vector3(), dir = new T.Vector3(0, -1, 0);
      function covered(x, z) {
        down.set(from.set(x, 20, z), dir);
        var meshes = [];
        m.scene().traverseVisible(function (o) { if (o.isMesh && !o.userData.placed) meshes.push(o); });
        var hit = down.intersectObjects(meshes, false)[0];
        return !!hit && hit.point.y > (m.floorAt(x, z) || 0) * S + 0.25;
      }
      var ed = editor({
        key: 'ck-scene-school', covered: covered, scene: m.scene(), floor: m.floorAt, sky: 0xbfdbfe,
        start: home ? { x: home.x, z: home.z } : { x: 0, z: 0 },
        walk: function (x, z) {
          // ลงตรงกลางจอ ถ้าเป็นตึกให้หาที่ว่างใกล้ๆ
          for (var r = 0; r <= 40; r += 2) for (var a = 0; a < 6.28; a += r ? 0.4 : 7) {
            var px = (x + Math.cos(a) * r) * S, pz = (z + Math.sin(a) * r) * S;
            if (m.floorAt(px, pz) !== null) { m.walk.x = px; m.walk.z = pz; m.walk.y = 0; return; }
          }
        },
        stopWalk: function () { m.walk.fwd = m.walk.turn = m.walk.side = 0; }
      });
      var n = 0;
      var exit = document.getElementById('gExit'); if (exit) exit.onclick = function () { location.href = 'modeler.html'; };
      g.CKMapGame.step = function () { if (ed.walking()) ed.walls.walk(m.walk); else if (++n % 30 === 0) ed.redraw(); };   // โมเดลตึกโหลดตามมาทีหลัง
      g.CKBuild.api = ed;
    }
  };
})(window);
