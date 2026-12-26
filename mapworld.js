// เกมในแผนที่: คำสั่ง "อิสระ" — สร้างวัตถุเอง ขยับ เปลี่ยนโลก/ตึก/ตัวผู้เล่น ปุ่มบนจอ และการแตะ
// รับแต่ข้อมูลจากกรง (ตัวเลข สี ข้อความ) ตรวจและจำกัดทุกค่า ไม่มีโค้ดของเกมรันในหน้านี้ · โหลดเฉพาะโหมดเกม (map.html?game=)
(function (g) {
  'use strict';
  var T = g.THREE;
  var MAX_MADE = 200, MAX_PARTS = 1500, PER_OBJ = 60, MAX_BTN = 4, MADE_PER_SEC = 300;
  var PARTS_PER_SEC = 2000, PLAYER_R = 0.35, PLAYER_H = 1.6, STEP = 0.5, GRAV = 14, RAD = Math.PI / 180;
  // ด้านหน้า (ฝั่งระเบียง) ของอาคารเรียน: แกน x, แกน z, ระยะห่างจากผนังเป็นเมตร (อาคาร 1 เผื่อลานเสาธง)
  var FRONT = { b1: [0, 1, 18], b2: [0, 1, 5], b3: [0, 1, 5], b4: [0, -1, 5], b5: [-1, 0, 5], b6: [0, 1, 5] };
  var NAMED = { red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#facc15', purple: '#a855f7', pink: '#ec4899', orange: '#f97316', white: '#f1f5f9', black: '#111827', gray: '#9ca3af', brown: '#92400e' };
  var SHAPES = {
    box: function () { return new T.BoxGeometry(1, 1, 1); },
    sphere: function () { return new T.SphereGeometry(0.5, 12, 8); },
    cylinder: function () { return new T.CylinderGeometry(0.5, 0.5, 1, 12); },
    cone: function () { return new T.ConeGeometry(0.5, 1, 12); },
    torus: function () { return new T.TorusGeometry(0.375, 0.125, 8, 16); },
    hemi: function () { return new T.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); }
  };
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function num(v, lo, hi, def) { return typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
  function color(v, def) { if (typeof v !== 'string') return def; if (own(NAMED, v)) return NAMED[v]; return /^#[0-9a-f]{6}$/i.test(v) ? v : def; }
  function vec(a, lo, hi, def) { return [0, 1, 2].map(function (i) { return num(Array.isArray(a) ? a[i] : undefined, lo, hi, def[i]); }); }
  function key(id) { return typeof id === 'string' && id.length > 0 && id.length <= 24 ? '$' + id : null; }

  // รวมชิ้นส่วนเป็นรูปเดียว (สีติดจุดยอด) พิกัดเป็นเมตรจากจุดกำเนิดของวัตถุ · คืนกล่องชนของแต่ละชิ้นด้วย
  function merge(list) {
    var pos = [], nor = [], col = [], boxes = [];
    list.forEach(function (d) {
      var base = SHAPES[d.t](), geo = base.index ? base.toNonIndexed() : base;
      geo.applyMatrix4(new T.Matrix4().compose(new T.Vector3(d.p[0], d.p[1], d.p[2]), new T.Quaternion().setFromEuler(new T.Euler(d.r[0] * RAD, d.r[1] * RAD, d.r[2] * RAD)), new T.Vector3(d.s[0], d.s[1], d.s[2])));
      geo.computeBoundingBox(); var b = geo.boundingBox; boxes.push([b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z]);
      var c = new T.Color(d.c), a = geo.attributes.position.array, n = geo.attributes.normal.array;
      for (var i = 0; i < a.length; i += 3) { pos.push(a[i], a[i + 1], a[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
      base.dispose(); if (geo !== base) geo.dispose();
    });
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    return { geo: out, boxes: boxes };
  }
  function parseParts(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    raw.slice(0, PER_OBJ).forEach(function (d) {
      d = obj(d); if (!d) return;
      var t = typeof d.t === 'string' && own(SHAPES, d.t) ? d.t : d.t === undefined ? 'box' : null; if (!t) return;
      out.push({ t: t, c: color(d.c, '#9ca3af'), p: vec(d.p, -200, 200, [0, 0, 0]), s: vec(d.s, 0.05, 200, [1, 1, 1]), r: vec(d.r, -360, 360, [0, 0, 0]), glow: !!d.glow });
    });
    return out;
  }

  // x: { m, S, walk, places, text, send, free, spawned(), isOn(), starting(), jumped() }
  function create(x) {
    var m = x.m, S = x.S, walk = x.walk, places = x.places;
    var made = {}, nMade = 0, nParts = 0, nSolid = 0, madeCount = 0, madeParts = 0, madeAt = 0, motion = {}, moved = {}, buttons = {}, nBtn = 0;
    var world = {}, ground = null, hidden = [], hideT = 0, jumpH = 0, grav = 1, eye0 = null, pending = [];
    var phys = { f: null, vy: 0, grounded: true, on: null, last: null };
    var bar = document.createElement('div');
    bar.id = 'mgBtns';
    var barCss = document.createElement('style');   // จอเตี้ย (ถือแนวนอน): เรียงปุ่มเป็นแถว จะได้ไม่ล้นขอบบน
    barCss.textContent = '#mgBtns{position:absolute;right:12px;bottom:calc(120px + env(safe-area-inset-bottom));z-index:32;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:none}#mgBtns button{pointer-events:auto}' +
      '@media (max-height:560px){#mgBtns{left:45%;bottom:calc(12px + env(safe-area-inset-bottom));flex-direction:row-reverse;flex-wrap:wrap-reverse;justify-content:flex-start;gap:8px}}';
    document.head.appendChild(barCss); document.getElementById('stage').appendChild(bar);

    // ---------- วัตถุที่เกมสร้างเอง ----------
    function anchor(o, cur) {   // ตำแหน่งเป็นเมตร: at = [ไปทาง +x, สูงจากพื้น, ไปทาง +z] จากกลางสถานที่
      var pid = typeof o.place === 'string' && own(places, o.place) ? o.place : cur && cur.place ? cur.place : 'marble';
      var c = places[pid], at = Array.isArray(o.at) ? o.at : null;
      if (!at && !own(o, 'place') && cur) return { place: pid, x: cur.x, y: cur.y, z: cur.z };
      var px = c.x + num(at && at[0], -300, 300, 0), pz = c.z + num(at && at[2], -300, 300, 0), h = m.floorAt(px * S, pz * S);
      return { place: pid, x: px, y: (h === null ? 0 : h) + num(at && at[1], -20, 200, 0), z: pz };
    }
    function label(e, text) {
      if (e.tag) { e.group.remove(e.tag); e.tag.material.map.dispose(); e.tag.material.dispose(); e.tag = null; }
      var t = x.text(text, 24); if (!t) return;
      var cv = document.createElement('canvas'); cv.width = 384; cv.height = 64;
      var c = cv.getContext('2d'); c.font = '600 34px Anuphan, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      var w = Math.min(380, c.measureText(t).width + 28); c.fillStyle = 'rgba(15,23,42,.85)'; c.fillRect((384 - w) / 2, 8, w, 48); c.fillStyle = '#fff'; c.fillText(t, 192, 34, 360);
      e.tag = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false }));
      e.group.add(e.tag);
      sizeTag(e);
    }
    function sizeTag(e) { if (!e.tag) return; e.tag.scale.set(3.6 / e.scale, 0.6 / e.scale, 1); e.tag.position.y = e.top + 0.55 / e.scale; }
    function place(e) { e.group.position.set(e.x * S, e.y * S, e.z * S); e.group.rotation.y = e.rot * RAD; e.group.scale.setScalar(e.scale * S); }
    function drop(k) {
      var e = made[k]; if (!e) return;
      label(e, ''); m.scene().remove(e.group);
      e.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      nMade--; nParts -= e.parts; if (e.solid) nSolid--;
      delete made[k]; delete motion[k]; if (phys.on === k) phys.on = null;
    }
    function make(id, o) {
      var k = key(id); o = obj(o); if (!k || !o) return;
      var now = Date.now(); if (now - madeAt > 1000) { madeAt = now; madeCount = 0; madeParts = 0; }
      if (++madeCount > MADE_PER_SEC) return;
      var list = parseParts(o.parts); if (!list.length) return;
      if ((madeParts += list.length) > PARTS_PER_SEC) return;   // กันสร้างหนักจนมือถือค้าง
      var at = anchor(o, made[k]), near = made[k] ? made[k].near : false;
      drop(k);
      if (nMade >= MAX_MADE || nParts + list.length > MAX_PARTS) return;
      var e = { id: id, group: new T.Group(), parts: list.length, boxes: [], x: at.x, y: at.y, z: at.z, place: at.place,
        rot: num(o.rot, -3600, 3600, 0), scale: num(o.scale, 0.1, 20, 1), solid: !!o.solid, spin: num(o.spin, -720, 720, 0), hide: false, near: near, top: 0, tag: null };
      [false, true].forEach(function (glow) {
        var sub = list.filter(function (d) { return d.glow === glow; }); if (!sub.length) return;
        var r = merge(sub), mat = glow ? new T.MeshBasicMaterial({ vertexColors: true }) : new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x1a1a1a });
        var mesh = new T.Mesh(r.geo, mat); mesh.castShadow = !glow; mesh.receiveShadow = !glow; e.group.add(mesh);
        r.boxes.forEach(function (b) { e.boxes.push(b); e.top = Math.max(e.top, b[3]); });
      });
      e.group.userData.game = true; e.group.userData.gid = id;
      made[k] = e; nMade++; nParts += list.length; if (e.solid) nSolid++;
      place(e); m.scene().add(e.group);
      if (typeof o.label === 'string') label(e, o.label);
      m.req();
    }
    // ของที่วางด้วย spawn ก็ขยับ/ให้ไล่ได้เหมือนกัน
    function handle(k) {
      var e = made[k]; if (e) return { e: e, x: e.x, y: e.y, z: e.z, place: e.place, rot: e.rot, apply: function () { e.x = this.x; e.y = this.y; e.z = this.z; e.rot = this.rot; place(e); } };
      var s = x.spawned()[k]; if (!s) return null;
      return { x: s.x / S, y: s.h, z: s.z / S, place: s.place, rot: 0, apply: function () { s.x = this.x * S; s.z = this.z * S; s.h = this.y; s.y = this.y * S + 0.14; s.g.position.set(s.x, s.y, s.z); } };
    }
    function set(id, o) {
      var k = key(id); o = obj(o); if (!k || !o) return;
      var h = handle(k); if (!h) return;
      var e = made[k];
      if (Array.isArray(o.at) || typeof o.place === 'string') {
        var at = anchor(o, h); h.x = at.x; h.y = at.y; h.z = at.z; if (e) e.place = at.place; delete motion[k];
      }
      if (e) {
        if (o.rot !== undefined) { e.rot = num(o.rot, -3600, 3600, e.rot); h.rot = e.rot; }
        if (o.scale !== undefined) { e.scale = num(o.scale, 0.1, 20, e.scale); sizeTag(e); }
        if (o.hide !== undefined) { e.hide = !!o.hide; e.group.visible = !e.hide; }
        if (o.solid !== undefined && !!o.solid !== e.solid) { e.solid = !!o.solid; nSolid += e.solid ? 1 : -1; }
        if (o.spin !== undefined) e.spin = num(o.spin, -720, 720, 0);
        if (o.color !== undefined) { var c = color(o.color, '#ffffff'); e.group.children.forEach(function (ch) { if (ch.isMesh) ch.material.color.set(c); }); }
        if (typeof o.label === 'string') label(e, o.label);
      }
      h.apply(); m.req();
    }
    function move(id, o, sec, loop) {
      var k = key(id); o = obj(o); if (!k || !o) return;
      var h = handle(k); if (!h) return;
      var at = anchor(o, h), rot = num(o.rot, -3600, 3600, h.rot);
      var v = motion[k] || (motion[k] = { follow: 0, tw: null });
      v.follow = 0;
      v.tw = { a: [h.x, h.y, h.z, h.rot], b: [at.x, at.y, at.z, rot], t: 0, dur: num(sec, 0.05, 120, 1), loop: !!loop };
    }
    function follow(id, speed) {
      var k = key(id); if (!k || !handle(k)) return;
      var v = motion[k] || (motion[k] = { follow: 0, tw: null });
      v.follow = num(speed, 0, 12, 0); if (v.follow) v.tw = null;
    }
    function animate(dt) {
      Object.keys(made).forEach(function (k) { var e = made[k]; if (e.spin) { e.rot = (e.rot + e.spin * dt) % 360; e.group.rotation.y = e.rot * RAD; } });
      Object.keys(motion).forEach(function (k) {
        var v = motion[k], h = handle(k); if (!h) { delete motion[k]; return; }
        var ox = h.x, oy = h.y, oz = h.z, done = false;
        if (v.tw) {
          var w = v.tw; w.t += dt / w.dur;
          var u = w.loop ? (w.t % 2 < 1 ? w.t % 2 : 2 - (w.t % 2)) : Math.min(1, w.t);
          h.x = w.a[0] + (w.b[0] - w.a[0]) * u; h.y = w.a[1] + (w.b[1] - w.a[1]) * u; h.z = w.a[2] + (w.b[2] - w.a[2]) * u; h.rot = w.a[3] + (w.b[3] - w.a[3]) * u;
          if (!w.loop && w.t >= 1) done = true;
        } else if (v.follow) {
          var dx = walk.x / S - h.x, dz = walk.z / S - h.z, d = Math.hypot(dx, dz);
          if (d > 0.7) { var go = Math.min(d, v.follow * dt); h.x += dx / d * go; h.z += dz / d * go; h.rot = Math.atan2(dx, dz) / RAD; }
        }
        h.apply();
        if (phys.on === k) {   // ยืนบนแท่นที่ขยับ: ไปด้วยกัน ยกเว้นแท่นพาเข้าตึก (ตัวจะหลุดจากแท่นแทน ไม่ติดในกำแพง)
          phys.f += h.y - oy;
          var cx = walk.x + (h.x - ox) * S, cz = walk.z + (h.z - oz) * S, fl = m.floorAt(cx, cz);
          if (fl !== null) { walk.x = cx; walk.z = cz; walk.y = fl; if (phys.last) { phys.last[0] += h.x - ox; phys.last[1] += h.z - oz; } }
        }
        if (done) { delete motion[k]; if (x.isOn()) x.send('arrive', k.slice(1)); }
      });
    }

    // ---------- การชน กระโดด และยืนบนวัตถุ ----------
    function each(px, pz, r, fn) {   // เรียก fn(วัตถุ, ล่าง, บน) กับทุกชิ้นที่อยู่ใต้/ชนวงรัศมี r ของจุด (เมตร)
      for (var k in made) {
        var e = made[k]; if (!e.solid || e.hide) continue;
        var a = e.rot * RAD, dx = px - e.x, dz = pz - e.z, lx = (dx * Math.cos(a) - dz * Math.sin(a)) / e.scale, lz = (dx * Math.sin(a) + dz * Math.cos(a)) / e.scale, rr = r / e.scale;
        for (var i = 0; i < e.boxes.length; i++) {
          var b = e.boxes[i];
          if (lx > b[0] - rr && lx < b[1] + rr && lz > b[4] - rr && lz < b[5] + rr && fn(k, e.y + b[2] * e.scale, e.y + b[3] * e.scale) === true) return true;
        }
      }
      return false;
    }
    function physics(dt) {
      var gr = walk.y || 0, size = walk.size || 1, R = PLAYER_R * size, H = PLAYER_H * size;
      var up = (phys.grounded ? STEP : 0.15) * Math.max(1, size);   // ก้าวขึ้นขั้นได้เฉพาะตอนเท้าติดพื้น กลางอากาศต้องกระโดดถึงจริง
      var px = walk.x / S, pz = walk.z / S;
      if (phys.f === null) phys.f = gr;
      if (!nSolid && phys.grounded && phys.on === null && !(walk.lift > 0.01)) { phys.f = gr; walk.lift = 0; phys.last = [px, pz]; return; }
      // แนวราบ: ชนแล้วไถลไปตามผนัง แบ่งก้าวย่อยกันวิ่งทะลุ
      if (nSolid && phys.last) {
        var hit = function (qx, qz) { return each(qx, qz, R, function (k, lo, hi) { return hi > phys.f + up && lo < phys.f + H - 0.05; }); };
        var cx = phys.last[0], cz = phys.last[1], dx = px - cx, dz = pz - cz, d = Math.hypot(dx, dz);
        if (d > 1e-4 && d < 8 && !hit(cx, cz)) {
          var n = Math.ceil(d / 0.25);
          for (var i = 0; i < n; i++) {
            var nx = cx + dx / n, nz = cz + dz / n;
            if (!hit(nx, nz)) { cx = nx; cz = nz; } else if (!hit(nx, cz)) cx = nx; else if (!hit(cx, nz)) cz = nz;
          }
          px = cx; pz = cz; walk.x = px * S; walk.z = pz * S;
        }
      }
      // แนวตั้ง
      var sup = gr, on = null;
      each(px, pz, R * 0.6, function (k, lo, hi) { if (hi <= phys.f + up && hi > sup) { sup = hi; on = k; } });
      if (phys.grounded && phys.vy <= 0 && phys.on === null && on === null) phys.f = gr;   // เดินบนพื้นปกติ ตามความสูงพื้น
      else if (phys.grounded && phys.vy <= 0 && phys.f - sup <= up) { phys.f = sup; phys.on = on; }
      else {
        phys.grounded = false; phys.on = null;
        phys.vy = Math.max(-30, phys.vy - GRAV * grav * dt);
        var nf = phys.f + phys.vy * dt;
        if (phys.vy > 0) each(px, pz, R * 0.6, function (k, lo) { if (lo >= phys.f + H - 0.1 && lo < nf + H) { nf = lo - H; phys.vy = 0; } });
        if (phys.vy <= 0 && nf <= sup) { phys.f = sup; phys.vy = 0; phys.grounded = true; phys.on = on; }
        else phys.f = nf;
      }
      walk.lift = phys.f - gr; phys.last = [px, pz];
    }
    function jump() {
      if (!jumpH || !x.isOn() || !phys.grounded) return;
      phys.vy = Math.sqrt(2 * GRAV * grav * jumpH); phys.grounded = false; phys.on = null;
    }
    walk.hook = function (dt) { animate(dt); physics(dt); };

    // ---------- ปุ่มบนจอ ----------
    function button(id, text) {
      var k = key(id); if (!k) return;
      var t = x.text(text, 16), b = buttons[k];
      if (!t) { if (b) { b.remove(); delete buttons[k]; nBtn--; } return; }
      if (!b) {
        if (nBtn >= MAX_BTN) return;
        b = buttons[k] = document.createElement('button'); b.type = 'button'; nBtn++;
        b.style.cssText = 'min-width:64px;min-height:52px;padding:0 18px;border:0;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;font:inherit;font-weight:700;font-size:15px;touch-action:manipulation';
        b.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); ev.preventDefault(); if (x.isOn()) x.send('button', id); });
        bar.appendChild(b);
      }
      b.textContent = t;
    }
    var jumpBtn = null;
    function jumpButton(on) {
      if (on && !jumpBtn) {
        jumpBtn = document.createElement('button'); jumpBtn.type = 'button'; jumpBtn.textContent = 'กระโดด';
        jumpBtn.style.cssText = 'width:72px;height:72px;border:0;border-radius:50%;background:rgba(37,99,235,.92);color:#fff;font:inherit;font-weight:700;font-size:14px;touch-action:manipulation';
        jumpBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); ev.preventDefault(); jump(); });
        bar.appendChild(jumpBtn);
      } else if (!on && jumpBtn) { jumpBtn.remove(); jumpBtn = null; }
    }
    g.addEventListener('keydown', function (ev) { if (ev.code === 'Space' && jumpH && x.isOn()) { ev.preventDefault(); if (!ev.repeat) jump(); } });

    // ---------- แตะวัตถุหรือพื้น ----------
    var down = null, rc = new T.Raycaster(), stage = document.getElementById('stage');
    stage.addEventListener('pointerdown', function (ev) { down = ev.target.tagName === 'BUTTON' || ev.target.closest('#mgBox,#mgAsk') ? null : { x: ev.clientX, y: ev.clientY, t: Date.now() }; }, true);
    stage.addEventListener('pointerup', function (ev) {
      var d = down; down = null;
      if (!d || !x.isOn() || Date.now() - d.t > 400 || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 10) return;
      var cam = m.cam && m.cam(); if (!cam) return;
      var r = stage.getBoundingClientRect();
      rc.setFromCamera({ x: (ev.clientX - r.left) / r.width * 2 - 1, y: -((ev.clientY - r.top) / r.height) * 2 + 1 }, cam);
      var list = [], spawned = x.spawned();
      Object.keys(made).forEach(function (k) { if (!made[k].hide) list.push(made[k].group); });
      Object.keys(spawned).forEach(function (k) { list.push(spawned[k].g); });
      var hit = rc.intersectObjects(list, true)[0], id = null, at = hit && hit.point;
      for (var o = hit && hit.object; o; o = o.parent) if (o.userData.gid !== undefined) { id = o.userData.gid; break; }
      if (!at) at = rc.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -(walk.y || 0) * S), new T.Vector3());
      if (!at) return;
      x.send('tap', { id: id, x: Math.round(at.x / S * 10) / 10, z: Math.round(at.z / S * 10) / 10 });
    }, true);

    // ---------- โลก: ท้องฟ้า หมอก แสง พื้น ฉากว่าง ----------
    function dirty() { if (g.CKMood) g.CKMood.dirty = true; }
    function skyTexture(list) {
      var cv = document.createElement('canvas'); cv.width = 16; cv.height = 256;
      var c = cv.getContext('2d'), l = c.createLinearGradient(0, 0, 0, 256);
      list.forEach(function (col, i) { l.addColorStop(list.length > 1 ? i / (list.length - 1) * 0.65 : 0, col); });
      c.fillStyle = l; c.fillRect(0, 0, 16, 256);
      return new T.CanvasTexture(cv);
    }
    function setGround(col) {
      if (!col) { if (ground) { m.scene().remove(ground); ground.geometry.dispose(); ground.material.dispose(); ground = null; } return; }
      if (!ground) {
        ground = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshLambertMaterial({ color: col })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.004;
        ground.receiveShadow = true; ground.userData.game = true; m.scene().add(ground);
      }
      ground.material.color.set(col);
    }
    function unhide() { hidden.forEach(function (o) { o.visible = true; }); hidden = []; }
    function rehide() {   // ฉากว่าง: ซ่อนทุกอย่างของแผนที่ (โมเดลที่โหลดตามมาทีหลังก็ซ่อนด้วย)
      var scene = m.scene();
      scene.children.forEach(function (o) {
        if (o.isLight || o.userData.game || o.userData.ck || o.userData.placed || o === walk.body || !o.visible) return;   // placed = ของที่ผู้สร้างเกมปั้นวางไว้
        o.visible = false; hidden.push(o);
      });
    }
    function flags() {
      var anyHid = !!world.empty;
      Object.keys(moved).forEach(function (k) { if (moved[k].hide) anyHid = true; });
      walk.hid = anyHid; walk.free = !!world.empty; walk.nolabels = !!world.empty || world.labels === false;
      var mini = document.getElementById('mini'); if (mini) mini.style.visibility = world.empty || world.map === false ? 'hidden' : '';
    }
    function setWorld(o) {
      o = obj(o); if (!o) return;
      if (o.sky !== undefined) {
        var list = (Array.isArray(o.sky) ? o.sky : [o.sky]).slice(0, 4).map(function (c) { return color(c, null); }).filter(Boolean);
        if (world.sky) world.sky.tex.dispose();
        world.sky = list.length ? { tex: skyTexture(list), horizon: list[list.length - 1] } : null; dirty();
      }
      if (o.fog !== undefined) {
        var f = obj(o.fog);
        world.fog = f ? { c: color(f.color, '#cbd5e1'), near: num(f.near, 1, 2000, 40), far: num(f.far, 5, 4000, 400) } : o.fog === false ? { off: true } : null; dirty();
      }
      if (o.light !== undefined) { world.light = typeof o.light === 'number' ? num(o.light, 0.15, 2.5, 1) : null; dirty(); }
      if (o.sun !== undefined) { world.sun = color(o.sun, null); dirty(); }
      if (o.ground !== undefined) setGround(color(o.ground, null));
      if (o.empty !== undefined) { world.empty = !!o.empty; unhide(); if (world.empty) { rehide(); if (!ground) setGround('#64748b'); } }
      if (o.trees !== undefined && m.trees()) { var tr = m.trees(); [tr.crown, tr.cone, tr.trunk].forEach(function (t) { t.visible = !!o.trees; }); world.noTrees = !o.trees; }
      if (o.labels !== undefined) world.labels = !!o.labels;
      if (o.map !== undefined) world.map = !!o.map;
      flags(); m.req();
    }
    function paint(scene, hemi, sun) {
      if (world.sky) { scene.background = world.sky.tex; scene.fog.color.set(world.sky.horizon); }
      if (world.fog) { if (world.fog.off) { scene.fog.near = 1e4; scene.fog.far = 2e4; } else { scene.fog.color.set(world.fog.c); scene.fog.near = world.fog.near * S; scene.fog.far = world.fog.far * S; } }
      if (world.light != null) { hemi.intensity = 0.8 * world.light; sun.intensity = 0.8 * world.light; }
      if (world.sun) sun.color.set(world.sun);
    }

    // ---------- ตึกของจริง: ซ่อน ย้าย หมุน ย่อขยาย ลอยขึ้น ----------
    function applyBuilding(b) {
      var c = b.c, v = b.cur, gp = m.groups[c.k];
      c.x = b.x0 + v.dx; c.z = b.z0 + v.dz; c.r = b.r0 - v.rot;
      gp.position.set(c.x * S, v.up * S, c.z * S); gp.rotation.y = -c.r * RAD; gp.scale.setScalar(v.scale); gp.visible = !b.hide; gp.updateMatrixWorld(true);
      c.hid = b.hide; c.nohit = b.hide || v.up > 2; c.moved = !!(v.dx || v.dz || v.up || v.rot || v.scale !== 1);
    }
    function building(pid, o, sec) {
      o = obj(o); if (!o || typeof pid !== 'string' || !own(places, pid)) return;
      var c = places[pid]; if (!c.k || !m.groups[c.k]) return;
      var b = moved[c.k] || (moved[c.k] = { c: c, x0: c.x, z0: c.z, r0: c.r, hide: false, tw: null, cur: { dx: 0, up: 0, dz: 0, rot: 0, scale: 1 } });
      var v = b.cur, at = Array.isArray(o.at) ? o.at : [];
      var to = { dx: num(at[0], -300, 300, v.dx), up: num(at[1], 0, 100, v.up), dz: num(at[2], -300, 300, v.dz), rot: num(o.rot, -3600, 3600, v.rot), scale: num(o.scale, 0.2, 4, v.scale) };
      if (o.hide !== undefined) b.hide = !!o.hide;
      var dur = num(sec, 0, 120, 0);
      if (dur) b.tw = { a: { dx: v.dx, up: v.up, dz: v.dz, rot: v.rot, scale: v.scale }, b: to, t: 0, dur: dur };
      else { b.tw = null; b.cur = to; }
      applyBuilding(b); flags(); unstick(); m.req();
    }
    function unstick() {   // ตึกที่ย้าย/ขยายมาทับตัวผู้เล่น: พาออกไปจุดว่างใกล้สุด
      if (!x.isOn() || m.floorAt(walk.x, walk.z) !== null) return;
      var p = x.free(walk.x, walk.z); if (!p) return;
      walk.x = p[0]; walk.z = p[1]; walk.y = p[2]; walk.yv = p[2]; walk.snap = true; phys.f = null; phys.last = null;
    }
    function restoreBuildings() {
      Object.keys(moved).forEach(function (k) { var b = moved[k]; b.cur = { dx: 0, up: 0, dz: 0, rot: 0, scale: 1 }; b.hide = false; applyBuilding(b); });
      moved = {};
    }

    // ---------- ตัวผู้เล่น ----------
    // จุดเกิด/จุดเซฟ: ย้ายผู้เล่นไปสถานที่ (+ระยะ at) และเลือกทิศที่หันได้ (face = ชื่อสถานที่ หรือองศา 0 = +z, 90 = +x)
    function teleport(to) {
      to = obj(to); if (!to) return;
      var spot = own(to, 'place') || Array.isArray(to.at), face = to.face;
      if (spot) {
        var pid = own(to, 'place') ? to.place : 'marble'; if (typeof pid !== 'string' || !own(places, pid)) return;
        var c = places[pid], at = Array.isArray(to.at) ? to.at : [];
        if (!Array.isArray(to.at) && own(FRONT, pid) && !world.empty && !c.hid) {   // สั่งแค่ชื่ออาคารเรียน: เกิดหน้าตึก หันเข้าตึก (กลางตึกเป็นใต้ถุน หันชนผนัง)
          var fr = FRONT[pid], side = Math.abs(c.r) === 90;
          at = [fr[0] * ((side ? c.w : c.l) / 2 + fr[2]), 0, fr[1] * ((side ? c.l : c.w) / 2 + fr[2])];
          if (face === undefined) face = pid;
        }
        var p = x.free((c.x + num(at[0], -300, 300, 0)) * S, (c.z + num(at[2], -300, 300, 0)) * S); if (!p) return;
        var size = walk.size || 1, px = p[0] / S, pz = p[1] / S, feet = p[2] + num(at[1], 0, 200, 0);
        for (var n = 0; n < 6; n++) {   // จุดนั้นมีแท่นของเกมอยู่: ขึ้นไปยืนข้างบน ไม่เกิดจมอยู่ข้างใน
          var top = feet;
          each(px, pz, PLAYER_R * size * 0.6, function (k, lo, hi) { if (lo < feet + PLAYER_H * size - 0.05 && hi > top) top = hi; });
          if (top <= feet + 0.01) break;
          feet = top;
        }
        walk.x = p[0]; walk.z = p[1]; walk.y = p[2]; walk.yv = p[2]; walk.snap = true;
        phys.f = feet; phys.vy = 0; phys.on = null; phys.grounded = feet <= p[2] + 0.01; phys.last = [px, pz]; walk.lift = feet - p[2];
      }
      var f = face, a = null;
      if (typeof f === 'number' && isFinite(f)) a = num(f, -3600, 3600, 0) * RAD;
      else if (typeof f === 'string' && own(places, f)) { var dx = places[f].x * S - walk.x, dz = places[f].z * S - walk.z; if (dx || dz) a = Math.atan2(dx, dz); }
      if (a !== null) { walk.h = walk.bh = a; walk.snap = true; }
      if (spot) x.jumped();
    }
    // คำสั่งย้ายใน 'start' รอให้เกมตั้งฉากเสร็จก่อน (ซ่อนตึก/สร้างแท่น) ค่อยย้าย ลำดับคำสั่งจึงไม่มีผล
    function begin() { var q = pending; pending = []; q.forEach(teleport); }
    function player(o) {
      o = obj(o); if (!o) return;
      if (o.speed !== undefined) walk.spd = num(o.speed, 0, 5, 1) || 0.0001;
      if (o.jump !== undefined) { jumpH = num(o.jump, 0, 15, 0); jumpButton(!!jumpH); }
      if (o.gravity !== undefined) grav = num(o.gravity, 0.1, 3, 1);
      if (o.size !== undefined) { walk.size = num(o.size, 0.25, 6, 1); if (walk.body) walk.body.scale.setScalar(walk.size); walk.snap = true; }
      if (o.cam !== undefined) walk.camd = o.cam === null ? 0 : num(o.cam, 1.5, 80, 9.5) * S;
      if (o.eye !== undefined) { if (eye0 === null) eye0 = walk.eye; walk.eye = !!o.eye; }
      if (o.to !== undefined) { if (x.starting()) { pending.push(o.to); if (pending.length > 4) pending.shift(); } else teleport(o.to); }
      m.req();
    }

    // ---------- วนทุกเฟรม / ล้าง ----------
    function step(dt) {
      if (world.empty) { hideT -= dt; if (hideT <= 0) { hideT = 0.5; rehide(); } }
      Object.keys(moved).forEach(function (k) {
        var b = moved[k], w = b.tw; if (!w) return;
        w.t += dt / w.dur; var u = Math.min(1, w.t);
        ['dx', 'up', 'dz', 'rot', 'scale'].forEach(function (n) { b.cur[n] = w.a[n] + (w.b[n] - w.a[n]) * u; });
        applyBuilding(b); if (u >= 1) { b.tw = null; unstick(); }
      });
      if (!x.isOn() || x.starting()) return;   // ยังตั้งฉากไม่เสร็จ (อาจยังไม่ได้ย้ายไปจุดเกิด)
      var size = walk.size || 1, f = (walk.y || 0) + (walk.lift || 0), px = walk.x / S, pz = walk.z / S;
      Object.keys(made).forEach(function (k) {
        var e = made[k]; if (!e) return;
        var near = false;
        if (!e.hide) {
          var a = e.rot * RAD, dx = px - e.x, dz = pz - e.z, lx = (dx * Math.cos(a) - dz * Math.sin(a)) / e.scale, lz = (dx * Math.sin(a) + dz * Math.cos(a)) / e.scale, r = (PLAYER_R * size + 0.3) / e.scale;
          for (var i = 0; i < e.boxes.length && !near; i++) {
            var b = e.boxes[i], lo = e.y + b[2] * e.scale, hi = e.y + b[3] * e.scale;
            near = lx > b[0] - r && lx < b[1] + r && lz > b[4] - r && lz < b[5] + r && hi + 0.25 >= f && lo <= f + PLAYER_H * size;
          }
        }
        if (near && !e.near) x.send('touch', e.id);
        e.near = near;
      });
    }
    // จบเกม: เก็บวัตถุ ปุ่ม และคืนค่าตัวผู้เล่น (โลกกับตึกคงไว้จนกว่าจะเริ่มใหม่)
    function stop() {
      Object.keys(made).forEach(drop); motion = {};
      Object.keys(buttons).forEach(function (k) { buttons[k].remove(); }); buttons = {}; nBtn = 0; jumpButton(false);
      pending = []; jumpH = 0; grav = 1; walk.spd = 0; walk.camd = 0; walk.lift = 0; walk.size = 0; if (walk.body) walk.body.scale.setScalar(1);
      if (eye0 !== null) { walk.eye = eye0; eye0 = null; }
      phys.f = null; phys.vy = 0; phys.grounded = true; phys.on = null; phys.last = null;
    }
    function reset() {
      stop(); restoreBuildings(); unhide(); setGround(null);
      if (world.sky) world.sky.tex.dispose();
      if (world.noTrees && m.trees()) { var tr = m.trees(); [tr.crown, tr.cone, tr.trunk].forEach(function (t) { t.visible = true; }); }
      world = {}; flags(); dirty(); m.req();
    }

    var api = {
      make: make, set: set, move: move, follow: follow, world: setWorld, building: building, player: player, button: button,
      remove: function (id) { var k = key(id); if (k) { drop(k); delete motion[k]; } },
      step: step, stop: stop, reset: reset, paint: paint, begin: begin,
      debug: function () { return { made: nMade, parts: nParts, solid: nSolid, buttons: nBtn, jump: jumpH, feet: (walk.y || 0) + (walk.lift || 0), grounded: phys.grounded, empty: !!world.empty, moved: Object.keys(moved), at: [Math.round(walk.x / S * 10) / 10, Math.round(walk.z / S * 10) / 10] }; }
    };
    g.CKWorld.paint = paint;
    return api;
  }

  g.CKWorld = { create: create, paint: null, parts: parseParts, merge: merge };   // parts/merge: หน้าสร้างแมพ (studio.js) วาดของให้ตรงกับตอนเล่น
})(window);
