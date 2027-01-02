// แชท Khabind ตามบัญชี: ซิงก์ "สำเนาในเครื่อง" กับ play.classkhab.com/kb/ (chat-server/chat/khabind.mjs)
// ที่เก็บในเครื่องยังเป็นหลัก เซิร์ฟเวอร์ล่ม/ว่าง แชทใช้ได้เหมือนเดิม · เครื่องลบตามเฉพาะเมื่อมีหมาย "ล้างแชท"
// d = {me, chats: {key: {at, recap?, m: [...]}}, wipes: {key: เวลาที่กดล้างและยังไม่ได้ส่ง}}
// ข้อความ: i = รหัส, a = เวลาสร้าง, v = รุ่น, u = ยังไม่ได้ส่ง, h = ลายนิ้วมือของเนื้อหา · ข้อความเก่าที่ไม่มี i ไม่ถูกส่งขึ้น
(function (root) {
  'use strict';
  var PUT_MAX = 80, PUT_BYTES = 450000, SOON_MS = 1500, PULL_GAP = 60000;

  function body(x) { var o = { r: x.r, t: x.t }; ['d', 'p', 'g', 'c'].forEach(function (k) { if (x[k]) o[k] = x[k]; }); return o; }
  function hash(x) { var s = JSON.stringify(body(x)), h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; }
  function each(d, f) { Object.keys(d.chats).forEach(function (k) { (d.chats[k].m || []).forEach(function (x) { f(x, k); }); }); }

  /** ติดธง "ยังไม่ได้ส่ง" ให้ข้อความใหม่หรือที่เนื้อหาเปลี่ยน (เช่น การ์ดควิซที่สร้างแล้ว) */
  function mark(d, now) {
    each(d, function (x) {
      if (!x.i) return;
      var h = hash(x);
      if (h === x.h) return;
      x.v = x.h ? Math.max(now, (x.v || 0) + 1) : x.a;
      x.h = h; x.u = 1;
    });
  }

  /** ของที่ต้องส่งรอบนี้ */
  function pending(d) {
    var put = [], size = 0, more = false, enc = new TextEncoder();
    each(d, function (x, chat) {
      if (!x.i || !x.u) return;
      var m = body(x); m.chat = chat; m.i = x.i; m.a = x.a; m.v = x.v;
      var n = enc.encode(JSON.stringify(m)).length;
      if (put.length >= PUT_MAX || (put.length && size + n > PUT_BYTES)) { more = true; return; }
      put.push(m); size += n;
    });
    var wipes = Object.keys(d.wipes || {}).map(function (chat) { return { chat: chat, at: d.wipes[chat] }; });
    return { put: put, wipes: wipes, more: more };
  }

  /** เซิร์ฟเวอร์รับแล้ว: ปลดธงเฉพาะรุ่นที่ส่งไป (ระหว่างส่งแก้อีก = ยังค้าง) */
  function ack(d, sent, done) {
    var ok = {};
    (done || []).forEach(function (i) { ok[i] = 1; });
    var ver = {};
    sent.put.forEach(function (m) { if (ok[m.i]) ver[m.chat + '|' + m.i] = m.v; });
    each(d, function (x, chat) { if (x.u && ver[chat + '|' + x.i] === x.v) delete x.u; });
    sent.wipes.forEach(function (w) { if (d.wipes && d.wipes[w.chat] === w.at) delete d.wipes[w.chat]; });
  }

  // แก้ของเดิมในที่ (การ์ดบนจอถือ object c ตัวนี้อยู่)
  function adopt(x, s) {
    var card = x.c;
    ['r', 't', 'd', 'p', 'g', 'v', 'a'].forEach(function (k) { if (s[k] !== undefined) x[k] = s[k]; });
    if (s.c && card) { Object.keys(card).forEach(function (k) { if (!(k in s.c)) delete card[k]; }); Object.assign(card, s.c); }
    else if (s.c) x.c = s.c;
    x.h = hash(x);
  }

  /** รวมของจากเซิร์ฟเวอร์เข้ากับในเครื่อง · คืน {แชทที่เปลี่ยน: {wiped}} */
  function merge(d, res, keep, maxChats) {
    var changed = {}, wipes = {}, theirs = res.chats || {};
    [res.wipes || {}, d.wipes || {}].forEach(function (w) { Object.keys(w).forEach(function (k) { wipes[k] = Math.max(wipes[k] || 0, w[k]); }); });
    var keys = Object.keys(d.chats);
    Object.keys(theirs).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    keys.forEach(function (k) {
      var chat = d.chats[k] || { at: 0, m: [] }, m = chat.m, at = wipes[k] || 0, touched = false, wiped = false;
      if (at) {
        var left = m.filter(function (x) { return x.a > at; });   // ไม่มีเวลา = ข้อความก่อนมีระบบนี้ เก่ากว่าการล้างแน่นอน
        if (left.length !== m.length) { m.splice.apply(m, [0, m.length].concat(left)); delete chat.recap; touched = wiped = true; }
      }
      var have = {};
      m.forEach(function (x) { if (x.i) have[x.i] = x; });
      (theirs[k] || []).forEach(function (s) {
        if (!s || !s.i || !(s.a > at)) return;
        var x = have[s.i];
        if (x) { if (s.v > x.v && !x.u) { adopt(x, s); touched = true; } return; }
        var n = Object.assign({}, s); delete n.chat; n.h = hash(n);
        m.push(n); have[n.i] = n; touched = true;
      });
      if (touched) {
        var sorted = m.map(function (x, n) { return [x, n]; }).sort(function (p, q) { return (p[0].a || 0) - (q[0].a || 0) || p[1] - q[1]; }).map(function (p) { return p[0]; }).slice(-keep);
        m.splice.apply(m, [0, m.length].concat(sorted));
        chat.at = m.reduce(function (t, x) { return Math.max(t, x.a || 0); }, chat.at || 0);
        chat.m = m;
        changed[k] = { wiped: wiped };
      }
      if (m.length) d.chats[k] = chat; else delete d.chats[k];
    });
    Object.keys(d.chats).sort(function (a, b) { return d.chats[b].at - d.chats[a].at; }).slice(maxChats).forEach(function (k) { delete d.chats[k]; });
    return changed;
  }

  /**
   * cfg: url (…/kb/), gate, anon, keep, maxChats,
   *      auth() → {token, sid} | {ttoken} | null, me(), load() → d (แชทที่เปิดอยู่ใช้ array เดียวกับบนจอ), store(d),
   *      busy() → กำลังรอคำตอบอยู่, redraw(changed)
   */
  function client(cfg) {
    var sk = null, skKey = '', until = 0, offUntil = 0, running = false, again = false, wantPull = false, timer = 0, pulledAt = 0;
    var fetcher = cfg.fetch || function (u, o) { return root.fetch(u, o); };
    var keyOf = function (a) { return a ? a.ttoken || a.sid || '' : ''; };
    function post(url, data, headers) {
      return fetcher(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(data) })
        .then(function (r) { return r.json().then(function (j) { return r.status === 404 ? { ok: false, error: 'off' } : j; }); })
        .catch(function () { return { ok: false, error: 'net' }; });
    }
    function fail(res) {
      if (res.error === 'session') { sk = null; again = true; return; }
      offUntil = Date.now() + (res.error === 'net' || res.error === 'rate' ? 60000 : 600000);
    }
    function session(auth, key) {
      if (sk && skKey === key && Date.now() < until) return Promise.resolve({ ok: true });
      sk = null;
      return post(cfg.gate, Object.assign({ action: 'ticket' }, auth), { apikey: cfg.anon, Authorization: 'Bearer ' + cfg.anon }).then(function (t) {
        if (!t.ok) return { ok: false, error: t.error };
        return post(cfg.url + 'session', { ticket: t.ticket }).then(function (s) {
          if (s.ok) { sk = s.sk; skKey = key; until = Date.now() + s.ttl - 60000; }
          return s;
        });
      });
    }
    function once(pull) {
      var auth = cfg.auth(), key = keyOf(auth), me = cfg.me();
      if (!key || !me || Date.now() < offUntil) return Promise.resolve();
      // คนหรือโทเค็นเปลี่ยนระหว่างรอ = ทิ้งรอบนี้ ข้อความของคนหนึ่งต้องไม่ขึ้นไปในบัญชีอีกคน
      var same = function () { return cfg.me() === me && keyOf(cfg.auth()) === key; };
      var now = pending(cfg.load());
      if (!pull && !now.put.length && !now.wipes.length) return Promise.resolve();
      return session(auth, key).then(function (s) {
        if (!s.ok) return fail(s);
        if (!same()) return;
        var sent = pending(cfg.load()), out = { sk: sk, put: sent.put, wipes: sent.wipes };
        if (pull) out.pull = true;
        return post(cfg.url + 'sync', out).then(function (res) {
          if (!res.ok) { if (pull) wantPull = true; return fail(res); }
          if (!same()) return;
          var d = cfg.load(), changed = null;
          ack(d, sent, res.done);
          if (pull) {
            if (cfg.busy()) wantPull = true;   // รอคำตอบอยู่: ดึงใหม่หลังได้คำตอบ
            else { changed = merge(d, res, cfg.keep, cfg.maxChats); pulledAt = Date.now(); }
          }
          cfg.store(d);
          if (changed && Object.keys(changed).length) cfg.redraw(changed);
          if (sent.more) again = true;
        });
      });
    }
    function run(pull) {
      if (running) { again = true; wantPull = wantPull || pull; return; }
      running = true;
      var p = pull || wantPull; wantPull = false;
      return once(p).catch(function (e) { console.warn('khabsync', e && e.message); }).then(function () {
        running = false;
        if (again) { again = false; soon(); }
      });
    }
    function soon() { clearTimeout(timer); timer = setTimeout(function () { run(false); }, SOON_MS); }
    return {
      soon: soon,
      now: function () { clearTimeout(timer); return run(false); },
      pull: function () { return run(true); },
      /** กลับมาที่หน้าเดิมหลังสลับไปเครื่องอื่น */
      refresh: function () { if (Date.now() - pulledAt > PULL_GAP) return run(true); },
    };
  }

  root.CKKb = { mark: mark, pending: pending, ack: ack, merge: merge, client: client };
})(typeof window !== 'undefined' ? window : globalThis);
