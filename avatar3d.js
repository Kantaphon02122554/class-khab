// ตัวละคร 3 มิติสไตล์อนิเมะ (ชาย/หญิง) สร้างจากโค้ดล้วน ไม่ต้องโหลดโมเดล · ใช้กับ three.js r128
// CKAvatar3D.make(THREE, { g: 'm' | 'f', c: '#2563eb' }) → { root, update(dt, move) }
//   root  = กลุ่มตัวละคร สูงราว 1.75 หน่วย (เท้าอยู่ที่ y = 0 หันหน้าไปทาง +z) ย่อ/ขยายเองตามฉาก
//   move  = 0 (ยืน) ถึง 1 (เดินเต็มที่) · ท่ายืนหายใจ/แกว่งแขนเบาๆ ท่าเดินสลับแขนขา ผมยาวพลิ้วตาม
// แต่งตัวออกแบบเอง (ไม่ได้ลอกตัวละครจากเกมไหน) · สี c = สีประจำตัวของผู้เล่น ใช้กับผ้าพันคอ/โบว์และขอบชุด
(function (g) {
  var GRAD = null;
  function toonGrad(T) {   // แสงเงา 3 ระดับแบบการ์ตูน
    if (GRAD) return GRAD;
    var d = new Uint8Array([40, 40, 40, 255, 110, 110, 110, 255, 155, 155, 155, 255]);
    GRAD = new T.DataTexture(d, 3, 1, T.RGBAFormat); GRAD.minFilter = GRAD.magFilter = T.NearestFilter; GRAD.generateMipmaps = false; GRAD.needsUpdate = true;
    return GRAD;
  }
  function shade(hex, k) {   // k > 0 สว่างขึ้น k < 0 เข้มขึ้น
    var c = parseInt(hex.slice(1), 16), r = c >> 16, gg = (c >> 8) & 255, b = c & 255, f = function (v) { return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)); };
    return (f(r) << 16) | (f(gg) << 8) | f(b);
  }
  function faceTex(T, o) {   // ลายหน้าบนทรงกลมของหัว: กลางหน้าอยู่ที่ u = 0.25 (ทิศ +z)
    var W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d');
    x.fillStyle = o.skin; x.fillRect(0, 0, W, H);
    var cx = 128, ey = 146, dx = 30;
    // แก้มแดง
    [-1, 1].forEach(function (s) { var gr = x.createRadialGradient(cx + s * 40, ey + 30, 0, cx + s * 40, ey + 30, 18); gr.addColorStop(0, 'rgba(255,120,130,.45)'); gr.addColorStop(1, 'rgba(255,120,130,0)'); x.fillStyle = gr; x.fillRect(cx + s * 40 - 20, ey + 10, 40, 40); });
    [-1, 1].forEach(function (s) {
      var ex = cx + s * dx, ew = o.f ? 15 : 14, eh = o.f ? 21 : 18;
      // ตาขาว + ม่านตาไล่สี + รูม่านตา + จุดวาว
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(ex, ey, ew, eh, 0, 0, Math.PI * 2); x.fill();
      var gi = x.createLinearGradient(0, ey - eh, 0, ey + eh); gi.addColorStop(0, o.eyeD); gi.addColorStop(1, o.eye);
      x.fillStyle = gi; x.beginPath(); x.ellipse(ex + s * 1, ey + 2, ew * 0.78, eh * 0.86, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(20,10,30,.85)'; x.beginPath(); x.ellipse(ex + s * 1, ey + 3, ew * 0.36, eh * 0.42, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(ex - 4, ey - 6, 4, 5, 0, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(ex + 4, ey + 8, 2, 0, Math.PI * 2); x.fill();
      // เส้นขอบตาบน (หญิงมีหางตา) + คิ้ว
      x.strokeStyle = '#2a1a22'; x.lineCap = 'round'; x.lineWidth = o.f ? 5 : 4;
      x.beginPath(); x.ellipse(ex, ey + 2, ew + 1, eh + 1, 0, Math.PI * 1.08, Math.PI * 1.92); x.stroke();
      if (o.f) { x.lineWidth = 3; x.beginPath(); x.moveTo(ex + s * (ew + 1), ey - 4); x.lineTo(ex + s * (ew + 6), ey - 9); x.stroke(); }
      x.strokeStyle = o.brow; x.lineWidth = o.f ? 2.5 : 3.5; x.beginPath();
      x.moveTo(ex - s * 9, ey - eh - (o.f ? 9 : 7)); x.quadraticCurveTo(ex + s * 2, ey - eh - (o.f ? 14 : 11), ex + s * 13, ey - eh - (o.f ? 9 : 10)); x.stroke();
    });
    // จมูกเล็ก + ปาก
    x.strokeStyle = 'rgba(150,80,70,.6)'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx + 1, ey + 22); x.lineTo(cx - 1, ey + 26); x.stroke();
    x.strokeStyle = '#8a3b3b'; x.lineWidth = 2.5; x.beginPath();
    if (o.f) { x.moveTo(cx - 6, ey + 36); x.quadraticCurveTo(cx, ey + 41, cx + 6, ey + 36); } else { x.moveTo(cx - 7, ey + 36); x.quadraticCurveTo(cx, ey + 39, cx + 7, ey + 35); }
    x.stroke();
    var t = new T.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  function make(T, opt) {
    opt = opt || {};
    var F = opt.g === 'f', acc = /^#[0-9a-f]{6}$/i.test(opt.c || '') ? opt.c : (F ? '#8b5cf6' : '#2563eb');
    var LIT = opt.lit || 0.86, outline = opt.outline !== false, GR = toonGrad(T), mats = {}, parts = [];
    var P = F ? {   // จานสีตัวละครหญิง: ผมม่วงเข้มยาว เสื้อคลุมสั้นสีขาวเทา กระโปรงบาน ถุงน่องกรมท่า
      skin: '#fde3d3', hair: '#3b2a5c', hairHi: '#5b4790', eye: '#a78bfa', eyeD: '#4c2a85', brow: '#2f2147',
      top: '#eef0f6', top2: '#c9cfdc', pants: '#1f2a4a', shoe: '#f4f4f7', trim: acc, belt: '#3a3550'
    } : {           // ชาย: ผมส้มทองชี้ๆ เสื้อแขนกุดสีกรม ผ้าพันคอสีประจำตัว กางเกงดำ บูตยาวขลิบทอง
      skin: '#f6d6bf', hair: '#d98a3d', hairHi: '#f0b066', eye: '#f4b63f', eyeD: '#9a5a12', brow: '#8a4f1c',
      top: '#232a3d', top2: '#3a4258', pants: '#1d1f29', shoe: '#2b2420', trim: acc, belt: '#6b4428', gold: '#d9b25c'
    };
    function mat(hex, extra) {
      var k = String(hex) + (extra ? JSON.stringify(Object.keys(extra)) : '');
      if (!extra && mats[k]) return mats[k];
      var m = new T.MeshToonMaterial(Object.assign({ color: new T.Color(extra && extra.map ? '#ffffff' : hex).multiplyScalar(LIT), gradientMap: GR }, extra || {}));
      if (!extra) mats[k] = m; return m;
    }
    var OL = new T.MeshBasicMaterial({ color: 0x1b1622, side: T.BackSide });
    function add(parent, geo, m, x, y, z, ol) {
      var me = new T.Mesh(geo, m); me.position.set(x || 0, y || 0, z || 0); me.castShadow = true; parent.add(me); parts.push(me);
      if (outline && ol !== 0) { var o = new T.Mesh(geo, OL); o.scale.setScalar(1 + (ol || 0.06)); me.add(o); }
      return me;
    }
    function node(parent, x, y, z) { var n = new T.Group(); n.position.set(x || 0, y || 0, z || 0); parent.add(n); return n; }
    var sph = function (r, ws, hs) { return new T.SphereGeometry(r, ws || 20, hs || 14); };
    var cyl = function (a, b, h, s) { return new T.CylinderGeometry(a, b, h, s || 14); };

    var root = new T.Group(), hips = node(root, 0, 0.86, 0);
    // ---------- ลำตัว ----------
    var torso = node(hips, 0, 0, 0);
    var chest = add(torso, cyl(F ? 0.135 : 0.16, F ? 0.12 : 0.135, 0.36, 16), mat(P.top), 0, 0.2, 0);
    chest.scale.z = 0.72;
    add(torso, cyl(F ? 0.13 : 0.14, F ? 0.14 : 0.15, 0.06, 16), mat(P.belt), 0, 0.02, 0, 0.04).scale.z = 0.76;   // เข็มขัด
    if (!F) {
      add(torso, new T.BoxGeometry(0.06, 0.05, 0.02), mat(P.gold), 0, 0.02, 0.11, 0);                            // หัวเข็มขัดทอง
      add(torso, new T.BoxGeometry(0.33, 0.13, 0.2), mat(P.top2), 0, 0.33, 0, 0.04);                             // บ่าเสื้อ
      add(torso, cyl(0.004, 0.004, 0.36, 6), mat(P.gold), -0.07, 0.2, 0.112, 0); add(torso, cyl(0.004, 0.004, 0.36, 6), mat(P.gold), 0.07, 0.2, 0.112, 0);   // ขลิบทองหน้าเสื้อ
    } else {
      add(torso, sph(0.07, 14, 10), mat(P.top), -0.055, 0.25, 0.055, 0.04).scale.set(1, 0.9, 0.8);              // ทรงอก (เรียบๆ)
      add(torso, sph(0.07, 14, 10), mat(P.top), 0.055, 0.25, 0.055, 0.04).scale.set(1, 0.9, 0.8);
      add(torso, new T.BoxGeometry(0.29, 0.11, 0.2), mat(P.top2), 0, 0.33, -0.005, 0.04);                       // ปกเสื้อคลุม
      // โบว์สีประจำตัวที่อก
      var bow = node(torso, 0, 0.3, 0.1);
      add(bow, sph(0.022, 10, 8), mat(P.trim), 0, 0, 0.01, 0.08);
      [-1, 1].forEach(function (s) { var l = add(bow, new T.ConeGeometry(0.035, 0.07, 10), mat(P.trim), s * 0.035, 0, 0, 0.08); l.rotation.z = s * Math.PI / 2; });
      [-1, 1].forEach(function (s) { var l = add(bow, new T.BoxGeometry(0.022, 0.08, 0.008), mat(P.trim), s * 0.016, -0.05, 0.005, 0.08); l.rotation.z = s * 0.25; });
      // กระโปรงบาน: กรวยตัดปลาย สีเสื้อ ขอบล่างสีประจำตัว
      var skirt = add(torso, cyl(0.13, 0.25, 0.26, 20), mat(P.top), 0, -0.1, 0); skirt.scale.z = 0.85;
      add(torso, cyl(0.25, 0.255, 0.025, 20), mat(P.trim), 0, -0.225, 0, 0.04).scale.z = 0.85;
    }
    // คอ
    add(torso, cyl(0.04, 0.045, 0.09, 10), mat(P.skin), 0, 0.42, 0, 0.05);
    // ผ้าพันคอ (ชาย) — สีประจำตัว มีชายผ้าห้อยด้านหลัง
    var scarfTail = null;
    if (!F) {
      add(torso, new T.TorusGeometry(0.075, 0.035, 10, 20), mat(P.trim), 0, 0.41, 0.005, 0.06).rotation.x = Math.PI / 2;
      scarfTail = node(torso, 0.05, 0.4, -0.08);
      var st = add(scarfTail, new T.BoxGeometry(0.07, 0.26, 0.015), mat(P.trim), 0, -0.13, 0, 0.08); st.rotation.z = 0.12;
    }

    // ---------- หัว ----------
    var headN = node(torso, 0, 0.6, 0), HR = 0.135;
    var head = add(headN, sph(HR, 32, 22), mat(P.skin, { map: faceTex(T, { f: F, skin: P.skin, eye: P.eye, eyeD: P.eyeD, brow: P.brow }) }), 0, 0, 0, 0.035);
    head.scale.set(1, 1.04, 0.98);
    [-1, 1].forEach(function (s) { add(headN, sph(0.025, 10, 8), mat(P.skin), s * HR * 0.97, -0.01, 0, 0.06).scale.set(0.5, 1, 0.8); });   // หู
    // ผม: หมวกครอบหัว (เปิดหน้าผาก) + ปอยผมรอบๆ
    var hairM = mat(P.hair), hairH = mat(P.hairHi);
    var capG = new T.SphereGeometry(HR * 1.09, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
    var hc = add(headN, capG, hairM, 0, 0.012, -0.008, 0.035); hc.rotation.x = -0.3;
    var backG = new T.SphereGeometry(HR * 1.08, 24, 16, Math.PI * 0.05 + Math.PI, Math.PI * 0.9, Math.PI * 0.3, Math.PI * 0.5); add(headN, backG, hairM, 0, -0.005, -0.005, 0.03);
    function lock(parent, x, y, z, len, r, rx, rz, ry, m) {   // ปอยผมทรงกรวย ฐานอยู่ที่จุดยึด ปลายชี้ลง
      var n = node(parent, x, y, z); n.rotation.set(rx || 0, ry || 0, rz || 0);
      var c = add(n, new T.ConeGeometry(r, len, 8), m || hairM, 0, -len / 2, 0, 0.07); c.rotation.x = Math.PI; return n;
    }
    var swing = [];   // ปอยผมที่พลิ้วตามการเดิน
    if (!F) {
      // หน้าม้าชี้ๆ 5 ปอย + ปอยข้างแก้ม + ผมชี้ด้านหลัง
      [[-0.08, 0.4], [-0.04, 0.16], [0.0, -0.06], [0.042, -0.24], [0.082, -0.42]].forEach(function (a, i) { lock(headN, a[0], 0.115, 0.1, i === 2 ? 0.085 : 0.07, 0.03, -0.5, a[1], 0, i % 2 ? hairH : hairM); });
      [-1, 1].forEach(function (s) { swing.push(lock(headN, s * 0.115, 0.05, 0.05, 0.16, 0.028, -0.05, s * 0.08)); });
      [[-0.07, 0.6], [0, 0.4], [0.07, -0.6], [-0.04, 0.1], [0.04, -0.15]].forEach(function (a, i) { var n = lock(headN, a[0], 0.07 - i * 0.02, -0.11, 0.13, 0.04, 0.9, a[1]); swing.push(n); });
      [[-0.06, 0.6], [0.05, -0.5], [0, 0.05]].forEach(function (a) { var n = node(headN, a[0], 0.14, 0.0); n.rotation.set(-0.5, 0, a[1]); add(n, new T.ConeGeometry(0.035, 0.09, 8), hairH, 0, 0.04, 0, 0.07); });   // ผมชี้บนหัว
    } else {
      // หน้าม้าเฉียง + ปอยข้างยาวถึงอก + ผมยาวด้านหลังถึงเอว + กิ๊บดอกไม้สีประจำตัว
      [[-0.08, 0.18, 0.11], [-0.04, 0.08, 0.12], [0.0, -0.05, 0.12], [0.045, -0.18, 0.11], [0.085, -0.3, 0.09]].forEach(function (a, i) { lock(headN, a[0], 0.1, 0.1, a[2], 0.034, -0.32, a[1], 0, i === 1 ? hairH : hairM); });
      [-1, 1].forEach(function (s) { var n = lock(headN, s * 0.12, 0.04, 0.04, 0.3, 0.036, -0.08, s * 0.05); swing.push(n); });
      var back = node(headN, 0, 0.03, -0.09); swing.push(back); back.userData.long = 1;
      var bk = add(back, cyl(0.12, 0.07, 0.62, 18), hairM, 0, -0.31, -0.03, 0.04); bk.scale.z = 0.45;
      add(back, new T.ConeGeometry(0.075, 0.12, 14), hairM, 0, -0.67, -0.03, 0.05).rotation.x = Math.PI;
      add(back, cyl(0.03, 0.03, 0.5, 8), hairH, 0.0, -0.28, 0.02, 0);   // แสงวาวบนผม
      var clip = node(headN, -0.1, 0.09, 0.06);
      for (var p = 0; p < 5; p++) { var pt = add(clip, sph(0.016, 8, 6), mat(P.trim), Math.cos(p * 1.256) * 0.018, Math.sin(p * 1.256) * 0.018, 0, 0); pt.scale.z = 0.5; }
      add(clip, sph(0.01, 8, 6), mat('#ffe27a'), 0, 0, 0.006, 0);
    }

    // ---------- แขน ----------
    function arm(s) {
      var sh = node(torso, s * (F ? 0.155 : 0.19), 0.34, 0);
      add(sh, sph(F ? 0.05 : 0.06, 14, 10), mat(P.top2), 0, 0, 0);                          // ไหล่
      add(sh, cyl(F ? 0.04 : 0.047, F ? 0.034 : 0.04, 0.26, 12), mat(F ? P.top : P.skin), 0, -0.13, 0);
      var el = node(sh, 0, -0.26, 0);
      add(el, cyl(F ? 0.034 : 0.04, F ? 0.03 : 0.035, 0.24, 12), mat(F ? P.top : P.pants), 0, -0.12, 0);   // หญิง: แขนยาวสีขาว · ชาย: ปลอกแขนดำ
      add(el, cyl(F ? 0.045 : 0.043, F ? 0.05 : 0.045, F ? 0.05 : 0.04, 12), mat(F ? P.trim : P.gold), 0, -0.21, 0, 0.05);   // ข้อมือ
      add(el, sph(F ? 0.032 : 0.036, 12, 10), mat(P.skin), 0, -0.27, 0, 0.06).scale.set(0.85, 1.2, 0.7);   // มือ
      sh.rotation.z = s * 0.12;
      return { sh: sh, el: el };
    }
    var aL = arm(1), aR = arm(-1);

    // ---------- ขา ----------
    function leg(s) {
      var hp = node(hips, s * (F ? 0.075 : 0.085), -0.02, 0);
      add(hp, cyl(F ? 0.06 : 0.068, F ? 0.045 : 0.052, 0.42, 12), mat(P.pants), 0, -0.21, 0);
      var kn = node(hp, 0, -0.42, 0);
      if (F) add(kn, cyl(0.045, 0.034, 0.38, 12), mat(P.pants), 0, -0.19, 0);
      else {
        add(kn, cyl(0.057, 0.045, 0.38, 12), mat(P.shoe), 0, -0.19, 0);                         // บูตยาว
        add(kn, cyl(0.062, 0.062, 0.03, 12), mat(P.gold), 0, 0.0, 0, 0.04);                       // ขอบบูตทอง
      }
      add(kn, new T.BoxGeometry(F ? 0.07 : 0.085, 0.05, F ? 0.15 : 0.17), mat(P.shoe), 0, -0.4, 0.03, 0.05);
      if (F) add(kn, cyl(0.05, 0.05, 0.03, 12), mat(P.shoe), 0, -0.36, 0, 0.04);   // ข้อรองเท้า
      return { hp: hp, kn: kn };
    }
    var lL = leg(1), lR = leg(-1);

    // เท้าแตะพื้นพอดี: 0.86 - 0.02 - 0.42 - 0.4 - 0.025 ≈ 0
    var t = Math.random() * 10, ph = 0, mv = 0;
    function update(dt, move) {
      dt = Math.min(0.1, dt || 0); t += dt;
      mv += ((move || 0) - mv) * (1 - Math.exp(-10 * dt));
      ph += dt * (4 + 6 * mv) * (mv > 0.02 ? 1 : 0);
      var w = mv, sn = Math.sin(ph), cs = Math.cos(ph), br = Math.sin(t * 2.2);
      // ขา: สะโพกแกว่งหน้าหลัง เข่างอตอนยกขาไปข้างหน้า
      var A = 0.62 * w;
      lL.hp.rotation.x = sn * A; lR.hp.rotation.x = -sn * A;
      lL.kn.rotation.x = Math.max(0, -cs) * 0.9 * w + 0.05 * w; lR.kn.rotation.x = Math.max(0, cs) * 0.9 * w + 0.05 * w;
      // แขนสลับขา · ยืนเฉยแกว่งเบาๆ
      aL.sh.rotation.x = -sn * 0.55 * w + br * 0.03 * (1 - w); aR.sh.rotation.x = sn * 0.55 * w - br * 0.03 * (1 - w);
      aL.el.rotation.x = -(0.25 + Math.max(0, sn) * 0.4) * w - 0.08; aR.el.rotation.x = -(0.25 + Math.max(0, -sn) * 0.4) * w - 0.08;
      aL.sh.rotation.z = 0.12 + 0.03 * br * (1 - w) + (F ? 0.04 : 0); aR.sh.rotation.z = -aL.sh.rotation.z;
      // ลำตัว: เด้งขึ้นลงตามก้าว เอนหน้าเล็กน้อย บิดสวนสะโพก · ยืน = หายใจ
      hips.position.y = 0.86 + Math.abs(cs) * 0.035 * w - 0.012 * w + br * 0.004 * (1 - w);
      hips.rotation.y = sn * 0.08 * w; torso.rotation.y = -sn * 0.14 * w; torso.rotation.x = 0.07 * w;
      torso.scale.y = 1 + br * 0.008 * (1 - w);
      headN.rotation.x = -0.05 * w + Math.sin(t * 0.7) * 0.02 * (1 - w); headN.rotation.y = sn * 0.06 * w + Math.sin(t * 0.4) * 0.08 * (1 - w);
      // ผม/ผ้าพันคอพลิ้วไปข้างหลังตอนเดิน
      swing.forEach(function (n, i) {
        var base = n.userData.b0 == null ? (n.userData.b0 = n.rotation.x) : n.userData.b0;
        n.rotation.x = base + (n.userData.long ? 0.35 : 0.18) * w + Math.sin(ph * 2 + i) * 0.06 * w + Math.sin(t * 1.5 + i) * 0.02;
      });
      if (scarfTail) { scarfTail.rotation.x = 0.2 + 0.8 * w + Math.sin(ph * 2) * 0.15 * w + Math.sin(t * 1.7) * 0.05; }
    }
    update(0, 0);
    function dispose() {
      root.traverse(function (o) { if (o.isMesh) { o.geometry.dispose(); if (o.material !== OL && o.material.map) o.material.map.dispose(); } });
      Object.keys(mats).forEach(function (k) { mats[k].dispose(); }); OL.dispose();
    }
    return { root: root, update: update, dispose: dispose, height: 1.76, gender: F ? 'f' : 'm' };
  }
  // ---------- ตัวละครคนสมจริง (models/people/male.glb, female.glb จาก Mixamo แต่งชุดใน Blender) และอนิเมะ 3D ({opt.anime}: male_anime.glb จาก Seed-san ของ VirtualCast, female_anime.glb จาก VRM1 sample ของ pixiv) · ท่า Idle + Walk จาก Mixamo ----------
  // แต่งชุดนักเรียนไทยใน Blender แล้ว: ระบายสีผ้าใหม่ + ปก กระเป๋า กระดุม เข็มขัด (ชาย) / ปกบัว โบว์ กระโปรงจีบ (หญิง)
  // CKAvatar3D.loadReal(THREE, 'm' | 'f', { base: 'models/people/' }) → Promise ของ { root, update, dispose, height, gender, real: true }
  // ต้องมี THREE.GLTFLoader · ไฟล์ใช้ภาพ webp + KHR_mesh_quantization (three r128 อ่านได้)
  var AG = null;
  function animeGrad(T) {   // เงาการ์ตูน 2 ระดับแบบอ่อน (ไฟในฉากรวมกันแรง ผิวอนิเมะจะได้ไม่ขาวโพลน)
    if (AG) return AG;
    AG = new T.DataTexture(new Uint8Array([25, 25, 25, 255, 60, 60, 60, 255]), 2, 1, T.RGBAFormat); AG.minFilter = AG.magFilter = T.NearestFilter; AG.generateMipmaps = false; AG.needsUpdate = true;
    return AG;
  }
  // ลุคเกมอนิเมะ: เงาอมม่วงอุ่น + แสงขอบตัว (rim light) ให้ตัวละครเด่นจากฉาก
  function animeLook(m) {
    m.onBeforeCompile = function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
        'float ckRim = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n' +
        'gl_FragColor.rgb += smoothstep(0.62, 0.78, ckRim) * 0.09;\n#include <dithering_fragment>');
    };
    m.customProgramCacheKey = function () { return 'ckAnime'; };
  }
  // เส้นขอบตัวแบบการ์ตูน: เมชเดิมดันออกตามแนวผิว วาดด้านหลังเป็นสีเข้ม (ใช้โครงกระดูกเดียวกัน ขยับตามท่า)
  var OLM = null;
  function outlineMat(T) {
    if (OLM) return OLM;
    OLM = new T.MeshBasicMaterial({ color: 0x2b2026, side: T.BackSide, skinning: true });
    OLM.onBeforeCompile = function (sh) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * 0.0025;');
    };
    OLM.customProgramCacheKey = function () { return 'ckOutline'; };
    return OLM;
  }
  function loadReal(T, gen, opt) {
    opt = opt || {};
    var url = (opt.base || 'models/people/') + (gen === 'f' ? 'female' : 'male') + (opt.anime ? '_anime' : '') + '.glb';   // คนสมจริง male.glb / อนิเมะ male_anime.glb
    if (!T.GLTFLoader) return Promise.reject(new Error('no GLTFLoader'));
    // โหลดใหม่ทุกครั้ง (โครงกระดูกโคลนตรงๆ ไม่ได้ใน r128) — ครั้งที่สองเบราว์เซอร์ใช้ไฟล์ที่เก็บไว้ ไม่เปลืองเน็ต
    return new Promise(function (ok, bad) { new T.GLTFLoader().load(url, ok, undefined, bad); }).then(function (gl) {
      var sc = gl.scene, root = new T.Group(), top = 0;
      sc.updateMatrixWorld(true);
      var anime = false; sc.traverse(function (o) { if (o.userData && o.userData.ckAnime) anime = true; });   // ตัวละครจาก VRoid
      sc.traverse(function (o) {
        if (o.isBone && /HeadTop_End$/.test(o.name)) top = o.getWorldPosition(new T.Vector3()).y;
        if (o.userData && o.userData.ckHeight) top = o.userData.ckHeight / sc.scale.y;   // ไฟล์จาก VRoid บอกความสูงไว้เอง
        if (o.isMesh) {
          o.castShadow = true; o.frustumCulled = false;   // โมเดลมีโครงกระดูก กรอบตัดภาพเดิมไม่ตรงท่าเดิน
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            if (m.userData.ckFix) return; m.userData.ckFix = 1;   // วัสดุใช้ร่วมหลายชิ้น ปรับครั้งเดียว
            if (anime) {   // ตัวละครอนิเมะ (VRoid) → ลงเงาการ์ตูนให้เข้ากับฉาก
              if (!m.map && m.color && !opt.srgb) m.color.convertLinearToSRGB().multiplyScalar(1.6);   // ชิ้นที่เติมทีหลัง (ปก โบว์ กระโปรง รองเท้า) เก็บสีแบบเส้นตรง · เงาการ์ตูนมืดกว่า เลยยกสีขึ้น
              var tm = new T.MeshToonMaterial({ map: m.map, color: m.color, gradientMap: animeGrad(T), skinning: !!o.isSkinnedMesh, vertexColors: !!o.geometry.attributes.color, transparent: m.transparent, alphaTest: m.alphaTest, side: m.side });
              animeLook(tm);
              if (Array.isArray(o.material)) o.material[o.material.indexOf(m)] = tm; else o.material = tm;
              tm.userData.ckFix = 1; m = tm;
            }
            // แผนที่ใช้ค่าสีแบบเส้นตรง (ไม่แปลง sRGB ตอนแสดงผล) ให้ภาพผิว/ผ้าออกมาสีเดียวกับไฟล์
            if (!opt.srgb) [m.map, m.emissiveMap].forEach(function (t) { if (t) { t.encoding = T.LinearEncoding; t.needsUpdate = true; } });
            if (!opt.srgb && !m.map && m.color && !anime) m.color.convertLinearToSRGB();   // ชิ้นที่ทำใน Blender (ปก กระดุม เข็มขัด กระโปรง) เก็บสีแบบเส้นตรง
            m.roughness = 0.9; m.metalness = 0; m.roughnessMap = m.metalnessMap = null; m.needsUpdate = true;   // ผิวไม่มันวาว
          });
        }
      });
      if (anime && opt.outline !== false) {   // เส้นขอบ: เฉพาะชิ้นทึบ (ผิว ผม ผ้า) ไม่ใส่ที่ตา/ปาก/ชิ้นโปร่งใส
        var ol = [];
        sc.traverse(function (o) {
          if (!o.isSkinnedMesh || Array.isArray(o.material)) return;
          var mm = o.material; if (mm.side !== T.FrontSide || mm.transparent || mm.alphaTest > 0 || /EYE|Face(Mouth|Eyeline|Brow)|body_bake|body_nm|Body_00|huku/i.test(mm.name || '')) return;
          ol.push(o);
        });
        ol.forEach(function (o) { var s2 = new T.SkinnedMesh(o.geometry, outlineMat(T)); s2.bind(o.skeleton, o.bindMatrix); s2.frustumCulled = false; s2.userData.ckOutline = 1; o.parent.add(s2); s2.position.copy(o.position); s2.quaternion.copy(o.quaternion); s2.scale.copy(o.scale); });
      }
      var H = 1.76; sc.scale.multiplyScalar(H / (top || 178)); root.add(sc);
      var mix = new T.AnimationMixer(sc), act = {};
      gl.animations.forEach(function (c) { act[c.name] = mix.clipAction(c); act[c.name].play(); });
      var idle = act.Idle, walk = act.Walk, mv = 0;
      if (idle) idle.time = Math.random() * idle.getClip().duration;
      function update(dt, move) {
        dt = Math.min(0.1, dt || 0);
        mv += ((move || 0) - mv) * (1 - Math.exp(-8 * dt));
        if (walk) { walk.setEffectiveWeight(mv); walk.setEffectiveTimeScale(0.6 + 0.6 * mv); }
        if (idle) idle.setEffectiveWeight(1 - mv);
        mix.update(dt);
      }
      update(0, 0);
      function dispose() {
        mix.stopAllAction();
        root.traverse(function (o) {
          if (!o.isMesh || o.userData.ckOutline) return; o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { ['map', 'normalMap', 'emissiveMap'].forEach(function (k) { if (m[k]) m[k].dispose(); }); m.dispose(); });
        });
      }
      return { root: root, update: update, dispose: dispose, height: H, gender: gen === 'f' ? 'f' : 'm', real: true };
    });
  }
  g.CKAvatar3D = { make: make, loadReal: loadReal };
})(window);
