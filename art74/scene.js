/* ฉากริมโขงที่โพนพิสัย: ดวงอาทิตย์ สะพาน พญานาค และลูกไฟ 17 ลูกแทน 17 หมวดการแข่งขัน
   วาดด้วย canvas 2D ไม่พึ่งไลบรารี ใช้รูปเดียวคือพญานาค (naga.webp) ถ้าโหลดไม่ขึ้นจะวาดตัวพญานาคด้วยโค้ดแทน · หยุดเองเมื่อพ้นจอหรือสลับแท็บ · ลดคุณภาพเองเมื่อเครื่องช้า */
(() => {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, k) => { const p = rgb(a), q = rgb(b); return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * k)).join()})`; };

  /* ---------- พญานาค ---------- */
  const C = { back: '#0b1b57', side: '#14308f', scale: 'rgba(131,172,255,.55)', belly: '#dbe7ff', belly2: '#a9c4ff', crest: '#ff7a5c', crest2: '#ffb59c', ink: '#081238', mouth: '#ff9d86' };
  // เส้นกลางลำตัว (หน่วย = ความสูงตัว, แกน y ขึ้นเป็นลบ) จากใต้น้ำถึงท้ายทอย หันหน้าไปทางซ้าย
  const SPINE = [[.22, .16], [.14, -.02], [0, -.19], [-.035, -.36], [.05, -.52], [.135, -.655], [.135, -.79], [.06, -.885], [-.05, -.895]];
  const WIDTH = [.175, .19, .195, .178, .155, .138, .130, .140, .160];
  const cr = (a, b, c, d, t) => .5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

  function spine(pts, wd, n, bend) {
    const out = [], m = pts.length - 1;
    const P = (j) => pts[clamp(j, 0, m)], W = (j) => wd[clamp(j, 0, m)];
    for (let i = 0; i <= n; i++) {
      const f = i / n * m, k = Math.min(m - 1, Math.floor(f)), t = f - k, s = i / n;
      out.push({ x: cr(P(k - 1)[0], P(k)[0], P(k + 1)[0], P(k + 2)[0], t) + (bend ? bend(s) : 0), y: cr(P(k - 1)[1], P(k)[1], P(k + 1)[1], P(k + 2)[1], t), w: cr(W(k - 1), W(k), W(k + 1), W(k + 2), t), s });
    }
    out.forEach((p, i) => { const a = out[Math.max(0, i - 1)], b = out[Math.min(n, i + 1)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1; p.tx = (b.x - a.x) / d; p.ty = (b.y - a.y) / d; });
    return out;
  }
  // จุดบนลำตัว: v = -1 ฝั่งท้อง, 1 ฝั่งหลัง
  const at = (p, v) => [p.x - p.ty * v * p.w / 2, p.y + p.tx * v * p.w / 2];

  function body(x, S, F, fin, fine) {
    const n = S.length, edge = (v) => S.map((p) => at(p, v * F));
    const poly = (a, b) => { x.beginPath(); a.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); for (let i = b.length - 1; i >= 0; i--) x.lineTo(b[i][0], b[i][1]); x.closePath(); };
    if (fin) for (let i = 3; i < n - 5; i += 5) {
      const p = S[i], c = S[i + 5], a = at(p, .9 * F), b = at(c, .9 * F), h = .062 * (1 - .3 * p.s), nx = -p.ty * F, ny = p.tx * F, qx = -c.ty * F, qy = c.tx * F;
      x.beginPath(); x.moveTo(a[0], a[1]);
      x.quadraticCurveTo(a[0] + nx * h * .35 + p.tx * h * .15, a[1] + ny * h * .35 + p.ty * h * .15, a[0] + nx * h * 1.15 - p.tx * h * .45, a[1] + ny * h * 1.15 - p.ty * h * .45);
      x.quadraticCurveTo(b[0] + qx * h * .95 - c.tx * h * .2, b[1] + qy * h * .95 - c.ty * h * .2, b[0], b[1]); x.closePath(); x.fillStyle = C.crest; x.fill();
    }
    const front = edge(-1), back = edge(1), seam = edge(-.36);
    poly(front, back); x.fillStyle = C.side; x.fill();
    poly(edge(.35), back); x.fillStyle = C.back; x.fill();
    if (fine) {
      x.save(); poly(seam, back); x.clip(); x.lineWidth = .0065; x.strokeStyle = C.scale; x.lineCap = 'round'; x.beginPath();
      for (let r = 0, i = 1; i < n - 1; i += 2, r++) for (let j = 0; j < 5; j++) {
        const v = -.36 + (j + (r % 2 ? .5 : 0)) * .34; if (v > 1.05) continue;
        const p = S[i], q = at(p, v * F), a = Math.atan2(p.ty, p.tx), R = p.w * .093;
        x.moveTo(q[0] + Math.cos(a - 1.15) * R, q[1] + Math.sin(a - 1.15) * R); x.arc(q[0], q[1], R, a - 1.15, a + 1.15);
      }
      x.stroke(); x.restore();
    }
    poly(front, seam); x.fillStyle = C.belly; x.fill();
    x.strokeStyle = C.belly2; x.lineWidth = .009; x.beginPath();
    for (let i = 1; i < n; i += 2) { const p = S[i], c = S[i - 1], a = at(p, -F), b = at(p, -.36 * F), m = at(c, -.68 * F); x.moveTo(a[0], a[1]); x.quadraticCurveTo(m[0], m[1], b[0], b[1]); }
    x.stroke();
  }

  const FLAME = {
    crest: [[.46, -.34], [.50, -.62, .30, -.74, .26, -.98], [.22, -1.22, .02, -1.30, -.16, -1.62], [-.12, -1.36, -.26, -1.24, -.28, -1.04], [-.30, -.88, -.42, -.86, -.60, -1.02], [-.54, -.78, -.44, -.66, -.42, -.50], [-.40, -.36, -.50, -.30, -.66, -.32], [-.52, -.16, -.30, -.06, -.06, -.12]],
    crestIn: [[.34, -.38], [.36, -.58, .18, -.68, .14, -.88], [.10, -1.02, 0, -1.10, -.08, -1.24], [-.08, -1.04, -.16, -.96, -.17, -.80], [-.18, -.66, -.26, -.62, -.36, -.68], [-.32, -.52, -.24, -.48, -.22, -.36], [-.18, -.24, 0, -.18, .10, -.22]],
    ear: [[.08, -.20], [-.06, -.30, -.18, -.26, -.34, -.38], [-.29, -.18, -.33, -.09, -.46, -.02], [-.28, 0, -.24, .06, -.27, .20], [-.12, .10, -.02, .12, .08, .10]],
    earIn: [[.08, -.13], [-.04, -.19, -.12, -.16, -.21, -.23], [-.18, -.10, -.21, -.05, -.30, -.01], [-.19, 0, -.15, .03, -.16, .11], [-.07, .05, 0, .06, .08, .04]],
  };
  function flame(x, pts, fill) { x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) x.bezierCurveTo(...pts[i]); x.closePath(); x.fillStyle = fill; x.fill(); }

  // หัว: +x คือไปข้างหน้า, y ลงเป็นบวก, หน่วย = ความยาวหัว
  function head(x, t, open, blink) {
    x.save(); x.rotate(Math.sin(t * 1.7) * .02); flame(x, FLAME.crest, C.crest); flame(x, FLAME.crestIn, C.crest2); x.restore();
    flame(x, FLAME.ear, C.crest); flame(x, FLAME.earIn, C.crest2);
    const by = .30 + open * .5;
    flame(x, [[.42, by], [.40, .50, .24, .60, .20, .80], [.10, .62, .02, .60, -.10, .62], [.02, .48, .02, .38, .06, .28]], C.crest);
    x.save(); x.translate(.12, .10); x.rotate(open); x.translate(-.12, -.10);
    x.beginPath(); x.moveTo(-.10, .02); x.bezierCurveTo(.2, .06, .5, .12, .80, .05); x.bezierCurveTo(.93, .03, .96, .14, .86, .20); x.bezierCurveTo(.62, .36, .30, .42, -.05, .34); x.closePath(); x.fillStyle = C.belly; x.fill();
    x.beginPath(); x.moveTo(.05, .05); x.bezierCurveTo(.3, .09, .55, .13, .80, .06); x.lineTo(.74, .13); x.bezierCurveTo(.5, .20, .25, .18, .05, .12); x.closePath(); x.fillStyle = C.mouth; x.fill(); x.restore();
    x.beginPath(); x.moveTo(-.16, .30); x.bezierCurveTo(-.24, .02, -.20, -.30, .10, -.40); x.bezierCurveTo(.28, -.47, .44, -.44, .54, -.35); x.bezierCurveTo(.66, -.25, .76, -.27, .88, -.36); x.bezierCurveTo(1.02, -.45, 1.16, -.36, 1.13, -.21); x.bezierCurveTo(1.11, -.08, 1.02, 0, .90, .02); x.bezierCurveTo(.66, .05, .42, .02, .24, .08); x.bezierCurveTo(.10, .13, .02, .24, -.02, .34); x.closePath(); x.fillStyle = C.side; x.fill();
    x.save(); x.clip(); x.beginPath(); x.moveTo(-.3, -.6); x.lineTo(.6, -.6); x.bezierCurveTo(.40, -.32, .10, -.30, -.02, -.02); x.lineTo(-.3, .1); x.closePath(); x.fillStyle = C.back; x.fill(); x.restore();
    x.lineCap = 'round'; x.beginPath(); x.moveTo(1.10, -.10); x.bezierCurveTo(1.02, 0, .96, .02, .88, .025); x.bezierCurveTo(.66, .05, .42, .02, .24, .08); x.lineWidth = .045; x.strokeStyle = C.belly; x.stroke();
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(.84, .03); x.lineTo(.79, .15); x.lineTo(.73, .035); x.closePath(); x.fill(); x.beginPath(); x.moveTo(.58, .035); x.lineTo(.545, .11); x.lineTo(.50, .04); x.closePath(); x.fill();
    x.beginPath(); x.ellipse(.985, -.245, .04, .026, -.5, 0, TAU); x.fillStyle = C.ink; x.fill();
    x.beginPath(); x.moveTo(.22, -.34); x.bezierCurveTo(.36, -.42, .50, -.38, .60, -.26); x.lineWidth = .055; x.strokeStyle = C.crest; x.stroke();
    x.save(); x.translate(.42, -.185); x.scale(1, blink); x.beginPath(); x.ellipse(0, 0, .105, .092, .12, 0, TAU); x.fillStyle = '#fff'; x.fill();
    x.beginPath(); x.arc(.028, .008, .056, 0, TAU); x.fillStyle = C.ink; x.fill(); x.beginPath(); x.arc(.046, -.016, .018, 0, TAU); x.fillStyle = '#fff'; x.fill(); x.restore();
  }
  function naga(x, px, py, u, t, look, fine) {
    x.save(); x.translate(px, py); x.scale(u, u);
    const S = spine(SPINE, WIDTH, 56, (s) => Math.sin(t * .9 + s * 2.4) * .018 * s + Math.sin(t * .55) * .014 * s * s);
    body(x, S, 1, true, fine);
    const e = S[S.length - 1];
    x.translate(e.x, e.y); x.rotate(Math.atan2(e.ty, e.tx) + Math.PI); x.scale(-1, 1); x.translate(.02, 0); x.rotate(-.06 + Math.sin(t * .8) * .035 + look); x.scale(.285, .285);
    const b = t % 5.2; head(x, t, .16 + Math.max(0, Math.sin(t * .8)) * .05, b < .16 ? Math.max(.08, Math.abs(b - .08) / .08) : 1);
    x.restore();
  }
  /* ---------- พญานาคจากรูป (ท่าเดียวกับลานพญานาคริมโขงหนองคาย): ตัดเป็นแถบแนวตั้งแล้วยกทีละแถบ ให้ลำตัวเลื้อยเป็นคลื่น ---------- */
  const RATIO = 1500 / 901, SINK = .03, EYE = [.0800, .343, .0115, .0105];
  const art = new Image(); let artState = 0;                       // 0 กำลังโหลด, 1 พร้อม, 2 ใช้ตัวที่วาดด้วยโค้ด
  const waiting = new Set(), ready = (v) => { if (artState) return; artState = v; waiting.forEach((f) => f()); waiting.clear(); };
  art.onload = () => ready(1); art.onerror = () => ready(2); art.src = new URL('naga.webp', document.currentScript.src).href;
  function nagaArt(x, left, sea, w, t, look, rise) {
    const h = w / RATIO, top = sea - h + SINK * w + (1 - rise) * h * 1.08, n = Math.max(60, Math.round(w / 4)), sw = art.naturalWidth / n, dw = w / n;
    const lift = (k) => w * (Math.sin(t * 1.15 - k * 5.2) * .0085 + Math.sin(t * .6 + k * 2) * .005 + look * .10 * Math.max(0, 1 - k * 3.6));
    for (let i = 0; i < n; i++) { const o = Math.min(1.14, n - i); x.drawImage(art, i * sw, 0, sw * o, art.naturalHeight, left + i * dw, top + lift(i / n), dw * o, h); }
    const b = t % 5.4; if (b < .17) { x.fillStyle = '#c98a1c'; x.beginPath(); x.ellipse(left + EYE[0] * w, top + EYE[1] * h + lift(EYE[0]), EYE[2] * w, EYE[3] * w, 0, 0, TAU); x.fill(); }
  }

  /* ---------- ลูกไฟ ---------- */
  let glow;
  function sprite() {
    if (glow) return glow;
    glow = document.createElement('canvas'); glow.width = glow.height = 128; const x = glow.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    [[0, '#fff'], [.13, '#fff'], [.20, '#ffe3d8'], [.30, 'rgba(255,122,92,.95)'], [.42, 'rgba(255,110,84,.42)'], [.70, 'rgba(255,122,92,.12)'], [1, 'rgba(255,122,92,0)']].forEach(([o, c]) => g.addColorStop(o, c));
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return glow;
  }
  const seed = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

  /* ---------- จัดวางตามขนาดจอ ---------- */
  function layout(W, H, free, o) {
    const wide = W >= 900, land = !wide && W > H * 1.15, z = o.scale || 1;
    const sea = Math.round(H * (o.sea ? o.sea(wide || land) : wide ? .80 : land ? .84 : .825)), room = Math.max(90, sea - free - 6);
    // จอกว้างและมือถือแนวนอน: พญานาคอยู่ครึ่งขวา · แนวตั้ง: เต็มความกว้างใต้ตัวหนังสือ
    const nw = wide ? Math.min(W * .485, H * 1.02) * z : land ? Math.min(W * .46, H * 1.15) : Math.min(W * .93, room * RATIO, H * .9), nh = nw / RATIO;
    const nl = wide ? W * .982 - nw - Math.max(0, W * .485 - nw) * .45 : land ? W * .985 - nw : (W - nw) / 2, cx = nl + nw * .5;
    const R = wide ? Math.min(W * .17, H * .33) * z : Math.min(nw * .37, land ? H * .38 : room * .62);
    return { W, H, wide, land, sea, R, nw, nh, nl, cx, u: nh / 1.42, sunY: sea - R * .52, free: wide || land ? 0 : free };
  }

  function mount(host, opt = {}) {
    const cv = document.createElement('canvas'); cv.className = 'scene-cv'; cv.setAttribute('aria-hidden', 'true'); host.prepend(cv);
    const x = cv.getContext('2d'); if (!x) { cv.remove(); return null; }
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let paused = false, L, dpr = 1, cap = 2, fine = true, raf = 0, seen = true, last = 0, slow = 0, clock = 3.2, night = opt.night ? 1 : 0, nightTo = night, look = 0, lookTo = 0, born = -1, px = 0, pxTo = 0;
    const count = opt.orbs || 17, extra = [];
    const orbs = Array.from({ length: count }, (_, i) => ({ lane: (i + .5) / count, per: 9 + seed(i) * 7, ph: seed(i + 40), size: .75 + seed(i + 80) * .6, sway: seed(i + 120) * TAU, back: seed(i + 160) < .5 }));
    const stars = Array.from({ length: 70 }, (_, i) => [seed(i + 200), seed(i + 300) * .72, .5 + seed(i + 400) * 1.1, seed(i + 500) * TAU]);

    function size() {
      const r = host.getBoundingClientRect(); if (!r.width || !r.height) return;
      dpr = Math.min(cap, window.devicePixelRatio || 1);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      L = layout(r.width, r.height, opt.free ? opt.free() : 0, opt);
    }
    function water(t) {
      const g = x.createLinearGradient(0, L.sea, 0, L.H);
      g.addColorStop(0, mix('#5b93ff', '#16307f', night)); g.addColorStop(.35, mix('#2e78ff', '#0f2468', night)); g.addColorStop(1, mix('#1450f5', '#0a1a4f', night));
      x.fillStyle = g; x.beginPath(); x.moveTo(0, L.sea);
      for (let i = 0; i <= L.W + 12; i += 12) x.lineTo(i, L.sea + Math.sin(i * .018 + t * 1.1) * 1.6 + Math.sin(i * .041 - t * .8) * 1.1);
      x.lineTo(L.W, L.H); x.lineTo(0, L.H); x.closePath(); x.fill();
      const deep = L.H - L.sea, rows = Math.max(5, Math.round(deep / (L.wide ? 15 : 11)));
      x.fillStyle = mix('#c6f432', '#f3ffd0', night);
      for (let i = 0; i < rows; i++) {
        const k = i / rows, w = L.R * (1.5 - k * 1.05) * (1 + .10 * Math.sin(t * 1.3 + i * 1.7)), h = (L.wide ? 5 : 3.6) * (1 - .35 * k);
        x.globalAlpha = .85 - .55 * k; x.beginPath(); x.roundRect(L.cx - w / 2 + Math.sin(t * .9 + i * 1.1) * L.R * .05, L.sea + 6 + i * deep / rows, w, h, h / 2); x.fill();
      }
      x.fillStyle = '#dbe7ff';
      for (let i = 0; i < (L.wide ? 16 : 9); i++) { const d = .12 + seed(i + 600) * .8, w = 18 + seed(i + 640) * 44, X = ((seed(i + 680) * L.W + t * (6 + d * 10)) % (L.W + 80)) - 40; x.globalAlpha = .10 + .14 * (1 - d) + .06 * Math.sin(t + i); x.beginPath(); x.roundRect(X, L.sea + d * deep, w, 2, 1); x.fill(); }
      x.globalAlpha = 1;
    }
    function ripple(cx, y, w, t, n) { x.strokeStyle = '#dbe7ff'; for (let i = 0; i < n; i++) { const k = (t * .35 + i / n) % 1; x.globalAlpha = (1 - k) * .7; x.lineWidth = 2.4 * (1 - k * .5); x.beginPath(); x.ellipse(cx, y, w * (.55 + k * .75), w * (.07 + k * .09), 0, 0, Math.PI); x.stroke(); } x.globalAlpha = 1; }
    function far(t) {
      x.fillStyle = mix('#8fb2ff', '#1a3a99', night); x.globalAlpha = .55; x.beginPath(); x.moveTo(0, L.sea);
      const hh = L.H * (L.wide ? .075 : .05); for (let i = 0; i <= 24; i++) { const k = i / 24; x.lineTo(k * L.W, L.sea - hh * (.35 + .35 * Math.sin(k * 7 + 1) + .18 * Math.sin(k * 17))); } x.lineTo(L.W, L.sea); x.closePath(); x.fill();
      x.globalAlpha = .75; const c = mix('#1450f5', '#9db9ff', night * .55); x.strokeStyle = c; x.fillStyle = c;
      const n = Math.max(4, Math.round(L.W / (L.wide ? 190 : 110))), y = L.sea - L.H * .035, deck = (k) => y + 4 - (1 - (2 * k - 1) ** 2) * L.H * .011, pw = L.wide ? 5 : 3.5;
      x.lineWidth = L.wide ? 3 : 2; x.beginPath(); for (let i = 0; i <= 24; i++) { const k = i / 24; i ? x.lineTo(k * L.W, deck(k)) : x.moveTo(0, deck(0)); } x.stroke();
      x.lineWidth = L.wide ? 2 : 1.4;
      for (let i = 0; i <= n; i++) { const a = i / n, X = a * L.W, Y = deck(a); x.fillRect(X - pw / 2, Y, pw, L.sea - Y); if (i < n) { const b = (i + 1) / n, d = L.wide ? 15 : 9; x.beginPath(); x.moveTo(X, Y + d); x.quadraticCurveTo((a + b) / 2 * L.W, deck((a + b) / 2) - 1, b * L.W, deck(b) + d); x.stroke(); } }
      if (night > .02) { x.fillStyle = '#ffe9a8'; for (let i = 0; i < n * 2; i++) { const k = (i + .5) / (n * 2); x.globalAlpha = night * (.75 + .25 * Math.sin(t * 2 + i)); x.beginPath(); x.arc(k * L.W, deck(k) - (L.wide ? 7 : 5), L.wide ? 2.2 : 1.6, 0, TAU); x.fill(); } }
      x.globalAlpha = 1;
    }
    function orb(X, k, s, seedA, t, top) {
      const y = L.sea - k * top, end = k > .72 ? 1 - ((k - .72) / .28) ** 2 : 1, a = Math.min(1, k * 9) * (.35 + .65 * end); if (end <= .02) return;
      const r = (L.wide ? 44 : 34) * s * (1 - k * .25) * (.25 + .75 * end), sx = X + Math.sin(t * .9 + seedA) * (8 + 14 * k);
      if (k < .14) { x.strokeStyle = '#ffd9cc'; x.globalAlpha = (1 - k / .14) * .8; x.lineWidth = 2; x.beginPath(); x.ellipse(X, L.sea + 3, 6 + k * 190, 1.5 + k * 22, 0, 0, TAU); x.stroke(); }
      x.globalAlpha = a; x.drawImage(sprite(), sx - r, y - r, r * 2, r * 2);
      x.globalAlpha = a * .22 * (1 - k); x.drawImage(sprite(), X - r * .5, L.sea + 6, r, r * 1.5);
      x.globalAlpha = 1;
    }
    function fire(t, back) {
      for (const o of orbs) {
        const near = Math.abs(o.lane * L.W - L.cx) < L.nw * .54;           // แถวที่ผ่านตัวพญานาคให้ไปอยู่ข้างหลังเสมอ
        if ((near || o.back) !== back) continue;
        const k = (t / o.per + o.ph) % 1, left = (L.wide || L.land) && o.lane < .52;      // ฝั่งตัวหนังสือ ลูกไฟขึ้นเตี้ย ๆ พอ
        const top = left ? L.sea * .20 : L.wide || L.land ? L.sea * (.55 + .4 * o.size / 1.35) : (L.sea - L.free) * .96;
        orb(o.lane * L.W, k, o.size * (left ? .7 : 1), o.sway, t, top);
      }
    }
    function flares(t, back) {
      for (let i = extra.length - 1; i >= 0; i--) { const e = extra[i], k = (t - e.t0) / 4.6; if (k >= 1) { extra.splice(i, 1); continue; } if ((Math.abs(e.x - L.cx) < L.nw * .54) !== back) continue; orb(e.x, k * (2 - k), 1.5, e.s, t, (L.wide || L.land) && e.x < L.W * .52 ? L.sea * .22 : L.free ? (L.sea - L.free) * .98 : L.sea * .92); }
    }
    function draw(t) {
      if (!L) return;
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, L.W, L.H);
      if (night > .02) { x.fillStyle = '#fff'; for (const s of stars) { x.globalAlpha = night * (.45 + .45 * Math.sin(t * 1.6 + s[3])); x.beginPath(); x.arc(s[0] * L.W, s[1] * L.sea, s[2], 0, TAU); x.fill(); } x.globalAlpha = 1; }
      const sx = L.cx + px * 10, sy = L.sunY - night * L.R * .22;
      if (night > .02) { const g = x.createRadialGradient(sx, sy, L.R * .9, sx, sy, L.R * 1.7); g.addColorStop(0, `rgba(243,255,208,${.35 * night})`); g.addColorStop(1, 'rgba(243,255,208,0)'); x.fillStyle = g; x.beginPath(); x.arc(sx, sy, L.R * 1.7, 0, TAU); x.fill(); }
      x.fillStyle = mix('#c6f432', '#f3ffd0', night); x.beginPath(); x.arc(sx, sy, L.R, 0, TAU); x.fill();
      far(t); fire(t, true); flares(t, true);
      const nl = L.nl + px * 22, nx = nl + L.nw * .5;
      if (artState === 2) naga(x, nx, L.sea, L.u, t, look, fine);
      else if (artState === 1) { const now = performance.now(); if (born < 0) born = now; const k = still.matches || paused || opt.up ? 1 : clamp((now - born) / 2200, 0, 1); nagaArt(x, nl, L.sea, L.nw, t, look, 1 - (1 - k) ** 3); }
      water(t); ripple(nl + L.nw * .22, L.sea + 4, L.nw * .2, t, 3); ripple(nl + L.nw * .74, L.sea + 4, L.nw * .2, t + 1, 2);
      fire(t, false);
      flares(t, false);
    }
    function tick(now) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(100, now - last); last = now;
      clock += Math.min(.05, dt / 1000);
      if (night !== nightTo) { const d = nightTo - night; night = Math.abs(d) < .01 ? nightTo : night + d * Math.min(1, dt / 260); }
      look += (lookTo - look) * .05; px += (pxTo - px) * .05;
      // เครื่องช้า: ลดความละเอียดก่อน แล้วค่อยงดเกล็ด
      if (dt > 30 && dt < 100) { if (++slow > 45) { slow = 0; if (cap > 1) { cap = cap > 1.5 ? 1.5 : 1; size(); } else fine = false; } } else if (slow > 0) slow -= .5;
      draw(clock);
    }
    const run = () => { const go = seen && !paused && !document.hidden && !still.matches; if (go && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); } else if (!go && raf) { cancelAnimationFrame(raf); raf = 0; } if (still.matches) { night = nightTo; draw(clock); } };
    size(); draw(clock); if (!artState) waiting.add(() => draw(clock));
    const ro = new ResizeObserver(() => { size(); draw(clock); }); ro.observe(host);
    const io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; run(); }); io.observe(host);
    document.addEventListener('visibilitychange', run); still.addEventListener?.('change', run);
    const move = (e) => { if (e.pointerType === 'touch' || !L) return; const r = host.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top; pxTo = clamp((X / L.W - .5) * -1, -.5, .5); lookTo = clamp((Y - (L.sea - L.nh * .7)) / L.H * .5, -.16, .20) * (X < L.cx ? 1 : -.4); };
    host.addEventListener('pointermove', move, { passive: true });
    const tap = (e) => { if (!L || still.matches || e.target.closest?.('a,button,input,label')) return; const r = host.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
      if (Math.hypot(X - L.cx, Y - L.sunY) < L.R && opt.onSun && Y < L.sea) { opt.onSun(); return; }
      if (extra.length < 14) { extra.push({ x: X, t0: clock, s: X }); lookTo = X < L.cx ? .06 : -.05; } };
    host.addEventListener('click', tap);
    run();
    return {
      setNight(v, now) { nightTo = v ? 1 : 0; if (now || still.matches || !raf) { night = nightTo; draw(clock); } },
      launch(n = 1) { if (!L || still.matches) return; for (let i = 0; i < n; i++) setTimeout(() => { if (extra.length < 14) extra.push({ x: L.W * (.12 + .8 * Math.random()), t0: clock, s: i }); }, i * 170); },
      pause(v) { paused = v; run(); if (v) { night = nightTo; draw(clock); } },
      refresh() { size(); draw(clock); },
      destroy() { cancelAnimationFrame(raf); raf = 0; seen = false; ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', run); host.removeEventListener('pointermove', move); host.removeEventListener('click', tap); cv.remove(); },
      get info() { return { L, dpr, fine, cap, clock }; },
    };
  }
  window.Scene = { mount };
})();
