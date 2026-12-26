// บรรยากาศในเกมแผนที่: โค้ดเกมสั่ง CKMap.mood('sunset'|'night'|'ghost'|'rain'|'lantern'|'')
// map.html เรียก CKMood.apply() หลัง paint() ทุกเฟรม จึงทับแสง ท้องฟ้า และหมอกได้
(function (g) {
  'use strict';
  var T = g.THREE, name = '', M = null, group = null, home = null, changed = 0;
  var MOODS = {
    sunset: { dark: false, sky: ['#5b6fb5', '#f0906a', '#ffd9a0'], fog: [0xf2b583, 9, 60], hemi: [0xffd2a8, 0x6b4a55, 0.55], sun: [0xff9a45, 1.15], dir: [-9, 3.2, 3] },
    night:  { dark: true,  sky: ['#050a1c', '#0f1c3d', '#24335c'], fog: [0x182650, 10, 60], hemi: [0x93a8e6, 0x2a3140, 0.8], sun: [0xb6c8ff, 0.55], dir: [4, 9, -3] },
    ghost:  { dark: true,  sky: ['#121a18', '#2a3b36', '#52665c'], fog: [0x4b5f56, 0.8, 9], hemi: [0x9fc7b0, 0x1d2620, 0.55], sun: [0x8fd6b0, 0.22], dir: [3, 8, 4] },
    lantern: { dark: true, sky: ['#1b1440', '#4a2f6b', '#c9707a'], fog: [0x3a2a55, 10, 60], hemi: [0xc9a8e6, 0x3a2a40, 0.85], sun: [0xffb08a, 0.5], dir: [-8, 3, 4] },
    rain:   { dark: false, sky: ['#4a5563', '#6f7b8a', '#9aa5b1'], fog: [0x8b96a3, 3, 26], hemi: [0xc3d0de, 0x4a5058, 0.62], sun: [0xbfcbd8, 0.2], dir: [2, 10, 2] }
  };
  function tex(w, h, paint) { var c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); return new T.CanvasTexture(c); }
  function soft(rgb) { return tex(64, 64, function (x) { var r = x.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(' + rgb + ',1)'); r.addColorStop(1, 'rgba(' + rgb + ',0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64); }); }
  function rnd(a) { return (Math.random() - 0.5) * a; }
  // โคมลอย 1 ดวง: ตัวโคมกับแสงรอบๆ วาดรวมในภาพเดียว
  function lanternTex() {
    return tex(64, 64, function (x) {
      var r = x.createRadialGradient(32, 34, 4, 32, 34, 30); r.addColorStop(0, 'rgba(255,170,70,.75)'); r.addColorStop(1, 'rgba(255,170,70,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64);
      var b = x.createLinearGradient(0, 18, 0, 48); b.addColorStop(0, '#ffb347'); b.addColorStop(1, '#fff0c2'); x.fillStyle = b;
      x.beginPath(); x.moveTo(24, 22); x.quadraticCurveTo(32, 14, 40, 22); x.lineTo(37, 46); x.lineTo(27, 46); x.closePath(); x.fill();
    });
  }

  var sky = null, lantern, motes, rain, mists = [], flyers = [], last = 0, t = 0;
  // ของทั้งหมดของบรรยากาศอยู่ในกลุ่มเดียว เปลี่ยนแบบแล้วลบทิ้งได้หมด
  function clear() {
    if (!group) return;
    group.traverse(function (o) { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    if (group.parent) group.parent.remove(group);
    if (sky) sky.dispose();
    group = sky = lantern = motes = rain = null; mists = []; flyers = [];
  }
  function cloud(scene, count, size, color, additive, box, y0, y1) {
    var pos = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) { pos[i * 3] = rnd(box); pos[i * 3 + 1] = y0 + Math.random() * (y1 - y0); pos[i * 3 + 2] = rnd(box); }
    var geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    var p = new T.Points(geo, new T.PointsMaterial({ size: size, map: soft(color), transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending }));
    p.frustumCulled = false; p.userData = { base: pos.slice(), box: box }; scene.add(p); return p;
  }
  function build(world) {
    var scene = group = new T.Group(); group.userData.ck = true; world.add(group);
    sky = tex(16, 256, function (x) { var l = x.createLinearGradient(0, 0, 0, 256); M.sky.forEach(function (c, i) { l.addColorStop(i * 0.3, c); }); x.fillStyle = l; x.fillRect(0, 0, 16, 256); });
    if (name === 'sunset') motes = cloud(scene, 180, 0.035, '255,214,150', true, 4, 0.05, 0.9);
    if (name === 'night') {
      lantern = new T.PointLight(0xffb864, 1.5, 2.6, 2); scene.add(lantern);
      motes = cloud(scene, 70, 0.06, '210,255,120', true, 5, 0.08, 0.6);
      // เสาไฟรอบลานหินอ่อน: แสงจริงแค่ 4 ดวง ที่เหลือเป็นแสงเรือง (เบาเครื่อง)
      var glow = soft('255,205,120'), pole = new T.MeshLambertMaterial({ color: 0x2b3140 });
      [[-0.2, -3.2], [2.9, -3.2], [-0.2, -1.5], [2.9, -1.5]].forEach(function (p) {
        var post = new T.Mesh(new T.CylinderGeometry(0.012, 0.018, 0.45, 8), pole); post.position.set(p[0], 0.225, p[1]); scene.add(post);
        var halo = new T.Sprite(new T.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); halo.scale.set(0.4, 0.4, 1); halo.position.set(p[0], 0.47, p[1]); scene.add(halo);
        var light = new T.PointLight(0xffc477, 1.1, 2.4, 2); light.position.set(p[0], 0.45, p[1]); scene.add(light);
      });
    }
    if (name === 'ghost') {
      lantern = new T.PointLight(0xc8ffe0, 0.8, 1.8, 2); scene.add(lantern);
      var m = soft('190,225,205');
      for (var i = 0; i < 46; i++) {
        var s = new T.Sprite(new T.SpriteMaterial({ map: m, transparent: true, opacity: 0.16 + Math.random() * 0.14, depthWrite: false }));
        s.scale.set(1.2 + Math.random(), 0.35 + Math.random() * 0.25, 1);
        s.userData = { x: rnd(9), z: rnd(9), y: 0.04 + Math.random() * 0.18, v: 0.08 + Math.random() * 0.14, k: Math.random() * 6 };
        scene.add(s); mists.push(s);
      }
    }
    if (name === 'lantern') {
      var lm = new T.SpriteMaterial({ map: lanternTex(), transparent: true, depthWrite: false });
      for (var q = 0; q < 46; q++) {
        var f = new T.Sprite(lm), size = 0.13 + Math.random() * 0.1; f.scale.set(size, size, 1);
        f.userData = { x: rnd(10), z: rnd(10), y: 0.2 + Math.random() * 2.2, v: 0.03 + Math.random() * 0.05, k: Math.random() * 6 };
        scene.add(f); flyers.push(f);
      }
    }
    if (name === 'rain') {
      var n = 900, a = new Float32Array(n * 6);
      for (var j = 0; j < n; j++) { var x = rnd(6), y = Math.random() * 2.5, z = rnd(6); a.set([x, y, z, x + 0.012, y + 0.12, z], j * 6); }
      var geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(a, 3));
      rain = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xdbe7f5, transparent: true, opacity: 0.55 })); rain.frustumCulled = false; scene.add(rain);
    }
  }

  g.CKMood = {
    dark: null, dirty: false,   // map.html อ่านสองค่านี้ใน paint()
    set: function (n) {
      n = Object.prototype.hasOwnProperty.call(MOODS, n) ? n : '';
      if (n === name) return true;
      if (n && Date.now() - changed < 1000) return false;   // กันเกมสลับถี่จนเครื่องค้าง
      changed = Date.now(); clear(); name = n; M = n ? MOODS[n] : null;
      this.dark = M ? M.dark : null; this.dirty = true;
      return true;
    },
    // เริ่มเกมใหม่: ล้างทันทีโดยไม่นับเป็นการสลับ เกมจะสั่งบรรยากาศตอนเริ่มได้เลย
    reset: function () {
      changed = 0;
      if (!name) return;
      clear(); name = ''; M = null; this.dark = null; this.dirty = true;
    },
    apply: function (scene, hemi, sun, walk, view) {
      if (!home) home = sun.position.clone().sub(sun.target.position);
      if (!M) { sun.position.copy(sun.target.position).add(home); return; }
      if (!group) build(scene);
      var now = performance.now(), dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; t += dt;
      scene.background = sky; scene.fog.color.setHex(M.fog[0]);
      if (view !== 'map') { scene.fog.near = M.fog[1]; scene.fog.far = M.fog[2]; }
      hemi.color.setHex(M.hemi[0]); hemi.groundColor.setHex(M.hemi[1]); hemi.intensity = M.hemi[2];
      sun.color.setHex(M.sun[0]); sun.intensity = M.sun[1];
      var far = sun.position.distanceTo(sun.target.position) || 20, d = new T.Vector3(M.dir[0], M.dir[1], M.dir[2]).normalize().multiplyScalar(far);
      sun.position.copy(sun.target.position).add(d);
      var px = walk.x, py = ((walk.y || 0) + (walk.lift || 0)) * 0.1, pz = walk.z;   // walk.y เป็นเมตร ฉากใช้ 1 หน่วย = 10 ม.
      if (lantern) lantern.position.set(px, py + 0.28, pz);
      if (motes) {
        var p = motes.geometry.attributes.position, b = motes.userData.base, box = motes.userData.box;
        var wrap = function (v, c) { return c + (((v - c) % box) + box * 1.5) % box - box / 2; };
        for (var i = 0; i < p.count; i++) p.setXYZ(i, wrap(b[i * 3] + Math.sin(t * 0.5 + i) * 0.12, px), b[i * 3 + 1] + Math.sin(t * 0.9 + i * 2) * 0.05, wrap(b[i * 3 + 2] + Math.cos(t * 0.4 + i) * 0.12, pz));
        p.needsUpdate = true;
        if (name === 'night') motes.material.opacity = 0.6 + Math.sin(t * 3) * 0.3;
      }
      mists.forEach(function (s) {
        var u = s.userData; u.x += u.v * dt; if (u.x > 4.5) u.x -= 9;
        s.position.set(px + u.x, py + u.y + Math.sin(t * 0.7 + u.k) * 0.03, pz + u.z);
      });
      flyers.forEach(function (f) {   // โคมลอยขึ้นช้าๆ และวนอยู่รอบผู้เล่น
        var u = f.userData; u.y += u.v * dt; if (u.y > 2.4) u.y = 0.2;
        var dx = (((u.x - px) % 10) + 15) % 10 - 5, dz = (((u.z - pz) % 10) + 15) % 10 - 5;
        f.position.set(px + dx + Math.sin(t * 0.4 + u.k) * 0.05, py + u.y, pz + dz);
      });
      if (rain) {
        var q = rain.geometry.attributes.position;
        for (var k = 0; k < q.count; k += 2) { var y = q.getY(k) - dt * 3.6; if (y < 0) y += 2.5; q.setY(k, y); q.setY(k + 1, y + 0.12); }
        q.needsUpdate = true; rain.position.set(px, py, pz);
      }
    }
  };
})(window);
