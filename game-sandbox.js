// กรงรันเกมของ ClassKhab — ใช้ร่วมกันใน games.html และชุดทดสอบ
// · iframe sandbox="allow-scripts" อย่างเดียว (ไม่มี allow-same-origin) → เกมได้ origin ว่าง แตะ localStorage/คุกกี้/หน้าแม่ไม่ได้
// · ไม่ให้ allow-popups / allow-forms / allow-top-navigation / allow-modals
// · CSP ในหัวเอกสาร: ปิดการโหลด/ส่งข้อมูลออกเน็ตทั้งหมด (fetch, รูป, ฟอนต์, สคริปต์ภายนอก)
// · ถ้าเกมพาตัวเองไปหน้าอื่น (โหลดครั้งที่ 2) → ปิดเกมทิ้ง แต่ปิดได้หลังคำขอออกไปแล้ว: สิ่งที่พิมพ์ในเกมยังรั่วทาง URL ได้
//   (ไม่มีโทเค็น/ข้อมูลล็อกอินให้รั่ว) ด่านกันจริงของเรื่องนี้คือ AI เขียนโค้ดเอง + gamescan + ตรวจเนื้อหาก่อนเผยแพร่ + ปุ่มรายงาน
// · ช่องทางที่คุยกับแอปได้: CK.score(n) และ CK.net (เล่นหลายคน) ส่งออกได้แค่ตัวเลข ส่วนที่เข้าไปมีแค่ตัวเลขกับชื่อเล่นในห้อง (ไม่ส่งโทเค็น/เลขประจำตัว)
(function (g) {
  var CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'";
  // CK.fx — เอฟเฟกต์สำเร็จรูปสำหรับเกมหน้าจอ: AI เรียกบรรทัดเดียว ไม่ต้องเขียนเอง (ฟังก์ชันนี้ถูกแปลงเป็นข้อความแล้วใส่ในกรง จึงห้ามอ้างอะไรข้างนอก)
  // พิกัดเป็นพิกเซลเดียวกับที่เกมวาด · ค่าผิด = ไม่วาด ไม่ทำให้เกมพัง · ไม่ใช้ shadowBlur/filter (ช้าบนมือถือ)
  function fxLib() {
    var cache = {}, kept = 0;
    function ok() { for (var i = 0; i < arguments.length; i++) if (typeof arguments[i] !== 'number' || !isFinite(arguments[i])) return false; return true; }
    function rgb(c, d) {
      var m = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(c); if (!m) return d;
      var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1], n = parseInt(h, 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    }
    function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
    function mix(c, to, k) { return c.map(function (v, i) { return Math.round(v + (to[i] - v) * k); }); }
    function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
    function noise(x, seed) {
      if (!ok(x)) return 0.5;
      var i = Math.floor(x), f = x - i, k = (Number(seed) || 0) * 57; f = f * f * (3 - 2 * f);
      return hash(i + k) * (1 - f) + hash(i + 1 + k) * f;
    }
    function sprite(w, h, draw) {
      var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.min(2048, Math.ceil(w) || 1)); cv.height = Math.max(1, Math.min(2048, Math.ceil(h) || 1));
      if (typeof draw === 'function') draw(cv.getContext('2d'), cv.width, cv.height);
      return cv;
    }
    function dot(c) {
      var k = c.join(); if (cache[k]) return cache[k];
      var s = sprite(64, 64, function (x) { var g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, rgba(c, 1)); g.addColorStop(0.35, rgba(c, 0.45)); g.addColorStop(1, rgba(c, 0)); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
      if (kept < 64) { cache[k] = s; kept++; }
      return s;
    }
    function glow(ctx, x, y, r, color, alpha) {
      if (!ok(x, y, r) || r <= 0) return;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= ok(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
      ctx.drawImage(dot(rgb(color, [255, 214, 140])), x - r, y - r, r * 2, r * 2); ctx.restore();
    }
    function rays(ctx, x, y, len, t, color) {
      if (!ok(x, y, len) || len <= 0) return;
      var c = rgb(color, [255, 236, 180]); t = ok(t) ? t : 0;
      var g = ctx.createRadialGradient(x, y, 0, x, y, len); g.addColorStop(0, rgba(c, 0.2)); g.addColorStop(1, rgba(c, 0));
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
      for (var i = 0; i < 5; i++) {
        var a = 1.5708 + (i - 2) * 0.34 + Math.sin(t * 0.35 + i * 2.1) * 0.08, w = 0.05 + 0.04 * hash(i);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a - w) * len, y + Math.sin(a - w) * len); ctx.lineTo(x + Math.cos(a + w) * len, y + Math.sin(a + w) * len); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    function water(ctx, x, y, w, h, t, color) {
      if (!ok(x, y, w, h) || w <= 0 || h <= 0) return;
      var c = rgb(color, [46, 125, 170]); t = ok(t) ? t : 0;
      var g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, rgba(mix(c, [255, 255, 255], 0.28), 1)); g.addColorStop(1, rgba(mix(c, [0, 0, 0], 0.45), 1));
      ctx.save(); ctx.beginPath(); ctx.moveTo(x, y + h);
      for (var px = 0; px <= w + 8; px += 8) { var q = Math.min(px, w); ctx.lineTo(x + q, y + Math.sin(q * 0.045 + t * 2) * 3 + Math.sin(q * 0.11 - t * 3) * 1.5); }
      ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.clip();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (var i = 0; i < 26; i++) {
        var ly = y + 8 + hash(i) * (h - 10), len = 8 + hash(i + 40) * 26, lx = x + ((hash(i + 80) * (w + 60) + t * (8 + hash(i + 9) * 16)) % (w + 60)) - 30;
        ctx.globalAlpha = 0.12 + 0.2 * (0.5 + 0.5 * Math.sin(t * 2 + i)); ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + len, ly); ctx.stroke();
      }
      ctx.restore();
    }
    function shadow(ctx, x, y, rx, alpha) {
      if (!ok(x, y, rx) || rx <= 0) return;
      ctx.save(); ctx.globalAlpha *= ok(alpha) ? Math.max(0, Math.min(1, alpha)) : 0.45; ctx.drawImage(dot([0, 0, 0]), x - rx * 1.25, y - rx * 0.45, rx * 2.5, rx * 0.9); ctx.restore();
    }
    function ball(ctx, x, y, r, color) {
      if (!ok(x, y, r) || r <= 0) return;
      var c = rgb(color, [226, 110, 80]), g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
      g.addColorStop(0, rgba(mix(c, [255, 255, 255], 0.65), 1)); g.addColorStop(0.35, rgba(c, 1)); g.addColorStop(1, rgba(mix(c, [0, 0, 0], 0.45), 1));
      ctx.save(); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill(); ctx.restore();
    }
    var AIR = { fireflies: [28, '#d2ff78'], snow: [70, '#ffffff'], rain: [90, '#cfe0f5'], leaves: [24, '#c9772e'], bubbles: [30, '#d8f4ff'], lanterns: [14, '#ffb450'], stars: [60, '#fff4cc'] };
    function air(ctx, kind, W, H, t, color) {
      var A = Object.prototype.hasOwnProperty.call(AIR, kind) ? AIR[kind] : null; if (!A || !ok(W, H) || W <= 0 || H <= 0) return;
      var c = rgb(color || A[1], rgb(A[1])); t = ok(t) ? t : 0;
      var wrap = function (v, m) { return ((v % m) + m) % m; };
      ctx.save();
      for (var i = 0; i < A[0]; i++) {
        var a = hash(i + 1), b = hash(i + 101), d = hash(i + 201), x = a * W, y = b * H;
        if (kind === 'fireflies') { x = wrap(x + Math.sin(t * (0.3 + d) + i) * 30 + t * 4, W); y += Math.cos(t * (0.4 + a) + i * 2) * 22; glow(ctx, x, y, 7 + d * 6, color || A[1], 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i))); }
        else if (kind === 'snow') { y = wrap(y + t * (22 + d * 30), H + 10) - 5; x = wrap(x + Math.sin(t * 0.8 + i) * 14, W); ctx.globalAlpha = 0.5 + d * 0.5; ctx.fillStyle = rgba(c, 1); ctx.beginPath(); ctx.arc(x, y, 1 + d * 2.2, 0, 6.2832); ctx.fill(); }
        else if (kind === 'rain') { y = wrap(y + t * (420 + d * 160), H + 30) - 15; x = wrap(x - t * 40, W); ctx.globalAlpha = 0.45; ctx.strokeStyle = rgba(c, 1); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + 13); ctx.stroke(); }
        else if (kind === 'leaves') { y = wrap(y + t * (24 + d * 26), H + 20) - 10; x = wrap(x + Math.sin(t * 0.9 + i) * 36 + t * 12, W); ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 1.5 + i) * 1.2); ctx.fillStyle = rgba(mix(c, [255, 214, 90], d), 0.9); ctx.beginPath(); ctx.ellipse(0, 0, 6, 3, 0, 0, 6.2832); ctx.fill(); ctx.restore(); }
        else if (kind === 'bubbles') { y = wrap(y - t * (18 + d * 34), H + 20) - 10; x = wrap(x + Math.sin(t * 1.3 + i) * 8, W); ctx.globalAlpha = 0.55; ctx.strokeStyle = rgba(c, 1); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, 2 + d * 6, 0, 6.2832); ctx.stroke(); }
        else if (kind === 'lanterns') {
          y = wrap(y - t * (9 + d * 12), H + 60) - 30; x = wrap(x + Math.sin(t * 0.4 + i) * 16, W);
          var z = 5 + d * 7; glow(ctx, x, y, z * 3.2, color || A[1], 0.55); ctx.fillStyle = rgba(mix(c, [255, 255, 255], 0.35), 0.95);
          ctx.beginPath(); ctx.moveTo(x - z * 0.55, y - z * 0.8); ctx.quadraticCurveTo(x, y - z * 1.15, x + z * 0.55, y - z * 0.8); ctx.lineTo(x + z * 0.4, y + z * 0.7); ctx.lineTo(x - z * 0.4, y + z * 0.7); ctx.closePath(); ctx.fill();
        }
        else { ctx.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(t * (0.5 + d) + i)); ctx.fillStyle = rgba(c, 1); ctx.fillRect(x, y * 0.7, 1 + d * 1.4, 1 + d * 1.4); }
      }
      ctx.restore();
    }
    function tint(ctx, W, H, top, bottom, alpha) {
      if (!ok(W, H) || W <= 0 || H <= 0) return;
      var a = ok(alpha) ? Math.max(0, Math.min(0.6, alpha)) : 0.18, g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, rgba(rgb(top, [255, 160, 90]), a)); g.addColorStop(1, rgba(rgb(bottom, [40, 60, 120]), a));
      ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      var v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.35)');
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = v; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    // ควัน: ก้อนนุ่มลอยขึ้นจากจุด (x, y) วนไปเรื่อยๆ ตาม t
    function smoke(ctx, x, y, t, color, size) {
      if (!ok(x, y)) return;
      var img = dot(rgb(color, [205, 205, 212])), s = ok(size) && size > 0 ? size : 14; t = ok(t) ? t : 0;
      ctx.save(); var base = ctx.globalAlpha;
      for (var i = 0; i < 9; i++) {
        var p = (((t * 0.7 + hash(i)) % 1) + 1) % 1, r = s * (0.6 + p * 1.7);
        ctx.globalAlpha = base * 0.75 * (1 - p);
        ctx.drawImage(img, x + (hash(i + 30) - 0.5) * s * 3 * p - r, y - p * s * 3.2 - r, r * 2, r * 2);
      }
      ctx.restore();
    }
    // เงาสะท้อน: กลับหัวภาพที่วาดไว้แล้วเหนือเส้น y ลงไปในพื้นที่ w×h ใต้เส้น (น้ำ พื้นเปียก น้ำแข็ง)
    var mirror = null;
    function reflect(ctx, x, y, w, h, t, alpha) {
      if (!ok(x, y, w, h) || w <= 0 || h <= 0) return;
      var m = ctx.getTransform(); if (m.b || m.c || m.a <= 0 || m.d <= 0) return;   // ภาพถูกหมุน/กลับด้านอยู่ = ไม่วาด
      var pw = w * m.a, ph = h * m.d, q = Math.min(1, 2048 / Math.max(pw, ph));   // จอใหญ่มาก: ย่อสำเนาให้พอดีเพดาน ไม่ตัดภาพ
      var sw = Math.round(pw * q), sh = Math.round(ph * q); if (sw < 1 || sh < 1) return;
      if (!mirror) mirror = document.createElement('canvas');
      if (mirror.width !== sw || mirror.height !== sh) { mirror.width = sw; mirror.height = sh; }
      var g = mirror.getContext('2d'); g.clearRect(0, 0, sw, sh); g.drawImage(ctx.canvas, x * m.a + m.e, (y - h) * m.d + m.f, pw, ph, 0, 0, sw, sh);
      var a = ok(alpha) ? Math.max(0, Math.min(1, alpha)) : 0.45, n = 12; t = ok(t) ? t : 0;
      ctx.save(); var base = ctx.globalAlpha; ctx.translate(0, 2 * y); ctx.scale(1, -1);
      for (var i = 0; i < n; i++) {   // แถบที่ i นับจากผิวน้ำลงไป = แถบเหนือเส้นในระยะเท่ากัน
        ctx.globalAlpha = base * a * (1 - i / n);
        ctx.drawImage(mirror, 0, sh - (i + 1) * sh / n, sw, sh / n, x + Math.sin(t * 2.2 + i * 0.9) * (1 + i * 0.3), y - (i + 1) * h / n, w, h / n);
      }
      ctx.restore();
    }
    // ป้ายนีออน: ข้อความสั้นกลางจุด (x, y) กะพริบนานๆ ครั้ง
    function neon(ctx, text, x, y, size, color, t) {
      if (!ok(x, y, size) || size <= 0) return;
      var s = String(text === undefined || text === null ? '' : text).slice(0, 24); if (!s) return;
      var c = rgb(color, [255, 79, 163]); t = ok(t) ? t : 0;
      var on = Math.sin(t * 13) + Math.sin(t * 7.3) < -1.7 ? 0.55 : 1;
      ctx.save(); ctx.font = 'bold ' + Math.round(size) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      glow(ctx, x, y, Math.max(ctx.measureText(s).width * 0.75, size * 1.5), color || '#ff4fa3', 0.35 * on);
      var base = ctx.globalAlpha; ctx.strokeStyle = rgba(c, 1);
      [[0.42, 0.18], [0.24, 0.4], [0.11, 1]].forEach(function (l) { ctx.globalAlpha = base * l[1] * on; ctx.lineWidth = size * l[0]; ctx.strokeText(s, x, y); });
      ctx.globalAlpha = base * on; ctx.fillStyle = rgba(mix(c, [255, 255, 255], 0.82), 1); ctx.fillText(s, x, y); ctx.restore();
    }
    // เส้นความเร็ว: (dx, dy) = ทิศที่เส้นวิ่งไป ค่าเริ่มต้นวิ่งลง
    function speed(ctx, W, H, t, strength, dx, dy, color) {
      if (!ok(W, H) || W <= 0 || H <= 0) return;
      var k = ok(strength) ? Math.max(0, Math.min(1, strength)) : 0.6; if (!k) return;
      var ux = ok(dx) ? dx : 0, uy = ok(dy) ? dy : 1, l = Math.sqrt(ux * ux + uy * uy);
      if (!l) { ux = 0; uy = 1; l = 1; }
      ux /= l; uy /= l; t = ok(t) ? t : 0;
      var span = Math.abs(ux) * W + Math.abs(uy) * H, cross = Math.abs(uy) * W + Math.abs(ux) * H;
      ctx.save(); var base = ctx.globalAlpha; ctx.strokeStyle = rgba(rgb(color, [255, 255, 255]), 1); ctx.lineCap = 'round';
      for (var i = 0; i < 28; i++) {
        var side = (hash(i + 5) - 0.5) * cross, len = (20 + hash(i + 50) * 70) * (0.5 + k), loop = span + len * 2;
        var go = ((((t * (500 + hash(i + 70) * 500) * (0.5 + k) + hash(i + 90) * loop) % loop) + loop) % loop) - span / 2 - len;
        var px = W / 2 + ux * go - uy * side, py = H / 2 + uy * go + ux * side;
        ctx.globalAlpha = base * k * (0.25 + 0.45 * hash(i + 11)); ctx.lineWidth = 1 + hash(i + 13) * 1.8;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - ux * len, py - uy * len); ctx.stroke();
      }
      ctx.restore();
    }
    return Object.freeze({ noise: noise, sprite: sprite, glow: glow, rays: rays, water: water, shadow: shadow, ball: ball, air: air, tint: tint, smoke: smoke, reflect: reflect, neon: neon, speed: speed });
  }

  // สคริปต์แรกในกรง (ก่อนโค้ดเกม):
  // 1) ลบ WebRTC — CSP ไม่ครอบคลุม STUN/TURN ส่งข้อมูลออกเงียบๆ ได้
  // 1.5) ปิด contentWindow/contentDocument ของกรอบย่อย + ลบกรอบที่เกมแทรกเข้ามา
  // 2) ดักการเปลี่ยนหน้าด้วย Navigation API (ชั้นสำรองของ frame-src 'none' ในหน้าแม่)
  // 3) CK.score ช่องทางเดียวที่ส่งตัวเลขออกมา
  var BRIDGE = '<script>(function(){var w=window,p=w.parent;' +
    '["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","RTCSessionDescription","RTCIceCandidate","RTCRtpSender","RTCRtpReceiver","RTCRtpTransceiver","RTCCertificate"].forEach(function(k){' +
    'try{delete w[k]}catch(e){}try{Object.defineProperty(w,k,{value:undefined,writable:false,configurable:false})}catch(e){}});' +
    // กรอบย่อยในเกมได้ window ใหม่ที่ยังมี WebRTC → ปิดทางเข้าถึง และลบกรอบที่ถูกแทรกทิ้ง
    '["contentWindow","contentDocument"].forEach(function(k){try{Object.defineProperty(HTMLIFrameElement.prototype,k,{get:function(){return null},configurable:false})}catch(e){}});' +
    'try{["getSVGDocument"].forEach(function(k){Object.defineProperty(HTMLIFrameElement.prototype,k,{value:function(){return null},configurable:false})})}catch(e){}' +
    'try{new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(function(n){if(n.nodeType===1){if(/^(IFRAME|FRAME|OBJECT|EMBED)$/.test(n.tagName))n.remove();else if(n.querySelectorAll)n.querySelectorAll("iframe,frame,object,embed").forEach(function(x){x.remove()})}})})}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}' +
    'try{if(w.navigation)w.navigation.addEventListener("navigate",function(e){try{e.preventDefault()}catch(x){}})}catch(e){}' +
    // CK.net: ส่งได้เฉพาะอาร์เรย์ตัวเลข 1–8 ตัว · send = สถานะล่าสุด (ส่งจริงไม่เกิน 10 ครั้ง/วินาที) · emit = เหตุการณ์
    'var h={},last=null,timer=0,at=0,cnt=0;function nums(a){return Array.isArray(a)&&a.length>0&&a.length<9&&a.every(function(x){return typeof x==="number"&&isFinite(x)})?a.slice():null}' +
    'w.addEventListener("message",function(e){if(e.source!==p)return;var d=e.data||{},f=h[d.ckNet];if(f)f(d.a)});' +
    'function flush(){timer=0;if(last){p.postMessage({ck:"net",k:"s",v:last},"*");last=null;timer=setTimeout(flush,100)}}' +
    'var net=Object.freeze({max:function(){},on:function(n,f){if(typeof f!=="function")return;h[n]=f;if(n==="start")p.postMessage({ck:"netready"},"*")},' +
    'send:function(a){var v=nums(a);if(!v)return;last=v;if(!timer)flush()},emit:function(a){var v=nums(a),t=Date.now();if(t-at>1000){at=t;cnt=0}if(v&&++cnt<=10)p.postMessage({ck:"net",k:"e",v:v},"*")}});' +
    'Object.defineProperty(w,"CK",{value:Object.freeze({net:net,fx:(' + fxLib.toString() + ')(),score:function(n){n=Number(n);if(isFinite(n))p.postMessage({ck:"score",v:Math.max(-1e9,Math.min(1e9,Math.floor(n)))},"*")}}),writable:false,configurable:false})})();<\/script>';

  // เบราว์เซอร์ที่แยกโปรเซสให้กรอบเกมอาจรันเกมก่อนบอกขนาดจอ: innerWidth เป็น 0 และอาจไม่มี resize ตามมา → จอค้างเป็นสีพื้น
  // ระหว่างที่ยังเป็น 0 ให้ตอบขนาดกรอบที่หน้าแม่วัดไว้ แล้วส่ง resize ครั้งเดียวเมื่อขนาดจริงมาถึง (บรรทัดเดียว: studio.js นับบรรทัดก่อนโค้ดผู้ใช้)
  function firstSize(w, h) {
    w = w | 0; h = h | 0;
    if (w <= 0 || h <= 0) return '';
    return '<script>(function(w,h){try{if(innerWidth>0&&innerHeight>0)return;var real=[];["innerWidth","innerHeight"].forEach(function(k,i){' +
      'var d=Object.getOwnPropertyDescriptor(window,k),get=d.get.bind(window);real[i]=get;' +
      'Object.defineProperty(window,k,{configurable:true,enumerable:true,get:function(){return get()||(i?h:w)},set:d.set})});' +
      'var n=0;(function wait(){if(real[0]()>0&&real[1]()>0)dispatchEvent(new Event("resize"));else if(++n<100)setTimeout(wait,30)})()}catch(e){}})(' + w + ',' + h + ')<\/script>';
  }

  function buildDoc(code, extra, size) {
    var body = String(code || '').replace(/^\s*<!doctype[^>]*>/i, '');
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
      '<style>html,body{margin:0;height:100%;overflow:hidden;background:#000;touch-action:none}</style>' +
      (size ? firstSize(size[0], size[1]) : '') + BRIDGE + (extra || '') + body;   // extra = สคริปต์ของเราเองเท่านั้น (เช่น CKMap ของเกมในแผนที่)
  }

  // วางเกมลงใน host (element) คืนฟังก์ชันหยุดเกม · opts.onScore(n), opts.onKilled(reason)
  function mount(host, code, opts) {
    opts = opts || {};
    host.innerHTML = '';
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'; serial 'none'; bluetooth 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'");
    f.setAttribute('title', 'เกม');
    f.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#000';
    var loads = 0, dead = false;
    function kill(reason) {
      if (dead) return; dead = true;
      window.removeEventListener('message', onMsg);
      try { f.remove(); } catch (e) {}
      if (opts.onKilled) opts.onKilled(reason);
    }
    function onMsg(e) {
      if (dead || e.source !== f.contentWindow) return;
      var d = e.data;
      if (opts.onMessage) opts.onMessage(d, function (m) { if (!dead && f.contentWindow) f.contentWindow.postMessage(m, '*'); });
      if (d && d.ck === 'score' && typeof d.v === 'number' && opts.onScore) opts.onScore(d.v);
    }
    f.addEventListener('load', function () { loads++; if (loads > 1) kill('navigate'); });
    window.addEventListener('message', onMsg);
    f.srcdoc = buildDoc(code, opts.extra, [host.clientWidth, host.clientHeight]);
    host.appendChild(f);
    return function stop() { kill('stop'); };
  }

  g.CKSandbox = { mount: mount, buildDoc: buildDoc, CSP: CSP };
})(window);
