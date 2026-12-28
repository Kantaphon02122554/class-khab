// ตัวละครรุ่น 2 (แยกชิ้น: ชุด/ทรงผม/สีผม/หน้า) · ใช้เมื่อเลือกตัวละครแล้ว (play.html) หรือ map.html?ava=2 · รายการตัวเลือกด้านล่างเพิ่มต่อท้ายได้อย่างเดียว (ส่งให้เพื่อนเป็นเลขลำดับ) · ฟังก์ชันหน้าตาเดียวกับ student.js · โมเดลอยู่ models/ava/
// เลือกผ่านลิงก์ได้: &body=boy|girl &hair=messy|side|wavy &color=2b2830|6b4430|d8b377|ea93ae|c3c9d4|5b8fd6 &face=base|calm|happy|laugh|wink|wow|cool
(function () {
  var q = new URLSearchParams(location.search), KEY = 'classkhab_look3a', SK = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/utils/SkeletonUtils.js';
  // s/dy/dz = ขนาดและตำแหน่งหัวบนลำตัวนั้น · step = ระยะต่อรอบก้าวบนแผนที่ (ตัวสูง 0.18)
  var BODY = { boy: { glb: 'body-boy2', arm: .45, s: .955, dy: .0578, dz: -.0001, leg: .5, step: .24 }, girl: { glb: 'body-girl', arm: .42, s: .955, dy: .0288, dz: .015, leg: .36, step: .2 } };
  var HAIR = ['messy', 'side', 'wavy'], FACE = ['base', 'calm', 'happy', 'laugh', 'wink', 'wow', 'cool'], COLOR = ['#2b2830', '#6b4430', '#d8b377', '#ea93ae', '#c3c9d4', '#5b8fd6'];
  var pick = function (l, v) { return l.indexOf(v) < 0 ? l[0] : v; };
  function clean(o) { o = o || {}; return { body: pick(['boy', 'girl'], o.body), hair: pick(HAIR, o.hair), color: pick(COLOR, o.color), face: pick(FACE, o.face) }; }
  function read() {
    var o = null; try { o = JSON.parse(localStorage.getItem(KEY)); } catch (e) { o = null; } o = clean(o);
    ['body', 'hair', 'face'].forEach(function (k) { if (q.has(k)) o[k] = q.get(k); }); if (q.has('color')) o.color = '#' + q.get('color'); return clean(o);
  }
  var DIR = 'models/ava/', TONE = 0.78, GLOW = 0.16;   // แสงแผนที่แรงกว่าหน้าทดสอบ ลดที่ตัวละคร ไม่แตะไฟของแผนที่
  var cache = {};
  function once(k, f) { return cache[k] || (cache[k] = f().catch(function (e) { delete cache[k]; throw e; })); }   // โหลดพลาดแล้วลองใหม่ได้
  function glb(n) { return once(n, function () { return new Promise(function (ok, no) { new THREE.GLTFLoader().load(DIR + n + '.glb', function (g) { ok(g.scene); }, undefined, no); }); }); }
  function img(n) { return once(n, function () { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = DIR + n; }); }); }
  function script(u) { return once(u, function () { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }); }
  function mesh(o) { var r = null; o.traverse(function (m) { if (m.isMesh && !r) r = m; }); return r; }
  function pic(m) { return (m.material.map || m.material.emissiveMap).image; }
  function ss(a, b, x) { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
  // ลงสีผม: ร่องเข้ม สันรับแสง (สูตรเดียวกับหน้าทดสอบ แต่ทาลงภาพเลย ไม่ต้องใช้เชดเดอร์พิเศษ)
  function paintHair(g, im, hex, x, y, w, h) {
    g.drawImage(im, x, y, w, h); var d = g.getImageData(x, y, w, h), p = d.data, n = parseInt(hex.slice(1), 16), c = [n >> 16, n >> 8 & 255, n & 255], l = (c[0] + c[1] + c[2]) / 765, k = .34 - l * .2, L = [];
    for (var v = 0; v < 256; v++) { var t = v / 255, a = .38 + .62 * ss(.4, .86, t), b = ss(.86, 1, t); L.push(c.map(function (e) { return e * a + (e + (255 - e) * .35) * k * b; })); }
    for (var i = 0; i < p.length; i += 4) { var q2 = L[p[i]]; p[i] = q2[0]; p[i + 1] = q2[1]; p[i + 2] = q2[2]; } g.putImageData(d, x, y);
  }
  // รวมลำตัว+หัว+ผม เป็นชิ้นเดียว ลายเดียว: หัวกับผมติดกระดูก Head 100% · ภาพรวม 2:1 = ลำตัวครึ่งซ้าย หน้าบนขวา ผมล่างขวา
  function merge(bodyMesh, headM, hairM, b) {
    var list = [[bodyMesh, 0, 0, .5, 1], [headM, .5, 0, .5, .5], [hairM, .5, .5, .5, .5]], nv = 0, ni = 0;
    list.forEach(function (e) { nv += e[0].geometry.attributes.position.count; ni += e[0].geometry.index.count; });
    var P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), J = new Uint16Array(nv * 4), W = new Float32Array(nv * 4), I = new (nv > 65535 ? Uint32Array : Uint16Array)(ni), vo = 0, io = 0;
    var hi = bodyMesh.skeleton.bones.findIndex(function (x) { return x.name === 'Head'; }), v = new THREE.Vector3(), toBind = bodyMesh.bindMatrixInverse.clone(), nm = new THREE.Matrix3();
    list.forEach(function (e, k) {
      var m = e[0], g = m.geometry, A = g.attributes, c = A.position.count, i, M = new THREE.Matrix4();
      if (k) { M.compose(new THREE.Vector3(0, b.dy, b.dz), new THREE.Quaternion(), new THREE.Vector3(b.s, b.s, b.s)).multiply(m.matrixWorld).premultiply(toBind); }
      nm.getNormalMatrix(M);
      for (i = 0; i < c; i++) {
        v.fromBufferAttribute(A.position, i).applyMatrix4(M).toArray(P, (vo + i) * 3); v.fromBufferAttribute(A.normal, i).applyMatrix3(nm).normalize().toArray(N, (vo + i) * 3);
        U[(vo + i) * 2] = e[1] + A.uv.getX(i) * e[3]; U[(vo + i) * 2 + 1] = e[2] + A.uv.getY(i) * e[4];
        if (k) { J[(vo + i) * 4] = hi; W[(vo + i) * 4] = 1; }
        else ['getX', 'getY', 'getZ', 'getW'].forEach(function (f, j) { J[(vo + i) * 4 + j] = A.skinIndex[f](i); W[(vo + i) * 4 + j] = A.skinWeight[f](i); });
      }
      for (i = 0; i < g.index.count; i++) I[io + i] = g.index.getX(i) + vo; vo += c; io += g.index.count;
    });
    var G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    G.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4)); G.setIndex(new THREE.BufferAttribute(I, 1)); return G;
  }
  var AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  function load(encoding, look0, size) {   // size = ความละเอียดลาย (ตัวเพื่อนใช้เล็กลง ประหยัดความจำการ์ดจอ)
    var look = typeof look0 === 'object' ? clean(look0) : read(), b = BODY[look.body];
    return Promise.all([glb(b.glb), glb('head'), glb('hair-' + look.hair), img('face-' + look.face + '.jpg'), window.THREE.SkeletonUtils ? 0 : script(SK)]).then(function (r) {
      var src = r[0], hm = mesh(r[1]), rm = mesh(r[2]), bm = mesh(src), rest = {}; [src, r[1], r[2]].forEach(function (o) { o.updateMatrixWorld(true); });
      src.traverse(function (o) { if (o.isBone) rest[o.name] = o.getWorldQuaternion(new THREE.Quaternion()); });
      var H = size || 1024, cv = document.createElement('canvas'); cv.width = H * 2; cv.height = H; var g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(pic(bm), 0, 0, H, H); g.drawImage(r[3], H, 0, H, H / 2); paintHair(g, pic(rm), look.color, H, H / 2, H, H / 2);
      return finish(); function finish() {
      var geo = merge(bm, hm, rm, b), tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.encoding = encoding; tex.anisotropy = 4;
      var mat = new THREE.MeshLambertMaterial({ map: tex, skinning: true, side: THREE.DoubleSide, color: new THREE.Color(TONE, TONE, TONE), emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: GLOW });
      function make(_l, height) {
        var root = THREE.SkeletonUtils.clone(src), B = {}, D, sk = mesh(root), holder = new THREE.Group();
        root.traverse(function (o) { if (o.isBone) B[o.name] = o; }); sk.geometry = geo; sk.material = mat; sk.castShadow = true; sk.frustumCulled = false;
        holder.add(root); holder.scale.setScalar(height);   // โมเดลสูง 1 หน่วยพอดี (หัวถึงพื้น) ไม่ต้องวัดกล่อง
        function rot(n, ax, a) { var k = new THREE.Quaternion().setFromAxisAngle(AX[ax], a); D[n] = D[n] ? k.multiply(D[n]) : k; }
        var fig = { object: holder, material: mat, look: look, step: b.step, noBob: true, setLook: function () {},   // noBob: มีขาเดินเองแล้ว แผนที่ไม่ต้องกระเด้งทั้งตัว
          pose: function (phase, amp, t) {
            D = {}; var s = Math.sin(phase) * amp, c = Math.cos(phase);
            rot('LeftUpperArm', 'z', -b.arm); rot('RightUpperArm', 'z', b.arm); rot('LeftUpperArm', 'x', -s * .45); rot('RightUpperArm', 'x', s * .45);
            rot('LeftLowerArm', 'x', -.1 - (.18 + .3 * Math.max(0, Math.sin(phase))) * amp); rot('RightLowerArm', 'x', -.1 - (.18 + .3 * Math.max(0, -Math.sin(phase))) * amp);
            rot('LeftUpperLeg', 'x', s * b.leg); rot('RightUpperLeg', 'x', -s * b.leg); rot('LeftLowerLeg', 'x', Math.max(0, -c) * 1.1 * amp); rot('RightLowerLeg', 'x', Math.max(0, c) * 1.1 * amp);
            rot('Spine', 'y', s * .08); rot('Chest', 'x', .05 * amp + (1 - amp) * Math.sin(t * 1.6) * .015); rot('Head', 'y', (1 - amp) * Math.sin(t * .8) * .1);
            for (var n in B) { var W = B[n].parent && B[n].parent.isBone ? rest[B[n].parent.name] : new THREE.Quaternion(); B[n].quaternion.copy(W.clone().invert().multiply(D[n] || new THREE.Quaternion()).multiply(rest[n])); }
            holder.children[0].position.y = -(1 - Math.cos(s * b.leg)) * .42;   // ขากางออก ตัวต่ำลงนิด เท้าไม่ลอย
          } };
        fig.pose(0, 0, 0); return fig;
      }
      return { make: make }; }
    });
  }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(clean(o))); return true; } catch (e) { return false; } }
  window.CKStudent = { load: function (e) { return load(e); }, loadLook: load, read: read, clean: clean, save: save, OPTIONS: { body: ['boy', 'girl'], hair: HAIR, color: COLOR, face: FACE } };
})();
