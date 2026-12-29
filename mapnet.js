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
        '#netDock,#netEmo,#netLog{position:absolute;left:calc(12px + env(safe-area-inset-left));z-index:31}' +
        '#netDock{top:calc(100px + env(safe-area-inset-top));display:flex;gap:8px}' +
        '#netDock button,#netEmo button{height:44px;min-width:44px;border:0;border-radius:999px;background:rgba(255,255,255,.92);color:#0f172a;cursor:pointer;font:600 15px Anuphan,sans-serif}' +
        '#netDock button{padding:0 16px;box-shadow:0 2px 8px rgba(15,23,42,.14)}#netEmoBtn{width:44px;padding:0!important;font-size:20px!important}#netEmoBtn[aria-expanded="true"]{outline:2px solid #2563eb}' +
        '#netEmo{top:calc(152px + env(safe-area-inset-top));display:flex;gap:4px;padding:4px;border-radius:999px;background:rgba(255,255,255,.95);box-shadow:0 8px 24px rgba(15,23,42,.18);z-index:33}#netEmo button{font-size:20px;background:none}#netEmo button:disabled{opacity:.45}' +
        '#netLog{top:calc(152px + env(safe-area-inset-top));z-index:30;display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:min(76%,340px);pointer-events:none}#netLog.low{top:calc(264px + env(safe-area-inset-top))}' +
        '#netLog div{background:rgba(15,23,42,.72);color:#fff;border-radius:10px;padding:3px 9px;font:500 13px/1.5 Anuphan,sans-serif;overflow-wrap:anywhere}#netLog b{margin-right:6px;color:#93c5fd}#netLog .fr b{color:#86efac}' +
        '@media (max-height:520px){#netLog div:nth-last-child(n+4){display:none}}' +
        '#netRules{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.5);font-family:Anuphan,sans-serif}' +
        '#netRules>div{background:#fff;color:#0f172a;border-radius:16px;padding:16px;max-width:380px;width:100%;max-height:100%;overflow:auto}#netRules h2{margin:0 0 8px;font-size:17px}#netRules ul{margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.6}' +
        '#netRules button{display:block;width:100%;min-height:44px;margin-top:8px;border-radius:12px;border:1px solid #e2e8f0;background:#fff;color:#0f172a;font:600 15px Anuphan,sans-serif;cursor:pointer}#netRules button.ok{background:#2563eb;border-color:#2563eb;color:#fff}' +
        '#netSay,#netFr{position:absolute;left:8px;right:8px;margin:0 auto;max-width:460px;top:calc(100px + env(safe-area-inset-top));z-index:32;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;padding:10px;font-family:Anuphan,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.18)}' +
        '#netSay .nsR,#netFr .nsR{display:flex;gap:8px;align-items:center}#netFr b{font-size:16px;overflow-wrap:anywhere}#netFr .nsGo{width:100%;margin-top:8px}#netSay button,#netFr button{font-family:inherit;cursor:pointer;min-height:44px;border-radius:12px;border:1px solid #e2e8f0;background:#fff;color:#0f172a;padding:0 14px;font-size:14px}' +
        '#netSay button[aria-pressed="true"]{background:#2563eb;border-color:#2563eb;color:#fff}#netSay .nsX,#netFr .nsX{margin-left:auto;padding:0;width:44px;flex:none}' +
        '#netSay input{flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid #cbd5e1;padding:0 12px;font:16px Anuphan,sans-serif;background:#fff;color:#0f172a}' +
        '#netSay .nsGo,#netFr .nsGo{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:600}#netSay button:disabled,#netFr button:disabled{opacity:.5}#netSay p,#netFr p{margin:6px 2px 0;font-size:12px;color:#64748b}#netSay p.er,#netFr p.er{color:#b91c1c}' +
        'html.dark #netSay,html.dark #netFr{background:#0f172a;color:#e2e8f0;border-color:#1e293b}html.dark #netFr button,html.dark #netSay button,html.dark #netSay input{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
        'html.dark #netSay button[aria-pressed="true"],html.dark #netSay .nsGo,html.dark #netFr .nsGo{background:#2563eb;border-color:#2563eb;color:#fff}html.dark #netSay p,html.dark #netFr p{color:#94a3b8}html.dark #netSay p.er,html.dark #netFr p.er{color:#fca5a5}' +
        'html.dark #netDock button,html.dark #netEmo{background:rgba(30,41,59,.95);color:#e2e8f0}html.dark #netRules>div{background:#0f172a;color:#e2e8f0}html.dark #netRules button{background:#1e293b;color:#e2e8f0;border-color:#334155}html.dark #netRules button.ok{background:#2563eb;border-color:#2563eb;color:#fff}' +
        '#netPill.hidden,#netDock.hidden,#netDock .hidden,#netEmo.hidden,#netLog.hidden,#netRules.hidden,#netSay.hidden,#netSay .hidden,#netFr.hidden,#netFr .hidden{display:none}' +
        // มือถือแนวตั้ง: ปุ่มออนไลน์อยู่ในช่องระหว่างปุ่มกลับกับแผนที่ย่อ (ข้อความยาวขึ้นสองบรรทัด) ไม่ให้ทับป้ายบอกทาง (#tgt)
        '@media (min-width:360px) and (max-width:600px){body.game #netPill{top:calc(18px + env(safe-area-inset-top));left:calc(50% - 18px);max-width:calc(100% - 210px);white-space:normal;line-height:1.3}}';
      document.head.appendChild(css);
      var pill = document.createElement('button'); pill.type = 'button'; pill.id = 'netPill'; pill.className = 'hidden'; pill.textContent = 'เล่นออนไลน์';
      var bar = document.createElement('div'); bar.id = 'netEmo'; bar.className = 'hidden';
      var emoOpen = false;
      EMO.forEach(function (e, i) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.setAttribute('aria-label', 'ส่งอีโมต ' + e);
        b.onclick = function () {
          b.blur();   // ไม่ให้กด Enter แล้วส่งอีโมตซ้ำ (Enter ใช้เปิดแชท)
          if (!ws || ws.readyState !== 1) return;
          emoOpen = false;
          ws.send(JSON.stringify({ t: 'e', i: i })); pop(walk.body, i, mine); sync();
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
      var lookBtn = el('button', { type: 'button', id: 'netLook', textContent: 'ตัวละคร' });
      lookBtn.onclick = function () { location.href = 'play.html'; };
      var emoBtn = el('button', { type: 'button', id: 'netEmoBtn', textContent: '😄' }); emoBtn.setAttribute('aria-label', 'อีโมต'); emoBtn.setAttribute('aria-expanded', 'false');
      var dock = el('div', { id: 'netDock', className: 'hidden' }, [lookBtn, sayBtn, emoBtn]), log = el('div', { id: 'netLog', className: 'hidden' });
      log.setAttribute('role', 'log'); log.setAttribute('aria-label', 'ข้อความในแผนที่');
      emoBtn.onclick = function () { emoBtn.blur(); emoOpen = !emoOpen; sync(); };
      function addLine(who, text, friend) {
        var row = el('div', { className: friend ? 'fr' : '' }, [el('b', { textContent: who }), el('span', { textContent: text })]);
        log.appendChild(row);
        while (log.children.length > 5) log.removeChild(log.firstChild);
        setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 30000);
      }
      var bFr = el('button', { type: 'button', textContent: 'เพื่อน' }), bAll = el('button', { type: 'button', textContent: 'ทุกคน' });
      var bX = el('button', { type: 'button', className: 'nsX', textContent: '✕' }); bX.setAttribute('aria-label', 'ปิดช่องแชท');
      var input = el('input', { type: 'text', maxLength: 80, placeholder: 'พิมพ์ข้อความ…', autocomplete: 'off' }); input.setAttribute('enterkeyhint', 'send'); input.setAttribute('aria-label', 'ข้อความ');
      var go = el('button', { type: 'button', className: 'nsGo', textContent: 'ส่ง' });
      var info = el('p'); info.setAttribute('aria-live', 'polite');
      var only = el('b', { textContent: 'คุยกับเพื่อน' }), rowMode = el('div', { className: 'nsR' }, [only, bFr, bAll, bX]), rowIn = el('div', { className: 'nsR' }, [input, go]); rowIn.style.marginTop = '8px';
      var panel = el('div', { id: 'netSay', className: 'hidden' }, [rowMode, rowIn, info]);
      // กติกา: ต้องกดยอมรับก่อนเล่นออนไลน์ครั้งแรก (เซิร์ฟเวอร์แชทรับข้อความเฉพาะหน้าที่ส่งรุ่นกติกามาด้วย)
      var RULES = 1, accepted = false;
      try { accepted = localStorage.getItem('classkhab_map_rules') === String(RULES); } catch (e) { /* ถามใหม่ทุกครั้ง */ }
      var rOk = el('button', { type: 'button', className: 'ok', textContent: 'ยอมรับและเล่นออนไลน์' }), rNo = el('button', { type: 'button', textContent: 'ยังก่อน' });
      var rules = el('div', { id: 'netRules', className: 'hidden' }, [el('div', {}, [
        el('h2', { textContent: 'กติกาก่อนเล่นออนไลน์' }),
        el('ul', {}, ['พูดสุภาพ ไม่ล้อเลียน ไม่กลั่นแกล้งกัน', 'ห้ามบอกชื่อจริง เบอร์โทร ไอดีไลน์ หรือที่อยู่ และห้ามส่งลิงก์', 'แอดมินอ่านข้อความแชทในแผนที่ได้ ทั้งที่ส่งหาเพื่อนและส่งหาทุกคน เก็บไว้ 30 วัน', 'ทำผิดกติกาอาจถูกระงับแชท'].map(function (t) { return el('li', { textContent: t }); })),
        rOk, rNo])]);
      rules.setAttribute('role', 'dialog'); rules.setAttribute('aria-label', 'กติกาก่อนเล่นออนไลน์');
      rNo.onclick = function () { rules.classList.add('hidden'); };
      rOk.onclick = function () { accepted = true; try { localStorage.setItem('classkhab_map_rules', String(RULES)); } catch (e) { /* ไม่เป็นไร */ } rules.classList.add('hidden'); start(); };
      $('stage').append(dock, log, panel, rules);
      // แตะในแผงแชทต้องไม่ไปเลื่อน/หมุนแผนที่
      ['pointerdown', 'touchstart', 'wheel', 'click', 'dblclick', 'keydown'].forEach(function (t) { [panel, dock, bar, rules].forEach(function (box) { box.addEventListener(t, function (e) { e.stopPropagation(); }); }); });
      // ---------- แตะตัวละครเพื่อแอดเพื่อน ----------
      // รหัสคนขอจากเซิร์ฟเวอร์เกมทีละคนตอนแตะ (Supabase เข้ารหัสมา) แล้ว social เป็นคนเปิดรหัสและบันทึก
      var canAdd = false, fr = null;
      var fName = el('b'), fNick = el('p'), fNote = el('p'), fGo = el('button', { type: 'button', className: 'nsGo' });
      var fX = el('button', { type: 'button', className: 'nsX', textContent: '✕' }); fX.setAttribute('aria-label', 'ปิด'); fNote.setAttribute('aria-live', 'polite');
      var frBox = el('div', { id: 'netFr', className: 'hidden' }, [el('div', { className: 'nsR' }, [fName, fX]), fNick, fNote, fGo]);
      frBox.setAttribute('role', 'dialog'); frBox.setAttribute('aria-label', 'เพิ่มเพื่อน');
      $('stage').append(frBox);
      ['pointerdown', 'touchstart', 'wheel', 'click', 'dblclick', 'keydown'].forEach(function (t) { frBox.addEventListener(t, function (e) { e.stopPropagation(); }); });
      fX.onclick = closeFr;
      window.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeFr(); });
      var FR_ERR = {
        nick_needed: 'ตั้งชื่อในโซเชียลก่อน จึงจะแอดเพื่อนได้', gone: 'คนนี้ยังเพิ่มจากแผนที่ไม่ได้ (อาจยังไม่ได้ตั้งชื่อในโซเชียล)',
        closed: 'โซเชียลของห้องคุณยังไม่เปิด', banned: 'คุณถูกระงับการใช้โซเชียลชั่วคราว', slow: 'กดเร็วไป รอสักครู่',
        auth: 'ล็อกอินในแอปใหม่ก่อน', need_email_login: 'ล็อกอินด้วยอีเมลโรงเรียนในแอปก่อน'
      };
      function closeFr() { if (!fr) return; clearTimeout(fr.wait); fr = null; frBox.classList.add('hidden'); sync(); }
      function frSay(text, bad, label, act) {
        fNote.textContent = text || ''; fNote.className = (bad ? 'er' : '') + (text ? '' : ' hidden');
        fGo.textContent = label || ''; fGo.className = 'nsGo' + (label ? '' : ' hidden'); fGo.disabled = !act; fGo.onclick = act || null;
      }
      function social(action, code) {
        var st = read('classkhab_student'), tok = null;
        try { tok = localStorage.getItem('classkhab_token'); } catch (e) { tok = null; }
        if (!tok || !st || !st.sid) return Promise.resolve({ ok: false, error: 'auth' });
        // av = สีประจำตัว ลำดับเดียวกับ COLORS ใน play.html (ใช้เฉพาะตอนเรายังไม่มีโปรไฟล์โซเชียล)
        var av = Math.max(0, ['#0f172a', '#2563eb', '#059669', '#d97706', '#e11d48', '#7c3aed'].indexOf((read('classkhab_profile') || {}).color));
        var body = { action: action, token: tok, sid: st.sid, m: code, av: av };
        if (dev.social) return dev.social(body);
        return fetch(SB + '/functions/v1/social', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: m.anonKey, Authorization: 'Bearer ' + m.anonKey }, body: JSON.stringify(body) })
          .then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: 'net' }; });
      }
      function frShow(c, r) {
        if (r.nick) { fNick.textContent = 'ชื่อในโซเชียล: ' + r.nick; fNick.className = ''; }
        if (!r.ok || r.enabled === false) {
          var why = r.enabled === false ? 'closed' : r.error, noNick = why === 'nick_needed';
          frSay(FR_ERR[why] || 'ไม่สำเร็จ แตะตัวละครใหม่อีกครั้ง', true, noNick ? 'ตั้งชื่อ' : '', noNick ? function () { location.href = 'play.html'; } : null);
          return;
        }
        if (r.is_following) { frSay('ถ้าอีกคนเพิ่มคุณด้วย จะคุยแบบเพื่อนได้', false, 'เพิ่มแล้ว'); return; }
        frSay('', false, 'เพิ่มเพื่อน', function () { fGo.disabled = true; social('follow', c.code).then(function (x) { if (fr === c) frShow(c, x); }); });
      }
      function openFr(id) {
        closeSay(); emoOpen = false;
        if (fr) clearTimeout(fr.wait);
        var c = fr = { id: id, code: null, wait: 0 };
        fName.textContent = peers[id].n; fNick.textContent = ''; fNick.className = 'hidden';
        frBox.classList.remove('hidden');
        if (teacher) frSay('บัญชีครูแอดเพื่อนได้ในหน้าโซเชียลของแอป');
        else {
          frSay('กำลังโหลด…');
          ws.send(JSON.stringify({ t: 'f', id: id }));
          c.wait = setTimeout(function () { if (fr === c && !c.code) frSay('โหลดไม่สำเร็จ แตะตัวละครใหม่อีกครั้ง', true); }, 6000);
        }
        sync();
      }
      function gotFr(d) {
        var c = fr; if (!c || c.id !== d.id || c.code || teacher) return;
        clearTimeout(c.wait);
        if (!d.f) { frSay('คนนี้เพิ่มจากแผนที่ไม่ได้ (บัญชีครู หรือต้องเปิดแผนที่ใหม่)'); return; }
        c.code = d.f;
        social('follow_status', c.code).then(function (r) { if (fr === c) frShow(c, r); });
      }
      // เห็นตัวจริงบนจอไหม: ยิงเส้นจากกล้องไปกลางตัวและหัว มีของทึบบังทั้งสองจุด = แตะไม่ติด
      // (ไม่นับตัวเราและตัวเพื่อนคนอื่น · ทำเฉพาะตอนจุดแตะโดนตัวละคร ไม่ได้ทำทุกเฟรม)
      var ray = null;
      function seen(cam, o) {
        var solid = [], skip = Object.keys(peers).map(function (k) { return peers[k].body; });
        skip.push(walk.body);
        (function add(x) {
          if (!x.visible || skip.indexOf(x) >= 0) return;
          if (x.isMesh && !x.isSkinnedMesh) { var mt = [].concat(x.material)[0]; if (mt && !(mt.transparent && mt.opacity < 0.6)) solid.push(x); }
          x.children.forEach(add);
        })(m.scene());
        ray = ray || new T.Raycaster();
        return [0.11, 0.19].some(function (up) {
          var dir = new T.Vector3(o.body.position.x, o.body.position.y + up, o.body.position.z).sub(cam.position);
          ray.far = dir.length() - 0.06; ray.set(cam.position, dir.normalize());
          return !ray.intersectObjects(solid, false).length;
        });
      }
      // map.html เรียกตอนแตะในมุมเดิน · x,y = จุดบนจอ
      function tap(x, y, w, h, cam) {
        if (!canAdd || !ws || ws.readyState !== 1 || m.view() !== 'walk') return false;
        var v = new T.Vector3(), hits = [];
        var at = function (p, up) { v.set(p.x, p.y + up, p.z).project(cam); return v.z > -1 && v.z < 1 ? [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h] : null; };
        Object.keys(peers).forEach(function (id) {
          var o = peers[id]; if (!o.on || !o.body.visible) return;
          var a = at(o.body.position, 0), b = at(o.body.position, 0.222); if (!a || !b) return;   // เท้า ถึง ป้ายชื่อ
          var dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
          var t = len2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
          if (Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) > Math.max(24, Math.sqrt(len2) * 0.3)) return;
          hits.push({ id: Number(id), o: o, d: cam.position.distanceTo(o.body.position) });
        });
        hits.sort(function (p, q) { return p.d - q.d; });   // ซ้อนกัน เอาคนหน้าสุด
        for (var i = 0; i < hits.length; i++) if (seen(cam, hits[i].o)) { openFr(hits[i].id); return true; }
        closeFr(); return false;
      }
      function hint(text, bad) { info.textContent = text || (mode === 'all' ? 'ส่งถึงเพื่อนและทุกคนในโรงเรียนที่เปิดโหมด "ทุกคน" · ข้อความถูกตรวจ และแอดมินอ่านได้' : 'คุยกับเพื่อนที่ติดตามกันทั้งสองฝั่ง · แอดมินอ่านข้อความได้'); info.className = bad ? 'er' : ''; }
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
        closeFr(); emoOpen = false; panel.classList.remove('hidden'); paintMode(); sync(); input.focus();
      }
      function closeSay() { if (panel.classList.contains('hidden')) return; panel.classList.add('hidden'); input.blur(); sync(); }
      var sending = false;
      function say() {
        var text = input.value.replace(/\s+/g, ' ').trim();
        if (!text || sending) return;
        sending = true; go.disabled = true; hint('กำลังส่ง…');
        chatReq({ t: 'map_say', scope: mode, body: text, rules: RULES }).then(function (r) {
          sending = false; go.disabled = false;
          if (!r.ok) { hint(sayError(r), true); return; }
          if (walk.body) bubble(walk.body, r.body || text, mode !== 'all', mine);
          addLine('ฉัน', r.body || text, mode !== 'all');
          input.value = ''; m.req();
          if (r.n === 0) hint(mode === 'all' ? 'ส่งแล้ว แต่ตอนนี้ยังไม่มีใครเปิดรับ' : 'ส่งแล้ว ตอนนี้ยังไม่มีเพื่อนออนไลน์');
          else closeSay();
        });
      }
      sayBtn.onclick = openSay; bX.onclick = closeSay; go.onclick = say;
      bFr.onclick = function () { setMode('friends'); input.focus(); }; bAll.onclick = function () { setMode('all'); input.focus(); };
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
        teacher_friends: 'บัญชีครูส่งได้แบบ "ทุกคน"', not_in_map: 'ต้องออนไลน์ในแผนที่ก่อน', rules: 'รีเฟรชหน้า แล้วกดเล่นออนไลน์เพื่ออ่านกติกาก่อน', login: 'ล็อกอินด้วยอีเมลโรงเรียนก่อน', auth: 'ต้องเข้าสู่ระบบใหม่อีกครั้ง'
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

      // ---- ตัวละครของแต่ละคน: ส่งเป็นเลขลำดับของตัวเลือกใน student2.js ----
      // ยังไม่เลือกตัวละคร = ไม่ส่ง คนอื่นเห็นเป็นกรวยแบบเดิม (ไม่เดาว่าเป็นชายหรือหญิง)
      var PARTS = ['body', 'hair', 'color', 'face'], NEAR = 8, kits = {}, building = false, clockN = 0, libP = null;
      function myLook() {
        var C = g.CKStudent; if (!C || !C.OPTIONS) return null;
        try { if (!/[?&]ava=2\b/.test(location.search) && !localStorage.getItem('classkhab_look3a')) return null; } catch (e) { return null; }
        var me = C.read();
        return PARTS.map(function (k) { return Math.max(0, C.OPTIONS[k].indexOf(me[k])); });
      }
      function lib() {   // คนที่ยังไม่เลือกตัวละคร โหลดตัววาดตอนมีเพื่อนที่เลือกแล้วเท่านั้น
        if (g.CKStudent) return g.CKStudent.OPTIONS ? Promise.resolve(g.CKStudent) : Promise.reject(new Error('old'));   // ?ava=1 = ตัวรุ่นเก่า
        return libP || (libP = new Promise(function (ok, no) { var s = el('script', { src: 'student2.js?v=3' }); s.onload = function () { ok(g.CKStudent); }; s.onerror = function () { libP = null; s.remove(); no(new Error('load')); }; document.head.appendChild(s); }));
      }
      function freeKit(key) {   // ลาย/รูปทรงใช้ร่วมกันทุกคนที่แต่งเหมือนกัน คืนหน่วยความจำเมื่อไม่มีใครใช้และเก็บเกินโควตา
        var k = kits[key]; delete kits[key];
        if (!k || !k.mesh) return;
        k.mesh.geometry.dispose(); if (k.mesh.material.map) k.mesh.material.map.dispose(); k.mesh.material.dispose();
      }
      function trimKits() {
        var idle = Object.keys(kits).filter(function (key) { return !kits[key].users && kits[key].done; }).sort(function (a, b) { return kits[a].at - kits[b].at; });
        while (Object.keys(kits).length > NEAR + 2 && idle.length) freeKit(idle.shift());
      }
      function undress(o) {
        if (!o.fig) return;
        o.body.remove(o.fig.object); o.fig.object.traverse(function (n) { if (n.isSkinnedMesh) n.skeleton.dispose(); });
        if (kits[o.key]) { kits[o.key].users--; kits[o.key].at = ++clockN; }
        o.fig = null; o.torso.visible = o.head.visible = true;
      }
      function putOn(id, o) {
        var key = o.a.join('.'), look = {};
        building = true;
        lib().then(function (C) {
          PARTS.forEach(function (k, i) { look[k] = C.OPTIONS[k][o.a[i]]; });
          var kit = kits[key] || (kits[key] = { users: 0, at: ++clockN, mesh: null, p: C.loadLook(m.encoding(), look, 512) });
          return kit.p.then(function (base) {
            kit.done = true;
            if (peers[id] !== o || !o.near || o.fig || kits[key] !== kit) return;
            var fig = base.make(look, 0.18);
            fig.object.traverse(function (n) { if (n.isMesh) { n.castShadow = false; kit.mesh = kit.mesh || n; } });
            kit.users++; o.key = key; o.fig = fig; o.amp = 0; o.phase = 0; o.t = Math.random() * 9; o.px = o.x; o.pz = o.z;
            o.body.add(fig.object); o.torso.visible = o.head.visible = false; fig.pose(0, 0, o.t); trimKits(); m.req();
          });
        }).catch(function () { if (kits[key] && !kits[key].users) delete kits[key]; o.fail = true; })   // โหลดไม่ได้ คงเป็นกรวย
          .then(function () { building = false; });
      }
      // เต็มตัวเฉพาะคนใกล้ที่สุด NEAR คน (คนที่มีตัวอยู่แล้วได้แต้มต่อ จะได้ไม่สลับไปมา) · สร้างทีละคน
      function dressNear() {
        var list = Object.keys(peers).filter(function (id) { var o = peers[id]; return o.a && o.on && !o.fail; }).map(function (id) {
          var o = peers[id]; return { id: id, o: o, d: Math.hypot(o.x * S - walk.x, o.z * S - walk.z) * (o.fig ? 0.8 : 1) };
        }).sort(function (a, b) { return a.d - b.d; });
        Object.keys(peers).forEach(function (id) { if (!peers[id].on) undress(peers[id]); });
        list.forEach(function (e, i) { e.o.near = i < NEAR; if (!e.o.near) undress(e.o); });
        if (building) return;
        for (var i = 0; i < list.length && i < NEAR; i++) if (!list[i].o.fig) { putOn(list[i].id, list[i].o); return; }
      }
      function stride(o, dt) {   // ท่าเดินคิดจากระยะที่ขยับจริง แบบเดียวกับตัวเราใน map.html
        var d = Math.hypot(o.x - o.px, o.z - o.pz) * S; o.px = o.x; o.pz = o.z; if (d > 0.2) d = 0;
        o.amp += (Math.min(1, (dt ? d / dt : 0) / 0.4) - o.amp) * (1 - Math.exp(-10 * dt));
        o.phase += d / o.fig.step * Math.PI * 2; o.t += dt; o.fig.pose(o.phase, o.amp, o.t);
      }

      // ตัวเพื่อน: โมเดลตามที่เขาเลือก ถ้าไม่ได้เลือก/อยู่ไกล = สีประจำตัว + ตัวอักษรแรกของชื่อ · มีป้ายชื่อเสมอ (ไม่ส่งรูปของใคร)
      function makeBody(p) {
        var body = new T.Group();
        var torso = new T.Mesh(new T.CylinderGeometry(0.026, 0.036, 0.1, 12), new T.MeshLambertMaterial({ color: p.c })); torso.position.y = 0.05; body.add(torso);
        var head = new T.Sprite(new T.SpriteMaterial({ map: m.avatarTexture({ c: p.c, b: '', o: '', t: Array.from(p.n)[0] || '' }) })); head.scale.set(0.1, 0.1, 1); head.position.y = 0.145; body.add(head);
        var tag = textSprite(p.n, '600 34px Anuphan, sans-serif', 320, 56, 'rgba(15,23,42,.75)', 0.26, 0.046); tag.position.y = 0.222; body.add(tag);
        body.visible = false; m.scene().add(body);
        return { n: String(p.n), a: Array.isArray(p.a) && p.a.length === 4 ? p.a : null, fig: null, body: body, torso: torso, head: head, tag: tag, x: 0, z: 0, y: 0, h: 0, tx: 0, tz: 0, ty: 0, th: 0, mv: 0, bob: 0, on: false, emo: null, emoT: 0 };
      }
      function add(p) { remove(p.id); var o = makeBody(p); peers[p.id] = o; if (p.s) target(p.s); }
      function remove(id) {
        var o = peers[id]; if (!o) return;
        if (fr && fr.id === Number(id)) closeFr();
        undress(o);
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
        clear(); chatClose(); chatOn = false; emoOpen = false; log.textContent = ''; if (mine.say) { drop(mine.say); mine.say = null; } note = text || ''; status(note || 'เล่นออนไลน์'); m.req(); sync();
      }
      function again(n) {
        if (++tries > 5) { stop('ต่อไม่ได้ แตะเพื่อลองใหม่'); return; }
        status(n || 'ออฟไลน์ กำลังลองใหม่…'); timer = setTimeout(connect, Math.min(30000, 2000 * tries * tries) + Math.random() * 1500);
      }
      function start() { want = true; tries = 0; note = ''; connect(); }
      pill.onclick = function () { pill.blur(); if (want) stop(); else if (!accepted) rules.classList.remove('hidden'); else start(); };

      function connect() {
        var my = ++gen;
        status('กำลังเชื่อมต่อ…');
        getTicket().then(function (t) {
          if (my !== gen) return;
          if (!t) { stop('ล็อกอินด้วยอีเมลโรงเรียนก่อน'); return; }
          var sock = new WebSocket(url);
          ws = sock;
          sock.onopen = function () { pickMode(); var mineLook = myLook(); sock.send(JSON.stringify({ t: 'join', ticket: t, cm: mode, a: mineLook || undefined })); };
          sock.onmessage = function (ev) {
            if (my !== gen) return;
            var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.t === 'welcome') { clear(); tries = 0; sent = ''; shown = false; canAdd = !!d.fr; allOn = !!d.all; chatOn = !!d.chat && (!teacher || allOn); pickMode(); if (mode === 'all') sock.send(JSON.stringify({ t: 'cm', v: mode })); d.p.forEach(add); sync(); }
            else if (d.t === 'b') {   // คนพูดอาจอยู่คนละห้องออนไลน์: ไม่มีตัวในจอ ก็ยังขึ้นในรายการข้อความ
              var f = peers[d.id], said = String(d.m).slice(0, 80);
              addLine(String(d.n || (f && f.n) || 'เพื่อน').slice(0, 20), said, !!d.f);
              if (f && f.on) { bubble(f.body, said, d.f, f); m.req(); }
            }
            else if (d.t === 'join') add(d.p);
            else if (d.t === 'f') gotFr(d);
            else if (d.t === 'leave') remove(d.id);
            else if (d.t === 'hide') { if (fr && fr.id === d.id) closeFr(); if (peers[d.id]) { peers[d.id].on = false; peers[d.id].body.visible = false; } }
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
        pill.classList.toggle('hidden', !walking);
        if (on) status('ออนไลน์ ' + (Object.keys(peers).length + 1) + ' คน · ออก');
        if (on && walking) dressNear();
        if (!walking || !on || !chatOn) panel.classList.add('hidden');
        if (!walking) rules.classList.add('hidden');
        if (!walking || !on) closeFr();
        var typing = !panel.classList.contains('hidden') || !!fr;
        dock.classList.toggle('hidden', !walking || typing);
        sayBtn.classList.toggle('hidden', !on || !chatOn);
        emoBtn.classList.toggle('hidden', !on);
        bar.classList.toggle('hidden', !walking || !on || typing || !emoOpen);
        emoBtn.setAttribute('aria-expanded', String(emoOpen));
        log.classList.toggle('hidden', !walking || !on); log.classList.toggle('low', typing);
        if (on && !walking && shown) { ws.send('{"t":"v0"}'); shown = false; sent = ''; }
      }
      setInterval(sync, 300);

      g.CKMapNet.tap = tap;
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
          o.body.position.set(o.x * S, o.y * S + (o.mv && !o.fig ? Math.abs(Math.sin(o.bob)) * 0.02 : 0), o.z * S); o.body.rotation.y = o.h;
          if (o.fig && walking) stride(o, dt);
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
