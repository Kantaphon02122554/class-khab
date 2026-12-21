// ธีมตามเทศกาลไทย: เปลี่ยนสีและของตกแต่งของหน้าแอปเองตามวันที่ (เวลาไทย)
// - ใส่ html[data-fest="ชื่อเทศกาล"] → CSS ข้างล่างเปลี่ยนสีแถบหัว การ์ดคาบปัจจุบัน และใส่การ์ดอวยพรบนหน้าแรก
// - ของตกแต่งที่ลอย (หิมะ น้ำ โคมลอย ฯลฯ) เล่นแค่ช่วงแรกที่เปิดหน้า แล้วจางหายเอง · ปิดเองถ้าเครื่องตั้ง "ลดการเคลื่อนไหว"
// - ปิด/เปิดได้ที่ โปรไฟล์ > ตั้งค่า > ธีมตามเทศกาล (จำในเครื่อง: classkhab_fest = 'off')
// - ลองดูธีมไหนก็ได้ด้วย ?fest=songkran (ชื่อตาม FESTS) หรือ ?fest=off · ใส่ ?fest_date=2027-04-13 เพื่อจำลองวันที่
// วันตามจันทรคติ (ตรุษจีน วันพระใหญ่ ลอยกระทง) ใส่เป็นตารางไว้ ปีที่ไม่มีในตารางจะข้ามเทศกาลนั้นไป: เพิ่มปีใหม่ใน LUNAR ทุกต้นปี
(function () {
  'use strict';
  var DAY = 864e5;

  // วันตามจันทรคติ [เดือน, วัน] ต่อปี ค.ศ. (ตรวจกับปฏิทินวันหยุดราชการ/วิกิพีเดีย ธ.ค. 2569)
  var LUNAR = {
    2026: { cny: [2, 17], makha: [3, 3], visakha: [5, 31], asalha: [7, 29], loy: [11, 24] },
    2027: { cny: [2, 6], makha: [2, 21], visakha: [5, 20], asalha: [7, 18], loy: [11, 13] },
    2028: { cny: [1, 26], makha: [2, 10], visakha: [5, 8], asalha: [7, 6], loy: [11, 1] },
    2029: { cny: [2, 13], makha: [2, 27], visakha: [5, 27], asalha: [7, 25], loy: [11, 20] },
    2030: { cny: [2, 3], loy: [11, 9] },
  };

  // ภาพประกอบเล็กบนการ์ดอวยพร (SVG วาดเอง ไม่โหลดจากเน็ต)
  var ART = {
    tree: '<path d="M40 8 58 36H48l14 20H50l16 18H14l16-18H18l14-20H22z" fill="#16a34a"/><path d="M36 74h8v10h-8z" fill="#92400e"/><path d="m40 2 2.4 5 5.4.6-4 3.7 1.1 5.4L40 14l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" fill="#facc15"/><g fill="#fde047"><circle cx="34" cy="32" r="2.6"/><circle cx="48" cy="50" r="2.6"/><circle cx="30" cy="62" r="2.6"/></g><g fill="#f87171"><circle cx="44" cy="28" r="2.6"/><circle cx="32" cy="48" r="2.6"/><circle cx="52" cy="66" r="2.6"/></g>',
    fireworks: '<g stroke-linecap="round" stroke-width="3"><g stroke="#fde047"><path d="M30 30v-14M30 30l10-10M30 30h14M30 30l10 10M30 30v14M30 30 20 40M30 30H16M30 30 20 20"/></g><g stroke="#f9a8d4"><path d="M58 56v-10M58 56l7-7M58 56h10M58 56l7 7M58 56v10M58 56l-7 7M58 56H48M58 56l-7-7"/></g></g><g fill="#fff"><circle cx="64" cy="18" r="2"/><circle cx="16" cy="64" r="1.6"/><circle cx="44" cy="76" r="1.4"/></g>',
    balloons: '<g fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.4"><path d="M24 44q4 14-2 34M44 36q-4 20 2 42M62 46q-6 16 0 32"/></g><ellipse cx="24" cy="30" rx="13" ry="16" fill="#facc15"/><ellipse cx="44" cy="22" rx="14" ry="17" fill="#38bdf8"/><ellipse cx="62" cy="32" rx="12" ry="15" fill="#f472b6"/><g fill="#fff" opacity=".55"><ellipse cx="19" cy="24" rx="3" ry="5"/><ellipse cx="39" cy="15" rx="3" ry="5"/><ellipse cx="58" cy="26" rx="3" ry="5"/></g>',
    book: '<path d="M8 24q16-6 32 4v48q-16-10-32-4z" fill="#fff"/><path d="M72 24q-16-6-32 4v48q16-10 32-4z" fill="#ffedd5"/><path d="M40 28v48" stroke="#ea580c" stroke-width="2"/><g stroke="#fdba74" stroke-width="2" stroke-linecap="round"><path d="M16 36q8-2 16 2M16 46q8-2 16 2M16 56q8-2 16 2M48 38q8-4 16-2M48 48q8-4 16-2M48 58q8-4 16-2"/></g><path d="M40 20c-3-6-12-5-12 2 0 6 12 12 12 12s12-6 12-12c0-7-9-8-12-2z" fill="#f43f5e"/>',
    lantern: '<path d="M40 2v8" stroke="#fde047" stroke-width="2"/><rect x="30" y="10" width="20" height="6" rx="2" fill="#facc15"/><ellipse cx="40" cy="40" rx="26" ry="25" fill="#dc2626"/><g fill="none" stroke="#fca5a5" stroke-width="1.6" opacity=".8"><ellipse cx="40" cy="40" rx="16" ry="25"/><ellipse cx="40" cy="40" rx="6" ry="25"/></g><rect x="30" y="63" width="20" height="6" rx="2" fill="#facc15"/><g stroke="#facc15" stroke-width="2" stroke-linecap="round"><path d="M34 70v10M40 70v12M46 70v10"/></g><text x="40" y="48" text-anchor="middle" font-size="22" font-weight="700" fill="#fde047" font-family="serif">福</text>',
    heart: '<path d="M40 72S8 52 8 30c0-12 9-20 19-20 6 0 11 3 13 8 2-5 7-8 13-8 10 0 19 8 19 20 0 22-32 42-32 42z" fill="#fff"/><path d="M40 62S16 47 16 31c0-8 6-13 12-13 5 0 9 3 12 9 3-6 7-9 12-9 6 0 12 5 12 13 0 16-24 31-24 31z" fill="#f43f5e"/>',
    lotus: '<g fill="#fbcfe8"><path d="M40 70C26 60 22 40 40 16c18 24 14 44 0 54z"/></g><g fill="#f9a8d4"><path d="M40 70C26 66 10 54 10 34c16 4 28 18 30 36zM40 70c14-4 30-16 30-36-16 4-28 18-30 36z"/></g><g fill="#f472b6"><path d="M40 72C28 72 8 66 4 52c14-2 28 4 36 20zM40 72c12 0 32-6 36-20-14-2-28 4-36 20z"/></g><path d="M40 30v40" stroke="#fdf2f8" stroke-width="1.5" opacity=".7"/>',
    bowl: '<g fill="#93c5fd"><path d="M30 8c0 6-4 8-4 12a4 4 0 0 0 8 0c0-4-4-6-4-12zM50 4c0 6-4 8-4 12a4 4 0 0 0 8 0c0-4-4-6-4-12z"/></g><circle cx="58" cy="30" r="6" fill="#fde68a"/><g fill="#fff"><circle cx="58" cy="22" r="4"/><circle cx="65" cy="28" r="4"/><circle cx="63" cy="36" r="4"/><circle cx="53" cy="36" r="4"/><circle cx="51" cy="28" r="4"/></g><circle cx="58" cy="30" r="3" fill="#facc15"/><path d="M8 40h64c0 18-14 32-32 32S8 58 8 40z" fill="#e2e8f0"/><path d="M8 40h64" stroke="#cbd5e1" stroke-width="4" stroke-linecap="round"/><path d="M14 50h52" stroke="#fff" stroke-width="2" opacity=".7"/><rect x="28" y="70" width="24" height="6" rx="3" fill="#cbd5e1"/>',
    jasmine: '<g fill="#22c55e"><path d="M12 66q14-22 28-14-12 14-28 14zM68 62q-12-18-26-10 10 12 26 10z"/></g><g fill="#fff"><g transform="translate(40 34)"><ellipse rx="7" ry="13" transform="translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(72) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(144) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(216) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(288) translate(0 -11)"/></g><g transform="translate(18 56) scale(.5)"><ellipse rx="7" ry="13" transform="translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(72) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(144) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(216) translate(0 -11)"/><ellipse rx="7" ry="13" transform="rotate(288) translate(0 -11)"/></g></g><circle cx="40" cy="34" r="4" fill="#fde68a"/>',
    flower: '<path d="M40 44v34" stroke="#16a34a" stroke-width="3"/><path d="M40 64q-14-2-18-14 14 0 18 14z" fill="#22c55e"/><g fill="#fde047" transform="translate(40 30)"><ellipse rx="9" ry="16" transform="translate(0 -12)"/><ellipse rx="9" ry="16" transform="rotate(60) translate(0 -12)"/><ellipse rx="9" ry="16" transform="rotate(120) translate(0 -12)"/><ellipse rx="9" ry="16" transform="rotate(180) translate(0 -12)"/><ellipse rx="9" ry="16" transform="rotate(240) translate(0 -12)"/><ellipse rx="9" ry="16" transform="rotate(300) translate(0 -12)"/></g><circle cx="40" cy="30" r="7" fill="#f59e0b"/>',
    krathong: '<circle cx="60" cy="16" r="10" fill="#fef9c3"/><path d="M12 56h56l-6 12H18z" fill="#15803d"/><g fill="#22c55e"><path d="M14 56 22 44l6 12zM28 56l6-14 6 14zM40 56l6-14 6 14zM52 56l6-12 8 12z"/></g><path d="M28 48q12-20 24 0z" fill="#f472b6"/><path d="M34 48q6-12 12 0z" fill="#fbcfe8"/><path d="M40 22v14" stroke="#fef3c7" stroke-width="3"/><path d="M40 12c-3 4-3 8 0 10 3-2 3-6 0-10z" fill="#fbbf24"/><g stroke="#93c5fd" stroke-width="2" stroke-linecap="round" opacity=".7"><path d="M6 74q8-4 16 0t16 0 16 0 16 0"/></g>',
  };

  // c = [สีเข้ม 1, สีเข้ม 2, สีสด] · p = ของตกแต่งที่ลอย · day = วันหลัก ([เดือน, วัน] หรือฟังก์ชันรับปี) · from/to = เริ่มกี่วันก่อน/จบกี่วันหลังวันหลัก
  var FESTS = [
    { k: 'newyear', name: 'ปีใหม่', title: function (y, m) { return 'สวัสดีปีใหม่ ' + ((m === 12 ? y + 1 : y) + 543); }, sub: 'ขอให้ปีนี้เป็นปีที่ดี เรียนสนุก สุขภาพแข็งแรง', day: [1, 1], from: 5, to: 3, c: ['#1e1b4b', '#4c1d95', '#facc15'], p: 'confetti', art: 'fireworks' },
    { k: 'christmas', name: 'คริสต์มาส', title: 'สุขสันต์วันคริสต์มาส', sub: 'Merry Christmas · ขอให้ช่วงปลายปีอบอุ่นและมีความสุข', day: [12, 25], from: 5, to: 1, c: ['#7f1d1d', '#14532d', '#fca5a5'], p: 'snow', art: 'tree' },
    { k: 'children', name: 'วันเด็ก', title: 'สุขสันต์วันเด็กแห่งชาติ', sub: 'เสาร์ที่ 2 ของเดือนมกราคม · เด็กวันนี้ คือผู้ใหญ่ในวันหน้า', day: function (y) { var d = new Date(Date.UTC(y, 0, 1)).getUTCDay(); return [1, 1 + ((6 - d + 7) % 7) + 7]; }, from: 2, to: 0, c: ['#c2410c', '#9d174d', '#fb923c'], p: 'confetti', art: 'balloons' },
    { k: 'teacher', name: 'วันครู', title: 'วันครู 16 มกราคม', sub: 'ขอบคุณคุณครูทุกท่าน ที่ให้ทั้งความรู้และความห่วงใย', day: [1, 16], from: 2, to: 0, c: ['#9a3412', '#b45309', '#fdba74'], p: 'petals', art: 'book' },
    { k: 'cny', name: 'ตรุษจีน', title: 'ซินเจียยู่อี่ ซินนี้ฮวดไช้', sub: 'สุขสันต์วันตรุษจีน · ขอให้ร่ำรวย สุขภาพแข็งแรงตลอดปี', lunar: 'cny', from: 2, to: 3, c: ['#7f1d1d', '#b91c1c', '#facc15'], p: 'coins', art: 'lantern' },
    { k: 'valentine', name: 'วาเลนไทน์', title: 'สุขสันต์วันวาเลนไทน์', sub: 'ส่งต่อความรักและความใจดีให้เพื่อน ครู และครอบครัว', day: [2, 14], from: 2, to: 0, c: ['#831843', '#be185d', '#f9a8d4'], p: 'hearts', art: 'heart' },
    { k: 'makha', name: 'วันมาฆบูชา', title: 'วันมาฆบูชา', sub: 'ทำความดี ละเว้นความชั่ว ทำจิตใจให้บริสุทธิ์', lunar: 'makha', from: 1, to: 0, c: ['#78350f', '#a16207', '#fcd34d'], p: 'lotus', art: 'lotus', calm: true },
    { k: 'songkran', name: 'สงกรานต์', title: 'สุขสันต์วันสงกรานต์', sub: 'ปีใหม่ไทย · รดน้ำดำหัวผู้ใหญ่ เล่นน้ำอย่างสุภาพและปลอดภัย', day: [4, 13], from: 3, to: 3, c: ['#075985', '#0e7490', '#67e8f9'], p: 'drops', art: 'bowl' },
    { k: 'visakha', name: 'วันวิสาขบูชา', title: 'วันวิสาขบูชา', sub: 'ระลึกถึงวันประสูติ ตรัสรู้ และปรินิพพานของพระพุทธเจ้า', lunar: 'visakha', from: 1, to: 0, c: ['#78350f', '#a16207', '#fcd34d'], p: 'lotus', art: 'lotus', calm: true },
    { k: 'asalha', name: 'วันอาสาฬหบูชา', title: 'วันอาสาฬหบูชา', sub: 'วันแสดงปฐมเทศนา · พรุ่งนี้วันเข้าพรรษา', lunar: 'asalha', from: 1, to: 0, c: ['#78350f', '#a16207', '#fcd34d'], p: 'lotus', art: 'lotus', calm: true },
    { k: 'lent', name: 'วันเข้าพรรษา', title: 'วันเข้าพรรษา', sub: 'ชวนกันตั้งใจทำความดีสักอย่างตลอดสามเดือนนี้', lunar: 'asalha', shift: 1, from: 0, to: 0, c: ['#78350f', '#a16207', '#fcd34d'], p: 'lotus', art: 'lotus', calm: true },
    { k: 'mother', name: 'วันแม่', title: 'วันแม่แห่งชาติ 12 สิงหาคม', sub: 'กลับบ้านไปกอดแม่ แล้วบอกรักแม่สักครั้งนะ', day: [8, 12], from: 2, to: 0, c: ['#1e3a8a', '#1d4ed8', '#bfdbfe'], p: 'jasmine', art: 'jasmine' },
    { k: 'loykrathong', name: 'ลอยกระทง', title: 'สุขสันต์วันลอยกระทง', sub: 'วันเพ็ญเดือนสิบสอง · ลอยกระทงอย่างปลอดภัย ใช้วัสดุธรรมชาติ', lunar: 'loy', from: 2, to: 1, c: ['#0f172a', '#312e81', '#fbbf24'], p: 'lanterns', art: 'krathong' },
    { k: 'father', name: 'วันพ่อ', title: 'วันพ่อแห่งชาติ 5 ธันวาคม', sub: 'ขอบคุณพ่อที่ดูแลเรามาเสมอ', day: [12, 5], from: 2, to: 0, c: ['#713f12', '#a16207', '#fde047'], p: 'petals', art: 'flower' },
  ];

  function ymd(t) { var d = new Date(t); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; }
  function dayNo(y, m, d) { return Math.floor(Date.UTC(y, m - 1, d) / DAY); }

  function today() {   // วันนี้ตามเวลาไทย (UTC+7) ไม่ว่าเครื่องตั้งเขตเวลาไหน
    var q = /[?&]fest_date=(\d{4})-(\d{2})-(\d{2})/.exec(location.search);
    if (q) return dayNo(+q[1], +q[2], +q[3]);
    return Math.floor((Date.now() + 7 * 3600e3) / DAY);
  }

  function mainDay(f, y) {
    var md = f.lunar ? (LUNAR[y] || {})[f.lunar] : typeof f.day === 'function' ? f.day(y) : f.day;
    return md ? dayNo(y, md[0], md[1]) + (f.shift || 0) : null;
  }

  // เทศกาลของวันนี้: ถ้าซ้อนกัน เอาเทศกาลที่ "วันนี้คือวันหลัก" ก่อน ไม่งั้นเอาตัวแรกในรายการ
  function find(t) {
    var y = ymd(t * DAY)[0], hits = [];
    FESTS.forEach(function (f, i) {
      [y - 1, y, y + 1].forEach(function (yy) {
        var d = mainDay(f, yy);
        if (d !== null && t >= d - f.from && t <= d + f.to) hits.push({ f: f, d: d, i: i });
      });
    });
    hits.sort(function (a, b) { return (b.d === t) - (a.d === t) || a.i - b.i; });
    return hits[0] || null;
  }

  function pref() { try { return localStorage.getItem('classkhab_fest') !== 'off'; } catch (e) { return true; } }

  var forced = (/[?&]fest=([a-z]+)/.exec(location.search) || [])[1] || null;
  var cur = null;
  function pick() {
    if (forced === 'off') return null;
    if (forced) {
      var f = FESTS.filter(function (x) { return x.k === forced; })[0];
      if (f) { var t = today(), y = ymd(t * DAY)[0]; return { f: f, d: mainDay(f, y) || t }; }
    }
    return pref() ? find(today()) : null;
  }

  // ---------- สีและการ์ด ----------
  var CSS = [
    '#festBanner{position:relative;overflow:hidden;border-radius:1.25rem;padding:1rem 6.2rem 1rem 1.15rem;color:#fff;background:linear-gradient(135deg,var(--fs-1),var(--fs-2));box-shadow:0 10px 24px -14px var(--fs-1);min-height:5.6rem;display:flex;flex-direction:column;justify-content:center;gap:.2rem;animation:festIn .6s cubic-bezier(.22,1,.36,1) both}',
    '#festBanner::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 85% 30%,rgba(255,255,255,.22),transparent 55%);pointer-events:none}',
    '#festBanner .fs-k{font-size:11px;font-weight:600;letter-spacing:.02em;color:var(--fs-3);display:flex;gap:.4rem;align-items:center}',
    '#festBanner .fs-k span{background:rgba(255,255,255,.16);color:#fff;border-radius:99px;padding:1px 8px}',
    '#festBanner h3{font-size:1.15rem;font-weight:700;line-height:1.3;margin:0}',
    '#festBanner p{font-size:.8rem;line-height:1.5;opacity:.9;margin:0}',
    '#festBanner svg{position:absolute;right:.6rem;top:50%;width:5.2rem;height:5.2rem;transform:translateY(-50%);filter:drop-shadow(0 4px 10px rgba(0,0,0,.25));animation:festBob 4s ease-in-out infinite}',
    '#festBanner button{position:absolute;right:.35rem;top:.35rem;z-index:2;width:1.7rem;height:1.7rem;border-radius:99px;color:#fff;background:rgba(0,0,0,.18);font-size:1rem;line-height:1;opacity:.8}',
    '#festBanner button:hover{opacity:1}',
    '#festBanner.calm svg{animation:none}',
    '@keyframes festIn{from{opacity:0;transform:translateY(-8px) scale(.98)}to{opacity:1;transform:none}}',
    '@keyframes festBob{0%,100%{transform:translateY(-50%) rotate(-3deg)}50%{transform:translateY(-56%) rotate(3deg)}}',
    // แถบสีบางใต้แถบหัว + การ์ดคาบปัจจุบันเป็นสีเทศกาล
    'html[data-fest] header.sticky::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:3px;background:linear-gradient(90deg,var(--fs-1),var(--fs-3),var(--fs-2));pointer-events:none}',
    'html[data-fest] #nowNextGrid>div:first-child{background:linear-gradient(135deg,var(--fs-1),var(--fs-2))!important}',
    'html[data-fest] #nowNextGrid>div:first-child .bg-blue-500,html[data-fest] #nowNextGrid>div:first-child [class*="bg-blue-"]{background:var(--fs-3)!important}',
    'html[data-fest] #nowNextGrid>div:first-child :is(.text-slate-300,.text-slate-400,.text-blue-300){color:rgba(255,255,255,.8)!important}',
    'html[data-fest] #nowNextGrid>div:first-child .bg-slate-700\\/50{background:rgba(255,255,255,.2)!important}',
    'html[data-fest] #navV2 button.on{color:var(--fs-1)} html.dark[data-fest] #navV2 button.on{color:var(--fs-3)}',
    'html.ui2:not([data-view="home"]) #festBanner{display:none}',
    '#festFx{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:35;transition:opacity 1.2s ease}',
    '@media (prefers-reduced-motion:reduce){#festBanner,#festBanner svg{animation:none}}',
  ].join('\n');

  function apply() {
    var de = document.documentElement, old = document.getElementById('festBanner');
    cur = pick();
    if (!cur) { de.removeAttribute('data-fest'); if (old) old.remove(); stopFx(); syncSwitch(); return; }
    var f = cur.f;
    de.setAttribute('data-fest', f.k);
    de.style.setProperty('--fs-1', f.c[0]); de.style.setProperty('--fs-2', f.c[1]); de.style.setProperty('--fs-3', f.c[2]);
    syncSwitch();
    banner(old);
  }

  function hideKey() { return cur ? cur.f.k + ':' + cur.d : ''; }

  function banner(old) {
    if (old) old.remove();
    var host = document.getElementById('dashCard');
    if (!host || !cur) return;
    var hidden; try { hidden = localStorage.getItem('classkhab_fest_hide') === hideKey(); } catch (e) { hidden = false; }
    if (hidden && !forced) return;
    var f = cur.f, t = today(), ymdT = ymd(t * DAY);
    var title = typeof f.title === 'function' ? f.title(ymdT[0], ymdT[1]) : f.title;
    var left = cur.d - t, when = left > 1 ? 'อีก ' + left + ' วัน' : left === 1 ? 'พรุ่งนี้' : left === 0 ? 'วันนี้' : '';
    var el = document.createElement('div');
    el.id = 'festBanner'; el.setAttribute('role', 'note'); if (f.calm) el.className = 'calm';
    el.innerHTML = '<div class="fs-k">ธีม' + esc(f.name) + (when ? ' <span>' + when + '</span>' : '') + '</div><h3>' + esc(title) + '</h3><p>' + esc(f.sub) + '</p>' +
      '<svg viewBox="0 0 80 84" aria-hidden="true">' + (ART[f.art] || '') + '</svg><button type="button" aria-label="ซ่อนการ์ดเทศกาลนี้" title="ซ่อน">×</button>';
    el.querySelector('button').onclick = function () {
      try { localStorage.setItem('classkhab_fest_hide', hideKey()); } catch (e) { /* ซ่อนแค่รอบนี้ */ }
      el.remove();
    };
    host.insertBefore(el, host.firstChild);
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- ของตกแต่งที่ลอย (canvas เดียว ไม่บังการกด) ----------
  var fx = null;
  function stopFx() { if (fx) { cancelAnimationFrame(fx.raf); clearTimeout(fx.end); fx.cv.remove(); fx = null; } }

  function startFx() {
    stopFx();
    if (!cur || document.hidden) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var kind = cur.f.p, cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    if (!ctx) return;
    cv.id = 'festFx'; cv.setAttribute('aria-hidden', 'true'); document.body.appendChild(cv);
    var dpr = Math.min(window.devicePixelRatio || 1, 2), W = 0, H = 0;
    function size() { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    size();
    var n = Math.round(Math.min(46, Math.max(18, W * H / 16000)) * (cur.f.calm ? 0.5 : 1));
    var COLORS = {
      confetti: ['#facc15', '#f472b6', '#38bdf8', '#4ade80', '#fb923c', '#a78bfa'],
      petals: ['#fdba74', '#fde047', '#fcd34d'], lotus: ['#f9a8d4', '#fbcfe8', '#fde68a'],
      hearts: ['#f43f5e', '#f472b6', '#fda4af'], jasmine: ['#ffffff'], snow: ['#ffffff'],
      drops: ['#38bdf8', '#7dd3fc', '#67e8f9'], coins: ['#facc15', '#fbbf24', '#ef4444'], lanterns: ['#fb923c', '#fbbf24'],
    }[kind] || ['#fff'];
    var up = kind === 'lanterns', ps = [];
    function spawn(first) {
      return {
        x: Math.random() * W, y: first ? Math.random() * H : (up ? H + 20 : -20),
        s: kind === 'drops' ? 3 + Math.random() * 3 : 4 + Math.random() * 6,
        vy: (kind === 'drops' ? 2.6 : kind === 'snow' || kind === 'lotus' ? 0.5 : 1) * (0.6 + Math.random() * 0.8) * (up ? -0.7 : 1),
        vx: (Math.random() - 0.5) * 0.6, a: Math.random() * Math.PI * 2, va: (Math.random() - 0.5) * 0.06,
        w: Math.random() * Math.PI * 2, c: COLORS[(Math.random() * COLORS.length) | 0],
      };
    }
    for (var i = 0; i < n; i++) ps.push(spawn(true));
    var stopping = false;
    function draw(p) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; var s = p.s;
      if (kind === 'snow') { ctx.globalAlpha = 0.85; ctx.shadowColor = 'rgba(148,163,184,.9)'; ctx.shadowBlur = 3; ctx.beginPath(); ctx.arc(0, 0, s / 2, 0, 7); ctx.fill(); }
      else if (kind === 'confetti') { ctx.fillRect(-s / 2, -s / 4, s, s / 2); }
      else if (kind === 'hearts') { ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.moveTo(0, s * 0.35); ctx.bezierCurveTo(-s, -s * 0.3, -s * 0.4, -s, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.4, -s, s, -s * 0.3, 0, s * 0.35); ctx.fill(); }
      else if (kind === 'drops') { ctx.rotate(-p.a); ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(0, -s * 1.6); ctx.quadraticCurveTo(s, 0, 0, s); ctx.quadraticCurveTo(-s, 0, 0, -s * 1.6); ctx.fill(); }
      else if (kind === 'coins') { ctx.scale(Math.cos(p.w), 1); ctx.beginPath(); ctx.arc(0, 0, s * 0.7, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(146,64,14,.5)'; ctx.lineWidth = 1; ctx.stroke(); }
      else if (kind === 'lanterns') { ctx.rotate(-p.a); ctx.globalAlpha = 0.85; ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 12; ctx.beginPath(); ctx.moveTo(-s * 0.6, -s * 0.8); ctx.lineTo(s * 0.6, -s * 0.8); ctx.lineTo(s * 0.45, s * 0.8); ctx.lineTo(-s * 0.45, s * 0.8); ctx.closePath(); ctx.fill(); }
      else if (kind === 'jasmine') { ctx.globalAlpha = 0.9; ctx.shadowColor = 'rgba(100,116,139,.6)'; ctx.shadowBlur = 2; for (var k = 0; k < 5; k++) { ctx.rotate(Math.PI * 0.4); ctx.beginPath(); ctx.ellipse(0, -s * 0.5, s * 0.28, s * 0.5, 0, 0, 7); ctx.fill(); } ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(0, 0, s * 0.18, 0, 7); ctx.fill(); }
      else { ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(0, 0, s * 0.35, s * 0.7, 0, 0, 7); ctx.fill(); }   // petals / lotus
      ctx.restore();
    }
    function tick() {
      ctx.clearRect(0, 0, W, H);
      for (var i = ps.length - 1; i >= 0; i--) {
        var p = ps[i]; p.w += 0.03; p.a += p.va;
        p.x += p.vx + Math.sin(p.w) * (kind === 'drops' ? 0.1 : 0.5); p.y += p.vy;
        if ((up && p.y < -30) || (!up && p.y > H + 30) || p.x < -40 || p.x > W + 40) { if (stopping) ps.splice(i, 1); else ps[i] = spawn(false); continue; }
        draw(p);
      }
      if (stopping && !ps.length) { stopFx(); return; }
      fx.raf = requestAnimationFrame(tick);
    }
    fx = { cv: cv, raf: 0, end: 0 };
    addEventListener('resize', size);
    fx.raf = requestAnimationFrame(tick);
    // เล่นราว 12 วิ แล้วให้ที่เหลือร่วงจนหมดจอ (ไม่เกิดใหม่) + จางเผื่อเหลือค้าง
    fx.end = setTimeout(function () { stopping = true; fx.end = setTimeout(function () { cv.style.opacity = '0'; fx.end = setTimeout(stopFx, 1300); }, 8000); }, 12000);
  }

  // ---------- สวิตช์ในหน้าตั้งค่า ----------
  function syncSwitch() {
    var on = pref(), now = find(today());
    document.querySelectorAll('[data-fest-switch]').forEach(function (b) {
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var sw = b.querySelector('.v2-switch'); if (sw) sw.classList.toggle('fs-on', on);
      var sm = b.querySelector('small'); if (sm) sm.textContent = '(' + (now ? 'ตอนนี้: ' + now.f.name : 'เปลี่ยนเองตามวันสำคัญของไทย') + ')';
    });
  }

  window.toggleFestTheme = function () {
    var on = !pref();
    try { if (on) localStorage.removeItem('classkhab_fest'); else localStorage.setItem('classkhab_fest', 'off'); } catch (e) { /* ใช้ได้แค่รอบนี้ */ }
    forced = null; apply(); if (on) startFx();
  };
  window.CKFest = { list: FESTS, find: function (y, m, d) { var h = find(dayNo(y, m, d)); return h && h.f.k; } };

  var st = document.createElement('style');
  st.id = 'fest-css';
  st.textContent = CSS + '\nhtml .v2-switch.fs-sw{background:#cbd5e1}html.dark .v2-switch.fs-sw{background:#475569}html .v2-switch.fs-sw::after{left:3px}html .v2-switch.fs-sw.fs-on{background:#3b82f6}html .v2-switch.fs-sw.fs-on::after{left:23px}';
  (document.head || document.documentElement).appendChild(st);

  apply();   // ใส่สีทันที (สคริปต์โหลดแบบ defer ก่อนวาดหน้าแรกเสร็จ)
  function ready() { apply(); setTimeout(startFx, 600); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  // เปิดแอปค้างข้ามวัน: เช็กวันใหม่ทุกครั้งที่กลับมาที่หน้า
  var lastDay = today();
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (today() !== lastDay) { lastDay = today(); apply(); startFx(); }
  });
})();
