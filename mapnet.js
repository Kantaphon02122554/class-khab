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
      // แชทลูกโป่ง: ข้อความส่งผ่านเซิร์ฟเวอร์แชท (/chat ตรวจก่อน) ส่วนลูกโป่งของเพื่อนมาทางเกม
      var chatOn = false, allOn = false, teacher = !!(read('classkhab_teacher') || {}).token, mode = 'friends';
      // โหมด "ทุกคน" เปิดเมื่อเซิร์ฟเวอร์บอกว่าเปิด · บัญชีครูไม่มีเพื่อน จึงใช้ได้เฉพาะ "ทุกคน"
      function pickMode() {
        var saved = ''; try { saved = localStorage.getItem('classkhab_map_chat'); } catch (e) { /* ใช้ค่าเริ่มต้น */ }
        mode = teacher ? 'all' : (allOn && saved === 'all' ? 'all' : 'friends');
      }

      var css = document.createElement('style');
      css.textContent = '#netPill{position:absolute;left:50%;transform:translateX(-50%);top:calc(64px + env(safe-area-inset-top));z-index:31;background:rgba(15,23,42,.82);color:#fff;border-radius:999px;padding:4px 12px;font-size:13px;white-space:nowrap;border:0;font-family:inherit;cursor:pointer;min-height:32px}' +
        '#netEmo{position:absolute;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:31;display:flex;flex-direction:column;gap:6px}#netEmo button{width:44px;height:44px;border:0;border-radius:50%;background:rgba(255,255,255,.92);font-size:20px;cursor:pointer}#netEmo button:disabled{opacity:.45}' +
        '#netSayBtn{position:absolute;right:64px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:31;height:44px;padding:0 18px;border:0;border-radius:999px;background:rgba(255,255,255,.92);color:#0f172a;font:600 15px Anuphan,sans-serif;cursor:pointer}' +
        '#netSay{position:absolute;left:8px;right:8px;margin:0 auto;max-width:460px;top:calc(104px + env(safe-area-inset-top));z-index:32;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;padding:10px;font-family:Anuphan,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.18)}' +
        '#netSay .nsR{display:flex;gap:8px;align-items:center}#netSay button{font-family:inherit;cursor:pointer;min-height:44px;border-radius:12px;border:1px solid #e2e8f0;background:#fff;color:#0f172a;padding:0 14px;font-size:14px}' +
        '#netSay button[aria-pressed="true"]{background:#2563eb;border-color:#2563eb;color:#fff}#netSay .nsX{margin-left:auto;padding:0;width:44px}' +
        '#netSay input{flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid #cbd5e1;padding:0 12px;font:16px Anuphan,sans-serif;background:#fff;color:#0f172a}' +
        '#netSay .nsGo{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:600}#netSay button:disabled{opacity:.5}#netSay p{margin:6px 2px 0;font-size:12px;color:#64748b}#netSay p.er{color:#b91c1c}' +
        'html.dark #netSay{background:#0f172a;color:#e2e8f0;border-color:#1e293b}html.dark #netSay button,html.dark #netSay input{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
        'html.dark #netSay button[aria-pressed="true"],html.dark #netSay .nsGo{background:#2563eb;border-color:#2563eb;color:#fff}html.dark #netSay p{color:#94a3b8}html.dark #netSay p.er{color:#fca5a5}' +
        '#netSay.hidden,#netSayBtn.hidden,#netSay .hidden{display:none}' +
        '#netPill.hidden,#netEmo.hidden{display:none}';
      document.head.appendChild(css);
      var pill = document.createElement('button'); pill.type = 'button'; pill.id = 'netPill'; pill.className = 'hidden'; pill.textContent = 'เล่นออนไลน์';
      var bar = document.createElement('div'); bar.id = 'netEmo'; bar.className = 'hidden';
      EMO.forEach(function (e, i) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.setAttribute('aria-label', 'ส่งอีโมต ' + e);
        b.onclick = function () {
          b.blur();   // ไม่ให้กด Enter แล้วส่งอีโมตซ้ำ (Enter ใช้เปิดแชท)
          if (!ws || ws.readyState !== 1) return;
          ws.send(JSON.stringify({ t: 'e', i: i })); pop(walk.body, i, mine);
          Array.prototype.forEach.call(bar.children, function (x) { x.disabled = true; });
          setTimeout(function () { Array.prototype.forEach.call(bar.children, function (x) { x.disabled = false; }); }, 1600);
        };
        bar.appendChild(b);
      });
      $('stage').append(pill, bar);
      var mine = {};

      // ---------- ช่องพิมพ์ ----------
      var el = function (tag, props, kids) { var e = document.createElement(tag); Object.assign(e, props || {}); (kids || []).forEach(function (k) { e.appendChild(k); }); return e; };
      var sayBtn = el('button', { type: 'button', id: 'netSayBtn', className: 'hidden', textContent: 'แชท' });
      var bFr = el('button', { type: 'button', textContent: 'เพื่อน' }), bAll = el('button', { type: 'button', textContent: 'ทุกคน' });
      var bX = el('button', { type: 'button', className: 'nsX', textContent: '✕' }); bX.setAttribute('aria-label', 'ปิดช่องแชท');
      var input = el('input', { type: 'text', maxLength: 80, placeholder: 'พิมพ์ข้อความ…', autocomplete: 'off' }); input.setAttribute('enterkeyhint', 'send'); input.setAttribute('aria-label', 'ข้อความ');
      var go = el('button', { type: 'button', className: 'nsGo', textContent: 'ส่ง' });
      var info = el('p'); info.setAttribute('aria-live', 'polite');
      var only = el('b', { textContent: 'คุยกับเพื่อน' }), rowMode = el('div', { className: 'nsR' }, [only, bFr, bAll, bX]), rowIn = el('div', { className: 'nsR' }, [input, go]); rowIn.style.marginTop = '8px';
      var panel = el('div', { id: 'netSay', className: 'hidden' }, [rowMode, rowIn, info]);
      $('stage').append(sayBtn, panel);
      // แตะในแผงแชทต้องไม่ไปเลื่อน/หมุนแผนที่
      ['pointerdown', 'touchstart', 'wheel', 'click', 'dblclick'].forEach(function (t) { panel.addEventListener(t, function (e) { e.stopPropagation(); }); });
      function hint(text, bad) { info.textContent = text || (mode === 'all' ? 'เห็นได้เฉพาะเพื่อน และคนที่เปิดโหมด "ทุกคน" · ข้อความถูกตรวจ พิมพ์สุภาพ' : 'คุยกับเพื่อนที่ติดตามกันทั้งสองฝั่ง และไม่เห็นข้อความของคนอื่น'); info.className = bad ? 'er' : ''; }
      function paintMode() {
        only.classList.toggle('hidden', allOn); bFr.classList.toggle('hidden', teacher || !allOn); bAll.classList.toggle('hidden', teacher || !allOn);
        bFr.setAttribute('aria-pressed', String(mode === 'friends')); bAll.setAttribute('aria-pressed', String(mode === 'all'));
        hint();
      }
      function setMode(v) {
        mode = v; try { localStorage.setItem('classkhab_map_chat', v); } catch (e) { /* ไม่เป็นไร */ }
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'cm', v: v }));
        paintMode();
      }
      function openSay() {
        if (!chatOn || m.view() !== 'walk') return;
        walk.key.f = walk.key.t = walk.key.s = 0;
        panel.classList.remove('hidden'); sayBtn.classList.add('hidden'); paintMode(); input.focus();
      }
      function closeSay() { if (panel.classList.contains('hidden')) return; panel.classList.add('hidden'); input.blur(); sync(); }
      var sending = false;
      function say() {
        var text = input.value.replace(/\s+/g, ' ').trim();
        if (!text || sending) return;
        sending = true; go.disabled = true; hint('กำลังส่ง…');
        chatReq({ t: 'map_say', scope: mode, body: text }).then(function (r) {
          sending = false; go.disabled = false;
          if (!r.ok) { hint(sayError(r), true); return; }
          if (walk.body) bubble(walk.body, r.body || text, mode !== 'all', mine);
          input.value = ''; m.req();
          if (r.n === 0) hint(mode === 'all' ? 'ส่งแล้ว แต่ตอนนี้ยังไม่มีเพื่อนหรือคนที่เปิดโหมด "ทุกคน" อยู่ด้วย' : 'ส่งแล้ว ตอนนี้ยังไม่มีเพื่อนอยู่ด้วย');
          else closeSay();
        });
      }
      sayBtn.onclick = openSay; bX.onclick = closeSay; go.onclick = say;
      bFr.onclick = function () { setMode('friends'); }; bAll.onclick = function () { setMode('all'); };
      // ปุ่มที่พิมพ์ในช่องต้องไม่ทำให้ตัวละครเดิน
      input.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); say(); }
        else if (e.key === 'Escape') closeSay();
      });
      input.addEventListener('keyup', function (e) { e.stopPropagation(); });
      input.addEventListener('focus', function () { walk.key.f = walk.key.t = walk.key.s = 0; });
      window.addEventListener('keydown', function (e) {
        var at = e.target;
        if (e.key === 'Enter' && chatOn && m.view() === 'walk' && panel.classList.contains('hidden') && (at === document.body || (at && at.tagName === 'CANVAS'))) { e.preventDefault(); openSay(); }
      });
      var ERR = {
        slow: 'ช้าลงหน่อย รอสักครู่แล้วส่งใหม่', rate: 'ส่งบ่อยเกินไป รอสักครู่', filter_link: 'ห้ามส่งลิงก์', filter_contact: 'ห้ามส่งเบอร์โทร ไอดีไลน์ หรืออีเมล', filter_word: 'ข้อความมีคำที่ไม่อนุญาต', filter_empty: 'พิมพ์ข้อความก่อนส่ง',
        ai_bullying: 'ข้อความนี้ถูกมองว่าล้อเลียนหรือไม่สุภาพ', ai_sexual: 'ข้อความนี้ไม่เหมาะสม', ai_private: 'ห้ามใส่ข้อมูลส่วนตัว (ชื่อจริง เบอร์ ไอดี ที่อยู่)', ai_other: 'ข้อความนี้ใช้ไม่ได้',
        care: 'ยังส่งไม่ได้ แต่เราห่วงคุณ ถ้าไม่สบายใจ โทรสายด่วนสุขภาพจิต 1323 ได้ตลอด 24 ชั่วโมง หรือคุยกับครูที่ไว้ใจ', review_unavailable: 'ระบบตรวจยังใช้ไม่ได้ชั่วคราว ลองใหม่ภายหลัง',
        banned: 'คุณถูกระงับการใช้แชทชั่วคราว', map_day: 'วันนี้ส่งแบบ "ทุกคน" ครบแล้ว ส่งหาเพื่อนได้ต่อ', map_full: 'วันนี้แชท "ทุกคน" เต็มแล้ว ส่งหาเพื่อนได้ต่อ', all_closed: 'แชท "ทุกคน" ปิดอยู่ตอนนี้',
        teacher_friends: 'บัญชีครูส่งได้แบบ "ทุกคน"', not_in_map: 'ต้องออนไลน์ในแผนที่ก่อน', login: 'ล็อกอินด้วยอีเมลโรงเรียนก่อน', auth: 'ต้องเข้าสู่ระบบใหม่อีกครั้ง'
      };
      function sayError(r) {
        if (r.error === 'banned' && r.auto) return 'ผิดกติกาซ้ำ ระบบระงับการใช้แชทของคุณ ' + (Number(r.hours) || 24) + ' ชั่วโมง';
        var msg = ERR[r.error] || 'ส่งไม่สำเร็จ ลองใหม่';
        if (typeof r.left === 'number' && /word|sexual/.test(r.error)) msg += ' (เตือนครั้งที่ ' + (3 - r.left) + ' จาก 3 ถ้าครบจะถูกระงับอัตโนมัติ)';
        return msg;
      }

      // ---------- ต่อเซิร์ฟเวอร์แชท (ต่อเมื่อส่งข้อความแรกเท่านั้น) ----------
      var cws = null, cready = null, cseq = 0, cwait = {};
      function chatTicket() {
        if (dev.chatTicket) return dev.chatTicket();
        var t = read('classkhab_teacher'), st = read('classkhab_student'), tok = null;
        try { tok = localStorage.getItem('classkhab_token'); } catch (e) { tok = null; }
        var body = t && t.token ? { ttoken: t.token } : (tok && st && st.sid ? { token: tok, sid: st.sid } : null);
        if (!body) return Promise.resolve({ ok: false, error: 'login' });
        body.action = 'ticket';
        return fetch(SB + '/functions/v1/chat-gate', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: m.anonKey, Authorization: 'Bearer ' + m.anonKey }, body: JSON.stringify(body) })
          .then(function (r) { return r.json().then(function (j) { return r.ok ? j : { ok: false, error: j.error || 'net' }; }); })
          .catch(function () { return { ok: false, error: 'net' }; });
      }
      function chatClose() {
        var c = cws; cws = null; cready = null; if (c) c.close(1000);
        var w = cwait; cwait = {}; Object.keys(w).forEach(function (q) { w[q]({ ok: false, error: 'net' }); });
      }
      function chatConnect() {
        if (cready) return cready;
        cready = chatTicket().then(function (t) {
          if (!t.ok) { cready = null; return t; }
          return new Promise(function (resolve) {
            var c = new WebSocket(url.replace(/\/$/, '') + '/chat'), up = false;
            cws = c;
            var wait = setTimeout(function () { c.close(); }, 10000);
            c.onopen = function () { c.send(JSON.stringify({ t: 'auth', ticket: t.ticket })); };
            c.onmessage = function (ev) {
              var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
              if (d.t === 'hello') { up = true; clearTimeout(wait); resolve({ ok: true }); }
              else if (d.t === 'r' && cwait[d.q]) { var f = cwait[d.q]; delete cwait[d.q]; f(d); }
            };
            c.onclose = function () {
              clearTimeout(wait);
              if (cws === c) chatClose();
              if (!up) resolve({ ok: false, error: 'net' });
            };
          });
        });
        return cready;
      }
      function chatReq(msg) {
        return chatConnect().then(function (ok) {
          if (!ok.ok || !cws || cws.readyState !== 1) return ok.ok ? { ok: false, error: 'net' } : ok;
          return new Promise(function (resolve) {
            var q = msg.q = ++cseq, t = setTimeout(function () { if (cwait[q]) { delete cwait[q]; resolve({ ok: false, error: 'net' }); } }, 40000);
            cwait[q] = function (r) { clearTimeout(t); resolve(r); };
            cws.send(JSON.stringify(msg));
          });
        });
      }

      // ---------- ลูกโป่งข้อความบนหัว ----------
      function wrap(x, text, max) {
        var parts = window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter('th', { granularity: 'word' }).segment(text), function (p) { return p.segment; }) : text.split(/(?= )/);
        var lines = [''];
        parts.forEach(function (p) {
          if (x.measureText(lines[lines.length - 1] + p).width <= max) { lines[lines.length - 1] += p; return; }
          if (x.measureText(p).width <= max) { lines.push(p.replace(/^ /, '')); return; }
          Array.from(p).forEach(function (ch) { if (x.measureText(lines[lines.length - 1] + ch).width > max) lines.push(''); lines[lines.length - 1] += ch; });
        });
        lines = lines.filter(function (l) { return l.trim(); });
        if (lines.length > 4) { lines.length = 4; lines[3] = lines[3].slice(0, -1) + '…'; }
        return lines;
      }
      function bubble(body, text, friend, holder) {
        if (holder.say) drop(holder.say);
        var font = '500 32px Anuphan, sans-serif', c = document.createElement('canvas'), x = c.getContext('2d');
        x.font = font;
        var lines = wrap(x, String(text), 380), w = 0;
        lines.forEach(function (l) { w = Math.max(w, x.measureText(l).width); });
        c.width = Math.ceil(w) + 40; c.height = lines.length * 44 + 36;
        var r = 22, bw = c.width, bh = c.height - 14;
        x.fillStyle = friend ? '#dcfce7' : '#ffffff';
        x.beginPath(); x.moveTo(r, 0); x.arcTo(bw, 0, bw, bh, r); x.arcTo(bw, bh, 0, bh, r); x.arcTo(0, bh, 0, 0, r); x.arcTo(0, 0, bw, 0, r); x.closePath(); x.fill();
        x.beginPath(); x.moveTo(bw / 2 - 12, bh - 1); x.lineTo(bw / 2, c.height); x.lineTo(bw / 2 + 12, bh - 1); x.fill();
        x.font = font; x.fillStyle = '#0f172a'; x.textAlign = 'center'; x.textBaseline = 'middle';
        lines.forEach(function (l, i) { x.fillText(l, bw / 2, 34 + i * 44); });
        var tx = new T.CanvasTexture(c); tx.minFilter = T.LinearFilter;
        var sp = new T.Sprite(new T.SpriteMaterial({ map: tx, transparent: true, depthWrite: false, depthTest: false }));
        sp.center.set(0.5, 0); sp.scale.set(c.width * 0.0008, c.height * 0.0008, 1); sp.position.y = 0.25; sp.renderOrder = 10;
        holder.say = sp; holder.sayUntil = performance.now() + 5000 + String(text).length * 80;   // นับตามนาฬิกาจริง เครื่องช้าก็หายตรงเวลา
        if (holder.emo) holder.emo.position.y = emoY(holder);
        body.add(sp);
      }
      function emoY(holder) { return holder.say ? 0.3 + holder.say.scale.y : 0.29; }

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
        holder.emo = textSprite(EMO[i], '80px sans-serif', 128, 128, null, 0.09, 0.09); holder.emo.position.y = emoY(holder); holder.emoT = 2.2; holder.emo.renderOrder = 11; holder.emo.material.depthTest = false;
        body.add(holder.emo);
      }
      function expire(holder, dt) {
        if (holder.emo && (holder.emoT -= dt) <= 0) { drop(holder.emo); holder.emo = null; }
        if (holder.say && performance.now() > holder.sayUntil) { drop(holder.say); holder.say = null; if (holder.emo) holder.emo.position.y = emoY(holder); m.req(); }
      }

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
        if (o.say) drop(o.say);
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
        clear(); chatClose(); chatOn = false; if (mine.say) { drop(mine.say); mine.say = null; } note = text || ''; status(note || 'เล่นออนไลน์'); m.req(); sync();
      }
      function again(n) {
        if (++tries > 5) { stop('ต่อไม่ได้ แตะเพื่อลองใหม่'); return; }
        status(n || 'ออฟไลน์ กำลังลองใหม่…'); timer = setTimeout(connect, Math.min(30000, 2000 * tries * tries) + Math.random() * 1500);
      }
      pill.onclick = function () { pill.blur(); if (want) stop(); else { want = true; tries = 0; note = ''; connect(); } };

      function connect() {
        var my = ++gen;
        status('กำลังเชื่อมต่อ…');
        getTicket().then(function (t) {
          if (my !== gen) return;
          if (!t) { stop('ล็อกอินด้วยอีเมลโรงเรียนก่อน'); return; }
          var sock = new WebSocket(url);
          ws = sock;
          sock.onopen = function () { pickMode(); sock.send(JSON.stringify({ t: 'join', ticket: t, cm: mode })); };
          sock.onmessage = function (ev) {
            if (my !== gen) return;
            var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.t === 'welcome') { clear(); tries = 0; sent = ''; shown = false; allOn = !!d.all; chatOn = !!d.chat && (!teacher || allOn); pickMode(); if (mode === 'all') sock.send(JSON.stringify({ t: 'cm', v: mode })); d.p.forEach(add); sync(); }
            else if (d.t === 'b') { var f = peers[d.id]; if (f && f.on) { bubble(f.body, String(d.m).slice(0, 80), d.f, f); m.req(); } }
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
        if (!walking || !on || !chatOn) panel.classList.add('hidden');
        sayBtn.classList.toggle('hidden', !walking || !on || !chatOn || !panel.classList.contains('hidden'));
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
