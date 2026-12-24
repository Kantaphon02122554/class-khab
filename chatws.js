// แชท ClassKhab ผ่าน WebSocket (wss://play.classkhab.com/chat) ใช้ร่วมกัน: แชทห้อง โอเพ่นแชท ห้องครู แชทส่วนตัว และแชทกลุ่ม
// ไม่มี polling: ต่อครั้งเดียว ข้อความใหม่ถูกส่งมาเอง หลุดแล้วต่อใหม่อัตโนมัติ
// เปิดห้อง = โหลดเฉพาะข้อความวันนี้ (เวลาไทย) ถ้ายังไม่มี โหลด 30 ข้อความล่าสุด · เลื่อนขึ้นถึงบนสุดจึงโหลดเก่ากว่าทีละ 50 (ถ้าข้อความไม่เต็มจอ โหลดเก่ากว่าต่อเองจนเต็มจอ)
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
    ai_bullying: 'ข้อความนี้ถูกมองว่าล้อเลียนหรือไม่สุภาพ', ai_sexual: 'ข้อความนี้ไม่เหมาะสม', ai_private: 'ห้ามใส่ข้อมูลส่วนตัว (ชื่อจริง เบอร์ ไอดี ที่อยู่) ของตัวเองหรือคนอื่น', ai_other: 'ข้อความนี้ใช้ไม่ได้ในแชท (ขายของ ลิงก์ ชวนไปที่อื่น หรือชวนนัดเจอ)',
    review_unavailable: 'ระบบตรวจยังใช้ไม่ได้ชั่วคราว ลองใหม่ภายหลัง', care: 'ยังส่งไม่ได้ แต่เราห่วงคุณ ถ้าไม่สบายใจ โทรสายด่วนสุขภาพจิต 1323 ได้ตลอด 24 ชั่วโมง หรือบอกครูที่ไว้ใจ',
    img: 'ไฟล์รูปใช้ไม่ได้ ลองรูปอื่น', img_sexual: 'รูปนี้ไม่เหมาะสม ส่งไม่ได้', img_violence: 'รูปนี้มีความรุนแรง ส่งไม่ได้', img_private: 'รูปนี้มีข้อมูลส่วนตัว (บัตร เอกสาร หน้าจอแชท ที่อยู่) ส่งไม่ได้',
    img_bullying: 'รูปนี้อาจทำให้คนอื่นอับอาย ส่งไม่ได้', img_other: 'รูปนี้ใช้ในแชทไม่ได้ (โฆษณา QR ยาเสพติด เหล้า บุหรี่ ฯลฯ)', big: 'รูปใหญ่เกินไป',
    not_mutual: 'ต้องติดตามกันทั้งสองฝ่ายถึงจะส่งข้อความได้', forbidden: 'ทำไม่ได้', full: 'กลุ่มเต็มแล้ว (สูงสุด 100 คน)', title: 'ตั้งชื่อกลุ่มก่อน', too_many: 'สร้างกลุ่มได้สูงสุด 20 กลุ่ม',
    file_ext: 'ส่งได้เฉพาะ PDF, Word (doc/docx), Excel (xls/xlsx), PowerPoint (ppt/pptx)', file_type: 'ไฟล์นี้ไม่ใช่เอกสารตามนามสกุลที่ตั้งไว้ ส่งไม่ได้', file_macro: 'ไฟล์นี้มีมาโครหรือโปรแกรมฝังอยู่ ส่งไม่ได้',
    file_script: 'ไฟล์ PDF นี้มีสคริปต์หรือไฟล์ฝังอยู่ ส่งไม่ได้', file_big: 'ไฟล์ใหญ่เกิน 10 MB', file_quota: 'พื้นที่ไฟล์ของคุณเต็ม (200 MB) ลบไฟล์เก่าในแชทห้อง แชทส่วนตัว หรือกลุ่มเพื่อคืนพื้นที่ (ไฟล์ในโอเพ่นแชทและห้องครูจะคืนเมื่อหมดอายุ 1 ปี)', busy_upload: 'มีการส่งไฟล์พร้อมกันหลายไฟล์ ลองใหม่อีกสักครู่',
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

  // ---------- สไตล์ให้เข้ากับแอป (สีพื้น/ตัวหนังสือ/เส้น ชุดเดียวกับแผงแชทคนส่งและแผ่นเลื่อนขึ้นของแอป รองรับโหมดมืด) ----------
  // ห้องแชท (.ckc-room) ใน ui2 = เต็มจอแบบหน้าโซเชียล ช่องพิมพ์ติดขอบล่าง ไม่มีแถบเลื่อนซ้อน
  function css() {
    if (document.getElementById('ckcCss')) return;
    var s = document.createElement('style'); s.id = 'ckcCss';
    s.textContent = [
      ':root{--ck-bg:#fff;--ck-tx:#0f172a;--ck-mu:#64748b;--ck-bd:#e2e8f0;--ck-soft:#f1f5f9;--ck-me:#0f172a;--ck-meTx:#fff;--ck-own:linear-gradient(135deg,#6366f1,#8b5cf6);--ck-ac:#2563eb;--ck-acs:#eff6ff;--ck-ok:#15803d;--ck-oks:#dcfce7;--ck-er:#be123c;--ck-ers:#fff1f2;--ck-wa:#92400e;--ck-was:#fffbeb;--ck-wab:#fde68a}',
      'html.dark{--ck-bg:#111a2e;--ck-tx:#e5ecf6;--ck-mu:#93a1ba;--ck-bd:#243152;--ck-soft:#172036;--ck-me:#e5ecf6;--ck-meTx:#0b1220;--ck-ac:#60a5fa;--ck-acs:#172554;--ck-ok:#4ade80;--ck-oks:#14321f;--ck-er:#fda4af;--ck-ers:#3b1220;--ck-wa:#fbbf24;--ck-was:#2a2210;--ck-wab:#5b4708}',
      '.ckc-box{background:var(--ck-bg);color:var(--ck-tx);border:1px solid var(--ck-bd);border-radius:20px;overflow:hidden}',
      '.ckc-hd{display:flex;align-items:center;gap:.6rem;min-height:3.5rem;padding:.35rem .5rem .35rem .35rem;border-bottom:1px solid var(--ck-bd);background:var(--ck-bg)}.ckc-hd>div:not(.ckc-av){min-width:0;flex:1}.ckc-hd h3{font-size:1rem;font-weight:700;line-height:1.25;color:var(--ck-tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ckc-hd p{font-size:.75rem;line-height:1.3;color:var(--ck-mu);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ckc-hd .ckc-ib{width:2.25rem;height:2.25rem}.ckc-hd .ckc-back{margin-right:-.25rem}.ckc-hd .ckc-back svg,.ckc-hd .ckc-back i{width:1.5rem;height:1.5rem}',
      '.ckc-ib{flex:none;width:2.5rem;height:2.5rem;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;color:var(--ck-tx);background:transparent}.ckc-ib:hover{background:var(--ck-soft)}.ckc-ib svg,.ckc-ib i{width:1.25rem;height:1.25rem}.ckc-ib:disabled{opacity:.4}',
      '.ckc-hd .ckc-av{flex:0 0 2.25rem;width:2.25rem;height:2.25rem;font-size:.85rem}.ckc-av{flex:0 0 2.5rem;width:2.5rem;height:2.5rem;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--ck-me);color:var(--ck-meTx);font-weight:600;font-size:.9rem}.ckc-av svg,.ckc-av i{width:1.15rem;height:1.15rem}',
      '.ckc-list{height:24rem;overflow-y:auto;padding:.75rem .85rem 1rem;display:flex;flex-direction:column;gap:0;overscroll-behavior:contain;background:var(--ck-bg)}',
      '.ckc-scroll{overflow-y:auto;padding:1rem;color:var(--ck-tx);background:var(--ck-bg)}.ckc-scroll ol,.ckc-scroll ul{color:var(--ck-mu)}',
      '.ckc-ft{border-top:1px solid var(--ck-bd);padding:.6rem .75rem calc(.6rem + env(safe-area-inset-bottom));background:var(--ck-bg)}',
      '.ckc-form{display:flex;align-items:center;gap:.35rem;border:1px solid var(--ck-bd);border-radius:14px;background:var(--ck-bg);padding:.25rem .3rem .25rem .85rem}.ckc-form:focus-within{border-color:var(--ck-mu)}',
      '.ckc-form input{flex:1;min-width:0;background:transparent;color:var(--ck-tx);font-size:1rem;padding:.5rem 0;outline:none;border:0}.ckc-form input::placeholder,.ckc-in::placeholder{color:var(--ck-mu)}',
      '.ckc-in{width:100%;font:inherit;font-size:1rem;padding:.65rem .8rem;border:1px solid var(--ck-bd);border-radius:12px;background:var(--ck-bg);color:var(--ck-tx);outline:none}.ckc-in:focus{border-color:var(--ck-mu)}',
      '.ckc-send{flex:none;width:2.5rem;height:2.5rem;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;background:var(--ck-own);color:#fff}.ckc-send:disabled{opacity:.4}.ckc-send svg,.ckc-send i{width:1.1rem;height:1.1rem}',
      '.ckc-tool{flex:none;width:2.5rem;height:2.5rem;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;color:var(--ck-mu);cursor:pointer}.ckc-tool:hover{background:var(--ck-soft);color:var(--ck-tx)}.ckc-tool svg,.ckc-tool i{width:1.2rem;height:1.2rem}',
      '.ckc-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;min-height:2.75rem;padding:0 1rem;border-radius:12px;font-weight:600;font-size:.95rem;background:var(--ck-me);color:var(--ck-meTx);border:1px solid var(--ck-me)}.ckc-btn:disabled{opacity:.4}',
      '.ckc-btn.ckc-2{background:transparent;color:var(--ck-tx);border-color:var(--ck-bd)}.ckc-btn.ckc-x{background:var(--ck-ers);color:var(--ck-er);border-color:transparent}.ckc-btn.ckc-sm{min-height:2.25rem;padding:0 .75rem;font-size:.85rem}',
      '.ckc-hint{margin-top:.4rem;padding:0 .25rem;font-size:.75rem;color:var(--ck-mu)}.ckc-hint b{color:var(--ck-tx);font-weight:600}.ckc-hint:empty{display:none}',
      '.ckc-note{margin:.75rem 1rem 0;padding:.55rem .8rem;border-radius:12px;font-size:.82rem;line-height:1.45;background:var(--ck-was);color:var(--ck-wa);border:1px solid var(--ck-wab)}',
      '.ckc-mu{color:var(--ck-mu)}.ckc-tx{color:var(--ck-tx)}.ckc-er{color:var(--ck-er)}',
      '.ckc-mav{flex:none;width:2rem;height:2rem;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:600;background:var(--ck-soft);color:var(--ck-tx);border:1px solid var(--ck-bd)}.ckc-mav.t{background:var(--ck-oks);color:var(--ck-ok);border-color:transparent;font-size:.62rem}',
      '.ckc-meta{display:flex;align-items:center;gap:.3rem;padding:0 .25rem;margin-bottom:.15rem;font-size:.7rem;color:var(--ck-mu)}.ckc-who{font-weight:600;color:var(--ck-tx)}.ckc-who.t{color:var(--ck-ok)}.ckc-tag{border-radius:6px;padding:0 .3rem;background:var(--ck-oks);color:var(--ck-ok)}',
      '.ckc-mb{display:inline-flex;align-items:center;justify-content:center;min-width:1.75rem;height:1.75rem;border-radius:8px;color:var(--ck-mu)}.ckc-mb:hover{color:var(--ck-tx);background:var(--ck-soft)}.ckc-mb svg,.ckc-mb i{width:.95rem;height:.95rem}',
      '.ckc-b{padding:.5rem .85rem;border-radius:20px 20px 20px 6px;font-size:.95rem;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--ck-soft);color:var(--ck-tx);cursor:pointer}.ckc-b.me{background:var(--ck-own);color:#fff;border-radius:20px 20px 6px 20px}',
      '.ckc-m{display:flex;width:100%;margin-top:.75rem;border-radius:14px}.ckc-m.me{justify-content:flex-end}.ckc-m.ckc-cont{margin-top:.15rem}',
      '.ckc-mw{display:flex;align-items:flex-end;gap:.5rem;max-width:82%}.ckc-mc{display:flex;flex-direction:column;min-width:0}.ckc-m.me .ckc-mc{align-items:flex-end}.ckc-m.them .ckc-mc{align-items:flex-start}',
      '.ckc-m.them .ckc-mav{margin-bottom:1.15rem}.ckc-mid .ckc-mav{margin-bottom:0}',
      '.ckc-name{display:flex;align-items:center;gap:.3rem;padding:0 .5rem;margin-bottom:.15rem;font-size:.75rem}.ckc-cont .ckc-name{display:none}.ckc-cont .ckc-mav{visibility:hidden}',
      '.ckc-foot{display:flex;align-items:center;gap:.15rem;min-height:1.1rem;padding:0 .4rem;font-size:.68rem;color:var(--ck-mu)}.ckc-mid .ckc-time{display:none}.ckc-mid:not(.ckc-open) .ckc-foot:not(:has(.ckc-chips)){min-height:0}',
      '.ckc-actbar{display:none;align-items:center}.ckc-open .ckc-actbar{display:inline-flex}.ckc-open .ckc-time{display:inline}@media (hover:hover){.ckc-m:hover .ckc-actbar{display:inline-flex}}',
      '.ckc-chips{flex-wrap:wrap;gap:.25rem;margin-top:.2rem}.ckc-m.me .ckc-chips{justify-content:flex-end}',
      '.ckc-off{padding:.5rem .85rem;border-radius:18px;border:1px dashed var(--ck-bd);font-size:.8rem;font-style:italic;color:var(--ck-mu)}',
      '.ckc-q{max-width:16rem;margin-bottom:.25rem;padding:.3rem .6rem;border-left:3px solid var(--ck-ac);border-radius:8px;background:var(--ck-soft);font-size:.75rem;color:var(--ck-mu)}.ckc-q b{color:var(--ck-tx);font-weight:600}',
      '.ckc-rbar{display:flex;align-items:center;gap:.5rem;margin-bottom:.5rem;padding:.35rem .5rem .35rem .75rem;border-left:3px solid var(--ck-ac);border-radius:8px;background:var(--ck-soft);font-size:.8rem;color:var(--ck-mu)}.ckc-rbar b{color:var(--ck-tx);font-weight:600}',
      '.ckc-rx{border-radius:999px;padding:.1rem .55rem;font-size:.78rem;background:var(--ck-soft);color:var(--ck-tx);border:1px solid var(--ck-bd)}.ckc-rx.on{background:var(--ck-acs);color:var(--ck-ac);border-color:var(--ck-ac)}',
      '.ckc-pick{gap:.15rem;margin-top:.25rem;padding:.2rem .4rem;border-radius:999px;background:var(--ck-bg);border:1px solid var(--ck-bd);box-shadow:0 6px 20px -8px rgba(15,23,42,.25)}',
      '.ckc-card{width:16rem;max-width:100%;margin-bottom:.25rem;border-radius:16px;border:1px solid var(--ck-bd);background:var(--ck-bg);overflow:hidden}.ckc-card .ckc-cap{padding:.5rem .75rem;font-size:.8rem;color:var(--ck-tx)}',
      '.ckc-file{display:flex;align-items:center;gap:.6rem;padding:.6rem .5rem .6rem .75rem}.ckc-fic{flex:none;width:2.5rem;height:2.5rem;border-radius:12px;display:flex;align-items:center;justify-content:center;background:var(--ck-soft);color:var(--ck-tx)}.ckc-fic svg,.ckc-fic i{width:1.25rem;height:1.25rem}',
      '.ckc-img{position:relative;display:block;width:min(64vw,18rem);margin-bottom:.25rem;border-radius:22px;overflow:hidden;background:var(--ck-soft)}',
      '.ckc-img img{display:block;width:100%;height:auto;min-height:8rem;max-height:26rem;object-fit:cover;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}',
      '.ckc-cover{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.4rem;border:0;background:rgba(15,23,42,.45);color:#fff;font-size:.8rem;font-weight:600;cursor:pointer}.ckc-cover svg,.ckc-cover i{width:1.6rem;height:1.6rem}',
      '.ckc-imgrf{position:absolute;right:.4rem;top:.4rem;z-index:2;display:flex;align-items:center;justify-content:center;width:1.9rem;height:1.9rem;border:0;border-radius:99px;background:rgba(0,0,0,.55);color:#fff}.ckc-imgrf svg,.ckc-imgrf i{width:.95rem;height:.95rem}.ckc-imgrf:hover{color:#fda4af}',
      '.ckc-imgbad{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.35rem;width:100%;height:9rem;color:var(--ck-mu);font-size:.75rem}.ckc-imgbad svg,.ckc-imgbad i{width:1.4rem;height:1.4rem}',
      '.ckc-empty{margin:auto;padding:1.5rem 1rem;text-align:center;font-size:.85rem;color:var(--ck-mu)}.ckc-hl{background:var(--ck-acs);border-radius:14px}',
      '.ckc-row{display:flex;width:100%;align-items:center;gap:.75rem;padding:.75rem 1rem;text-align:left;border-bottom:1px solid var(--ck-bd);color:var(--ck-tx)}.ckc-row:last-child{border-bottom:0}.ckc-row:hover{background:var(--ck-soft)}.ckc-row small{color:var(--ck-mu)}',
      '.ckc-badge{border-radius:999px;padding:.1rem .5rem;font-size:.7rem;font-weight:700;background:#e11d48;color:#fff}',
      '.ckc-sw{display:flex;align-items:center;gap:.75rem;padding:.8rem 1rem;border-radius:16px;border:1px solid var(--ck-bd);background:var(--ck-bg);color:var(--ck-tx);cursor:pointer}.ckc-sw small{color:var(--ck-mu)}.ckc-sw input{width:1.25rem;height:1.25rem;accent-color:var(--ck-me)}',
      // หน้ารายการแชทแบบ IG
      '.ckc-ihd{display:flex;align-items:center;gap:.25rem;min-height:3.25rem;margin:0 -.25rem .5rem}.ckc-ihd b{flex:1;font-size:1.35rem;font-weight:700;color:var(--ck-tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ckc-ihd .ckc-ib svg,.ckc-ihd .ckc-ib i{width:1.5rem;height:1.5rem}',
      '.ckc-search{display:flex;align-items:center;gap:.6rem;height:2.75rem;padding:0 1rem;border-radius:999px;background:var(--ck-soft);color:var(--ck-mu)}.ckc-search svg,.ckc-search i{width:1.15rem;height:1.15rem;flex:none}.ckc-search input{flex:1;min-width:0;background:transparent;border:0;outline:none;font-size:1rem;color:var(--ck-tx)}.ckc-search input::placeholder{color:var(--ck-mu)}',
      '.ckc-dmav.p-open{background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;border:0}.ckc-dmav.p-dark{background:var(--ck-me);color:var(--ck-meTx);border:0}',
      '.ckc-pinrow.hidden{display:none}.ckc-pinrow b{display:flex;align-items:center;gap:.35rem}.ckc-pinic{flex:none;width:.85rem;height:.85rem;color:var(--ck-mu);transform:rotate(40deg)}',
      '.ckc-pdot{flex:none;width:.65rem;height:.65rem;border-radius:50%;background:#e11d48}.ckc-pinrow:has(.ckc-pdot:not(.hidden)) b{font-weight:700}.ckc-pinrow:has(.ckc-pdot:not(.hidden)) small{color:var(--ck-tx);font-weight:600}',
      '.ckc-ih2{display:flex;align-items:center;justify-content:space-between;margin:.75rem 0 .25rem}.ckc-ih2 b{font-size:1.05rem;font-weight:700;color:var(--ck-tx)}',
      '.ckc-dmlist{display:flex;flex-direction:column}.ckc-dmrow{display:flex;width:100%;align-items:center;gap:.85rem;padding:.55rem .25rem;text-align:left;border-radius:14px;color:var(--ck-tx)}.ckc-dmrow:hover{background:var(--ck-soft)}',
      '.ckc-dmav{flex:none;width:3.5rem;height:3.5rem;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--ck-soft);border:1px solid var(--ck-bd);font-weight:600;font-size:1.1rem;color:var(--ck-tx)}.ckc-dmav svg,.ckc-dmav i{width:1.4rem;height:1.4rem}',
      '.ckc-dmtx{flex:1;min-width:0;display:flex;flex-direction:column}.ckc-dmtx b{font-weight:500;font-size:.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ckc-dmtx small{display:flex;min-width:0;font-size:.85rem;color:var(--ck-mu)}.ckc-dmlast{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.ckc-dmat{flex:none;white-space:pre}',
      '.ckc-dmrow.new b{font-weight:700}.ckc-dmrow.new small{color:var(--ck-tx);font-weight:600}.ckc-dot{flex:none;width:.6rem;height:.6rem;border-radius:50%;background:#6366f1}',
      // แผ่นเลื่อนขึ้น (แบบ .pf-sheet ของแอป)
      '.ckc-sheet{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.45);display:flex;align-items:flex-end;justify-content:center;animation:ckcFade .2s ease-out}',
      '.ckc-panel{width:100%;max-width:28rem;max-height:90vh;overflow:auto;background:var(--ck-bg);color:var(--ck-tx);border-radius:20px 20px 0 0;padding:1rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom));animation:ckcUp .25s cubic-bezier(.2,.8,.2,1)}',
      '.ckc-panel::before{content:"";display:block;width:2.5rem;height:4px;border-radius:99px;background:var(--ck-bd);margin:0 auto .75rem}.ckc-ph{display:flex;align-items:center;gap:.5rem;margin-bottom:.75rem}.ckc-ph b{flex:1;font-size:1.05rem}',
      '.ckc-panel p,.ckc-panel li{font-size:.9rem;line-height:1.55}.ckc-panel ol{list-style:decimal;padding-left:1.2rem;display:flex;flex-direction:column;gap:.35rem;color:var(--ck-mu)}',
      '.ckc-acts{display:flex;gap:.5rem;margin-top:1rem}.ckc-acts>*{flex:1}',
      '.ckc-pp{display:flex;width:100%;align-items:center;gap:.75rem;padding:.55rem .25rem;border-radius:12px;cursor:pointer;color:var(--ck-tx)}.ckc-pp:hover{background:var(--ck-soft)}',
      '.ckc-toast{position:fixed;left:50%;bottom:calc(1.25rem + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:95;max-width:min(26rem,calc(100% - 2rem));padding:.65rem 1rem;border-radius:14px;background:var(--ck-me);color:var(--ck-meTx);font-size:.9rem;box-shadow:0 12px 30px -12px rgba(15,23,42,.5);animation:ckcUp .2s ease-out}',
      '@keyframes ckcFade{from{opacity:0}to{opacity:1}}@keyframes ckcUp{from{transform:translateY(24px);opacity:.4}to{transform:none;opacity:1}}.ckc-toast{animation-name:ckcFade}',
      // ห้องแชทเต็มจอ (หน้าใหม่ ui2)
      'html.ui2 .ckc-room{position:fixed;inset:0;z-index:75;display:flex;flex-direction:column;border:0;border-radius:0;height:100vh;height:100dvh;margin:0}',
      'html.ui2 .ckc-room.hidden{display:none}html.ui2 .ckc-room .ckc-hd{padding-top:calc(.7rem + env(safe-area-inset-top))}',
      'html.ui2 .ckc-room .ckc-list{flex:1;height:auto;min-height:0}html.ui2 .ckc-room>.ckc-scroll:not(.hidden){flex:1;min-height:0}html.ui2 .ckc-room>.ckc-fill:not(.hidden){flex:1;min-height:0;display:flex;flex-direction:column}',
      '@media (min-width:768px){html.ui2 .ckc-room{left:50%;right:auto;width:min(44rem,100%);transform:translateX(-50%);border-left:1px solid var(--ck-bd);border-right:1px solid var(--ck-bd);box-shadow:0 0 0 100vmax rgba(15,23,42,.4)}}',
      'html:not(.ui2) .ckc-back{display:none}',
    ].join('\n');
    document.head.append(s);
  }
  if (document.head) css(); else document.addEventListener('DOMContentLoaded', css);
  // แผ่นเลื่อนขึ้น / ถามยืนยัน / แจ้งสั้นๆ (แทนกล่องเด้งของเบราว์เซอร์)
  function sheetEl(title) {
    css();
    var ov = el('div', 'ckc-sheet'), p = el('div', 'ckc-panel'); p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', title);
    var h = el('div', 'ckc-ph'); h.append(el('b', null, title));
    var x = btn('ckc-ib', 'x', 'ปิด'); x.onclick = function () { close(); }; h.append(x);
    p.append(h); ov.append(p);
    function close() { ov.remove(); document.removeEventListener('keydown', esc); if (sh.onclose) sh.onclose(); }
    function esc(e) { if (e.key === 'Escape') close(); }
    ov.onclick = function (e) { if (e.target === ov) close(); };
    document.addEventListener('keydown', esc);
    document.body.append(ov); icons();
    var sh = { ov: ov, body: p, close: close, onclose: null };
    return sh;
  }
  function ask(title, text, okLabel, danger) {
    return new Promise(function (resolve) {
      var s = sheetEl(title), done = false;
      if (text) s.body.append(el('p', 'ckc-mu', text));
      var a = el('div', 'ckc-acts');
      var no = el('button', 'ckc-btn ckc-2', 'ยกเลิก'); no.type = 'button';
      var yes = el('button', 'ckc-btn' + (danger ? ' ckc-x' : ''), okLabel || 'ตกลง'); yes.type = 'button';
      no.onclick = function () { s.close(); };
      yes.onclick = function () { done = true; s.close(); resolve(true); };
      s.onclose = function () { if (!done) resolve(false); };
      a.append(no, yes); s.body.append(a); no.focus();   // โฟกัสปุ่มยกเลิก กันกดยืนยันโดยไม่ตั้งใจ
    });
  }
  // กล่องพิมพ์ข้อความ (เช่น เปลี่ยนชื่อเล่น) · submit(value) คืน null = สำเร็จ ปิดกล่อง / ข้อความ = แสดงข้อผิดพลาดแล้วให้แก้ต่อ
  function askText(title, text, value, okLabel, submit, maxLen) {
    var s = sheetEl(title), f = el('form');
    if (text) f.append(el('p', 'ckc-mu', text));
    var inp = el('input', 'ckc-in'); inp.value = value || ''; inp.maxLength = maxLen || 40; inp.autocomplete = 'off'; inp.style.marginTop = '.75rem';
    var err = el('p', 'ckc-mu'); err.style.cssText = 'color:#e11d48;min-height:1.25rem;margin-top:.35rem;font-size:.85rem'; err.setAttribute('role', 'alert');
    var a = el('div', 'ckc-acts');
    var no = el('button', 'ckc-btn ckc-2', 'ยกเลิก'); no.type = 'button'; no.onclick = function () { s.close(); };
    var yes = el('button', 'ckc-btn', okLabel || 'บันทึก'); yes.type = 'submit';
    f.onsubmit = function (e) {
      e.preventDefault(); yes.disabled = true; err.textContent = '';
      Promise.resolve(submit(inp.value)).then(function (m) { yes.disabled = false; if (m) { err.textContent = m; inp.focus(); } else s.close(); }, function () { yes.disabled = false; err.textContent = 'ไม่สำเร็จ ลองใหม่'; });
    };
    a.append(no, yes); f.append(inp, err, a); s.body.append(f); inp.focus(); inp.select();
    return s;
  }
  var toastEl = null, toastT = 0;
  function toast(m) {
    css();
    if (!toastEl) { toastEl = el('div', 'ckc-toast'); toastEl.setAttribute('role', 'status'); }
    toastEl.textContent = m; document.body.append(toastEl);
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.remove(); }, 2800);
  }
  // กติกา/คำอธิบายของห้อง (ย้ายจากตัวหนังสือเล็กท้ายกล่องมาไว้ที่ปุ่ม i บนหัวแชท)
  function info(title, lines) {
    var s = sheetEl(title), ol = el('ol');
    (lines || []).forEach(function (t) { ol.append(el('li', null, t)); });
    s.body.append(ol);
    var ok = el('button', 'ckc-btn', 'เข้าใจแล้ว'); ok.type = 'button'; ok.style.width = '100%'; ok.style.marginTop = '1rem'; ok.onclick = function () { s.close(); };
    s.body.append(ok);
  }
  function infoBtn(title, lines) { var b = btn('ckc-ib', 'info', 'กติกาของห้องนี้'); b.onclick = function () { info(title, typeof lines === 'function' ? lines() : lines); }; return b; }
  var BKK = 7 * 3600000, DAY = 86400000;
  function when(at) {
    var d = new Date(at), today = Math.floor((Date.now() + BKK) / DAY) === Math.floor((at + BKK) / DAY);
    return today ? d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  // เวลาแบบสั้น: ตอนนี้ / 5 นาที / 3 ชม. / 2 วัน / 12 ธ.ค.
  function ago(at) {
    var m = Math.floor((Date.now() - at) / 60000);
    if (m < 1) return 'ตอนนี้';
    if (m < 60) return m + ' นาที';
    if (m < 1440) return Math.floor(m / 60) + ' ชม.';
    if (m < 10080) return Math.floor(m / 1440) + ' วัน';
    return new Date(at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  }
  function ytCard(yt) {
    var box = el('div', 'ckc-card');
    var th = el('button', 'relative block w-full'); th.type = 'button'; th.title = 'เล่นคลิป';
    var im = el('img', 'block aspect-video w-full object-cover'); im.loading = 'lazy'; im.alt = ''; im.referrerPolicy = 'no-referrer'; im.src = 'https://i.ytimg.com/vi/' + yt.id + '/mqdefault.jpg';
    var play = el('span', 'absolute inset-0 m-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-600/90 text-white'); play.append(icon('play', 'h-5 w-5'));
    th.append(im, play);
    th.onclick = function () {
      var f = document.createElement('iframe'); f.className = 'block aspect-video w-full'; f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.src = 'https://www.youtube-nocookie.com/embed/' + yt.id + '?rel=0&playsinline=1&autoplay=1'; th.replaceWith(f);
    };
    box.append(th, el('div', 'ckc-cap', (yt.title || 'คลิป YouTube')));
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
  var FILE_COLOR = { pdf: '#e11d48', doc: '#2563eb', docx: '#2563eb', xls: '#16a34a', xlsx: '#16a34a', ppt: '#ea580c', pptx: '#ea580c' };   // สีประจำชนิดไฟล์ (เฉพาะไอคอน)
  function fmtBytes(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  // ดาวน์โหลด: ขอตั๋วสั้นจากเซิร์ฟเวอร์ (ตรวจว่าเป็นสมาชิกแชท) แล้วเปิดลิงก์ดาวน์โหลด
  function downloadFile(id) {
    return connect().then(function (c) {
      if (!c.ok) return { ok: false, error: c.error };
      return fetch(HTTP + '/chat/file-ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-chat-sk': c.hello.sk }, body: JSON.stringify({ id: id }) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'server' }; }); });
    }).then(function (r) {
      if (!r.ok) { toast(errText(r)); return r; }
      var a = document.createElement('a'); a.href = HTTP + r.url; a.rel = 'noopener'; a.style.display = 'none';
      document.body.append(a); a.click(); a.remove();
      return r;
    }).catch(function () { toast(ERR.net); });
  }
  function fileCard(it, report, own) {
    var f = it.file, box = el('div', 'ckc-card ckc-file');
    var ic = el('div', 'ckc-fic'); if (FILE_COLOR[f.ext] && !f.gone) ic.style.color = FILE_COLOR[f.ext];
    ic.append(icon(f.gone ? 'file-x' : 'file-text', 'h-5 w-5'));
    var t = el('div', 'min-w-0 flex-1');
    t.append(el('div', 'truncate text-sm font-medium ' + (f.gone ? 'ckc-mu line-through' : 'ckc-tx'), f.name || 'ไฟล์'));
    t.append(el('div', 'text-[11px] ckc-mu', f.gone ? 'ไฟล์หมดอายุแล้ว' : (String(f.ext || '').toUpperCase() + ' · ' + fmtBytes(f.bytes || 0))));
    box.append(ic, t);
    if (!f.gone) {
      var dl = btn('ckc-ib', 'download', 'ดาวน์โหลด');
      dl.onclick = function () { dl.disabled = true; downloadFile(f.id).then(function () { dl.disabled = false; }); };
      box.append(dl);
    }
    if (!own) {
      var rf = btn('ckc-mb', 'flag', 'รายงานไฟล์นี้');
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
    css(); list.classList.add('ckc-list');
    function notice(m) { if (o.notice) o.notice(m || ''); }
    function nearBottom() { return list.scrollHeight - list.scrollTop - list.clientHeight < 80; }
    function emptyHint(show) {
      var h = list.querySelector('[data-empty]');
      if (show && !h) { h = el('p', 'ckc-empty', o.empty || 'ยังไม่มีข้อความ'); h.dataset.empty = '1'; list.append(h); }
      if (!show && h) h.remove();
    }
    function setReply(it) {
      replyTo = it ? it.id : null;
      if (!o.form) return;
      if (!bar) { bar = el('div', 'ckc-rbar'); bar.style.display = 'none'; o.form.parentNode.insertBefore(bar, o.form); }
      bar.textContent = '';
      if (!it) { bar.style.display = 'none'; return; }
      var t = el('div', 'min-w-0 flex-1'); t.append(el('b', 'block truncate', 'ตอบกลับ ' + it.nick), el('div', 'truncate', it.body || (it.img ? '[รูป]' : it.file ? '[ไฟล์]' : '[คลิป]')));
      var x = btn('ckc-mb', 'x', 'ยกเลิกการตอบกลับ'); x.onclick = function () { setReply(null); };
      bar.append(t, x); bar.style.display = 'flex'; if (o.input) o.input.focus(); icons();
    }
    function paintRx(row, rx) {
      var chips = row.querySelector('[data-rx]'); if (!chips) return;
      chips.textContent = '';
      var c = (rx && rx.c) || {}, keys = RX_SET.filter(function (k) { return c[k]; });
      chips.style.display = keys.length ? 'flex' : 'none';
      keys.forEach(function (k) {
        var mine = rx.m === k, b = el('button', 'ckc-rx' + (mine ? ' on' : ''), k + ' ' + c[k]); b.type = 'button';
        b.onclick = function () { react(Number(row.dataset.id), k); };
        chips.append(b);
      });
    }
    function react(id, e) { req({ t: 'react', room: o.room, id: id, emoji: e }).then(function (r) { if (!r.ok) notice(errText(r)); }); }
    function report(it, what, b) {
      var title = what === 'img' ? 'รายงานรูปนี้?' : what === 'file' ? 'รายงานไฟล์นี้?' : 'รายงานข้อความนี้?';
      ask(title, 'แอดมินจะตรวจ (ไม่สุภาพ คุกคาม ขอข้อมูลส่วนตัว ฯลฯ) คนส่งไม่รู้ว่าใครรายงาน', 'รายงาน', true).then(function (go) {
        if (!go) return;
        req({ t: 'report', room: o.room, id: it.id, what: what }).then(function (r) { if (r.ok) { if (b) b.remove(); toast('ส่งรายงานแล้ว แอดมินจะตรวจ ขอบคุณครับ'); } else toast('รายงานไม่สำเร็จ ลองใหม่'); });
      });
    }
    // ข้อความหนึ่งแถว: ของคนอื่น = รูปย่อ + ชื่อ (เฉพาะห้องที่มีหลายคน) + ฟอง · ของเรา = ฟองอย่างเดียว · เวลาเล็กๆ ใต้ฟอง
    // ปุ่มตอบกลับ/อีโมจิ/ลบ/รายงาน ซ่อนไว้ แตะฟอง (หรือกดค้าง) ถึงขึ้น · บนคอมขึ้นตอนเอาเมาส์ชี้
    var many = !/^d:/.test(o.room);
    function build(it) {
      var own = it.own;
      var row = el('div', 'chat-msg ckc-m ' + (own ? 'me' : 'them')); row.dataset.id = it.id; row.dataset.h = it.h || ''; row.dataset.at = it.at || 0;
      var wrap = el('div', 'ckc-mw');
      if (!own) { var av = el('div', 'ckc-mav' + (it.teacher ? ' t' : ''), it.teacher ? 'ครู' : (Array.from(it.nick || '?')[0] || '?')); wrap.append(av); }
      var col = el('div', 'ckc-mc');
      if (!own && many) {
        var name = el('div', 'ckc-name');
        var who = el('span', 'ckc-who' + (it.teacher ? ' t' : ''), it.nick);
        if (o.room === 'o' && o.input) {   // โอเพ่นแชท: แตะชื่อเพื่อแท็ก @ชื่อ (คนถูกแท็กได้พุช)
          who.style.cursor = 'pointer'; who.title = 'แตะเพื่อแท็ก';
          who.onclick = function (e) { e.stopPropagation(); var t = '@' + it.nick + ' '; if (o.input.value.indexOf(t) < 0) o.input.value = (o.input.value ? o.input.value.replace(/\s*$/, ' ') : '') + t; o.input.focus(); };
        }
        name.append(who);
        if (it.teacher) name.append(el('span', 'ckc-tag', 'ครู'));
        col.append(name);
      }
      if (it.reported && !own) { col.append(el('div', 'ckc-off', 'คุณรายงานข้อความนี้แล้ว แอดมินกำลังตรวจ')); wrap.append(col); row.append(wrap); return row; }
      if (it.reply) {
        var q = el('div', 'ckc-q');
        if (it.reply.gone) q.append(el('div', 'italic', 'ข้อความถูกลบ'));
        else {
          q.append(el('b', 'block truncate', it.reply.nick), el('div', 'truncate', it.reply.body)); q.style.cursor = 'pointer';
          q.onclick = function (e) { e.stopPropagation(); var t = rows.get(it.reply.id); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('ckc-hl'); setTimeout(function () { t.classList.remove('ckc-hl'); }, 1200); } };
        }
        col.append(q);
      }
      if (it.img) {
        // เซิร์ฟเวอร์ส่งที่อยู่รูปแบบ /chat-img/… (อยู่บน play.classkhab.com ไม่ใช่เว็บหลัก) ต้องเติมโดเมนเซิร์ฟเวอร์แชทก่อน
        var fig = el('div', 'ckc-img'), src = /^\/[^/]/.test(it.img) ? HTTP + it.img : it.img;
        var im = el('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = 'รูปในแชท'; im.draggable = false; im.referrerPolicy = 'no-referrer'; im.src = src;
        im.oncontextmenu = function (e) { e.preventDefault(); };   // ไม่มีปุ่มส่งต่อ/บันทึก
        fig.append(im);
        var cover = null;
        if (info && info.blur && !own) {   // รูปที่ได้รับแสดงแบบเบลอก่อน กดเพื่อดู
          im.style.filter = 'blur(24px)'; im.style.transform = 'scale(1.1)';
          cover = el('button', 'ckc-cover'); cover.type = 'button'; cover.setAttribute('aria-label', 'แตะเพื่อดูรูป');
          cover.append(icon('eye-off', 'h-6 w-6'), el('span', null, 'แตะเพื่อดูรูป'));
          cover.onclick = function (e) { e.stopPropagation(); im.style.filter = ''; im.style.transform = ''; cover.remove(); cover = null; };
          fig.append(cover);
        }
        im.onerror = function () {   // รูปหมดอายุ/ถูกลบ/เน็ตหลุด: แสดงกล่องบอก ไม่ให้เป็นไอคอนรูปเสีย
          im.remove(); if (cover) { cover.remove(); cover = null; }
          var bad = el('div', 'ckc-imgbad'); bad.append(icon('image-off', 'h-5 w-5'), el('span', null, 'โหลดรูปไม่ได้')); fig.prepend(bad); icons();
        };
        if (!own) { var rf = btn('ckc-imgrf', 'flag', 'รายงานรูปนี้'); rf.onclick = function (e) { e.stopPropagation(); report(it, 'img', rf); }; fig.append(rf); }
        col.append(fig);
      }
      if (it.file) col.append((o.renderFile || fileCard)(it, report, own));
      if (it.body) col.append(el('div', 'ckc-b' + (own ? ' me' : ''), it.body));
      if (it.yt) col.append(ytCard(it.yt));
      var chips = el('div', 'ckc-chips'); chips.dataset.rx = '1'; chips.style.display = 'none';
      var pick = el('div', 'ckc-pick'); pick.style.display = 'none';
      RX_SET.forEach(function (e) { var b = el('button', 'px-1 text-lg transition-transform hover:scale-125', e); b.type = 'button'; b.onclick = function (ev) { ev.stopPropagation(); pick.style.display = 'none'; row.classList.remove('ckc-open'); react(it.id, e); }; pick.append(b); });
      var foot = el('div', 'ckc-foot'), acts = el('span', 'ckc-actbar');
      var rp = btn('ckc-mb', 'reply', 'ตอบกลับ'); rp.onclick = function (e) { e.stopPropagation(); row.classList.remove('ckc-open'); setReply(it); };
      var sm = btn('ckc-mb', 'smile-plus', 'ใส่อีโมจิ'); sm.onclick = function (e) { e.stopPropagation(); pick.style.display = pick.style.display === 'flex' ? 'none' : 'flex'; };
      acts.append(rp, sm);
      if (own && info && info.delOwn) {
        var del = btn('ckc-mb', 'trash-2', 'ลบข้อความของฉัน');
        del.onclick = function (e) { e.stopPropagation(); ask('ลบข้อความนี้?', info.keepDel ? 'คนในแชทจะไม่เห็นแล้ว แต่แอดมินยังดูได้' : it.file ? 'ไฟล์ที่แนบจะถูกลบด้วย' : '', 'ลบ', true).then(function (go) { if (go) req({ t: 'del', room: o.room, id: it.id }).then(function (r) { if (!r.ok) notice(errText(r)); }); }); };
        acts.append(del);
      } else if (!own) {
        var fl = btn('ckc-mb', 'flag', 'รายงานข้อความนี้'); fl.onclick = function (e) { e.stopPropagation(); report(it, 'msg', fl); }; acts.append(fl);
      }
      var tm = el('span', 'ckc-time', when(it.at));
      if (own) foot.append(acts, tm); else foot.append(tm, acts);
      col.append(chips, foot, pick);
      // แตะฟอง/การ์ด = เปิดปิดปุ่ม (ปิดแถวอื่นที่เปิดค้าง)
      col.addEventListener('click', function (e) {
        if (e.target.closest('button, a, input, label, iframe')) return;
        var open = row.classList.contains('ckc-open');
        list.querySelectorAll('.ckc-open').forEach(function (x) { x.classList.remove('ckc-open'); });
        pick.style.display = 'none';
        if (!open) row.classList.add('ckc-open');
      });
      wrap.append(col); row.append(wrap);
      paintRx(row, it.rx);
      return row;
    }
    // ข้อความติดกันจากคนเดียวกันภายใน 3 นาที: ชิดกัน ไม่ซ้ำชื่อ/รูปย่อ เวลาแสดงที่ข้อความล่าสุดของชุด
    function joinRun(prev, cur) {
      if (!prev || !cur || !prev.dataset || prev.dataset.h !== cur.dataset.h || !cur.dataset.h) return;
      if (Math.abs(Number(cur.dataset.at) - Number(prev.dataset.at)) > 180000) return;
      if (!prev.classList.contains('ckc-m') || !cur.classList.contains('ckc-m')) return;
      cur.classList.add('ckc-cont'); prev.classList.add('ckc-mid');
    }
    function add(items, where) {   // where: 'end' | 'start'
      if (!items.length) return;
      emptyHint(false);
      var frag = document.createDocumentFragment();
      var last = where === 'start' ? null : list.lastElementChild;
      items.forEach(function (it) { if (rows.has(it.id)) return; var r = build(it); rows.set(it.id, r); joinRun(last, r); last = r; frag.append(r); });
      if (where === 'start' && frag.lastElementChild) joinRun(frag.lastElementChild, list.firstElementChild);
      if (where === 'start') list.insertBefore(frag, list.firstChild); else list.append(frag);
      icons();
    }
    function onScroll() { if (list.scrollTop <= 40) loadOlder(); }
    // ข้อความวันนี้น้อยจนไม่เต็มจอ = เลื่อนขึ้นไม่ได้ ข้อความเก่าเลยไม่โหลด → โหลดต่อเองจนเต็มจอหรือหมด
    function fillUp(n) {
      n = n || 0;
      if (!alive || !more || loadingOld || !cursor) return;
      if (!list.clientHeight) { if (n < 20) setTimeout(function () { fillUp(n + 1); }, 150); return; }   // ห้องยังไม่ขึ้นจอ รอสักครู่
      if (list.scrollHeight <= list.clientHeight + 40) loadOlder();
    }
    function loadOlder() {
      if (!more || loadingOld || !cursor) return;
      loadingOld = true;
      var h0 = list.scrollHeight, spin = el('p', 'ckc-empty', 'กำลังโหลดข้อความเก่า…'); list.insertBefore(spin, list.firstChild);
      req({ t: 'older', room: o.room, before: cursor }).then(function (r) {
        spin.remove(); loadingOld = false;
        if (!r.ok || !alive) return;
        more = r.more; cursor = r.cursor || cursor;
        add(r.items, 'start');
        list.scrollTop += list.scrollHeight - h0;   // คงตำแหน่งที่อ่านอยู่
        fillUp();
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
        setTimeout(fillUp, 0);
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
      imgBtn = el('label', 'ckc-tool'); imgBtn.title = 'ส่งรูป';
      var inp = el('input', 'hidden'); inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = function () { var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return; imgBtn.style.opacity = '0.4'; self.sendImage(f).then(function () { imgBtn.style.opacity = ''; }); };
      imgBtn.append(icon('image', 'h-4 w-4'), inp);
      o.form.insertBefore(imgBtn, o.form.firstChild);
      icons();
    }
    // ปุ่มแนบไฟล์เอกสาร (ทุกแชท)
    if (o.form && o.fileButton !== false) {
      fileBtn = el('label', 'ckc-tool'); fileBtn.title = 'ส่งไฟล์ (PDF, Word, Excel, PowerPoint ไม่เกิน 10 MB)';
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
    var bNew = el('button', 'ckc-btn flex-1', 'แชทใหม่'); bNew.type = 'button';
    var bGrp = el('button', 'ckc-btn ckc-2 flex-1', 'สร้างกลุ่ม'); bGrp.type = 'button';
    acts.append(bNew, bGrp);
    var note = el('p', 'text-xs ckc-mu', 'คุยได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายในโซเชียล · รูปที่ได้รับจะเบลอไว้ก่อน แตะเพื่อดู');
    var msg = el('div', 'hidden ckc-note'); msg.style.margin = '0';
    var invBox = el('div', 'space-y-2'), listBox = el('div', 'ckc-box');
    if (opts.ig) { listBox.className = 'ckc-dmlist'; home.append(msg, invBox, listBox); }   // หน้ารายการแชทแบบ IG: ปุ่มแชทใหม่อยู่ที่ไอคอนดินสอบนหัวหน้า
    else home.append(acts, note, msg, invBox, listBox);
    function say(m) { msg.textContent = m || ''; msg.classList.toggle('hidden', !m); }

    // กล่องแชท (สีเข้มเหมือนโอเพ่นแชท)
    var box = el('div', 'ckc-box ckc-room');
    var head = el('div', 'ckc-hd'); head.style.paddingLeft = '.5rem';
    var back = btn('ckc-ib ckc-back', 'chevron-left', 'กลับไปรายการแชท');
    var ttl = el('div'); var tt = el('h3'); var ts = el('p'); ttl.append(tt, ts);
    var bInfo = btn('ckc-ib', 'users', 'สมาชิกกลุ่ม'); bInfo.style.display = 'none';
    var bellBox = el('span', 'flex');
    var bRule = infoBtn('กติกาแชทส่วนตัวและกลุ่ม', ['คุยได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายในโซเชียล', 'ห้ามส่งเบอร์ ไอดี หรือลิงก์ (ยกเว้น YouTube)', 'รูปที่ได้รับจะเบลอไว้ก่อน แตะเพื่อดู ส่งต่อรูปไม่ได้', 'ลบข้อความของตัวเองได้ ข้อความหรือรูปที่ถูกรายงาน แอดมินจะเห็น', 'ส่งไฟล์ได้เฉพาะ PDF, Word, Excel, PowerPoint ไม่เกิน 10 MB ไฟล์อยู่ 1 ปี']);
    head.append(back, ttl, bellBox, bInfo, bRule);
    var nt = el('div', 'hidden ckc-note');
    var lst = el('div', 'chat-scroll ckc-list');
    var foot = el('div', 'ckc-ft');
    var form = el('form', 'ckc-form');
    var inp = el('input'); inp.maxLength = 1000; inp.autocomplete = 'off'; inp.placeholder = 'พิมพ์ข้อความ…';
    var send = btn('ckc-send', 'send', 'ส่งข้อความ'); send.type = 'submit';
    form.append(inp, send);
    foot.append(form);
    box.append(head, nt, lst, foot);
    room.append(box);
    function notice(m) { nt.textContent = m || ''; nt.classList.toggle('hidden', !m); }
    form.onsubmit = function (e) { e.preventDefault(); if (!view) return; var b = inp.value; view.send(b).then(function (r) { if (r.ok) inp.value = ''; }); };
    back.onclick = function () { self.close(); };

    function row(r) {
      if (opts.ig) {   // แบบ IG: รูปวงกลมใหญ่ ชื่อ บรรทัดรอง = ข้อความล่าสุด · เวลา ตัวหนา+จุดถ้ายังไม่อ่าน
        var a = el('button', 'ckc-dmrow' + (r.unread ? ' new' : '')); a.type = 'button'; a.dataset.q = (r.title || '').toLowerCase();
        var av = el('span', 'ckc-dmav');
        if (r.kind === 'group') av.append(icon('users')); else av.textContent = Array.from(r.title || '?')[0];
        var tx = el('span', 'ckc-dmtx'), sub = el('small');
        var line = r.last ? (r.last.own ? 'คุณ: ' : r.kind === 'group' ? r.last.nick + ': ' : '') + r.last.body : 'ยังไม่มีข้อความ';
        sub.append(el('span', 'ckc-dmlast', r.unread > 1 ? 'ข้อความใหม่ ' + (r.unread > 98 ? '99+' : r.unread) + ' ข้อความ' : line));
        if (r.last) sub.append(el('span', 'ckc-dmat', ' · ' + ago(r.last.at)));
        tx.append(el('b', null, r.title || 'แชท'), sub);
        a.append(av, tx);
        if (r.unread) a.append(el('span', 'ckc-dot'));
        a.onclick = function () { self.open(r.room, r.title, r.kind); };
        return a;
      }
      var b = el('button', 'ckc-row'); b.type = 'button';
      var ic = el('span', 'ckc-av');
      if (r.kind === 'group') ic.append(icon('users', 'h-4 w-4')); else ic.textContent = Array.from(r.title || '?')[0];
      var t = el('span', 'min-w-0 flex-1'); t.append(el('b', 'block truncate text-sm', r.title || 'แชท'), el('small', 'block truncate text-xs', r.last ? (r.last.own ? 'คุณ: ' : r.kind === 'group' ? r.last.nick + ': ' : '') + r.last.body : 'ยังไม่มีข้อความ'));
      b.append(ic, t);
      if (r.unread) b.append(el('span', 'ckc-badge', r.unread > 98 ? '99+' : String(r.unread)));
      b.onclick = function () { self.open(r.room, r.title, r.kind); };
      return b;
    }
    // ค้นหาชื่อแชท/กลุ่ม ในรายการ (ไม่ถามเซิร์ฟเวอร์)
    var lastQ = '';
    self.filter = function (q) {
      lastQ = String(q || '').trim().toLowerCase();
      listBox.querySelectorAll('[data-q]').forEach(function (x) { x.style.display = !lastQ || x.dataset.q.indexOf(lastQ) > -1 ? '' : 'none'; });
    };
    // ปุ่มดินสอบนหัวหน้า: เลือกเริ่มแชทใหม่หรือสร้างกลุ่ม
    self.newChat = function () {
      var s = sheetEl('เริ่มแชท');
      [['message-circle-plus', 'แชทใหม่', 'คุยกับเพื่อนที่ติดตามกันทั้งสองฝ่าย', bNew], ['users', 'สร้างกลุ่ม', 'กลุ่มละไม่เกิน 100 คน', bGrp]].forEach(function (x) {
        var b = el('button', 'ckc-pp'); b.type = 'button';
        var ic = el('span', 'ckc-av'); ic.append(icon(x[0]));
        var t = el('span', 'flex-1 text-left'); t.append(el('b', 'block text-sm', x[1]), el('small', 'block text-xs ckc-mu', x[2]));
        b.append(ic, t); b.onclick = function () { s.close(); x[3].onclick(); };
        s.body.append(b);
      });
      icons();
    };
    self.refresh = function () {
      return req({ t: 'inbox' }).then(function (r) {
        if (!r.ok) { say(errText(r)); return; }
        say('');
        invBox.textContent = '';
        r.invites.forEach(function (iv) {
          var c = el('div', 'ckc-box flex items-center gap-2 px-3 py-2 text-sm');
          c.append(el('span', 'min-w-0 flex-1 truncate', iv.by + ' เชิญคุณเข้ากลุ่ม "' + (iv.title || '') + '"'));
          var y = el('button', 'ckc-btn ckc-sm', 'เข้ากลุ่ม'); y.type = 'button';
          var n = el('button', 'ckc-btn ckc-2 ckc-sm', 'ไม่เข้า'); n.type = 'button';
          y.onclick = function () { req({ t: 'g_accept', room: iv.room }).then(function (x) { if (x.ok) { self.refresh(); self.open(iv.room, iv.title, 'group'); } else say(errText(x)); }); };
          n.onclick = function () { req({ t: 'g_decline', room: iv.room }).then(function () { self.refresh(); }); };
          c.append(y, n); invBox.append(c);
        });
        listBox.textContent = '';
        if (!r.rooms.length) listBox.append(el('p', 'ckc-empty', opts.ig ? 'ยังไม่มีแชท แตะไอคอนดินสอเพื่อเริ่มคุยกับเพื่อนที่ติดตามกัน' : 'ยังไม่มีแชท กด "แชทใหม่" เพื่อเริ่มคุยกับเพื่อนที่ติดตามกัน'));
        r.rooms.forEach(function (x) { listBox.append(row(x)); });
        if (lastQ) self.filter(lastQ);
        if (opts.onPins) opts.onPins(r.pins || null);
        if (opts.onUnread) opts.onUnread(r.rooms.reduce(function (s, x) { return s + (x.unread || 0); }, 0) + r.invites.length);
        icons();
      });
    };
    self.open = function (id, title, kind) {
      if (view) view.destroy();
      cur = id; home.classList.add('hidden'); room.classList.remove('hidden');
      tt.textContent = title || ''; ts.textContent = kind === 'group' ? 'แชทกลุ่ม' : 'แชทส่วนตัว'; bInfo.style.display = kind === 'group' ? '' : 'none'; notice('');
      bellBox.textContent = ''; bellBox.append(bell(id));
      view = new View({ room: id, list: lst, form: form, input: inp, notice: notice, empty: 'ยังไม่มีข้อความ ทักทายกันได้เลย',
        onInfo: function (i) { tt.textContent = i.title || title || ''; if (kind === 'group' && i.role) ts.textContent = 'แชทกลุ่ม · ' + ({ owner: 'คุณเป็นเจ้าของ', mod: 'คุณเป็นผู้ช่วยดูแล', member: 'สมาชิก' }[i.role] || ''); },
        onGone: function () { setTimeout(function () { self.close(); }, 1500); } });
      view.reopen();
      if (opts.onOpen) opts.onOpen();
    };
    self.close = function () { if (view) view.destroy(); view = null; cur = null; room.classList.add('hidden'); home.classList.remove('hidden'); self.refresh(); };
    self.stop = function () { if (view) view.destroy(); view = null; cur = null; room.classList.add('hidden'); home.classList.remove('hidden'); };

    // แผ่นเลือกคน / สมาชิกกลุ่ม
    function sheet(title) { var sh = sheetEl(title); return { ov: { remove: sh.close }, body: sh.body }; }
    function people(pick, multi, done, already) {
      var s = sheet(multi ? 'เชิญเพื่อนเข้ากลุ่ม' : 'เลือกเพื่อนที่ติดตามกัน'), wait = el('p', 'text-sm ckc-mu', 'กำลังโหลด…'); s.body.append(wait);
      req({ t: 'mutuals' }).then(function (r) {
        wait.remove();
        if (!r.ok) { s.body.append(el('p', 'text-sm ckc-er', errText(r))); return; }
        var ppl = r.people.filter(function (p) { return !already || !already.has(p.h); });
        if (!ppl.length) { s.body.append(el('p', 'text-sm ckc-mu', 'ยังไม่มีเพื่อนที่ติดตามกันทั้งสองฝ่าย ไปกดติดตามเพื่อนในโซเชียล แล้วให้เพื่อนติดตามกลับก่อน')); return; }
        var chosen = new Set();
        ppl.forEach(function (p) {
          var b = el('label', 'ckc-pp');
          var av = el('span', 'ckc-mav', Array.from(p.nick)[0] || '?');
          b.append(av, el('span', 'flex-1 text-sm', p.nick));
          if (multi) { var c = el('input'); c.type = 'checkbox'; c.onchange = function () { if (c.checked) chosen.add(p.h); else chosen.delete(p.h); }; b.append(c); }
          else b.onclick = function () { s.ov.remove(); pick(p); };
          s.body.append(b);
        });
        if (multi) { var go = el('button', 'ckc-btn mt-3 w-full', 'เชิญ'); go.type = 'button'; go.onclick = function () { s.ov.remove(); done([...chosen]); }; s.body.append(go); }
      });
    }
    bNew.onclick = function () {
      people(function (p) { req({ t: 'dm', h: p.h }).then(function (r) { if (r.ok) self.open(r.room, p.nick, 'dm'); else say(errText(r)); }); });
    };
    bGrp.onclick = function () {
      var s = sheet('สร้างกลุ่ม'), f = el('form', 'space-y-3');
      var t = el('input', 'ckc-in'); t.maxLength = 40; t.placeholder = 'ชื่อกลุ่ม';
      var go = el('button', 'ckc-btn w-full', 'สร้างแล้วเชิญเพื่อน'); go.type = 'submit';
      var er = el('p', 'text-xs ckc-er');
      f.append(t, go, er, el('p', 'text-xs ckc-mu', 'กลุ่มละไม่เกิน 100 คน · เชิญได้เฉพาะคนที่ติดตามกันทั้งสองฝ่ายกับคุณ · คนถูกเชิญต้องกดรับก่อน'));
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
        if (!r.ok) { s.body.append(el('p', 'text-sm ckc-er', errText(r))); return; }
        var have = new Set(r.members.map(function (m) { return m.h; }));
        s.body.append(el('p', 'mb-2 text-xs ckc-mu', r.members.filter(function (m) { return m.role !== 'invited'; }).length + ' คน · สูงสุด ' + r.max + ' คน'));
        r.members.forEach(function (m) {
          var line = el('div', 'flex items-center gap-2 rounded-xl px-2 py-2');
          line.append(el('span', 'ckc-mav', Array.from(m.nick)[0] || '?'));
          line.append(el('span', 'flex-1 text-sm', m.nick + (m.me ? ' (คุณ)' : '')));
          line.append(el('span', 'text-[11px] ckc-mu', { owner: 'เจ้าของ', mod: 'ผู้ช่วยดูแล', member: '', invited: 'รอตอบรับ' }[m.role]));
          if (!m.me && r.role === 'owner' && (m.role === 'member' || m.role === 'mod')) {
            var rb = el('button', 'ckc-btn ckc-2 ckc-sm', m.role === 'mod' ? 'ถอดผู้ช่วย' : 'ตั้งเป็นผู้ช่วย'); rb.type = 'button';
            rb.onclick = function () { req({ t: 'g_role', room: id, h: m.h, role: m.role === 'mod' ? 'member' : 'mod' }).then(function () { s.ov.remove(); bInfo.onclick(); }); };
            line.append(rb);
          }
          if (!m.me && m.role !== 'owner' && (r.role === 'owner' || (r.role === 'mod' && m.role !== 'mod'))) {
            var kb = el('button', 'ckc-btn ckc-x ckc-sm', 'เอาออก'); kb.type = 'button';
            kb.onclick = function () { ask('เอา ' + m.nick + ' ออกจากกลุ่ม?', '', 'เอาออก', true).then(function (go) { if (go) req({ t: 'g_kick', room: id, h: m.h }).then(function () { s.ov.remove(); bInfo.onclick(); }); }); };
            line.append(kb);
          }
          s.body.append(line);
        });
        var inv = el('button', 'ckc-btn mt-3 w-full', 'เชิญเพื่อนเพิ่ม'); inv.type = 'button';
        inv.onclick = function () { s.ov.remove(); people(null, true, function (hs) { if (hs.length) req({ t: 'g_invite', room: id, hs: hs }).then(function (x) { notice(x.ok ? 'ส่งคำเชิญแล้ว ' + x.invited.length + ' คน' + (x.skipped.length ? ' (ข้าม ' + x.skipped.length + ' คนที่ไม่ได้ติดตามกันหรืออยู่ในกลุ่มแล้ว)' : '') : errText(x)); }); }, have); };
        var lv = el('button', 'ckc-btn ckc-x mt-2 w-full', 'ออกจากกลุ่ม'); lv.type = 'button';
        lv.onclick = function () { ask('ออกจากกลุ่มนี้?', r.role === 'owner' ? 'ผู้ช่วยหรือสมาชิกคนแรกจะเป็นเจ้าของแทน' : '', 'ออกจากกลุ่ม', true).then(function (go) { if (go) req({ t: 'g_leave', room: id }).then(function () { s.ov.remove(); self.close(); }); }); };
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
    var b = btn(cls || 'ckc-ib', 'bell', 'ปิดเสียงแจ้งเตือนห้องนี้');
    function paint() {
      var m = !!(pushState && pushState.muted.indexOf(room) > -1);
      b.textContent = ''; b.append(icon(m ? 'bell-off' : 'bell'));
      b.title = m ? 'เปิดเสียงแจ้งเตือนห้องนี้' : 'ปิดเสียงแจ้งเตือนห้องนี้'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', m ? 'true' : 'false');
      icons();
    }
    b.onclick = function () {
      var m = !!(pushState && pushState.muted.indexOf(room) > -1);
      b.disabled = true;
      mute(room, !m).then(function (r) { b.disabled = false; if (!r.ok) toast(errText(r)); else toast(m ? 'เปิดเสียงแจ้งเตือนห้องนี้แล้ว' : 'ปิดเสียงแจ้งเตือนห้องนี้แล้ว'); paint(); });
    };
    on('pushprefs', paint);
    pushPrefs().then(paint);
    paint();
    return b;
  }
  // แถวสวิตช์ "แจ้งเตือนแชท" (ใส่ในหน้ารายการข้อความ)
  function pushSwitch(box) {
    box.textContent = '';
    css(); var lab = el('label', 'ckc-sw');
    var t = el('span', 'min-w-0 flex-1'); t.append(el('b', 'block text-sm', 'แจ้งเตือนแชท'), el('small', 'block text-xs', 'เด้งแม้ปิดแอป (ใช้การอนุญาตแจ้งเตือนเดียวกับตารางเรียน) ปิดตรงนี้ไม่กระทบแจ้งเตือนตารางเรียน'));
    var c = el('input'); c.type = 'checkbox';  c.disabled = true;
    lab.append(t, c); box.append(lab);
    function paint() { if (pushState) { c.checked = !pushState.off; c.disabled = false; } }
    c.onchange = function () { c.disabled = true; setPushOff(!c.checked).then(function (r) { if (!r.ok) toast(errText(r)); paint(); }); };
    on('pushprefs', paint);
    pushPrefs().then(paint);
  }

  g.CKChat = {
    init: function (o) { cfg.anon = o.anon; cfg.auth = o.auth; },
    connect: connect, reconnect: reconnect, req: req, on: on, err: errText, lastError: function () { return lastErr; },
    hello: function () { return hello; },
    View: View, Inbox: Inbox,
    pushPrefs: pushPrefs, setPushOff: setPushOff, mute: mute, bell: bell, pushSwitch: pushSwitch,
    ask: ask, askText: askText, toast: toast, info: info, infoBtn: infoBtn, ago: ago,
  };
})(window);
