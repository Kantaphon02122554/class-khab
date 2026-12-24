// ตัวละครนักเรียน 3D: โหลด ลงสีชุด และขยับท่า · ใช้ร่วมกันระหว่างหน้าแต่งตัว (dress.html) กับแผนที่ (map.html?ava=1)
(function () {
  var KEY = 'classkhab_look3d', W = 1024;
  // ตัวละครที่มี · arm = มุมเอาแขนลง, leg = มุมก้าวขา, step = ระยะต่อรอบก้าวบนแผนที่ · ไม่มี parts = ชุดสำเร็จ เปลี่ยนสีไม่ได้
  var BODIES = {
    student: { file: 'models/student.glb', parts: 'models/student-parts.png', arm: 0.6, leg: 0.7, step: 0.24 },
    sweater: { file: 'models/student-sweater.glb', arm: 0.35, leg: 0.5, step: 0.18 }   // ขากางเกงบาน ก้าวสั้นกว่า
  };
  var PARTS = ['hair', 'shirt', 'shorts', 'shoes', 'socks'];   // ลำดับตรงกับเลขส่วน 1–5 ใน models/student-parts.png
  var MED = [0, 15, 207, 29, 17, 207];                          // ความสว่างกลางของแต่ละส่วนในลายเดิม
  var LABEL = { hair: 'ผม', shirt: 'เสื้อ', shorts: 'กางเกง', shoes: 'รองเท้า', socks: 'ถุงเท้า' };
  // null = สีเดิมของโมเดล
  var COLORS = {
    hair:   [[null, 'ดำน้ำตาล'], ['#0c0c10', 'ดำสนิท'], ['#4a2a18', 'น้ำตาลเข้ม'], ['#4d1c17', 'แดงเข้ม'], ['#1c2a52', 'น้ำเงินเข้ม']],   // สีเข้มเท่านั้น: ปอยผมทิ้งเงาคลุมตาในลายเดิม สีอ่อนจะดูแปลก
    shirt:  [[null, 'ขาว'], ['#23262d', 'ดำ'], ['#2563eb', 'น้ำเงิน'], ['#7cc4f0', 'ฟ้า'], ['#dc2626', 'แดง'], ['#f97316', 'ส้ม'], ['#facc15', 'เหลือง'], ['#16a34a', 'เขียว'], ['#7c3aed', 'ม่วง'], ['#f4a3c4', 'ชมพู']],
    shorts: [[null, 'กรมท่า'], ['#1b1b1f', 'ดำ'], ['#7b818c', 'เทา'], ['#b69263', 'กากี'], ['#7f1d1d', 'เลือดหมู'], ['#14532d', 'เขียวเข้ม'], ['#2563eb', 'น้ำเงิน']],
    shoes:  [[null, 'ดำ'], ['#e9ebef', 'ขาว'], ['#7c4a24', 'น้ำตาล'], ['#b91c1c', 'แดง'], ['#1d4ed8', 'น้ำเงิน']],
    socks:  [[null, 'ขาว'], ['#23262d', 'ดำ'], ['#dc2626', 'แดง'], ['#2563eb', 'น้ำเงิน'], ['#facc15', 'เหลือง']]
  };
  var PATS = [['none', 'เรียบ'], ['band', 'คาดอก'], ['stripes', 'ลายขวาง'], ['sleeves', 'แขนสีต่าง'], ['side', 'แถบข้างกางเกง']];
  var ACCENTS = [['#ffffff', 'ขาว'], ['#23262d', 'ดำ'], ['#2563eb', 'น้ำเงิน'], ['#dc2626', 'แดง'], ['#facc15', 'เหลือง'], ['#16a34a', 'เขียว']];

  function has(list, v) { return list.some(function (c) { return c[0] === v; }); }
  function clean(look) {   // รับเฉพาะค่าที่มีในรายการ ค่าแปลกให้กลับเป็นของเดิม
    var o = {}; look = look || {};
    o.body = look.body === 'sweater' ? 'sweater' : 'student';
    PARTS.forEach(function (p) { o[p] = has(COLORS[p], look[p]) ? look[p] : null; });
    o.pat = has(PATS, look.pat) ? look.pat : 'none';
    o.acc = has(ACCENTS, look.acc) ? look.acc : '#ffffff';
    return o;
  }
  function read() { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return clean(null); } }
  function save(look) { try { localStorage.setItem(KEY, JSON.stringify(clean(look))); return true; } catch (e) { return false; } }
  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }

  function pixels(img) {
    var c = document.createElement('canvas'); c.width = c.height = W;
    var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = img.width !== W; g.drawImage(img, 0, 0, W, W);
    return g.getImageData(0, 0, W, W).data;
  }
  function image(url) {
    return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = url; });
  }

  // โหลดโมเดล (กับแผนที่ส่วน) ครั้งเดียว แล้วสร้างตัวละครได้หลายตัว
  function load(encoding, body) {
    var B0 = BODIES[body] || BODIES.student;
    var glb = new Promise(function (ok, no) { new THREE.GLTFLoader().load(B0.file, ok, undefined, no); });
    return Promise.all([glb, B0.parts ? image(B0.parts) : null]).then(function (r) {
      var scene = r[0].scene, rest = {}, own = null, box;
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (o.isBone) rest[o.name] = o.getWorldQuaternion(new THREE.Quaternion());
        if (o.isMesh && !own) own = o.material.map || o.material.emissiveMap;   // โมเดลนี้เก็บลายไว้ช่อง emissive
      });
      box = new THREE.Box3().setFromObject(scene);
      var paint = null, fixed = null;
      if (B0.parts) paint = painter(pixels(own.image), pixels(r[1]));
      else { fixed = own; fixed.encoding = encoding; fixed.anisotropy = 4; }

    function painter(src, p) {
      var n = W * W, reg = new Uint8Array(n), hb = new Uint8Array(n), xb = new Uint8Array(n), lum = new Float32Array(n);
      for (var i = 0, j = 0; i < n; i++, j += 4) {
        reg[i] = Math.round(p[j] / 40); hb[i] = p[j + 1]; xb[i] = p[j + 2];
        lum[i] = 0.299 * src[j] + 0.587 * src[j + 1] + 0.114 * src[j + 2];
      }

      return function (canvas, look) {
        var g = canvas.getContext('2d'), out = g.createImageData(W, W), d = out.data;
        d.set(src);
        var col = [null].concat(PARTS.map(function (k) { return look[k] ? rgb(look[k]) : null; })), acc = rgb(look.acc), pat = look.pat;
        for (var i = 0, j = 0; i < n; i++, j += 4) {
          var k = reg[i]; if (!k) continue;
          var c = col[k];
          if (k === 2) {
            var h = hb[i], x = Math.abs(xb[i] - 127.5);
            if ((pat === 'band' && x <= 27 && h >= 182 && h <= 193) || (pat === 'stripes' && ((h / 5) | 0) % 2 === 0) || (pat === 'sleeves' && x > 27)) c = acc;
          } else if (k === 3 && pat === 'side' && Math.abs(xb[i] - 127.5) > 19) c = acc;
          if (!c) continue;
          var s = lum[i] / MED[k]; s = 1 + (Math.max(0.55, Math.min(1.5, s)) - 1) * 0.85;   // เก็บแสงเงาและรอยยับของเดิม
          d[j] = c[0] * s; d[j + 1] = c[1] * s; d[j + 2] = c[2] * s;
        }
        g.putImageData(out, 0, 0);
      };
    }

      var made = 0;
      function make(look, height) {
        var root = made++ && THREE.SkeletonUtils ? THREE.SkeletonUtils.clone(scene) : scene, B = {}, D;
        var canvas = null, tex = fixed;
        if (paint) {
          canvas = document.createElement('canvas'); canvas.width = canvas.height = W;
          tex = new THREE.CanvasTexture(canvas); tex.flipY = false; tex.encoding = encoding; tex.anisotropy = 4;
        }
        var mat = new THREE.MeshLambertMaterial({ map: tex, skinning: true });
        root.traverse(function (o) {
          if (o.isBone) B[o.name] = o;
          if (o.isMesh) { o.material = mat; o.castShadow = true; o.frustumCulled = false; }
        });
        var holder = new THREE.Group(), inner = new THREE.Group();
        holder.scale.setScalar(height / (box.max.y - box.min.y)); inner.position.y = -box.min.y; inner.add(root); holder.add(inner);
        var AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
        function rot(name, ax, a) { var q = new THREE.Quaternion().setFromAxisAngle(AX[ax], a); D[name] = D[name] ? q.multiply(D[name]) : q; }
        var fig = {
          object: holder, material: mat, look: null, step: B0.step,
          setLook: function (l) { fig.look = clean(l); if (paint) { paint(canvas, fig.look); tex.needsUpdate = true; } },
          // phase = จังหวะก้าว, amp = 0 ยืน … 1 เดินเต็มก้าว, t = เวลาไว้ทำท่าหายใจ
          pose: function (phase, amp, t) {
            D = {};
            var s = Math.sin(phase) * amp, c = Math.cos(phase);
            rot('LeftUpperArm', 'z', -B0.arm); rot('RightUpperArm', 'z', B0.arm);   // โมเดลยืนกางแขน เอาแขนลงข้างตัว
            rot('LeftUpperArm', 'x', -s * 0.55); rot('RightUpperArm', 'x', s * 0.55);
            rot('LeftLowerArm', 'x', -0.1 - 0.6 * amp); rot('RightLowerArm', 'x', -0.1 - 0.6 * amp);
            rot('LeftUpperLeg', 'x', s * B0.leg); rot('RightUpperLeg', 'x', -s * B0.leg);
            rot('LeftLowerLeg', 'x', Math.max(0, -c) * 1.1 * amp); rot('RightLowerLeg', 'x', Math.max(0, c) * 1.1 * amp);   // เข่าพับตอนเหวี่ยงขาไปข้างหน้า
            rot('Spine', 'y', s * 0.1); rot('Chest', 'x', 0.1 * amp + (1 - amp) * Math.sin(t * 1.6) * 0.02); rot('Head', 'y', (1 - amp) * Math.sin(t * 0.8) * 0.1);
            for (var name in B) {
              var b = B[name], Wp = b.parent && b.parent.isBone ? rest[b.parent.name] : new THREE.Quaternion();
              b.quaternion.copy(Wp.clone().invert().multiply(D[name] || new THREE.Quaternion()).multiply(rest[name]));
            }
          }
        };
        fig.setLook(look); fig.pose(0, 0, 0);
        return fig;
      }
      return { make: make };
    });
  }

  window.CKStudent = { load: load, read: read, save: save, clean: clean, PARTS: PARTS, LABEL: LABEL, COLORS: COLORS, PATS: PATS, ACCENTS: ACCENTS };
})();
