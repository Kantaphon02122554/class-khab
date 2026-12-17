// เห็นเพื่อนเดินในแผนที่ — map.html เป็นคนวาดและคุมการเดินเอง ไฟล์นี้แค่ส่ง/รับตำแหน่ง
// ต่อเมื่อผู้ใช้กด "เล่นออนไลน์" เท่านั้น · เซิร์ฟเวอร์ล่มหรือต่อไม่ได้ แผนที่ยังเล่นคนเดียวได้ตามปกติ
(function (g) {
  var EMO = ['👋', '😄', '👍', '❤️', '🎉'];
  var SB = 'https://apolfnkholadtprbyehh.supabase.co';
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  // ตั๋วเข้าเล่น: null = ไม่มีสิทธิ์ (หยุด ไม่ลองซ้ำ) · โยน error = ลองใหม่ได้
  function askTicket(key) {
    var teacher = read('classkhab_teacher'), student = read('classkhab_student'), tok = null;
    try { tok = localStorage.getItem('classkhab_token'); } catch (e) { tok = null; }
    var nick = String((read('classkhab_profile') || {}).name || '').slice(0, 20);
    var body = teacher && teacher.token ? { ttoken: teacher.token } : (tok && student && student.sid ? { token: tok, sid: student.sid, nick: nick } : null);
    if (!body) return Promise.resolve(null);
    return fetch(SB + '/functions/v1/game-ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key }, body: JSON.stringify(body) })
      .then(function (r) { if (r.status === 401) return null; return r.json().then(function (j) { if (!j.ok) throw new Error(j.error || r.status); return j.ticket; }); });
  }
  g.CKNetTicket = askTicket;   // chess.html ใช้ตั๋วแบบเดียวกัน
  g.CKMapNet = {
    init: function (m) {
      if (!g.THREE || !g.WebSocket) return;
      var dev = g.CKNET_DEV || {}, url = dev.url || 'wss://play.classkhab.com', getTicket = dev.ticket || function () { return askTicket(m.anonKey); };
      var want = false, gen = 0, timer = 0, note = '';
      var T = g.THREE, S = m.S, walk = m.walk, $ = function (x) { return document.getElementById(x); };
      var ws = null, peers = {}, tries = 0, sent = '', sentAt = 0, shown = false;

      var css = document.createElement('style');
      css.textContent = '#netPill{position:absolute;left:50%;transform:translateX(-50%);top:calc(64px + env(safe-area-inset-top));z-index:31;background:rgba(15,23,42,.82);color:#fff;border-radius:999px;padding:4px 12px;font-size:13px;white-space:nowrap;border:0;font-family:inherit;cursor:pointer;min-height:32px}' +
        '#netEmo{position:absolute;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:31;display:flex;flex-direction:column;gap:6px}#netEmo button{width:44px;height:44px;border:0;border-radius:50%;background:rgba(255,255,255,.92);font-size:20px;cursor:pointer}#netEmo button:disabled{opacity:.45}' +
        '#netPill.hidden,#netEmo.hidden{display:none}';
      document.head.appendChild(css);
      var pill = document.createElement('button'); pill.type = 'button'; pill.id = 'netPill'; pill.className = 'hidden'; pill.textContent = 'เล่นออนไลน์';
      var bar = document.createElement('div'); bar.id = 'netEmo'; bar.className = 'hidden';
      EMO.forEach(function (e, i) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.setAttribute('aria-label', 'ส่งอีโมต ' + e);
        b.onclick = function () {
          if (!ws || ws.readyState !== 1) return;
          ws.send(JSON.stringify({ t: 'e', i: i })); pop(walk.body, i, mine);
          Array.prototype.forEach.call(bar.children, function (x) { x.disabled = true; });
          setTimeout(function () { Array.prototype.forEach.call(bar.children, function (x) { x.disabled = false; }); }, 1600);
        };
        bar.appendChild(b);
      });
      $('stage').append(pill, bar);
      var mine = {};

      function textSprite(text, font, w, h, bg, sw, sh) {
        var c = document.createElement('canvas'); c.width = w; c.height = h; var x = c.getContext('2d');
        x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
        if (bg) { var tw = Math.min(w, x.measureText(text).width + 24); x.fillStyle = bg; x.beginPath(); if (x.roundRect) x.roundRect((w - tw) / 2, 4, tw, h - 8, (h - 8) / 2); else x.rect((w - tw) / 2, 4, tw, h - 8); x.fill(); }
        x.fillStyle = '#fff'; x.fillText(text, w / 2, h / 2 + 2, w - 16);
        var s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false })); s.scale.set(sw, sh, 1); return s;
      }
      function drop(o) { if (o.parent) o.parent.remove(o); if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      function pop(body, i, holder) {
        if (!body) return;
        if (holder.emo) drop(holder.emo);
        holder.emo = textSprite(EMO[i], '80px sans-serif', 128, 128, null, 0.09, 0.09); holder.emo.position.y = 0.29; holder.emoT = 2.2;
        body.add(holder.emo);
      }
      function expire(holder, dt) { if (holder.emo && (holder.emoT -= dt) <= 0) { drop(holder.emo); holder.emo = null; } }

      // ตัวเพื่อน: สีประจำตัว + ตัวอักษรแรกของชื่อ + ป้ายชื่อ (ไม่ส่งรูปของใคร)
      function makeBody(p) {
        var body = new T.Group();
        var torso = new T.Mesh(new T.CylinderGeometry(0.026, 0.036, 0.1, 12), new T.MeshLambertMaterial({ color: p.c })); torso.position.y = 0.05; body.add(torso);
        var head = new T.Sprite(new T.SpriteMaterial({ map: m.avatarTexture({ c: p.c, b: '', o: '', t: Array.from(p.n)[0] || '' }) })); head.scale.set(0.1, 0.1, 1); head.position.y = 0.145; body.add(head);
        var tag = textSprite(p.n, '600 34px Anuphan, sans-serif', 320, 56, 'rgba(15,23,42,.75)', 0.26, 0.046); tag.position.y = 0.222; body.add(tag);
        body.visible = false; m.scene().add(body);
        return { body: body, torso: torso, head: head, tag: tag, x: 0, z: 0, y: 0, h: 0, tx: 0, tz: 0, ty: 0, th: 0, mv: 0, bob: 0, on: false, emo: null, emoT: 0 };
      }
      function add(p) { remove(p.id); var o = makeBody(p); peers[p.id] = o; if (p.s) target(p.s); }
      function remove(id) {
        var o = peers[id]; if (!o) return;
        if (o.emo) drop(o.emo);
        drop(o.head); drop(o.tag); o.torso.geometry.dispose(); o.torso.material.dispose(); m.scene().remove(o.body); delete peers[id];
      }
      function target(r) {
        var o = peers[r[0]]; if (!o) return;
        o.tx = r[1]; o.tz = r[2]; o.ty = r[3]; o.th = r[4]; o.mv = r[5];
        if (!o.on) { o.x = o.tx; o.z = o.tz; o.y = o.ty; o.h = o.th; o.on = true; }
      }
      function clear() { Object.keys(peers).forEach(remove); }
      function status(text) { if (pill.textContent !== text) pill.textContent = text; }
      // หยุด = ปิดการเชื่อมต่อและคืนปุ่ม · text คือข้อความบนปุ่มหลังหยุด
      function stop(text) {
        want = false; gen++; clearTimeout(timer); var s = ws; ws = null; if (s) s.close(1000);
        clear(); note = text || ''; status(note || 'เล่นออนไลน์'); m.req(); sync();
      }
      function again(n) {
        if (++tries > 5) { stop('ต่อไม่ได้ แตะเพื่อลองใหม่'); return; }
        status(n || 'ออฟไลน์ กำลังลองใหม่…'); timer = setTimeout(connect, Math.min(30000, 2000 * tries * tries) + Math.random() * 1500);
      }
      pill.onclick = function () { if (want) stop(); else { want = true; tries = 0; note = ''; connect(); } };

      function connect() {
        var my = ++gen;
        status('กำลังเชื่อมต่อ…');
        getTicket().then(function (t) {
          if (my !== gen) return;
          if (!t) { stop('ล็อกอินด้วยอีเมลโรงเรียนก่อน'); return; }
          var sock = new WebSocket(url);
          ws = sock;
          sock.onopen = function () { sock.send(JSON.stringify({ t: 'join', ticket: t })); };
          sock.onmessage = function (ev) {
            if (my !== gen) return;
            var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.t === 'welcome') { clear(); tries = 0; sent = ''; shown = false; d.p.forEach(add); sync(); }
            else if (d.t === 'join') add(d.p);
            else if (d.t === 'leave') remove(d.id);
            else if (d.t === 'hide') { if (peers[d.id]) { peers[d.id].on = false; peers[d.id].body.visible = false; } }
            else if (d.t === 's') d.p.forEach(target);
            else if (d.t === 'e') { var o = peers[d.id]; if (o && o.on) pop(o.body, d.i, o); }
          };
          sock.onclose = function (ev) {
            if (my !== gen) return;
            ws = null; clear(); m.req();
            if (ev.code === 4001) { stop('เปิดออนไลน์ในจออื่นแล้ว'); return; }
            again(ev.code === 4002 ? 'คนเต็ม รอสักครู่…' : ''); sync();
          };
        }).catch(function () { if (my === gen) again(''); });
      }

      // ปุ่ม/จำนวนคน/แจ้งว่าออกจากมุมเดิน — ใช้ตัวจับเวลาเพราะ map.html หยุดวนภาพตอนดูมุมบน
      function sync() {
        var walking = m.view() === 'walk', on = !!ws && ws.readyState === 1;
        pill.classList.toggle('hidden', !walking); bar.classList.toggle('hidden', !walking || !on);
        if (on) status('ออนไลน์ ' + (Object.keys(peers).length + 1) + ' คน · ออก');
        if (on && !walking && shown) { ws.send('{"t":"v0"}'); shown = false; sent = ''; }
      }
      setInterval(sync, 300);

      g.CKMapNet.step = function (dt) {
        var walking = m.view() === 'walk';
        Object.keys(peers).forEach(function (id) {
          var o = peers[id];
          o.body.visible = walking && o.on;
          if (!o.on) return;
          var k = 1 - Math.exp(-12 * dt), far = Math.hypot(o.tx - o.x, o.tz - o.z) > 8;
          if (far) { o.x = o.tx; o.z = o.tz; o.y = o.ty; o.h = o.th; }
          else { o.x += (o.tx - o.x) * k; o.z += (o.tz - o.z) * k; o.y += (o.ty - o.y) * k; o.h += Math.atan2(Math.sin(o.th - o.h), Math.cos(o.th - o.h)) * k; }
          if (o.mv) o.bob += dt * 11;
          o.body.position.set(o.x * S, o.y * S + (o.mv ? Math.abs(Math.sin(o.bob)) * 0.02 : 0), o.z * S); o.body.rotation.y = o.h;
          expire(o, dt);
        });
        expire(mine, dt);
        if (!walking || !ws || ws.readyState !== 1) return;
        var now = performance.now();
        if (now - sentAt < 100) return;
        var moving = !!(walk.fwd || walk.turn || walk.side || walk.key.f || walk.key.s);
        var msg = JSON.stringify({ t: 'p', x: +(walk.x / S).toFixed(2), z: +(walk.z / S).toFixed(2), y: +walk.y.toFixed(2), h: +walk.bh.toFixed(2), m: moving ? 1 : 0 });
        if (msg === sent) return;
        ws.send(msg); sent = msg; sentAt = now; shown = true;
      };
      sync();
    }
  };
})(window);
