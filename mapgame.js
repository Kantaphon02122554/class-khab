// เกมในแผนที่โรงเรียน (เฟส 2 ต้นแบบ) — map.html เป็นคนวาดและคุมการเดินเอง โค้ดเกมรันในกรง (iframe ที่มองไม่เห็น) ส่งได้แค่ "คำสั่ง"
// ทุกข้อความจากกรงถือว่าไม่น่าเชื่อถือ: เช็กผู้ส่ง ชนิด ตัวเลข จำนวน ความถี่ และกรองข้อความก่อนแสดงด้วย textContent เท่านั้น
(function (g) {
  var KINDS = ['coin', 'star', 'box', 'flag', 'ghost', 'orb', 'gem', 'person'];
  var COLORS = { red: 0xef4444, blue: 0x3b82f6, green: 0x22c55e, yellow: 0xfacc15, purple: 0xa855f7, pink: 0xec4899, orange: 0xf97316, white: 0xf1f5f9 };
  var SB = 'https://apolfnkholadtprbyehh.supabase.co';
  var MAX_OBJ = 100, DROP_PER_SEC = 600, KILL_PER_SEC = 2000, SEARCH_PER_SEC = 150, TOUCH_M = 2.2;
  // ใช้คำเดียวกับ gamescan (หลอกขอรหัส) + ลิงก์/เบอร์/คำหยาบหลัก
  var BAD = /password|passcode|passwd|รหัสผ่าน|พาสเวิร์ด|พาสเวิด|\botp\b|โอทีพี|รหัส\s*6\s*หลัก|รหัสยืนยัน|รหัสห้อง|รหัสนักเรียน|เลขประจำตัว|ยืนยันตัวตน|รหัส\s*PIN|PIN\s*code|เข้าสู่ระบบ|ล็อกอิน|ล็อคอิน|\blog\s*in\b|\bsign\s*in\b|อีเมล|เบอร์โทร|https?:|www\.|\.com\b|\.me\b|line\s*id|ไอดีไลน์|\d{9,}|ควย|เย็ด|ส้นตีน|ไอ้สัตว์|อีสัตว์|อีดอก|ไอ้ห่า|อีห่า|fuck|bitch/i;

  // สคริปต์ในกรง: CKMap ที่โค้ดเกมเรียก (ทุกอย่างกลายเป็น postMessage)
  function bridge(places) {
    return '<script>(function(){var p=window.parent,h={};function s(o){p.postMessage(o,"*")}' +
      'var M={places:Object.freeze(' + JSON.stringify(places).replace(/</g, '\\u003c') + '),' +
      'on:function(n,f){if(typeof f==="function")h[n]=f},' +
      'spawn:function(id,kind,place,dx,dz,color){s({ck:"spawn",id:String(id),kind:kind,place:place,dx:+dx||0,dz:+dz||0,color:color})},' +
      'ask:function(q,c){s({ck:"ask",q:String(q),c:Array.prototype.slice.call(c||[],0,4).map(String)})},' +
      'remove:function(id){s({ck:"remove",id:String(id)})},' +
      'say:function(t){s({ck:"say",t:String(t)})},' +
      'status:function(t){s({ck:"status",t:String(t)})},' +
      'mood:function(n){s({ck:"mood",v:String(n||"")})},' +
      'timer:function(sec){s({ck:"timer",v:+sec})},' +
      'end:function(t){s({ck:"end",t:String(t||"")})}};' +
      'Object.defineProperty(window,"CKMap",{value:Object.freeze(M),writable:false,configurable:false});' +
      'window.addEventListener("message",function(e){if(e.source!==p)return;var d=e.data||{},f=h[d.ev];if(f)f(d.a)});' +
      'window.addEventListener("load",function(){s({ck:"ready"})})})();<\/script>';
  }

  var DEMO = { title: 'ล่าดาวรอบโรงเรียน (ตัวอย่าง)', code: '<script>' +
    'var at=[["marble",0,0],["pav9",0,7],["b1",12,14],["dome",0,0],["library",-12,0]],got=0;' +
    'CKMap.on("start",function(){at.forEach(function(a,i){CKMap.spawn("s"+i,"star",a[0],a[1],a[2])});CKMap.timer(180);CKMap.say("เก็บดาวให้ครบ 5 ดวงใน 3 นาที");CKMap.status("ดาว 0/5")});' +
    'CKMap.on("touch",function(id){CKMap.remove(id);got++;CK.score(got*100);CKMap.status("ดาว "+got+"/5");if(got===at.length)CKMap.end("เก่งมาก เก็บครบแล้ว!")});' +
    'CKMap.on("timeup",function(){CKMap.end("หมดเวลา เก็บได้ "+got+" ดวง")});<\/script>' };

  g.CKMapGame = {
    bridge: bridge, BAD: BAD,
    init: function (m) {
      var T = g.THREE, S = m.S, walk = m.walk;
      var id = (/[?&]game=([\w-]{1,40})/.exec(location.search) || [])[1];
      var $ = function (x) { return document.getElementById(x); };
      if (id === 'build') { g.CKBuild.school(m); return; }   // โหมดสร้างแมพ (build.js)
      function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
      var places = {}, list = [];
      Object.keys(m.CAMPUS_BY).forEach(function (k) { var c = m.CAMPUS_BY[k], pid = c.t === 'b' ? 'b' + c.id : c.id; places[pid] = c; list.push({ id: pid, name: c.t === 'b' ? 'อาคาร ' + c.id : c.n, x: c.x, z: c.z }); });

      var css = document.createElement('style');
      css.textContent = '#mgTop{position:absolute;left:8px;right:96px;top:56px;z-index:30;display:flex;flex-wrap:wrap;gap:6px;pointer-events:none}#mgTop span{background:rgba(15,23,42,.82);color:#fff;border-radius:999px;padding:4px 12px;font-size:13px;font-weight:700}' +
        '#mgSay{position:absolute;left:50%;transform:translateX(-50%);bottom:96px;z-index:30;max-width:min(86%,420px);background:rgba(15,23,42,.9);color:#fff;border-radius:16px;padding:8px 14px;text-align:center;font-size:15px}#mgSay small,#mgBox small{display:block;color:#fbbf24;font-size:11px}' +
        '#mgBox{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:rgba(2,6,23,.55);padding:16px}#mgBox>div{background:#fff;color:#0f172a;border-radius:20px;padding:18px;max-width:340px;text-align:center}#mgBox button{margin-top:12px;border:0;border-radius:999px;background:#0f172a;color:#fff;padding:10px 24px;font-weight:700;font-size:16px}#mgBox small{color:#92400e;margin-top:8px}' +
        '#mgAsk{position:absolute;left:50%;transform:translateX(-50%);bottom:24px;z-index:35;width:min(92%,440px);background:#fff;color:#0f172a;border-radius:20px;padding:14px;text-align:center;box-shadow:0 10px 30px rgba(2,6,23,.3)}#mgAsk small{display:block;color:#92400e;font-size:11px}#mgAsk button{display:block;width:100%;margin-top:8px;border:0;border-radius:12px;background:#0f172a;color:#fff;padding:10px;font-weight:700;font-size:15px}#mgAsk.hidden,' +
        '#mgTop span:empty{display:none}#mgTop.hidden,#mgSay.hidden,#mgBox.hidden{display:none}#mgFrame{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;left:0;top:0}';
      document.head.appendChild(css);
      var stage = $('stage'), top = mk('div', 'hidden'), tTime = mk('span'), tScore = mk('span'), tStat = mk('span'), say = mk('div', 'hidden'), box = mk('div'), host = mk('div'), qa = mk('div', 'hidden');
      top.id = 'mgTop'; top.append(tTime, tScore, tStat); say.id = 'mgSay'; box.id = 'mgBox'; host.id = 'mgFrame'; qa.id = 'mgAsk'; stage.append(top, say, qa, box, host);
      var game = DEMO, st = { on: false, objs: {}, n: 0, stop: null, frame: null, tEnd: 0, sec: -1, acc: 0, rate: 0, rateAt: 0, sayT: 0, sayLast: 0, killed: '' };

      function card(title, text, btn, fn) {
        var c = mk('div'); c.appendChild(mk('b', null, title)); if (text) c.appendChild(mk('div', null, text));
        if (btn) { var b = mk('button', null, btn); b.type = 'button'; b.onclick = fn; c.appendChild(b); }
        c.appendChild(mk('small', null, 'เกมที่นักเรียนสร้าง · ClassKhab ไม่มีวันขอรหัส OTP หรือรหัสผ่านในเกม · อย่าพิมพ์ชื่อจริงหรือเบอร์โทร'));
        box.replaceChildren(c); box.classList.remove('hidden');
      }
      function clearObjs() { Object.keys(st.objs).forEach(remove); qa.classList.add('hidden'); }
      function remove(k) { var o = st.objs[k]; if (!o) return; m.scene().remove(o.g); o.g.traverse(function (x) { if (x.geometry) x.geometry.dispose(); if (x.material) x.material.dispose(); }); delete st.objs[k]; st.n--; }
      function stopGame() { st.on = false; if (st.stop) { st.stop(); st.stop = null; } st.frame = null; host.replaceChildren(); }
      function kill(why) { stopGame(); clearObjs(); st.killed = why; say.classList.add('hidden'); card('ปิดเกมแล้ว', why, 'กลับไปหน้าเกม', back); m.req(); }
      function back() { location.href = id === 'demo' ? 'modeler.html' : 'games.html' + (game.mine && game.id ? '#edit=' + game.id : ''); }
      function send(ev, a) { if (st.frame && st.frame.contentWindow) st.frame.contentWindow.postMessage({ ev: ev, a: a }, '*'); }
      function text(v, max) { if (typeof v !== 'string') return ''; var t = v.slice(0, 400).normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim(); if (BAD.test(t)) return '(ข้อความถูกกรอง)'; return t.slice(0, max); }
      function num(v, lim) { return typeof v === 'number' && isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0; }

      // ต้นแบบ: โมเดลจากหน้าปั้น (localStorage) ใช้แทนของชนิดที่เลือก
      // รวมทุกชิ้นเป็นรูปเดียว (สีติดจุดยอด) จะได้วาดครั้งเดียวต่อหนึ่งตัว มือถือไม่กระตุก
      var custom = null, useKind = '', walls = null;
      function loadModel() {
        var raw; try { raw = JSON.parse(localStorage.getItem('ck-modeler-draft')); } catch (e) { return null; }
        if (!raw || !Array.isArray(raw.parts) || !raw.parts.length) return null;
        var make = {
          box: function () { return new T.BoxGeometry(1, 1, 1); },
          sphere: function () { return new T.SphereGeometry(0.5, 16, 12); },
          cylinder: function () { return new T.CylinderGeometry(0.5, 0.5, 1, 16); },
          cone: function () { return new T.ConeGeometry(0.5, 1, 16); },
          torus: function () { return new T.TorusGeometry(0.375, 0.125, 8, 20); },
          hemi: function () { return new T.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); }
        };
        var three = function (a, lo, hi) { return [0, 1, 2].map(function (i) { var v = Number(Array.isArray(a) ? a[i] : 0); v = isFinite(v) ? v : 0; return Math.max(lo, Math.min(hi, v)); }); };
        var pos = [], nor = [], col = [], rad = Math.PI / 180;
        raw.parts.slice(0, 50).forEach(function (d) {
          if (!d || !Object.prototype.hasOwnProperty.call(make, d.t)) return;
          var p = three(d.p, -16, 16), r = three(d.r, -360, 360), s = three(d.s, 0.1, 16);
          var base = make[d.t](), geo = base.toNonIndexed();
          geo.applyMatrix4(new T.Matrix4().compose(new T.Vector3(p[0], p[1], p[2]), new T.Quaternion().setFromEuler(new T.Euler(r[0] * rad, r[1] * rad, r[2] * rad)), new T.Vector3(s[0], s[1], s[2])));
          var c = new T.Color(/^#[0-9a-f]{6}$/i.test(d.c) ? d.c : '#9ca3af'), a = geo.attributes.position.array, n = geo.attributes.normal.array;
          for (var i = 0; i < a.length; i += 3) { pos.push(a[i], a[i + 1], a[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
          base.dispose(); geo.dispose();
        });
        if (!pos.length) return null;
        var out = new T.BufferGeometry();
        out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
        out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
        out.computeBoundingBox();
        var bb = out.boundingBox, k = 0.24 / Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
        out.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
        out.scale(k, k, k); out.translate(0, -0.12, 0);
        return out;
      }
      var KIND_TH = { star: 'ดาว', coin: 'เหรียญ', gem: 'อัญมณี', box: 'กล่อง', flag: 'ธง', ghost: 'ผี', orb: 'ลูกแก้ว', person: 'คน' };
      function pickModel() {
        if (!custom || !box.firstChild) return;
        var row = mk('label', null, 'ใช้โมเดลของฉันแทน '), sel = mk('select');
        [''].concat(Object.keys(KIND_TH)).forEach(function (k) { var o = mk('option', null, k ? KIND_TH[k] : 'ไม่ใช้'); o.value = k; sel.appendChild(o); });
        sel.value = useKind; sel.onchange = function () { useKind = sel.value; };
        row.style.cssText = 'display:block;margin-top:12px'; sel.style.cssText = 'font:inherit;padding:4px 8px;border-radius:8px';
        row.appendChild(sel); box.firstChild.insertBefore(row, box.firstChild.querySelector('button'));
      }

      // จุดวาง: ถ้าทับตึก/นอกแผนที่ หาที่ว่างที่ใกล้ที่สุด
      function free(x, z) {
        var n = 0; for (var r = 0; r <= 30; r += 3) for (var a = 0; a < 6.28; a += r ? Math.max(0.5, 3 / r) : 7) { if (++n > 80) return null; var px = x + Math.cos(a) * r * S, pz = z + Math.sin(a) * r * S, h = m.floorAt(px, pz); if (h !== null && !(walls && walls.hit(px / S, pz / S))) return [px, pz, h]; }
        return null;
      }
      function shape(kind, col) {
        var g3 = new T.Group(), mat = function (c) { return new T.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 }); };
        var add = function (geo, c, y) { var o = new T.Mesh(geo, mat(c)); o.position.y = y || 0; g3.add(o); return o; };
        if (custom && kind === useKind) g3.add(new T.Mesh(custom.clone(), new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x222222 })));
        else if (kind === 'coin') add(new T.CylinderGeometry(0.07, 0.07, 0.016, 18), col || 0xfacc15).rotation.x = Math.PI / 2;
        else if (kind === 'star') { var sh = new T.Shape(); for (var i = 0; i < 10; i++) { var rr = i % 2 ? 0.038 : 0.09, an = Math.PI / 2 + i * Math.PI / 5; sh[i ? 'lineTo' : 'moveTo'](Math.cos(an) * rr, Math.sin(an) * rr); } add(new T.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }), col || 0xfbbf24); }
        else if (kind === 'box') add(new T.BoxGeometry(0.11, 0.11, 0.11), col || 0xb45309);
        else if (kind === 'flag') { add(new T.CylinderGeometry(0.006, 0.006, 0.22, 6), 0xe2e8f0); add(new T.BoxGeometry(0.1, 0.06, 0.008), col || 0xe11d48, 0.08).position.x = 0.05; }
        else if (kind === 'ghost') { add(new T.SphereGeometry(0.07, 14, 10), col || 0xe0e7ff, 0.02); add(new T.ConeGeometry(0.07, 0.11, 14), col || 0xe0e7ff, -0.05).rotation.x = Math.PI; }
        else if (kind === 'gem') add(new T.OctahedronGeometry(0.075), col || 0x2dd4bf);
        else if (kind === 'person') { add(new T.CylinderGeometry(0.035, 0.05, 0.11, 10), col || 0x16a34a, -0.04); add(new T.SphereGeometry(0.045, 12, 10), 0xf5c9a0, 0.06); }
        else add(new T.SphereGeometry(0.065, 16, 12), col || 0x38bdf8);
        var beam = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 1.6, 6, 1, true), new T.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.35, depthWrite: false })); beam.position.y = 0.95; g3.add(beam);
        return g3;
      }
      function spawn(d) {
        if (typeof d.id !== 'string' || d.id.length < 1 || d.id.length > 24 || KINDS.indexOf(d.kind) < 0 || !Object.prototype.hasOwnProperty.call(places, d.place)) return;
        var k = '$' + d.id, c = places[d.place];
        if (!st.objs[k] && st.n >= MAX_OBJ) return;
        var o = st.objs[k], col = Object.prototype.hasOwnProperty.call(COLORS, d.color) ? COLORS[d.color] : 0;
        var tx = (c.x + num(d.dx, 100)) * S, tz = (c.z + num(d.dz, 100)) * S, p;
        if (o && o.kind === d.kind && o.col === col) {   // ขยับของเดิม: เช็กจุดเดียว ถ้าชนให้อยู่ที่เดิม (ไม่ค้นหา)
          var h = m.floorAt(tx, tz); if (h === null) return; p = [tx, tz, h];
        } else {
          if (++st.search > SEARCH_PER_SEC) return;
          p = free(tx, tz); if (!p) return;
        }
        if (!o || o.kind !== d.kind || o.col !== col) { if (o) remove(k); o = st.objs[k] = { g: shape(d.kind, col), id: d.id, kind: d.kind, col: col, near: false }; m.scene().add(o.g); st.n++; }
        o.x = p[0]; o.z = p[1]; o.y = p[2] + 0.14; o.g.position.set(o.x, o.y, o.z); m.req();
      }
      // คำถามแบบมีตัวเลือก (เกมความรู้): ทีละข้อ ข้อความกรองเหมือน say
      function ask(d) {
        if (!qa.classList.contains('hidden') || !Array.isArray(d.c)) return;
        var q = text(d.q, 140), c = d.c.slice(0, 4).map(function (x) { return text(x, 50); }).filter(Boolean);
        if (!q || c.length < 2) return;
        var box2 = mk('div'); box2.appendChild(mk('small', null, 'คำถามจากเกม')); box2.appendChild(mk('b', null, q));
        c.forEach(function (t, i) { var bt = mk('button', null, t); bt.type = 'button'; bt.onclick = function () { qa.classList.add('hidden'); send('answer', i); }; box2.appendChild(bt); });
        qa.replaceChildren(box2); qa.classList.remove('hidden'); walk.fwd = walk.side = walk.turn = 0;
      }
      // เข้า/ออกพื้นที่สถานที่ (เผื่อ 3 ม.)
      function whereNow() {
        var x = walk.x / S, z = walk.z / S, best = null, ba = 1e9;
        list.forEach(function (p) { var c = places[p.id], rot = Math.abs(c.r) === 90, l = rot ? c.w : c.l, w = rot ? c.l : c.w; if (Math.abs(x - c.x) <= l / 2 + 3 && Math.abs(z - c.z) <= w / 2 + 3 && l * w < ba) { ba = l * w; best = p.id; } });
        return best;
      }
      function onMsg(d) {
        var now = Date.now();
        if (now - st.rateAt > 1000) { st.rateAt = now; st.rate = 0; st.search = 0; }
        if (++st.rate > KILL_PER_SEC) { kill('เกมส่งคำสั่งถี่เกินไป'); return; }
        if (st.rate > DROP_PER_SEC && !(d && (d.ck === 'ready' || d.ck === 'end'))) return;
        if (!st.on || !d || typeof d.ck !== 'string') return;
        if (d.ck === 'ready') { if (!st.started) { st.started = true; send('start', null); } }
        else if (d.ck === 'spawn') spawn(d);
        else if (d.ck === 'remove') { if (typeof d.id === 'string') { remove('$' + d.id.slice(0, 24)); m.req(); } }
        else if (d.ck === 'say') { var t = text(d.t, 80); if (!t || now - st.sayLast < 500) return; st.sayLast = now; say.replaceChildren(mk('small', null, 'ข้อความจากเกม'), mk('div', null, t)); say.classList.remove('hidden'); st.sayT = 4; }
        else if (d.ck === 'ask') ask(d);
        else if (d.ck === 'mood') { if (g.CKMood && typeof d.v === 'string' && g.CKMood.set(d.v)) m.req(); }
        else if (d.ck === 'status') { tStat.textContent = text(d.t, 30); }
        else if (d.ck === 'timer') { var v = num(d.v, 3600); st.tEnd = v > 0 ? now + v * 1000 : 0; st.sec = -1; if (!st.tEnd) tTime.textContent = ''; }
        else if (d.ck === 'end') { var msg = text(d.t, 80); stopGame(); clearObjs(); say.classList.add('hidden'); card('จบเกม', (msg ? msg + ' · ' : '') + tScore.textContent, 'เล่นอีกครั้ง', start); m.req(); }
      }
      function start() {
        box.classList.add('hidden'); stopGame(); clearObjs();
        if (g.CKMood) g.CKMood.set('');
        st.on = true; st.at = null; st.started = false; st.tEnd = 0; st.acc = 0; st.rate = 0; st.search = 0; st.killed = '';
        tTime.textContent = tStat.textContent = ''; tScore.textContent = 'คะแนน 0'; top.classList.remove('hidden');
        var home = places.marble; walk.x = (home.x - 9) * S; walk.z = home.z * S; walk.h = walk.bh = Math.PI / 2; walk.y = 0;
        st.stop = g.CKSandbox.mount(host, game.code, {
          extra: bridge(list), onMessage: onMsg,
          onScore: function (v) { tScore.textContent = 'คะแนน ' + v; },
          onKilled: function (why) { if (why === 'navigate') kill('เกมพยายามเปิดหน้าอื่น'); }
        });
        st.frame = host.querySelector('iframe');
      }
      g.CKMapGame.step = function (dt) {
        var now = Date.now();
        if (walls) walls.walk(walk);
        if (st.sayT > 0) { st.sayT -= dt; if (st.sayT <= 0) say.classList.add('hidden'); }
        Object.keys(st.objs).forEach(function (k) {
          var o = st.objs[k];
          if (custom && o.kind === useKind && (o.kind === 'ghost' || o.kind === 'person')) o.g.rotation.y = Math.atan2(walk.x - o.x, walk.z - o.z);   // หน้าโมเดล (+Z) หันหาผู้เล่น
          else o.g.rotation.y += dt * 1.6; o.g.position.y = o.y + Math.sin(now / 300) * 0.012;
          var near = Math.hypot(walk.x - o.x, walk.z - o.z) < TOUCH_M * S && Math.abs((walk.y || 0) - (o.y - 0.14)) < 0.25;
          if (near && !o.near && st.on) send('touch', o.id);
          o.near = near;
        });
        if (!st.on) return;
        var at = whereNow(); if (at !== st.at) { st.at = at; if (at) send('enter', at); }
        st.acc += dt;
        if (st.acc >= 0.1) { send('tick', { dt: st.acc, x: Math.round(walk.x / S * 10) / 10, z: Math.round(walk.z / S * 10) / 10 }); st.acc = 0; }
        if (st.tEnd) { var s = Math.max(0, Math.ceil((st.tEnd - now) / 1000)); if (s !== st.sec) { st.sec = s; tTime.textContent = '⏱ ' + s + ' วิ'; } if (s <= 0) { st.tEnd = 0; send('timeup', null); } }
      };
      g.CKMapGame.debug = function () { return { on: st.on, n: st.n, killed: st.killed, objs: Object.keys(st.objs).map(function (k) { var o = st.objs[k]; return [o.id, o.x, o.z]; }), say: say.textContent, stat: tStat.textContent, score: tScore.textContent, time: tTime.textContent, box: box.classList.contains('hidden') ? '' : box.textContent }; };
      g.CKMapGame.test = { msg: onMsg, run: function (code) { game = { title: 'test', code: code }; start(); } };

      m.enter();
      $('gExit').onclick = back;
      var HOW = 'เดินด้วยจอยซ้าย หรือปุ่มลูกศร / WASD';
      function intro(extra) { card(game.title, extra || HOW, '▶ เล่น', start); pickModel(); }
      custom = loadModel(); useKind = '';
      if (id === 'demo') { intro(HOW + ' เดินชนดาวเพื่อเก็บ'); return; }
      card('กำลังโหลดเกม…', '', 'กลับไปหน้าเกม', back);
      var tok = null, sid; try { tok = localStorage.getItem('classkhab_token'); sid = (JSON.parse(localStorage.getItem('classkhab_student') || 'null') || {}).sid; } catch (e) { tok = null; }
      var tt; try { tt = (JSON.parse(localStorage.getItem('classkhab_teacher') || 'null') || {}).token; } catch (e) { tt = null; }
      var who = tok && sid ? { token: tok, sid: sid } : tt ? { ttoken: tt } : null;
      if (!who) { card('ต้องเข้าสู่ระบบก่อน', '', 'ไปหน้าเข้าสู่ระบบ', function () { location.href = './?login=1'; }); return; }
      var key = m.anonKey;
      fetch(SB + '/functions/v1/game-ai', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key }, body: JSON.stringify(Object.assign({ action: 'play', id: id }, who)) })
        .then(function (r) { return r.json(); }).then(function (r) {
          if (!r.ok || r.kind !== 'map') { card('เปิดเกมนี้ไม่ได้', 'อาจถูกลบ ซ่อน หรือยังไม่ได้เผยแพร่', 'กลับไปหน้าเกม', back); return; }
          if (r.scene && g.CKBuild) walls = g.CKBuild.mount(m, r.scene, places, list);
          game = { id: id, title: String(r.title).slice(0, 60), code: String(r.code), mine: !!r.mine }; intro();
        }).catch(function () { card('เชื่อมต่อไม่ได้', 'ตรวจอินเทอร์เน็ตแล้วลองใหม่', 'กลับไปหน้าเกม', back); });
    }
  };
})(window);
