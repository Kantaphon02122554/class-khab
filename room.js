// ห้องเล่นรวมของเกมที่นักเรียนสร้าง: หน้าแม่เป็นคนต่อเซิร์ฟเวอร์ เกมในกรงแลกได้แค่ตัวเลขผ่าน CK.net
// ต้องโหลด mapnet.js (ตั๋วเข้าเล่น) และ game-sandbox.js ก่อน
(function (g) {
  var ERR = { no_room: 'ไม่พบห้องนี้', started: 'ห้องนี้เริ่มเล่นไปแล้ว', full: 'ห้องเต็มแล้ว', busy: 'ห้องเต็มทั้งระบบ ลองใหม่อีกสักครู่', bad: 'สร้างห้องไม่ได้', idle: 'ปิดห้องเพราะไม่มีใครเล่นนานเกินไป' };
  var cur = null;

  // เกมไหนเล่นหลายคนได้ และรองรับกี่คน (อ่านจากโค้ด ไม่ต้องรันก่อน)
  function detect(code) {
    if (!/\bCK\s*\.\s*net\s*\./.test(code || '')) return 0;
    var m = /\bCK\s*\.\s*net\s*\.\s*max\(\s*(\d{1,2})\s*\)/.exec(code);
    return Math.max(2, Math.min(45, m ? Number(m[1]) : 8));
  }
  // เล่นคนเดียว: ตอบเกมเหมือนอยู่ห้องคนเดียว จะได้ลองเกมได้โดยไม่ต้องสร้างห้อง
  function solo(d, post) {
    if (!d) return;
    if (d.ck === 'netready') post({ ckNet: 'start', a: { me: 1, host: 1, seed: 1 + Math.floor(Math.random() * 999999), players: [{ id: 1, name: 'เรา' }] } });
    else if (d.ck === 'net' && d.k === 'e') post({ ckNet: 'event', a: { id: 1, v: d.v } });
  }

  function close() { var c = cur; cur = null; if (!c) return; if (c.stop) c.stop(); if (c.ws) c.ws.close(1000); }

  // o = { join, anonKey, load(gameId) → Promise<{title, code} | {error}>, stage() → element ว่างในจอเกม, el(tag, cls, text), onTitle, onScore, onEnd(ข้อความ) }
  function open(o) {
    close();
    var me = cur = { ws: null, stop: null, game: null, room: null, post: null, ready: false, loading: false, queue: [], was: false };
    var dev = g.CKNET_DEV || {}, url = dev.url || 'wss://play.classkhab.com';
    var ticket = dev.ticket || function () { return g.CKNetTicket(o.anonKey); };
    var end = function (text) { if (cur !== me) return; close(); o.onEnd(text); };
    var send = function (m) { if (me.ws && me.ws.readyState === 1) me.ws.send(JSON.stringify(m)); };

    function lobby() {
      if (me.stop) { me.stop(); me.stop = null; me.post = null; me.ready = false; }
      var r = me.room, el = o.el, box = el('div', 'stage-msg');
      box.style.justifyContent = 'flex-start'; box.style.overflowY = 'auto';
      box.appendChild(el('div', null, 'รหัสห้อง'));
      var code = el('div', null, r.code); code.style.cssText = 'font-size:2.6rem;font-weight:800;letter-spacing:.2em;color:#fff;line-height:1.1';
      box.appendChild(code);
      box.appendChild(el('div', null, 'ในห้อง ' + r.players.length + ' จาก ' + r.max + ' คน'));
      var names = el('div'); names.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;justify-content:center';
      r.players.forEach(function (p) { var n = el('span', null, p[1] + (p[0] === r.host ? ' (เจ้าห้อง)' : '')); n.style.cssText = 'background:#1e293b;color:#fff;border-radius:999px;padding:2px 10px'; names.appendChild(n); });
      box.appendChild(names);
      if (r.you === r.host) {
        var b = el('button', null, r.players.length < 2 ? 'รอเพื่อนอย่างน้อย 1 คน' : 'เริ่มเกม');
        b.type = 'button'; b.disabled = r.players.length < 2; if (b.disabled) b.style.opacity = '.5';
        b.onclick = function () { send({ t: 'start' }); };
        box.appendChild(b);
      } else box.appendChild(el('div', null, 'รอเจ้าห้องกดเริ่ม'));
      o.stage().appendChild(box);
    }

    function play() {
      var host = o.stage();
      me.stop = g.CKSandbox.mount(host, me.game.code, {
        onScore: o.onScore,
        onKilled: function (why) { if (why === 'navigate') end('เกมนี้พยายามเปิดหน้าอื่น ระบบเลยปิดเกมไว้'); },
        onMessage: function (d, post) {
          if (cur !== me || !d) return;
          me.post = post;
          if (d.ck === 'netready' && !me.ready) {
            me.ready = true; var r = me.room;
            post({ ckNet: 'start', a: { me: r.you, host: r.host, seed: r.seed, players: r.players.map(function (p) { return { id: p[0], name: p[1] }; }) } });
            me.queue.splice(0).forEach(post);
          } else if (d.ck === 'net' && (d.k === 's' || d.k === 'e')) send({ t: d.k, v: d.v });
        }
      });
    }

    var inGame = function (d) { return d.t === 'e' ? d.l.map(function (x) { return { ckNet: 'event', a: { id: x[0], v: x[1] } }; }) : [{ ckNet: 'leave', a: { id: d.id } }]; };
    function onRoom(r) {
      if (r.started !== me.was) { me.was = r.started; me.queue = []; }
      me.room = r;
      if (o.onRoom) o.onRoom(r);
      if (!me.game) {
        if (me.loading) return;
        me.loading = true;
        o.load(r.game).then(function (x) {
          if (cur !== me) return;
          if (!x || x.error) { end((x && x.error) || 'โหลดเกมของห้องนี้ไม่ได้'); return; }
          me.game = x; o.onTitle(x.title); onRoom(me.room);
        });
        return;
      }
      if (!r.started) lobby(); else if (!me.stop) play();
    }

    ticket().then(function (t) {
      if (cur !== me) return;
      if (!t) { end('เข้าสู่ระบบด้วยอีเมลโรงเรียนก่อนนะ'); return; }
      var ws = new WebSocket(url); me.ws = ws;
      ws.onopen = function () { var m = { t: 'join', app: 'room', ticket: t }; for (var k in o.join) m[k] = o.join[k]; ws.send(JSON.stringify(m)); };
      ws.onmessage = function (ev) {
        if (cur !== me) return;
        var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d.t === 'room') onRoom(d);
        else if (d.t === 'err') end(ERR[d.e] || 'เข้าห้องไม่ได้');
        else if (d.t === 's') { if (me.post && me.ready) me.post({ ckNet: 'state', a: d.p.filter(function (x) { return x[0] !== me.room.you; }) }); }
        else if ((d.t === 'e' || d.t === 'gone') && me.room && me.room.started) {
          if (me.post && me.ready) inGame(d).forEach(me.post);
          else if (me.queue.length < 2000) me.queue = me.queue.concat(inGame(d));
        }
      };
      ws.onclose = function (ev) { if (cur === me && ev.code !== 4005) end(ev.code === 4001 ? 'เปิดห้องในจออื่นแล้ว' : 'หลุดจากห้อง ลองเข้าใหม่อีกครั้ง'); };
    }).catch(function () { end('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง'); });
  }

  g.CKRoom = { open: open, close: close, detect: detect, solo: solo, lobby: function () { if (cur && cur.ws && cur.ws.readyState === 1) cur.ws.send('{"t":"lobby"}'); } };
})(window);
