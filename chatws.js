// แชท ClassKhab ผ่าน WebSocket (wss://play.classkhab.com/chat) ใช้ร่วมกัน: แชทห้อง โอเพ่นแชท ห้องครู แชทส่วนตัว และแชทกลุ่ม
// ไม่มี polling: ต่อครั้งเดียว ข้อความใหม่ถูกส่งมาเอง หลุดแล้วต่อใหม่อัตโนมัติ
// เปิดห้อง = โหลดเฉพาะข้อความวันนี้ (เวลาไทย) ถ้ายังไม่มี โหลด 30 ข้อความล่าสุด · เลื่อนขึ้นถึงบนสุดจึงโหลดเก่ากว่าทีละ 50
// ลิงก์ YouTube แสดงเป็นตัวอย่างคลิป ลิงก์อื่นเป็นข้อความธรรมดา (ไม่ทำเป็นลิงก์กดได้)
(function (g) {
  'use strict';
  var GATE = 'https://apolfnkholadtprbyehh.supabase.co/functions/v1/chat-gate';
  var HTTP = 'https://play.classkhab.com';
  var RX_SET = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
  var cfg = { anon: '', auth: function () { return null; } };
  var dev = g.CKCHAT_DEV || {};
  if (dev.http) HTTP = dev.http;
  var WSURL = dev.url || 'wss://play.classkhab.com/chat';

  var ERR = {
    room: 'เข้าแชทนี้ไม่ได้', banned: 'คุณถูกระงับการใช้แชทชั่วคราว', rate10: 'ส่งเร็วเกินไป (ได้ 10 ข้อความต่อ 10 วินาที) รอสักครู่',
    slow: 'ส่งเร็วเกินไป รอ 5 วินาทีแล้วส่งใหม่', rate: 'ส่งบ่อยเกินไป รอสักครู่',
    filter_link: 'ห้ามส่งลิงก์ (ยกเว้นลิงก์ YouTube)', filter_contact: 'ห้ามส่งเบอร์โทร ไอดีไลน์ หรืออีเมล', filter_empty: 'พิมพ์ข้อความก่อนส่ง', filter_word: 'ข้อความมีคำที่ไม่อนุญาต',
    ai_bullying: 'ข้อความนี้ถูกมองว่าล้อเลียนหรือไม่สุภาพ', ai_sexual: 'ข้อความนี้ไม่เหมาะสม', ai_private: 'ห้ามใส่ข้อมูลส่วนตัว (ชื่อจริง เบอร์ ไอดี ที่อยู่) ของตัวเองหรือคนอื่น', ai_other: 'ข้อความนี้ใช้ไม่ได้ในแชต (ขายของ ลิงก์ ชวนไปที่อื่น หรือชวนนัดเจอ)',
    review_unavailable: 'ระบบตรวจยังใช้ไม่ได้ชั่วคราว ลองใหม่ภายหลัง', care: 'ยังส่งไม่ได้ แต่เราห่วงคุณ ถ้าไม่สบายใจ โทรสายด่วนสุขภาพจิต 1323 ได้ตลอด 24 ชั่วโมง หรือบอกครูที่ไว้ใจ',
    img: 'ไฟล์รูปใช้ไม่ได้ ลองรูปอื่น', img_sexual: 'รูปนี้ไม่เหมาะสม ส่งไม่ได้', img_violence: 'รูปนี้มีความรุนแรง ส่งไม่ได้', img_private: 'รูปนี้มีข้อมูลส่วนตัว (บัตร เอกสาร หน้าจอแชท ที่อยู่) ส่งไม่ได้',
    img_bullying: 'รูปนี้อาจทำให้คนอื่นอับอาย ส่งไม่ได้', img_other: 'รูปนี้ใช้ในแชทไม่ได้ (โฆษณา QR ยาเสพติด เหล้า บุหรี่ ฯลฯ)', big: 'รูปใหญ่เกินไป',
    not_mutual: 'ต้องติดตามกันทั้งสองฝ่ายก่อน', forbidden: 'ทำไม่ได้', full: 'กลุ่มเต็มแล้ว (สูงสุด 100 คน)', title: 'ตั้งชื่อกลุ่มก่อน', too_many: 'สร้างกลุ่มได้สูงสุด 20 กลุ่ม',
    file_ext: 'ส่งได้เฉพาะ PDF, Word (doc/docx), Excel (xls/xlsx), PowerPoint (ppt/pptx)', file_type: 'ไฟล์นี้ไม่ใช่เอกสารตามนามสกุลที่ตั้งไว้ ส่งไม่ได้', file_macro: 'ไฟล์นี้มีมาโครหรือโปรแกรมฝังอยู่ ส่งไม่ได้',
    file_script: 'ไฟล์ PDF นี้มีสคริปต์หรือไฟล์ฝังอยู่ ส่งไม่ได้', file_big: 'ไฟล์ใหญ่เกิน 10 MB', file_quota: 'พื้นที่ไฟล์ของคุณเต็ม (200 MB) ลบไฟล์เก่าที่ส่งไว้ก่อนแล้วส่งใหม่',
    file_rate: 'ส่งไฟล์ได้ 10 ไฟล์ต่อ 10 นาที รอสักครู่', file_name: 'ชื่อไฟล์มีคำที่ไม่อนุญาต (เบอร์ ลิงก์ คำหยาบ) เปลี่ยนชื่อไฟล์ก่อน', file_full: 'พื้นที่เก็บไฟล์ของระบบเต็ม ลองใหม่ภายหลัง',
    file_gone: 'ไฟล์หมดอายุแล้ว', file_none: 'ไม่พบไฟล์ หรือคุณไม่มีสิทธิ์ดาวน์โหลด',
    login: 'ต้องเข้าสู่ระบบด้วยอีเมลโรงเรียน (หรือรหัสครู) ก่อนใช้แชท', auth: 'ต้องเข้าสู่ระบบใหม่อีกครั้ง', net: 'เชื่อมต่อแชทไม่ได้ กำลังลองใหม่…', unavailable: 'โหลดไม่สำเร็จ ลองใหม่', server: 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่', bad: 'ทำไม่ได้',
  };
  function errText(r) {
    if (!r) return ERR.net;
    if (r.error === 'banned' && r.auto) { var h = Number(r.hours) || 24; return 'ผิดกติกาซ้ำ ระบบระงับการใช้แชทของคุณ ' + (h >= 24 ? Math.round(h / 24) + ' วัน' : h + ' ชั่วโมง'); }
    if (r.error === 'banned' && r.until) return ERR.banned + ' ถึง ' + new Date(r.until).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
    var m = ERR[r.error] || 'ส่งไม่สำเร็จ ลองใหม่';
    if (typeof r.left === 'number' && /word|sexual/.test(r.error)) m += ' (เตือนครั้งที่ ' + (3 - r.left) + ' จาก 3 ถ้าครบจะถูกระงับอัตโนมัติ)';
    return m;
  }

  // ---------- การเชื่อมต่อ ----------
  var ws = null, ready = null, hello = null, seq = 0, wait = new Map(), views = new Map(), listeners = {}, retry = 0, retryTimer = 0, lastErr = null;
  function emit(t, d) { (listeners[t] || []).forEach(function (f) { try { f(d); } catch (e) { console.error(e); } }); }
  function on(t, f) { (listeners[t] = listeners[t] || []).push(f); }
  function askTicket() {
    var body = cfg.auth();
    if (!body) return Promise.resolve({ ok: false, error: 'login' });
    body.action = 'ticket';
    return fetch(GATE, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anon, Authorization: 'Bearer ' + cfg.anon }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return r.ok ? j : { ok: false, error: j.error || (r.status === 401 ? 'auth' : 'net') }; }); })
      .catch(function () { return { ok: false, error: 'net' }; });
  }
  function connect() {
    if (ready) return ready;
    ready = new Promise(function (resolve) {
      (dev.ticket ? dev.ticket() : askTicket()).then(function (t) {
        if (!t.ok) { ready = null; lastErr = t.error; if (t.error === 'net') later(); resolve({ ok: false, error: t.error }); return; }
        var s;
        try { s = new WebSocket(WSURL); } catch (e) { ready = null; later(); resolve({ ok: false, error: 'net' }); return; }
        ws = s;
        var done = false;
        s.onopen = function () { s.send(JSON.stringify({ t: 'auth', ticket: t.ticket })); };
        s.onmessage = function (e) {
          var d; try { d = JSON.parse(e.data); } catch (x) { return; }
          if (d.t === 'hello') { hello = d; retry = 0; lastErr = null; done = true; resolve({ ok: true, hello: d }); emit('hello', d); return; }
          if (d.t === 'r') { var f = wait.get(d.q); if (f) { wait.delete(d.q); f(d); } return; }
          var v = d.room && views.get(d.room);
          if (v) v.push(d);
          emit(d.t, d);
        };
        s.onclose = function (e) {
          if (ws === s) { ws = null; ready = null; hello = null; }
          wait.forEach(function (f) { f({ ok: false, error: 'net' }); }); wait.clear();
          if (!done) resolve({ ok: false, error: e.code === 4003 ? 'auth' : 'net' });
          emit('down', {});
          if (views.size) later();
        };
      });
    });
    return ready;
  }
  function later() {   // ต่อใหม่แบบเว้นช่วงยาวขึ้นเรื่อยๆ (1, 2, 4 … 30 วินาที)
    if (retryTimer || !views.size) return;
    var ms = Math.min(30000, 1000 * Math.pow(2, retry++));
    retryTimer = setTimeout(function () {
      retryTimer = 0;
      if (document.hidden) { document.addEventListener('visibilitychange', function f() { document.removeEventListener('visibilitychange', f); later(); }); return; }
      connect().then(function (r) { if (r.ok) views.forEach(function (v) { v.reopen(); }); });
    }, ms);
  }
  function req(m) {
    return connect().then(function (c) {
      if (!c.ok || !ws || ws.readyState !== 1) return { ok: false, error: c.error || 'net' };
      return new Promise(function (resolve) {
        var q = ++seq; m.q = q; wait.set(q, resolve);
        ws.send(JSON.stringify(m));
        setTimeout(function () { if (wait.has(q)) { wait.delete(q); resolve({ ok: false, error: 'net' }); } }, 45000);
      });
    });
  }
  function reconnect() { if (ws) { try { ws.close(); } catch (e) { /* */ } } ws = null; ready = null; hello = null; return connect(); }

  // ---------- ตัวช่วยวาด ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function icon(name, cls) { var i = document.createElement('i'); i.setAttribute('data-lucide', name); i.className = cls || 'h-3.5 w-3.5'; return i; }
  function btn(cls, name, title) { var b = el('button', cls); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.append(icon(name)); return b; }
  function icons() { if (g.lucide) g.lucide.createIcons(); }
  var BKK = 7 * 3600000, DAY = 86400000;
  function when(at) {
    var d = new Date(at), today = Math.floor((Date.now() + BKK) / DAY) === Math.floor((at + BKK) / DAY);
    return today ? d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function ytCard(yt) {
    var box = el('div', 'mt-1 w-64 max-w-full overflow-hidden rounded-xl border border-white/10 bg-black/40');
    var th = el('button', 'relative block w-full'); th.type = 'button'; th.title = 'เล่นคลิป';
    var im = el('img', 'block aspect-video w-full object-cover'); im.loading = 'lazy'; im.alt = ''; im.referrerPolicy = 'no-referrer'; im.src = 'https://i.ytimg.com/vi/' + yt.id + '/mqdefault.jpg';
    var play = el('span', 'absolute inset-0 m-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-600/90 text-white'); play.append(icon('play', 'h-5 w-5'));
    th.append(im, play);
    th.onclick = function () {
      var f = document.createElement('iframe'); f.className = 'block aspect-video w-full'; f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.src = 'https://www.youtube-nocookie.com/embed/' + yt.id + '?rel=0&playsinline=1&autoplay=1'; th.replaceWith(f);
    };
    box.append(th, el('div', 'px-3 py-2 text-xs text-white/80', (yt.title || 'คลิป YouTube')));
    return box;
  }
  // บีบอัดรูปในเบราว์เซอร์: ด้านยาวไม่เกิน 1600px เป็น JPEG ไม่เกิน ~750 KB (ไม่มีข้อมูล EXIF/ตำแหน่ง)
  function compress(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error('img')); return; }
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var q = 0.82, data = c.toDataURL('image/jpeg', q);
        while (data.length > 1000000 && q > 0.35) { q -= 0.12; data = c.toDataURL('image/jpeg', q); }
        if (data.length > 1000000) { reject(new Error('big')); return; }
        resolve(data);
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('img')); };
      im.src = url;
    });
  }

  // ---------- ไฟล์เอกสาร ----------
  var FILE_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];
  var FILE_COLOR = { pdf: 'text-rose-300', doc: 'text-sky-300', docx: 'text-sky-300', xls: 'text-emerald-300', xlsx: 'text-emerald-300', ppt: 'text-orange-300', pptx: 'text-orange-300' };
  function fmtBytes(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  // ดาวน์โหลด: ขอตั๋วสั้นจากเซิร์ฟเวอร์ (ตรวจว่าเป็นสมาชิกแชท) แล้วเปิดลิงก์ดาวน์โหลด
  function downloadFile(id) {
    return connect().then(function (c) {
      if (!c.ok) return { ok: false, error: c.error };
      return fetch(HTTP + '/chat/file-ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-chat-sk': c.hello.sk }, body: JSON.stringify({ id: id }) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'server' }; }); });
    }).then(function (r) {
      if (!r.ok) { alert(errText(r)); return r; }
      var a = document.createElement('a'); a.href = HTTP + r.url; a.rel = 'noopener'; a.style.display = 'none';
      document.body.append(a); a.click(); a.remove();
      return r;
    }).catch(function () { alert(ERR.net); });
  }
  function fileCard(it, report, own) {
    var f = it.file, box = el('div', 'mb-1 flex w-64 max-w-full items-center gap-3 rounded-2xl border border-white/10 bg-zinc-800/90 px-3 py-2.5');
    var ic = el('div', 'flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-white/5 ' + (FILE_COLOR[f.ext] || 'text-white/60'));
    ic.append(icon(f.gone ? 'file-x' : 'file-text', 'h-5 w-5'));
    var t = el('div', 'min-w-0 flex-1');
    t.append(el('div', 'truncate text-sm font-medium ' + (f.gone ? 'text-white/40 line-through' : 'text-white'), f.name || 'ไฟล์'));
    t.append(el('div', 'text-[11px] text-white/40', f.gone ? 'ไฟล์หมดอายุแล้ว' : (String(f.ext || '').toUpperCase() + ' · ' + fmtBytes(f.bytes || 0))));
    box.append(ic, t);
    if (!f.gone) {
      var dl = btn('flex h-8 w-8 flex-none items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white', 'download', 'ดาวน์โหลด');
      dl.onclick = function () { dl.disabled = true; downloadFile(f.id).then(function () { dl.disabled = false; }); };
      box.append(dl);
    }
    if (!own) {
      var rf = btn('flex h-8 w-6 flex-none items-center justify-center text-white/30 hover:text-rose-300', 'flag', 'รายงานไฟล์นี้');
      rf.onclick = function () { report(it, 'file', rf); };
      box.append(rf);
    }
    return box;
  }

  // ---------- มุมมองห้องแชท ----------
  // o: { room, list, form, input, notice(msg), empty, ownCls, onInfo(info), onGone(), imgButton: true }
  function View(o) {
    var self = this, rows = new Map(), cursor = null, more = false, loadingOld = false, info = null, replyTo = null, alive = true, bar = null, imgBtn = null, sending = false;
    var list = o.list, fileBtn = null;
    function notice(m) { if (o.notice) o.notice(m || ''); }
    function nearBottom() { return list.scrollHeight - list.scrollTop - list.clientHeight < 80; }
    function emptyHint(show) {
      var h = list.querySelector('[data-empty]');
      if (show && !h) { h = el('p', 'py-6 text-center text-xs text-white/40', o.empty || 'ยังไม่มีข้อความ'); h.dataset.empty = '1'; list.append(h); }
      if (!show && h) h.remove();
    }
    function setReply(it) {
      replyTo = it ? it.id : null;
      if (!o.form) return;
      if (!bar) { bar = el('div', 'mb-2 flex items-center gap-2 rounded-lg border-l-2 border-sky-400/60 bg-white/5 px-3 py-1.5 text-xs text-white/60'); bar.style.display = 'none'; o.form.parentNode.insertBefore(bar, o.form); }
      bar.textContent = '';
      if (!it) { bar.style.display = 'none'; return; }
      var t = el('div', 'min-w-0 flex-1'); t.append(el('div', 'truncate font-medium text-white/80', 'ตอบกลับ ' + it.nick), el('div', 'truncate', it.body || (it.img ? '[รูป]' : it.file ? '[ไฟล์]' : '[คลิป]')));
      var x = btn('px-1 text-white/40 hover:text-white', 'x', 'ยกเลิกการตอบกลับ'); x.onclick = function () { setReply(null); };
      bar.append(t, x); bar.style.display = 'flex'; if (o.input) o.input.focus(); icons();
    }
    function paintRx(row, rx) {
      var chips = row.querySelector('[data-rx]'); if (!chips) return;
      chips.textContent = '';
      var c = (rx && rx.c) || {}, keys = RX_SET.filter(function (k) { return c[k]; });
      chips.style.display = keys.length ? 'flex' : 'none';
      keys.forEach(function (k) {
        var mine = rx.m === k, b = el('button', 'rounded-full px-2 py-0.5 text-xs ' + (mine ? 'bg-sky-500/25 text-white ring-1 ring-sky-400/60' : 'bg-white/10 text-white/70'), k + ' ' + c[k]); b.type = 'button';
        b.onclick = function () { react(Number(row.dataset.id), k); };
        chips.append(b);
      });
    }
    function react(id, e) { req({ t: 'react', room: o.room, id: id, emoji: e }).then(function (r) { if (!r.ok) notice(errText(r)); }); }
    function report(it, what, b) {
      if (!confirm(what === 'img' ? 'รายงานรูปนี้ให้แอดมินตรวจ?' : what === 'file' ? 'รายงานไฟล์นี้ให้แอดมินตรวจ?' : 'รายงานข้อความนี้ให้แอดมินตรวจ?\n(ไม่สุภาพ คุกคาม ขอข้อมูลส่วนตัว ฯลฯ)')) return;
      req({ t: 'report', room: o.room, id: it.id, what: what }).then(function (r) { if (r.ok) { if (b) b.remove(); alert('ส่งรายงานแล้ว แอดมินจะตรวจ ขอบคุณครับ'); } else alert('รายงานไม่สำเร็จ ลองใหม่'); });
    }
    function build(it) {
      var own = it.own;
      var row = el('div', 'chat-msg flex w-full ' + (own ? 'justify-end' : 'justify-start')); row.dataset.id = it.id;
      var wrap = el('div', 'flex max-w-[85%] items-end gap-2' + (own ? ' flex-row-reverse' : ''));
      if (!own) { var av = el('div', 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ' + (it.teacher ? 'bg-emerald-700' : 'bg-slate-600'), it.teacher ? 'ครู' : (Array.from(it.nick || '?')[0] || '?')); if (it.teacher) av.style.fontSize = '10px'; wrap.append(av); }
      var col = el('div', 'flex min-w-0 flex-col ' + (own ? 'items-end' : 'items-start'));
      var meta = el('div', 'mb-0.5 flex items-center gap-1.5 px-1 text-[10px] text-white/40');
      var who = el('span', 'font-medium ' + (it.teacher ? 'text-emerald-300' : 'text-white/70'), own ? 'คุณ' : it.nick);
      if (!own && o.room === 'o' && o.input) {   // โอเพ่นแชท: แตะชื่อเพื่อแท็ก @ชื่อ (คนถูกแท็กได้พุช)
        who.classList.add('cursor-pointer'); who.title = 'แตะเพื่อแท็ก';
        who.onclick = function () { var t = '@' + it.nick + ' '; if (o.input.value.indexOf(t) < 0) o.input.value = (o.input.value ? o.input.value.replace(/\s*$/, ' ') : '') + t; o.input.focus(); };
      }
      meta.append(who);
      if (it.teacher && !own) meta.append(el('span', 'rounded bg-emerald-600/30 px-1 text-emerald-300', 'ครู'));
      meta.append(el('span', null, when(it.at)));
      col.append(meta);
      if (it.reported && !own) { col.append(el('div', 'rounded-2xl border border-white/10 px-4 py-2 text-xs italic text-white/40', 'คุณรายงานข้อความนี้แล้ว แอดมินกำลังตรวจ')); wrap.append(col); row.append(wrap); return row; }
      if (it.reply) {
        var q = el('div', 'mb-1 max-w-[16rem] rounded-lg border-l-2 border-sky-400/60 bg-white/5 px-2.5 py-1 text-[11px] text-white/50');
        if (it.reply.gone) q.append(el('div', 'italic', 'ข้อความถูกลบ'));
        else {
          q.append(el('div', 'truncate font-medium text-white/70', it.reply.nick), el('div', 'truncate', it.reply.body)); q.classList.add('cursor-pointer');
          q.onclick = function () { var t = rows.get(it.reply.id); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('bg-white/10', 'rounded-xl'); setTimeout(function () { t.classList.remove('bg-white/10', 'rounded-xl'); }, 1200); } };
        }
        col.append(q);
      }
      if (it.img) {
        var fig = el('div', 'relative mb-1 overflow-hidden rounded-2xl border border-white/10 bg-black/30');
        var im = el('img', 'block max-h-72 w-auto max-w-[16rem] select-none'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = 'รูปในแชท'; im.draggable = false; im.src = it.img;
        im.oncontextmenu = function (e) { e.preventDefault(); };   // ไม่มีปุ่มส่งต่อ/บันทึก
        fig.append(im);
        if (info && info.blur && !own) {   // รูปที่ได้รับแสดงแบบเบลอก่อน กดเพื่อดู
          im.style.filter = 'blur(24px)'; im.style.transform = 'scale(1.1)';
          var cover = el('button', 'absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/40 text-xs text-white'); cover.type = 'button';
          cover.append(icon('eye-off', 'h-5 w-5'), el('span', null, 'แตะเพื่อดูรูป'));
          cover.onclick = function () { im.style.filter = ''; im.style.transform = ''; cover.remove(); };
          fig.append(cover);
        }
        if (!own) { var rf = el('button', 'absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[10px] text-white/80 hover:text-rose-300'); rf.type = 'button'; rf.title = 'รายงานรูปนี้'; rf.append(icon('flag', 'h-3 w-3'), document.createTextNode('รายงานรูป')); rf.onclick = function (e) { e.stopPropagation(); report(it, 'img', rf); }; fig.append(rf); }
        col.append(fig);
      }
      if (it.file) col.append((o.renderFile || fileCard)(it, report, own));
      if (it.body) col.append(el('div', 'break-words whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ' + (own ? 'rounded-tr-md ' + (o.ownCls || 'bg-slate-600 text-white') : 'rounded-tl-md border border-white/10 bg-zinc-800/90 text-zinc-100'), it.body));
      if (it.yt) col.append(ytCard(it.yt));
      var chips = el('div', 'mt-1 flex-wrap gap-1'); chips.dataset.rx = '1'; chips.style.display = 'none';
      var pick = el('div', 'mt-1 gap-1 rounded-full border border-white/10 bg-zinc-800 px-2 py-1'); pick.style.display = 'none';
      RX_SET.forEach(function (e) { var b = el('button', 'px-1 text-base transition-transform hover:scale-125', e); b.type = 'button'; b.onclick = function () { pick.style.display = 'none'; react(it.id, e); }; pick.append(b); });
      col.append(chips, pick);
      var rp = btn('px-1 text-white/30 hover:text-sky-300', 'reply', 'ตอบกลับ'); rp.onclick = function () { setReply(it); };
      var sm = btn('px-1 text-white/30 hover:text-amber-300', 'smile-plus', 'ใส่อีโมจิ'); sm.onclick = function () { pick.style.display = pick.style.display === 'flex' ? 'none' : 'flex'; };
      meta.append(rp, sm);
      if (own && info && info.delOwn) {
        var del = btn('px-1 text-white/30 hover:text-rose-400', 'trash-2', 'ลบข้อความของฉัน');
        del.onclick = function () { if (!confirm('ลบข้อความนี้?')) return; req({ t: 'del', room: o.room, id: it.id }).then(function (r) { if (!r.ok) notice(errText(r)); }); };
        meta.append(del);
      } else if (!own) {
        var fl = btn('px-1 text-white/30 hover:text-rose-400', 'flag', 'รายงานข้อความนี้'); fl.onclick = function () { report(it, 'msg', fl); }; meta.append(fl);
      }
      wrap.append(col); row.append(wrap);
      paintRx(row, it.rx);
      return row;
    }
    function add(items, where) {   // where: 'end' | 'start'
      if (!items.length) return;
      emptyHint(false);
      var frag = document.createDocumentFragment();
      items.forEach(function (it) { if (rows.has(it.id)) return; var r = build(it); rows.set(it.id, r); frag.append(r); });
      if (where === 'start') list.insertBefore(frag, list.firstChild); else list.append(frag);
      icons();
    }
    function onScroll() {
      if (list.scrollTop > 40 || !more || loadingOld || !cursor) return;
      loadingOld = true;
      var h0 = list.scrollHeight, spin = el('p', 'py-2 text-center text-[11px] text-white/40', 'กำลังโหลดข้อความเก่า…'); list.insertBefore(spin, list.firstChild);
      req({ t: 'older', room: o.room, before: cursor }).then(function (r) {
        spin.remove(); loadingOld = false;
        if (!r.ok || !alive) return;
        more = r.more; cursor = r.cursor || cursor;
        add(r.items, 'start');
        list.scrollTop += list.scrollHeight - h0;   // คงตำแหน่งที่อ่านอยู่
      });
    }
    list.addEventListener('scroll', onScroll, { passive: true });

    self.reopen = function () {
      return req({ t: 'open', room: o.room }).then(function (r) {
        if (!alive) return r;
        if (!r.ok) { notice(errText(r)); return r; }
        info = r.info; notice(info.banned > Date.now() ? errText({ error: 'banned', until: info.banned }) : '');
        list.textContent = ''; rows.clear();
        more = r.more; cursor = r.cursor;
        if (!r.items.length) emptyHint(true); else add(r.items, 'end');
        list.scrollTop = list.scrollHeight;
        if (o.onInfo) o.onInfo(info);
        return r;
      });
    };
    self.push = function (d) {
      if (d.t === 'msg') {
        var nb = nearBottom(), old = rows.get(d.item.id);
        if (old) { var n = build(d.item); old.replaceWith(n); rows.set(d.item.id, n); icons(); return; }
        add([d.item], 'end');
        if (nb || d.item.own) list.scrollTop = list.scrollHeight;
        if (!d.item.own && o.room.charAt(1) === ':' && /^[dg]/.test(o.room)) req({ t: 'read', room: o.room });
      } else if (d.t === 'gone') { var r = rows.get(d.id); if (r) { r.remove(); rows.delete(d.id); } if (!rows.size) emptyHint(true); }
      else if (d.t === 'rx') { var rr = rows.get(d.id); if (rr) paintRx(rr, d.rx); }
      else if (d.t === 'kicked') { notice('คุณไม่ได้อยู่ในกลุ่มนี้แล้ว'); if (o.onGone) o.onGone(); }
      else if (d.t === 'group' && o.onGroup) o.onGroup();
    };
    self.send = function (body) {
      body = String(body || '').trim();
      if (!body || sending) return Promise.resolve({ ok: false });
      sending = true;
      return req({ t: 'send', room: o.room, body: body, reply: replyTo || undefined }).then(function (r) {
        sending = false;
        if (r.ok) { setReply(null); notice(''); } else notice(errText(r));
        return r;
      });
    };
    self.sendImage = function (file) {
      notice('กำลังตรวจรูป…');
      return compress(file).then(function (data) {
        return connect().then(function (c) {
          if (!c.ok) return { ok: false, error: c.error };
          var cap = o.input ? o.input.value.trim() : '';
          return fetch(HTTP + '/chat/upload', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-chat-sk': c.hello.sk }, body: JSON.stringify({ room: o.room, img: data, body: cap, reply: replyTo || undefined }) })
            .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'server' }; }); })
            .then(function (r) { if (r.ok && o.input) o.input.value = ''; return r; });
        });
      }, function (e) { return { ok: false, error: e.message === 'big' ? 'big' : 'img' }; }).then(function (r) {
        if (r.ok) { setReply(null); notice(''); } else notice(errText(r));
        return r;
      });
    };
    self.sendFile = function (file) {
      var ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1];
      if (!ext || FILE_EXT.indexOf(ext.toLowerCase()) < 0) { notice(ERR.file_ext); return Promise.resolve({ ok: false }); }
      if (file.size > 10 * 1048576) { notice(ERR.file_big); return Promise.resolve({ ok: false }); }
      notice('กำลังส่งไฟล์…');
      return connect().then(function (c) {
        if (!c.ok) return { ok: false, error: c.error };
        var cap = o.input ? o.input.value.trim() : '';
        var q = '?room=' + encodeURIComponent(o.room) + '&name=' + encodeURIComponent(file.name) + (cap ? '&body=' + encodeURIComponent(cap) : '') + (replyTo ? '&reply=' + replyTo : '');
        return fetch(HTTP + '/chat/upload-file' + q, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-chat-sk': c.hello.sk }, body: file })
          .then(function (r) { return r.json().catch(function () { return { ok: false, error: r.status === 413 ? 'file_big' : 'server' }; }); })
          .then(function (r) { if (r.ok && o.input) o.input.value = ''; return r; });
      }).catch(function () { return { ok: false, error: 'net' }; }).then(function (r) {
        if (r.ok) { setReply(null); notice(''); } else notice(errText(r));
        return r;
      });
    };
    self.info = function () { return info; };
    self.destroy = function () {
      alive = false; views.delete(o.room); list.removeEventListener('scroll', onScroll);
      if (bar) bar.remove(); if (imgBtn) imgBtn.remove(); if (fileBtn) fileBtn.remove();
      if (ws && ws.readyState === 1) req({ t: 'close', room: o.room });
    };
    // ปุ่มแนบรูปในช่องพิมพ์
    if (o.form && o.imgButton !== false) {
      imgBtn = el('label', 'flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white'); imgBtn.title = 'ส่งรูป';
      var inp = el('input', 'hidden'); inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = function () { var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return; imgBtn.style.opacity = '0.4'; self.sendImage(f).then(function () { imgBtn.style.opacity = ''; }); };
      imgBtn.append(icon('image', 'h-4 w-4'), inp);
      o.form.insertBefore(imgBtn, o.form.firstChild);
      icons();
    }
    // ปุ่มแนบไฟล์เอกสาร (ทุกแชท)
    if (o.form && o.fileButton !== false) {
      fileBtn = el('label', 'flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white'); fileBtn.title = 'ส่งไฟล์ (PDF, Word, Excel, PowerPoint ไม่เกิน 10 MB)';
      var finp = el('input', 'hidden'); finp.type = 'file'; finp.accept = FILE_EXT.map(function (x) { return '.' + x; }).join(',');
      finp.onchange = function () { var f = finp.files && finp.files[0]; finp.value = ''; if (!f) return; fileBtn.style.opacity = '0.4'; self.sendFile(f).then(function () { fileBtn.style.opacity = ''; }); };
      fileBtn.append(icon('paperclip', 'h-4 w-4'), finp);
      o.form.insertBefore(fileBtn, imgBtn ? imgBtn.nextSibling : o.form.firstChild);
      icons();
    }
    var prev = views.get(o.room); if (prev) prev.destroy();
    views.set(o.room, self);
  }

  // ---------- แชทส่วนตัว + กลุ่ม ----------
  function Inbox(root, opts) {
    var self = this, view = null, cur = null;
    root.textContent = '';
    var home = el('div', 'space-y-3'), room = el('div', 'hidden');
    root.append(home, room);
    var acts = el('div', 'flex gap-2');
    var bNew = el('button', 'flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500', 'แชทใหม่'); bNew.type = 'button';
    var bGrp = el('button', 'flex-1 rounded-xl bg-slate-700 px-3 py-2 text-sm font-medium text-white hover:bg-slate-600', 'สร้างกลุ่ม'); bGrp.type = 'button';
    acts.append(bNew, bGrp);
    var note = el('p', 'text-xs text-slate-500', 'คุยได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายในโซเชียล · รูปที่ได้รับจะเบลอไว้ก่อน แตะเพื่อดู');
    var msg = el('div', 'hidden rounded-xl border border-amber-400/30 bg-amber-50 px-3 py-2 text-xs text-amber-800');
    var invBox = el('div', 'space-y-2'), listBox = el('div', 'overflow-hidden rounded-2xl border border-slate-200 bg-white');
    home.append(acts, note, msg, invBox, listBox);
    function say(m) { msg.textContent = m || ''; msg.classList.toggle('hidden', !m); }

    // กล่องแชท (สีเข้มเหมือนโอเพ่นแชท)
    var box = el('div', 'overflow-hidden rounded-2xl border border-white/10 bg-zinc-900');
    var head = el('div', 'flex items-center gap-2 border-b border-white/5 px-3 py-2.5');
    var back = btn('flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10', 'chevron-left', 'กลับไปรายการแชท');
    var ttl = el('div', 'min-w-0 flex-1'); var tt = el('h3', 'truncate text-sm font-medium text-white'); var ts = el('p', 'truncate text-xs text-white/40'); ttl.append(tt, ts);
    var bInfo = btn('hidden flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10', 'users', 'สมาชิกกลุ่ม');
    var bellBox = el('span', 'flex');
    head.append(back, ttl, bellBox, bInfo);
    var nt = el('div', 'hidden mx-3 mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200');
    var lst = el('div', 'chat-scroll h-[60vh] max-h-[32rem] space-y-3 overflow-y-auto p-4');
    var foot = el('div', 'border-t border-white/5 p-3');
    var form = el('form', 'flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-800/50 px-2 py-2 focus-within:border-white/20');
    var inp = el('input', 'min-w-0 flex-1 bg-transparent px-2 text-sm text-white outline-none placeholder:text-white/30'); inp.maxLength = 1000; inp.autocomplete = 'off'; inp.placeholder = 'พิมพ์ข้อความ…';
    var send = btn('flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500', 'send', 'ส่งข้อความ'); send.type = 'submit';
    form.append(inp, send);
    foot.append(form, el('p', 'mt-2 px-1 text-[11px] text-white/40', 'ห้ามส่งเบอร์/ไอดี/ลิงก์ (ยกเว้น YouTube) · ลบข้อความของตัวเองได้ · ข้อความที่ถูกรายงานแอดมินจะเห็น'));
    box.append(head, nt, lst, foot);
    room.append(box);
    function notice(m) { nt.textContent = m || ''; nt.classList.toggle('hidden', !m); }
    form.onsubmit = function (e) { e.preventDefault(); if (!view) return; var b = inp.value; view.send(b).then(function (r) { if (r.ok) inp.value = ''; }); };
    back.onclick = function () { self.close(); };

    function row(r) {
      var b = el('button', 'flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-slate-50'); b.type = 'button';
      var ic = el('span', 'flex h-10 w-10 flex-none items-center justify-center rounded-full text-sm font-semibold text-white ' + (r.kind === 'group' ? 'bg-indigo-600' : 'bg-slate-600'));
      if (r.kind === 'group') ic.append(icon('users', 'h-4 w-4')); else ic.textContent = Array.from(r.title || '?')[0];
      var t = el('span', 'min-w-0 flex-1'); t.append(el('b', 'block truncate text-sm text-slate-800', r.title || 'แชท'), el('small', 'block truncate text-xs text-slate-500', r.last ? (r.last.own ? 'คุณ: ' : r.kind === 'group' ? r.last.nick + ': ' : '') + r.last.body : 'ยังไม่มีข้อความ'));
      b.append(ic, t);
      if (r.unread) b.append(el('span', 'rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-semibold text-white', r.unread > 98 ? '99+' : String(r.unread)));
      b.onclick = function () { self.open(r.room, r.title, r.kind); };
      return b;
    }
    self.refresh = function () {
      return req({ t: 'inbox' }).then(function (r) {
        if (!r.ok) { say(errText(r)); return; }
        say('');
        invBox.textContent = '';
        r.invites.forEach(function (iv) {
          var c = el('div', 'flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm');
          c.append(el('span', 'min-w-0 flex-1 truncate text-slate-700', iv.by + ' เชิญคุณเข้ากลุ่ม "' + (iv.title || '') + '"'));
          var y = el('button', 'rounded-lg bg-indigo-600 px-3 py-1 text-xs text-white', 'เข้ากลุ่ม'); y.type = 'button';
          var n = el('button', 'rounded-lg bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200', 'ไม่เข้า'); n.type = 'button';
          y.onclick = function () { req({ t: 'g_accept', room: iv.room }).then(function (x) { if (x.ok) { self.refresh(); self.open(iv.room, iv.title, 'group'); } else say(errText(x)); }); };
          n.onclick = function () { req({ t: 'g_decline', room: iv.room }).then(function () { self.refresh(); }); };
          c.append(y, n); invBox.append(c);
        });
        listBox.textContent = '';
        if (!r.rooms.length) listBox.append(el('p', 'px-4 py-6 text-center text-xs text-slate-500', 'ยังไม่มีแชท กด "แชทใหม่" เพื่อเริ่มคุยกับเพื่อนที่ติดตามกัน'));
        r.rooms.forEach(function (x) { listBox.append(row(x)); });
        if (opts.onUnread) opts.onUnread(r.rooms.reduce(function (s, x) { return s + (x.unread || 0); }, 0) + r.invites.length);
        icons();
      });
    };
    self.open = function (id, title, kind) {
      if (view) view.destroy();
      cur = id; home.classList.add('hidden'); room.classList.remove('hidden');
      tt.textContent = title || ''; ts.textContent = kind === 'group' ? 'แชทกลุ่ม' : 'แชทส่วนตัว'; bInfo.classList.toggle('hidden', kind !== 'group'); notice('');
      bellBox.textContent = ''; bellBox.append(bell(id));
      view = new View({ room: id, list: lst, form: form, input: inp, notice: notice, empty: 'ยังไม่มีข้อความ ทักทายกันได้เลย', ownCls: 'bg-indigo-600 text-white',
        onInfo: function (i) { tt.textContent = i.title || title || ''; if (kind === 'group' && i.role) ts.textContent = 'แชทกลุ่ม · ' + ({ owner: 'คุณเป็นเจ้าของ', mod: 'คุณเป็นผู้ช่วยดูแล', member: 'สมาชิก' }[i.role] || ''); },
        onGone: function () { setTimeout(function () { self.close(); }, 1500); } });
      view.reopen();
      if (opts.onOpen) opts.onOpen();
    };
    self.close = function () { if (view) view.destroy(); view = null; cur = null; room.classList.add('hidden'); home.classList.remove('hidden'); self.refresh(); };
    self.stop = function () { if (view) view.destroy(); view = null; cur = null; room.classList.add('hidden'); home.classList.remove('hidden'); };

    // แผ่นเลือกคน / สมาชิกกลุ่ม
    function sheet(title) {
      var ov = el('div', 'fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center');
      var p = el('div', 'max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl');
      var h = el('div', 'mb-3 flex items-center'); h.append(el('b', 'flex-1 text-base text-slate-800', title));
      var x = btn('h-8 w-8 rounded-lg text-slate-500 hover:bg-slate-100', 'x', 'ปิด'); x.onclick = function () { ov.remove(); }; h.append(x);
      p.append(h); ov.append(p); ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
      document.body.append(ov); icons();
      return { ov: ov, body: p };
    }
    function people(pick, multi, done, already) {
      var s = sheet(multi ? 'เชิญเพื่อนเข้ากลุ่ม' : 'เลือกเพื่อนที่ติดตามกัน'), wait = el('p', 'text-sm text-slate-500', 'กำลังโหลด…'); s.body.append(wait);
      req({ t: 'mutuals' }).then(function (r) {
        wait.remove();
        if (!r.ok) { s.body.append(el('p', 'text-sm text-rose-600', errText(r))); return; }
        var ppl = r.people.filter(function (p) { return !already || !already.has(p.h); });
        if (!ppl.length) { s.body.append(el('p', 'text-sm text-slate-500', 'ยังไม่มีเพื่อนที่ติดตามกันทั้งสองฝ่าย ไปกดติดตามเพื่อนในโซเชียล แล้วให้เพื่อนติดตามกลับก่อน')); return; }
        var chosen = new Set();
        ppl.forEach(function (p) {
          var b = el('label', 'flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50');
          var av = el('span', 'flex h-9 w-9 items-center justify-center rounded-full bg-slate-600 text-sm font-semibold text-white', Array.from(p.nick)[0] || '?');
          b.append(av, el('span', 'flex-1 text-sm text-slate-800', p.nick));
          if (multi) { var c = el('input'); c.type = 'checkbox'; c.onchange = function () { if (c.checked) chosen.add(p.h); else chosen.delete(p.h); }; b.append(c); }
          else b.onclick = function () { s.ov.remove(); pick(p); };
          s.body.append(b);
        });
        if (multi) { var go = el('button', 'mt-3 w-full rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white', 'เชิญ'); go.type = 'button'; go.onclick = function () { s.ov.remove(); done([...chosen]); }; s.body.append(go); }
      });
    }
    bNew.onclick = function () {
      people(function (p) { req({ t: 'dm', h: p.h }).then(function (r) { if (r.ok) self.open(r.room, p.nick, 'dm'); else say(errText(r)); }); });
    };
    bGrp.onclick = function () {
      var s = sheet('สร้างกลุ่ม'), f = el('form', 'space-y-3');
      var t = el('input', 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm'); t.maxLength = 40; t.placeholder = 'ชื่อกลุ่ม';
      var go = el('button', 'w-full rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white', 'สร้างแล้วเชิญเพื่อน'); go.type = 'submit';
      var er = el('p', 'text-xs text-rose-600');
      f.append(t, go, er, el('p', 'text-xs text-slate-500', 'กลุ่มละไม่เกิน 100 คน · เชิญได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายกับคุณ · คนถูกเชิญต้องกดรับก่อน'));
      f.onsubmit = function (e) {
        e.preventDefault();
        req({ t: 'g_create', title: t.value }).then(function (r) {
          if (!r.ok) { er.textContent = errText(r); return; }
          s.ov.remove(); var title = t.value.trim();
          people(null, true, function (hs) { if (hs.length) req({ t: 'g_invite', room: r.room, hs: hs }); self.open(r.room, title, 'group'); });
        });
      };
      s.body.append(f); t.focus();
    };
    bInfo.onclick = function () {
      if (!cur) return;
      var id = cur, s = sheet('สมาชิกกลุ่ม');
      req({ t: 'g_info', room: id }).then(function (r) {
        if (!r.ok) { s.body.append(el('p', 'text-sm text-rose-600', errText(r))); return; }
        var have = new Set(r.members.map(function (m) { return m.h; }));
        s.body.append(el('p', 'mb-2 text-xs text-slate-500', r.members.filter(function (m) { return m.role !== 'invited'; }).length + ' คน · สูงสุด ' + r.max + ' คน'));
        r.members.forEach(function (m) {
          var line = el('div', 'flex items-center gap-2 rounded-xl px-2 py-2');
          line.append(el('span', 'flex h-8 w-8 items-center justify-center rounded-full bg-slate-600 text-xs font-semibold text-white', Array.from(m.nick)[0] || '?'));
          line.append(el('span', 'flex-1 text-sm text-slate-800', m.nick + (m.me ? ' (คุณ)' : '')));
          line.append(el('span', 'text-[11px] text-slate-500', { owner: 'เจ้าของ', mod: 'ผู้ช่วยดูแล', member: '', invited: 'รอตอบรับ' }[m.role]));
          if (!m.me && r.role === 'owner' && (m.role === 'member' || m.role === 'mod')) {
            var rb = el('button', 'rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-700', m.role === 'mod' ? 'ถอดผู้ช่วย' : 'ตั้งเป็นผู้ช่วย'); rb.type = 'button';
            rb.onclick = function () { req({ t: 'g_role', room: id, h: m.h, role: m.role === 'mod' ? 'member' : 'mod' }).then(function () { s.ov.remove(); bInfo.onclick(); }); };
            line.append(rb);
          }
          if (!m.me && m.role !== 'owner' && (r.role === 'owner' || (r.role === 'mod' && m.role !== 'mod'))) {
            var kb = el('button', 'rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-700', 'เอาออก'); kb.type = 'button';
            kb.onclick = function () { if (confirm('เอา ' + m.nick + ' ออกจากกลุ่ม?')) req({ t: 'g_kick', room: id, h: m.h }).then(function () { s.ov.remove(); bInfo.onclick(); }); };
            line.append(kb);
          }
          s.body.append(line);
        });
        var inv = el('button', 'mt-3 w-full rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white', 'เชิญเพื่อนเพิ่ม'); inv.type = 'button';
        inv.onclick = function () { s.ov.remove(); people(null, true, function (hs) { if (hs.length) req({ t: 'g_invite', room: id, hs: hs }).then(function (x) { notice(x.ok ? 'ส่งคำเชิญแล้ว ' + x.invited.length + ' คน' + (x.skipped.length ? ' (ข้าม ' + x.skipped.length + ' คนที่ไม่ได้ติดตามกันหรืออยู่ในกลุ่มแล้ว)' : '') : errText(x)); }); }, have); };
        var lv = el('button', 'mt-2 w-full rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700', 'ออกจากกลุ่ม'); lv.type = 'button';
        lv.onclick = function () { if (confirm(r.role === 'owner' ? 'ออกจากกลุ่ม? (ผู้ช่วยหรือสมาชิกคนแรกจะเป็นเจ้าของแทน)' : 'ออกจากกลุ่มนี้?')) req({ t: 'g_leave', room: id }).then(function () { s.ov.remove(); self.close(); }); };
        s.body.append(inv, lv);
      });
    };
    on('bump', function () { if (!cur) self.refresh(); else if (opts.onUnread) req({ t: 'inbox' }).then(function (r) { if (r.ok) opts.onUnread(r.rooms.reduce(function (s, x) { return s + (x.room === cur ? 0 : x.unread || 0); }, 0) + r.invites.length); }); });
  }

  // ---------- พุชแจ้งเตือนแชท (เด้งแม้ปิดแอป) ----------
  // สวิตช์รวม (แยกจากแจ้งเตือนตารางเรียน) และปิดเสียงรายห้อง · เก็บที่เซิร์ฟเวอร์แชท
  var pushState = null;
  function pushPrefs(force) {
    if (pushState && !force) return Promise.resolve(pushState);
    return req({ t: 'push_prefs' }).then(function (r) { if (r.ok) pushState = { off: !!r.off, muted: r.muted || [] }; return r.ok ? pushState : null; });
  }
  function keep(r) { if (r.ok) pushState = { off: !!r.off, muted: r.muted || [] }; emit('pushprefs', pushState); return r; }
  function setPushOff(off) { return req({ t: 'push_off', off: !!off }).then(keep); }
  function mute(room, on) { return req({ t: 'mute', room: room, on: !!on }).then(keep); }
  // ปุ่มกระดิ่งปิดเสียงห้องนี้ (ใส่ในหัวแชท)
  function bell(room, cls) {
    var b = btn(cls || 'flex h-8 w-8 flex-none items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white', 'bell', 'ปิดเสียงแจ้งเตือนห้องนี้');
    function paint() {
      var m = !!(pushState && pushState.muted.indexOf(room) > -1);
      b.textContent = ''; b.append(icon(m ? 'bell-off' : 'bell'));
      b.title = m ? 'เปิดเสียงแจ้งเตือนห้องนี้' : 'ปิดเสียงแจ้งเตือนห้องนี้'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', m ? 'true' : 'false');
      icons();
    }
    b.onclick = function () {
      var m = !!(pushState && pushState.muted.indexOf(room) > -1);
      b.disabled = true;
      mute(room, !m).then(function (r) { b.disabled = false; if (!r.ok) alert(errText(r)); paint(); });
    };
    on('pushprefs', paint);
    pushPrefs().then(paint);
    paint();
    return b;
  }
  // แถวสวิตช์ "แจ้งเตือนแชท" (ใส่ในหน้ารายการข้อความ)
  function pushSwitch(box) {
    box.textContent = '';
    var lab = el('label', 'flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3');
    var t = el('span', 'min-w-0 flex-1'); t.append(el('b', 'block text-sm text-slate-800', 'แจ้งเตือนแชท'), el('small', 'block text-xs text-slate-500', 'เด้งแม้ปิดแอป (ใช้การอนุญาตแจ้งเตือนเดียวกับตารางเรียน) ปิดตรงนี้ไม่กระทบแจ้งเตือนตารางเรียน'));
    var c = el('input'); c.type = 'checkbox'; c.className = 'h-5 w-5 accent-indigo-600'; c.disabled = true;
    lab.append(t, c); box.append(lab);
    function paint() { if (pushState) { c.checked = !pushState.off; c.disabled = false; } }
    c.onchange = function () { c.disabled = true; setPushOff(!c.checked).then(function (r) { if (!r.ok) alert(errText(r)); paint(); }); };
    on('pushprefs', paint);
    pushPrefs().then(paint);
  }

  g.CKChat = {
    init: function (o) { cfg.anon = o.anon; cfg.auth = o.auth; },
    connect: connect, reconnect: reconnect, req: req, on: on, err: errText, lastError: function () { return lastErr; },
    hello: function () { return hello; },
    View: View, Inbox: Inbox,
    pushPrefs: pushPrefs, setPushOff: setPushOff, mute: mute, bell: bell, pushSwitch: pushSwitch,
  };
})(window);
