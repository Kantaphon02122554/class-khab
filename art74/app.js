/* งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 (ต้นแบบ) · ไม่มีไลบรารีภายนอก ไม่ส่งข้อมูลผู้ใช้ออกไปที่ไหน
   ข้อมูลทุกชิ้นอ่านจาก HTML ในหน้านี้และใส่กลับด้วย textContent เท่านั้น */
(() => {
  'use strict';
  window.__art74 = true;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], root = document.documentElement;
  const inLine = /\bLine\//i.test(navigator.userAgent);
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 64rem)'), flat = matchMedia('(orientation: landscape) and (max-height: 30rem)');
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* ที่เก็บเต็มหรือถูกปิด */ } } };
  const OFF = 'https://art74.vichakan.net/sm-nki/';

  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v); }
    n.append(...kids.flat().filter((x) => x != null && x !== false)); return n;
  }
  function icon(id, cls = '') { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', ('ic ' + cls).trim()); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#' + id); s.append(u); return s; }
  const ext = { target: '_blank', rel: 'noopener noreferrer' };
  const anim = (n, frames, opt) => { if (!calm.matches && n?.animate) return n.animate(frames, { easing: 'cubic-bezier(.2,.8,.2,1)', duration: 260, ...opt }); };
  let toastT; const toast = (t) => { const n = $('#toast'); n.textContent = t; n.hidden = false; anim(n, [{ opacity: 0, transform: 'translate(-50%,12px)' }, { opacity: 1, transform: 'translate(-50%,0)' }]); clearTimeout(toastT); toastT = setTimeout(() => { n.hidden = true; }, 2600); };

  /* ---------- เวลาไทย ---------- */
  const at = (s) => Date.parse(s + '+07:00'), CLOSE = at('2027-01-04T16:30:00'), OPEN = at('2027-01-20T09:00:00'), DAY1 = at('2027-01-20T00:00:00'), DONE = at('2027-01-23T00:00:00');
  // ในแอป LINE ดาวน์โหลดไฟล์ พิมพ์ และเต็มจอไม่ได้: พาไปเปิดในเบราว์เซอร์ของเครื่องแทน
  const outside = (hash = location.hash) => { location.href = `${location.pathname}?openExternalBrowser=1${hash}`; };
  const fmt = (o) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist-nu-latn', { timeZone: 'Asia/Bangkok', ...o });
  const dLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), dShort = fmt({ day: 'numeric', month: 'short' }), hm = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
  const dayText = (iso) => dLong.format(at(iso + 'T12:00:00')).replace(/^วัน/, '').replace('ที่', '');
  const phase = (t) => t < CLOSE ? 1 : t < DAY1 ? 2 : t < DONE ? 3 : 4;
  const today = (t) => new Date(t + 7 * 36e5).toISOString().slice(0, 10);

  /* ---------- ตัวเผยตอนเลื่อนถึง ---------- */
  const onSee = [];
  const seeIO = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) seen(e.target); }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  const unseen = new Set(); function seen(n) { if (!unseen.delete(n)) return; n.classList.add('in'); seeIO.unobserve(n); onSee.forEach((f) => f(n)); }
  const watch = (n) => { unseen.add(n); seeIO.observe(n); }; $$('.rv, .orbs, .sl').forEach(watch);
  // เลื่อนเร็วบนเครื่องช้า: อะไรที่ผ่านขอบจอล่างมาแล้วต้องเห็นเสมอ
  let lateT; addEventListener('scroll', () => { clearTimeout(lateT); lateT = setTimeout(() => { for (const n of [...unseen]) if (n.getBoundingClientRect().top < innerHeight * .92) seen(n); }, 160); }, { passive: true });
  $$('#orbs li').forEach((n, i) => { n.style.animationDelay = i * 45 + 'ms'; });

  /* ---------- ฉากริมโขง ---------- */
  const hero = $('.hero'), hin = $('#hin');
  const scene = window.Scene?.mount(hero, { night: root.classList.contains('night'), onSun: (e) => setNight(!root.classList.contains('night')), free: () => { const g = $('#heroSearch').getBoundingClientRect(), h = hero.getBoundingClientRect(); return g.bottom - h.top + 14; }, right: () => Math.max(...$$('#hin .ln').map((n) => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect().right; })) - hero.getBoundingClientRect().left });
  document.fonts?.ready.then(() => scene?.refresh());
  setTimeout(() => scene?.launch(4), 1100);
  const end = $('#end'), scenes = [scene, window.Scene?.mount(end, { night: true, scale: .84, sea: (w) => w ? .72 : .66, free: () => $('#endT').getBoundingClientRect().bottom - end.getBoundingClientRect().top + 10 })].filter(Boolean);
  const bPause = $('#bPause'), hold = (v) => { scenes.forEach((x) => x.pause(v)); bPause.setAttribute('aria-pressed', v); bPause.setAttribute('aria-label', v ? 'เล่นภาพเคลื่อนไหว' : 'หยุดภาพเคลื่อนไหว'); };
  if (scenes.length && !calm.matches) { bPause.hidden = false; bPause.onclick = () => { const v = bPause.getAttribute('aria-pressed') !== 'true'; hold(v); store.set('art74_still', v ? '1' : '0'); }; if (store.get('art74_still') === '1' || navigator.connection?.saveData) hold(true); }

  /* ---------- กลางวัน/กลางคืน และขนาดตัวอักษร ---------- */
  const bNight = $('#bNight'), theme = $('meta[name="theme-color"]');
  function paintNight(v, now) { root.classList.toggle('night', v); bNight.setAttribute('aria-pressed', v); theme.content = v ? '#050d2e' : '#0f3fd6'; scene?.setNight(v, now); }
  function setNight(v) {
    store.set('art74_night', v ? '1' : '0');
    if (!document.startViewTransition || calm.matches || document.hidden) { paintNight(v); return; }
    const r = bNight.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('vt'); const vt = document.startViewTransition(() => paintNight(v, true));
    vt.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 750, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
    vt.finished.finally(() => root.classList.remove('vt'));
  }
  bNight.setAttribute('aria-pressed', root.classList.contains('night')); bNight.onclick = () => setNight(!root.classList.contains('night'));
  if (root.classList.contains('night')) theme.content = '#050d2e';
  const bSize = $('#bSize'), SZ = ['ปกติ', 'ใหญ่', 'ใหญ่มาก'];
  const sizeNow = () => +(root.dataset.size || 1), sizeLabel = () => bSize.setAttribute('aria-label', 'ขนาดตัวอักษร ' + SZ[sizeNow() - 1]);
  bSize.onclick = () => { const s = sizeNow() % 3 + 1; if (s === 1) delete root.dataset.size; else root.dataset.size = s; store.set('art74_size', s); sizeLabel(); scene?.refresh(); toast('ตัวอักษร' + SZ[s - 1]); }; sizeLabel();

  /* ---------- หัวเว็บและเมนู ---------- */
  const top = $('#top'), dock = $('.dock'); let typing = false; const onScroll = () => { top.classList.toggle('sc', scrollY > 56); dock.classList.toggle('off', typing); }; addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const links = $$('.nav a, .dock a'), spy = new Map(); links.forEach((a) => { const id = a.hash.slice(1); if (!spy.has(id)) spy.set(id, []); spy.get(id).push(a); });
  const spyIO = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { const own = spy.get(e.target.id) || []; for (const set of ['.nav', '.dock']) { const hit = own.find((a) => a.closest(set)); $$(set + ' a').forEach((a) => a === hit ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); } } }, { rootMargin: '-40% 0px -55% 0px' });
  $$('main > section').forEach((s) => spyIO.observe(s));

  /* ---------- ต้องทำตอนนี้: นับถอยหลังตามช่วงของงาน ---------- */
  const clock = $('#clock'), units = Object.fromEntries($$('#clock b').map((b) => [b.dataset.u, b])); let shown = 0;
  const task = (ic, href, title, sub, out) => el('li', {}, el('a', { href, ...(out ? ext : {}) }, icon(ic), el('span', {}, el('b', { text: title }), el('small', { text: sub })), icon(out ? 'i-out' : 'i-right')));
  function roll(b, v) { if (b.dataset.v === v) return; const first = b.dataset.v == null, old = b.lastElementChild, n = el('i', { text: v }); b.dataset.v = v; if (first || !old || calm.matches || document.hidden) { b.replaceChildren(n); return; } b.replaceChildren(old, n); old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-70%)', opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' }).onfinish = () => old.remove(); n.animate([{ transform: 'translateY(70%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1)' }); }
  const days = (from, to) => Math.round((at(to + 'T00:00:00') - at(today(from) + 'T00:00:00')) / 864e5);
  function ticket(t, p) {
    const k = $('#tick'), left = days(t, p === 1 ? '2027-01-04' : '2027-01-20'), n = Math.floor((t - DAY1) / 864e5) + 1;
    const [a, b, c, to] = p === 1 ? [left > 1 ? `เหลือ ${left} วัน` : left ? 'พรุ่งนี้' : 'วันนี้', left > 1 ? 'ปิดรับสมัคร 4 ม.ค.' : 'วันสุดท้ายที่รับสมัคร', 'ก่อน 16.30 น.', '#now'] : p === 2 ? [left > 1 ? `อีก ${left} วัน` : 'พรุ่งนี้', 'แข่งวันแรก', 'พุธ 20 ม.ค.', '#days'] : p === 3 ? [`วันที่ ${n}`, 'ดูห้องแข่งวันนี้', 'พกบัตรนักเรียนด้วย', '#days'] : ['จบงานแล้ว', 'ดูผลการแข่งขัน', 'ที่เว็บทางการ', '#more'];
    $('b', k).textContent = a; $('strong', k).textContent = b; $('small', k).textContent = c; k.setAttribute('href', to);
  }
  function beat() {
    const t = Date.now(), p = phase(t);
    if (p !== shown) {
      shown = p; ticket(t, p); $('#nowB').hidden = p > 1; const H = $('#nowH'), S = $('#nowS'), L = $('#todo'); clock.hidden = p > 2;
      if (p === 2) { H.textContent = 'เจอกันวันพุธที่ 20 มกราคม 2570'; S.textContent = 'ปิดรับสมัครแล้ว นับถอยหลังถึง 9.00 น. วันแข่งวันแรก'; L.replaceChildren(task('i-cal', '#days', 'เช็กวันและห้อง', 'ดูรายการที่ลงแล้ว'), task('i-file', '#rules', 'อ่านเกณฑ์อีกรอบ', 'แยกตามหมวดที่แข่ง'), task('i-id', '#news', 'เตรียมบัตรประจำตัวนักเรียน', 'ใช้แทนบัตรผู้เข้าแข่งขัน')); }
      if (p === 3) { const d = (at(today(t) + 'T00:00:00') - DAY1) / 864e5 + 1; H.textContent = `วันนี้แข่งวันที่ ${d} จาก 3 วัน`; S.textContent = dLong.format(t) + ' ที่โรงเรียนชุมพลโพนพิสัย'; L.replaceChildren(task('i-cal', OFF + '?name=index&file=time_table_by_date&date_id=' + today(t), 'ตารางของวันนี้', 'ฉบับล่าสุดบนเว็บทางการ', true), task('i-id', '#news', 'พกบัตรประจำตัวนักเรียน', 'ต้องแสดงทุกครั้งที่แข่ง'), task('i-trophy', OFF + '?name=category&file=view_all', 'ผลการแข่งขัน', 'ประกาศบนเว็บทางการ', true)); setTimeout(() => { shown = 0; }, at(today(t) + 'T00:00:00') + 864e5 - t + 500); }
      if (p === 4) { H.textContent = 'แข่งครบสามวันแล้ว'; S.textContent = 'ผลและเกียรติบัตรอยู่ที่เว็บทางการ'; L.replaceChildren(task('i-trophy', OFF + '?name=category&file=view_all', 'ผลรายกิจกรรม', 'ค้นตามหมวดหรือรหัส', true), task('i-school', OFF + '?file=school_results', 'ผลของโรงเรียน', 'รวมทุกกิจกรรม', true), task('i-award', OFF + '?name=index#cer', 'ค้นหาเกียรติบัตร', 'พิมพ์ชื่อหรือนามสกุล', true)); }
    }
    if (p < 3) { const s = Math.max(0, Math.floor(((p === 1 ? CLOSE : OPEN) - t) / 1000)), z = (n) => String(n).padStart(2, '0'); roll(units.d, String(Math.floor(s / 86400))); roll(units.h, z(Math.floor(s / 3600) % 24)); roll(units.m, z(Math.floor(s / 60) % 60)); roll(units.s, z(s % 60)); }
    setTimeout(beat, 1000 - (Date.now() % 1000) + 8);
  }
  beat(); setInterval(() => ticket(Date.now(), phase(Date.now())), 6e4);
  const NOTICE = ['งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 สพม. หนองคาย', 'ขยายเวลาถึงวันจันทร์ที่ 4 มกราคม 2570 ก่อนเวลา 16.30 น.', '1. ลงทะเบียนเข้าแข่งขัน', '2. สมัครกรรมการตัดสิน', '3. แก้ชื่อนักเรียนให้แล้วเสร็จ', 'เว็บทางการ ' + OFF].join('\n');
  const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch { const a = el('textarea', { readonly: true, class: 'cpy' }); a.value = t; document.body.append(a); a.select(); let y = false; try { y = document.execCommand('copy'); } catch { /* เบราว์เซอร์เก่า */ } a.remove(); toast(y ? ok : 'คัดลอกไม่ได้ในเบราว์เซอร์นี้'); } };
  $('#bCopy').onclick = () => copy(NOTICE, 'คัดลอกแล้ว วางในไลน์ได้เลย');

  const sl = $('#sl'), schools = $$('.s', sl).map((n) => ({ g: n.dataset.g, t: +n.dataset.t, s: +n.dataset.s, k: +n.dataset.k, name: $('.sn', n).textContent }));

  /* ---------- ข้อมูลรายการจาก HTML ---------- */
  const TH = '๐๑๒๓๔๕๖๗๘๙';
  const norm = (s) => s.normalize('NFC').replace(/ํา/g, 'ำ').replace(/[๐-๙]/g, (c) => TH.indexOf(c)).toLowerCase();
  const secs = $$('#list .gs').map((s) => ({ el: s, g: +s.dataset.g, name: $('h3', s).textContent, crit: $('.gr', s).href, icon: 'g' + s.dataset.g }));
  const G = new Map(secs.map((s) => [s.g, s]));
  const acts = $$('#list .a').map((n) => { const d = n.dataset, name = $('.nm', n).textContent, lv = $('.lv', n).textContent, g = G.get(+d.g);
    return { el: n, nm: $('.nm', n), px: $('.nm i', n)?.textContent.length || 0, sig: '|0', id: d.id, g: +d.g, l: d.l, st: +d.s, te: +d.e, teams: +d.t, date: d.d, time: d.h, b: d.b, f: d.f, r: d.r, name, lv, kind: $('.kd', n).textContent, url: $('.an', n).href, low: norm(name), key: norm([name, name.replace(/\s/g, ''), g.name, d.r ? `ห้อง${d.r} ห้อง ${d.r} อาคาร${d.b} อาคาร ${d.b}` : '', $('.kd', n).textContent].join(' ')) }; });
  const bare = (s) => s.replace(/[\u0e47-\u0e4e]/g, '');                        // ตัดไม้ไต่คู้ วรรณยุกต์ การันต์ ไว้ใช้ตอนพิมพ์ผิดเล็กน้อย
  acts.forEach((a) => { a.loose = bare(a.key); });
  const byId = new Map(acts.map((a) => [a.id, a]));
  const fav = new Set((() => { try { const v = JSON.parse(store.get('art74_fav') || '[]'); return Array.isArray(v) ? v.filter((x) => byId.has(x)) : []; } catch { return []; } })());

  /* ---------- ค้นหาและกรอง ---------- */
  // คำที่คนมักพิมพ์ -> คำที่ใช้ในชื่อรายการ
  const SAY = [[/^(เว็บไซต์|เว็บ|เวบ)$/, 'web'], [/^ร้องเพลง$/, 'ขับร้อง'], [/^วาดรูป$/, 'วาดภาพ'], [/^หนังสั้น$/, 'ภาพยนตร์สั้น'], [/^(แอนิเมชัน|อนิเมชัน|อนิเมชั่น|อนิเมะ)$/, 'แอนิเมชั่น'], [/^(robot|โรบอท|โรบอต)$/, 'หุ่นยนต์'], [/^วิทย์?$/, 'วิทยาศาสตร์'], [/^พละ$/, 'พลศึกษา'], [/^(คอม|คอมฯ)$/, 'คอมพิวเตอร์'], [/^(เขียนโค้ด|โค้ด|code|coding)$/, 'เขียนโปรแกรม'], [/^(เต้น|dance)$/, 'dance'], [/^(โครงการ|project)$/, 'โครงงาน'], [/^(english|อิ้ง|eng)$/, 'อังกฤษ'], [/^(การ์ตูน)$/, 'การ์ตูน'], [/^(sudoku)$/, 'ซูโดกุ'], [/^(a-?math|เอแม็ท|เอแม็ก|เอแมท)$/, 'เอแม็ท'], [/^(โพนงาง|โปงลาง)$/, 'โปงลาง'], [/^(พิเศษ|เด็กพิเศษ|เรียนร่วม)$/, 'เรียนรวม|บกพร่อง']];
  let given = null;                                                  // ชุดรายการที่มีคนส่งลิงก์มาให้ (#my=...)
  const S = { q: '', g: 0, lv: '', set: false, zero: false, fav: false, all: false, max: 40 };
  const ui = { q: $('#q'), qx: $('#qx'), count: $('#count'), rh: $('#rh'), none: $('#none'), more: $('#moreB'), clear: $('#clear'), orbs: $('#orbs'), favN: $('#favN'), list: $('#list'), send: $('#bSend'), keep: $('#bKeep') };
  const busy = () => given || S.q || S.g || S.lv || S.set || S.zero || S.fav || S.all;

  function parse(q) {
    const out = { words: [], grade: '' };
    let s = norm(q).replace(/ม\.?\s*([1-6])\s*[-–/]\s*(?:ม\.?\s*)?([1-6])/g, (_, a) => { out.grade = +a > 3 ? '2' : '1'; return ' '; }).replace(/(?:ม\.?|มัธยมศึกษาปีที่|มัธยม)\s*([1-6])(?!\d)/g, (_, a) => { out.grade = +a > 3 ? '2' : '1'; return ' '; }).replace(/ม\.?\s*ต้น/g, () => { out.grade = '1'; return ' '; }).replace(/ม\.?\s*ปลาย/g, () => { out.grade = '2'; return ' '; });
    out.words = s.split(/[\s,]+/).filter(Boolean).map((w) => { const m = SAY.find(([re]) => re.test(w)); return m ? m[1].toLowerCase() : w; }); return out;
  }
  const hit = (a, p, loose) => (!p.grade || a.l.includes(p.grade)) && p.words.every((w) => loose ? a.loose.includes(bare(w)) : w.includes('|') ? w.split('|').some((v) => a.key.includes(v)) : /^\d{2,4}$/.test(w) ? a.id.startsWith(w) || +a.id === +w || a.key.includes(w) : a.key.includes(w));
  function mark(a, words) {
    let i = -1, w = ''; for (const k of words) { i = a.low.indexOf(k); if (i >= 0) { w = k; break; } }
    const sig = (i < 0 ? '' : i + ':' + w.length) + '|' + +fav.has(a.id); if (sig === a.sig) return; a.sig = sig;
    const out = [], seg = (from, to) => { if (from >= to) return; const cut = Math.min(to, a.px); if (from < a.px) out.push(el('i', { text: a.name.slice(from, cut) })); if (to > a.px) out.push(a.name.slice(Math.max(from, a.px), to)); };
    if (i < 0) seg(0, a.name.length); else { seg(0, i); out.push(el('mark', { text: a.name.slice(i, i + w.length) })); seg(i + w.length, a.name.length); }
    if (fav.has(a.id)) out.push(icon('i-save', 'fv')); a.nm.replaceChildren(...out);
  }
  let total = 0;
  function apply(move) {
    const p = parse(S.q), home = !busy();
    let n = 0; total = 0; const seen = new Map(), loose = p.words.length > 0 && !acts.some((a) => hit(a, p));
    for (const a of acts) {
      const ok = home ? !!a.date : hit(a, p, loose) && (!S.g || a.g === S.g) && (!S.lv || a.l.includes(S.lv)) && (!S.set || a.date) && (!S.zero || !a.teams) && (!S.fav || fav.has(a.id)) && (!given || given.has(a.id));
      if (ok) total++; const show = ok && n < S.max; if (show) { n++; seen.set(a.g, (seen.get(a.g) || 0) + 1); mark(a, p.words); }
      if (a.el.hidden === show) a.el.hidden = !show;
    }
    for (const s of secs) s.el.hidden = !seen.has(s.g);
    ui.count.textContent = given ? `มีคนส่งมาให้ ${total} รายการ` : home ? `เริ่มจาก ${total} รายการที่ลงวันและห้องแล้ว` : total ? `พบ ${total} รายการ` : '';
    ui.send.hidden = !(S.fav && fav.size); ui.keep.hidden = !given || [...given].every((x) => fav.has(x));
    let other = 0; if (!total && !home && (S.lv || p.grade)) { const free = { words: p.words, grade: '' }; other = acts.filter((a) => hit(a, free) && (!S.g || a.g === S.g) && (!S.set || a.date) && (!S.zero || !a.teams) && (!S.fav || fav.has(a.id))).length; }
    ui.none.hidden = total > 0; ui.none.textContent = other ? `ระดับชั้นนี้ไม่มีรายการที่ตรงกัน แต่มี ${other} รายการในระดับอื่น` : S.fav && !fav.size ? 'ยังไม่ได้บันทึกรายการไว้ เปิดรายการแล้วกด "บันทึก" ได้เลย' : 'ไม่พบรายการที่ตรงกับคำค้น ลองพิมพ์สั้นลง หรือพิมพ์เลขรหัส 3–4 ตัว';
    ui.clear.hidden = home; ui.qx.hidden = !S.q;
    ui.more.hidden = !(home || total > n); ui.more.textContent = home ? `ดูทั้งหมด ${acts.length} รายการ` : `แสดงเพิ่ม (เหลืออีก ${total - n})`;
    ui.orbs.classList.toggle('rail', !!(S.g || S.q)); $$('.orb', ui.orbs).forEach((o) => +o.dataset.g === S.g ? o.setAttribute('aria-current', 'true') : o.removeAttribute('aria-current'));
    $$('#find [data-lv]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lv === S.lv)); $$('#chips [data-f]').forEach((b) => b.setAttribute('aria-pressed', S[b.dataset.f])); ui.favN.textContent = fav.size;
    answers(p);
    if (move) anim(ui.list, [{ opacity: .25, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
  }
  // คำถามที่ไม่ใช่ชื่อรายการ: ชี้ไปส่วนที่มีคำตอบ
  const ASK = [[/^(เกณฑ์|กติกา)/, 'อ่านเกณฑ์แยกตามหมวด', '#rules'], [/^(สมัคร|ลงทะเบียน|ปิดรับ|หมดเขต)/, 'ดูกำหนดรับสมัคร', '#now'], [/^กรรมการ/, 'สมัครกรรมการตัดสิน', '#now'], [/^(แผนที่|สถานที่|สนาม|อาคาร|ห้อง)$/, 'ดูวัน ห้อง และแผนที่', '#days'], [/^บัตร/, 'อ่านประกาศเรื่องบัตรนักเรียน', '#news'], [/^(ผล$|ผลแข่ง|ผลการ|เหรียญ|คะแนน|รางวัล|เกียรติบัตร)/, 'ไปที่ผลและเกียรติบัตร', '#more'], [/^(โรงเรียน|ร\.ร\.?)$/, 'ดูโรงเรียนในเขต', '#schools']];
  function answers(p) {
    const box = $('#ans'), q = norm(S.q), out = []; if (q.length > 1) { for (const [re, t, to] of ASK) if (re.test(q)) out.push(el('a', { class: 'btn g', href: to }, icon('i-right'), t)); if (q.length > 2) for (const s of schools) if (out.length < 3 && norm(s.name).includes(q.replace(/^(โรงเรียน|ร\.ร\.)\s*/, ''))) out.push(el('a', { class: 'btn g', href: '#schools', on: { click: () => { schS.value = schools.indexOf(s); schS.onchange(); } } }, icon('i-school'), `โรงเรียน${s.name} ${s.t ? s.t + ' ทีม' : 'ยังไม่มีทีม'}`)); }
    box.replaceChildren(...out.slice(0, 3)); box.hidden = !out.length;
  }
  // จำตัวกรองไว้ในลิงก์ ครูส่งต่อหน้าที่กรองแล้วได้
  let urlT; const sync = () => { clearTimeout(urlT); urlT = setTimeout(() => { if (sheet.open || tv.open) return; const h = new URLSearchParams(); if (S.g) h.set('g', S.g); if (S.lv) h.set('lv', S.lv); for (const k of ['set', 'zero']) if (S[k]) h.set(k, 1); if (S.q) h.set('q', S.q); const t = h.toString(); history.replaceState(history.state, '', t ? '#' + t : location.pathname + location.search); }, 500); };
  const reset = () => { given = null; Object.assign(S, { q: '', g: 0, lv: '', set: false, zero: false, fav: false, all: false, max: 40 }); ui.q.value = ''; };
  const toList = () => { const y = $('#rh').getBoundingClientRect().top; if (y < 90 || y > innerHeight * .7) scrollBy({ top: y - Math.min(190, innerHeight * .3), behavior: calm.matches ? 'auto' : 'smooth' }); };
  let typeT; ui.q.addEventListener('input', () => { clearTimeout(typeT); typeT = setTimeout(() => { S.q = ui.q.value.trim().slice(0, 60); S.max = 40; apply(); sync(); }, 90); });
  ui.q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(typeT); S.q = ui.q.value.trim().slice(0, 60); apply(); ui.q.blur(); toList(); } if (e.key === 'Escape' && S.q) { ui.q.value = S.q = ''; apply(); sync(); } });
  ui.qx.onclick = () => { ui.q.value = S.q = ''; apply(); sync(); ui.q.focus(); };
  ui.orbs.addEventListener('click', (e) => { const o = e.target.closest('.orb'); if (!o) return; e.preventDefault(); const g = +o.dataset.g; S.g = S.g === g ? 0 : g; S.max = 60; apply(true); sync(); if (S.g) { const b = $('.ball', o); anim(b, [{ scale: 1 }, { scale: 1.18 }, { scale: 1 }], { duration: 380 }); if (ui.orbs.scrollWidth > ui.orbs.clientWidth) ui.orbs.scrollTo({ left: o.parentElement.offsetLeft - ui.orbs.clientWidth / 2 + 40, behavior: calm.matches ? 'auto' : 'smooth' }); requestAnimationFrame(toList); } });
  $('#chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.f) S[b.dataset.f] = !S[b.dataset.f]; else S.lv = b.dataset.lv; S.max = 40; apply(true); sync(); });
  ui.more.onclick = () => { if (!busy()) S.all = true; else S.max += 60; apply(); }; ui.clear.onclick = () => { reset(); apply(true); sync(); };
  const saveFav = () => store.set('art74_fav', JSON.stringify([...fav]));
  ui.send.onclick = () => { const url = `${location.origin}${location.pathname}#my=${[...fav].join('.')}`; navigator.share ? navigator.share({ title: 'รายการแข่งขันที่บันทึกไว้', url }).catch(() => {}) : copy(url, 'คัดลอกลิงก์รายการแล้ว'); };
  ui.keep.onclick = () => { given.forEach((x) => fav.add(x)); saveFav(); given = null; S.fav = true; apply(true); toast('บันทึกไว้ในเครื่องนี้แล้ว'); };
  $('#bPrint').onclick = () => { if (inLine) { outside(); return; } const keep = S.max; S.max = 999; apply(); const back = () => { S.max = keep; apply(); }; addEventListener('afterprint', back, { once: true }); print(); };
  const goSearch = (e) => { e?.preventDefault(); ui.q.focus({ preventScroll: true }); $('#find').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); };
  $('#heroSearch').addEventListener('click', goSearch); $('.dock a[href="#find"]').addEventListener('click', goSearch);
  addEventListener('keydown', (e) => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !$('dialog[open]')) goSearch(e); });
  ui.list.addEventListener('keydown', (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const v = acts.filter((a) => !a.el.hidden).map((a) => $('.an', a.el)), i = v.indexOf(document.activeElement); if (i < 0) return; e.preventDefault(); v[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus(); });
  // แป้นพิมพ์มือถือขึ้น: เก็บเมนูล่างไว้ก่อน
  ui.q.addEventListener('focus', () => { typing = true; onScroll(); }); ui.q.addEventListener('blur', () => { typing = false; onScroll(); });
  // ชิประดับชั้นอยู่แถวเดียวกับตัวกรอง
  $('#chips').prepend($('#fbar .seg')); $('#fbar').hidden = $('#chips').hidden = ui.rh.hidden = false;

  /* ---------- รายละเอียด ---------- */
  const sheet = $('#sheet'), side = $('#side'), tv = $('#tv'); let openId = null;
  apply(); root.classList.add('ready');
  const whenText = (a) => `${dayText(a.date)} 2570 เวลา ${a.time.replace(/^0/, '').replace(':', '.')} น.`;
  const gcal = (o) => { const u = new URL('https://calendar.google.com/calendar/render'); Object.entries({ action: 'TEMPLATE', text: o.title, dates: `${o.start}/${o.start}`, ctz: 'Asia/Bangkok', location: o.place || '', details: o.note }).forEach(([k, v]) => u.searchParams.set(k, v)); return u.href; };
  function ics(o) {
    const esc = (t) => t.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'), enc = new TextEncoder();
    const fold = (l) => { const out = []; let cur = '', n = 0; for (const c of l) { const w = enc.encode(c).length; if (n + w > 73) { out.push(cur); cur = ' '; n = 1; } cur += c; n += w; } out.push(cur); return out.join('\r\n'); };
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//art74 prototype//TH', 'CALSCALE:GREGORIAN', 'BEGIN:VTIMEZONE', 'TZID:Asia/Bangkok', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'END:STANDARD', 'END:VTIMEZONE', 'BEGIN:VEVENT', `UID:${o.id}@classkhab.com`, 'DTSTAMP:20261230T060000Z', `DTSTART;TZID=Asia/Bangkok:${o.start}`, `SUMMARY:${esc(o.title)}`, o.place && `LOCATION:${esc(o.place)}`, `DESCRIPTION:${esc(o.note)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${o.alarm}`, `DESCRIPTION:${esc(o.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).map(fold).join('\r\n') + '\r\n';
  }
  function saveIcs(o) { const u = URL.createObjectURL(new Blob([ics(o)], { type: 'text/calendar;charset=utf-8' })), l = el('a', { href: u, download: o.id + '.ics' }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
  const evt = (a) => ({ id: 'art74-' + a.id, start: a.date.replace(/-/g, '') + 'T' + a.time.replace(':', '') + '00', title: `${a.name} (${a.lv})`, place: `โรงเรียนชุมพลโพนพิสัย อาคาร ${a.b} ชั้น ${a.f} ห้อง ${a.r}`, note: `รหัส ${a.id} งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 ข้อมูล 30 ธ.ค. 2569 ตรวจอีกครั้งที่ ${OFF} ยังไม่ประกาศเวลาเลิก`, alarm: '-PT60M' });
  const due = { id: 'art74-deadline', start: '20270104T163000', title: 'ปิดรับสมัครงานศิลปหัตถกรรมนักเรียน ครั้งที่ 74', note: `ลงทะเบียนเข้าแข่งขัน สมัครกรรมการตัดสิน และแก้ชื่อนักเรียน ก่อนเวลา 16.30 น. ${OFF}`, alarm: '-P1D' };
  $('#bDue').onclick = () => inLine ? window.open(gcal(due), '_blank', 'noopener') : saveIcs(due);
  async function share(a) {
    const url = `${location.origin}${location.pathname}#a${a.id}`, text = `${a.name} ${a.lv}` + (a.date ? ` · ${whenText(a)} อาคาร ${a.b} ห้อง ${a.r}` : '');
    try { if (navigator.share) { await navigator.share({ title: 'งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    copy(`${text}\n${url}`, 'คัดลอกลิงก์แล้ว');
  }
  function detail(a) {
    const g = G.get(a.g), bSave = el('button', { type: 'button', class: 'btn g', 'aria-pressed': fav.has(a.id) }, icon('i-save'), el('span', { text: fav.has(a.id) ? 'บันทึกแล้ว' : 'บันทึก' }));
    bSave.onclick = () => { const on = !fav.has(a.id); on ? fav.add(a.id) : fav.delete(a.id); saveFav(); bSave.setAttribute('aria-pressed', on); $('span', bSave).textContent = on ? 'บันทึกแล้ว' : 'บันทึก'; anim($('svg', bSave), [{ scale: 1 }, { scale: 1.5 }, { scale: 1 }], { duration: 320 }); mark(a, parse(S.q).words); ui.favN.textContent = fav.size; if (S.fav) apply(); };
    const cal = a.date && evt(a), dots = a.st + a.te;
    return el('div', { class: 'det' },
      el('p', { class: 'dt0' }, el('span', { class: 'gi' }, icon(g.icon)), el('span', { text: `${g.name} · รหัส ${a.id}` })),
      el('h3', { id: 'shT', tabindex: '-1', text: `${a.name} ${a.lv}` }),
      a.date ? el('div', { class: 'dw ok' }, el('p', {}, el('b', { text: whenText(a) })), el('p', { text: `โรงเรียนชุมพลโพนพิสัย อาคาร ${a.b} ชั้น ${a.f} ห้อง ${a.r}` }), el('p', { text: 'เวลาเลิกยังไม่ประกาศ' })) : el('div', { class: 'dw' }, el('p', {}, el('b', { text: 'รอประกาศวันและห้อง' })), el('p', { text: 'ที่รู้แล้วตอนนี้ (ข้อมูล 30 ธ.ค. 2569)' }), el('ul', { class: 'kn' }, el('li', {}, icon('i-cal'), 'งานจัดวันที่ 20–22 มกราคม 2570'), el('li', {}, icon('i-pin'), a.g === 10 ? 'โรงเรียนชุมพลโพนพิสัย แข่งแบบ On Site' : 'โรงเรียนชุมพลโพนพิสัย'), el('li', {}, icon('i-id'), 'พกบัตรประจำตัวนักเรียนมาด้วย'))),
      el('div', { class: 'dn' }, el('div', {}, el('b', { text: a.st }), el('span', { text: a.st > 1 ? 'นักเรียนต่อทีม' : 'นักเรียน (เดี่ยว)' })), el('div', {}, el('b', { text: a.te }), el('span', { text: a.st > 1 ? 'ครูต่อทีม' : 'ครู' })), el('div', {}, el('b', { text: a.teams || '–' }), el('span', { text: a.teams ? 'ทีมที่ลงแล้ว' : 'ยังไม่มีทีมลง' }))),
      a.st > 1 && el('div', { class: 'ppl', role: 'img', 'aria-label': `นักเรียน ${a.st} คน ครู ${a.te} คน` }, Array.from({ length: dots }, (_, i) => el('i', { class: i >= a.st ? 't' : null }))),
      el('div', { class: 'da' }, el('a', { class: 'btn p', href: g.crit, ...ext }, icon('i-file'), 'อ่านเกณฑ์ของหมวดนี้'), el('a', { class: 'btn g', href: a.url, ...ext }, icon('i-team'), 'ดูทีมที่ลงทะเบียน (เว็บทางการ)'),
        el('div', { class: 'da2' }, bSave, el('button', { type: 'button', class: 'btn g', on: { click: () => share(a) } }, icon('i-share'), 'ส่งต่อ'), cal && !inLine && el('button', { type: 'button', class: 'btn g', on: { click: () => saveIcs(cal) } }, icon('i-cal'), 'ลงปฏิทิน'), cal && el('a', { class: 'btn g', href: gcal(cal), ...ext }, icon('i-cal'), 'Google ปฏิทิน'))));
  }
  function pop(box) { $$('.ppl i', box).forEach((n, i) => anim(n, [{ transform: 'scale(0)' }, { transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 340, delay: 120 + i * 14, fill: 'backwards' })); }
  function select(a) { $$('.a.sel').forEach((n) => n.classList.remove('sel')); a?.el.classList.add('sel'); }
  let closing = null;                                                // กำลังเลื่อนปิด: เปิดรายการใหม่ได้ทันทีโดยไม่ต้องรอ
  function closeSheet(viaBack) {
    if (!sheet.open || closing) return; openId = null; select(null);
    const run = anim(sheet, [{ transform: sheet.style.transform || 'none' }, { transform: flat.matches ? 'translateX(100%)' : 'translateY(100%)' }], { duration: 230, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    const end = () => { if (closing !== end) return; closing = null; clearTimeout(end.t); sheet.close(); sheet.replaceChildren(); sheet.style.transform = ''; run?.cancel(); };
    closing = end; end.t = setTimeout(end, run ? 420 : 0); if (run) run.onfinish = end;
    if (!viaBack) { if (history.state?.sheet) history.back(); else { history.replaceState(null, '', location.pathname + location.search); sync(); } }
  }
  function open(id, from) {
    const a = byId.get(id); if (!a) return; closing?.(); openId = id; select(a);
    if (wide.matches) { side.hidden = false; side.replaceChildren(detail(a)); anim(side.firstChild, [{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], { duration: 320 }); pop(side); if (from !== 'load') { history.replaceState(history.state, '', '#a' + id); $('#shT', side).focus({ preventScroll: true }); } return; }
    show(detail(a), id, '#a' + id, from); pop(sheet);
  }
  function show(body, state, url, from) {
    const grab = el('div', { class: 'grab' }, el('button', { type: 'button', 'aria-label': 'ปิด', on: { click: () => closeSheet() } }, icon('i-x')));
    sheet.replaceChildren(grab, body); sheet.scrollTop = 0; if (!sheet.open) { sheet.showModal(); if (from !== 'pop') history.pushState({ sheet: state }, '', url); anim(sheet, [{ transform: flat.matches ? 'translateX(100%)' : 'translateY(100%)' }, { transform: 'none' }], { duration: 420 }); } $('#shT', sheet).focus({ preventScroll: true });
    let y0 = null, dy = 0; grab.onpointerdown = (e) => { if (e.target.closest('button') || innerWidth >= 640 || flat.matches) return; y0 = e.clientY; grab.setPointerCapture(e.pointerId); }; grab.onpointermove = (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; }; grab.onpointerup = grab.onpointercancel = () => { if (y0 == null) return; y0 = null; if (dy > 90) closeSheet(); else { anim(sheet, [{ transform: sheet.style.transform }, { transform: 'none' }], { duration: 220 }); sheet.style.transform = ''; } dy = 0; };
  }
  // ปุ่ม "บริการ" บนมือถือ: เปิดเมนูรวมได้จากทุกจุดของหน้า ไม่ต้องเลื่อนไปท้ายหน้า
  function openMenu() {
    closing?.(); const after = (f) => { closeSheet(); setTimeout(f, 320); };
    const jump = (id, ic, t) => el('li', {}, el('a', { href: '#' + id, on: { click: (e) => { e.preventDefault(); after(() => $('#' + id).scrollIntoView()); } } }, icon(ic), el('span', {}, ...t.split('|').map((x) => el('i', {}, x)))));
    const svc = $('.svc').cloneNode(true); svc.className = 'svc tiles';
    $$('[id]', svc).forEach((n) => { n.removeAttribute('id'); n.onclick = () => after(() => $('#bTv').click()); });
    svc.prepend(el('section', { class: 'k0' }, el('h3', {}, 'ในหน้านี้'), el('ul', {}, jump('now', 'i-clock', 'ต้องทำ|ตอนนี้'), jump('news', 'i-mega', 'ประกาศ'), jump('schools', 'i-school', 'โรงเรียน'))));
    show(el('div', { class: 'menu' }, el('h2', { id: 'shT', tabindex: '-1' }, 'บริการ'), el('p', {}, 'นอกจากหัวข้อในหน้านี้ จะเปิดเว็บทางการในแท็บใหม่'), svc), 'menu', location.href);
  }
  const bMenu = $('.dock a[href="#more"]'); bMenu.setAttribute('aria-haspopup', 'dialog'); bMenu.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); openMenu(); });
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); }); sheet.addEventListener('click', (e) => { if (e.target === sheet) { const r = sheet.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closeSheet(); } });
  addEventListener('popstate', () => { if (tv.open) { closeTv(true); return; } const m = /^#a(\d{3,4})$/.exec(location.hash); if (sheet.open && !m) closeSheet(true); });
  ui.list.addEventListener('click', (e) => { const l = e.target.closest('.an'); if (!l || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); open(l.closest('.a').dataset.id); });
  $$('[data-open]').forEach((b) => { b.onclick = () => openAt(byId.get(b.dataset.open)); });
  wide.addEventListener?.('change', () => { if (wide.matches && sheet.open) { const id = openId; closeSheet(); if (id) setTimeout(() => open(id), 300); } });

  /* ---------- 226 ดวง: เหนือน้ำประกาศแล้ว ใต้น้ำยังรอ ---------- */
  const wl = $('#wl'), wlb = $('#wlb'), wlc = $('#wlc'); let marks = [], risen = calm.matches, pick = -1, ring;
  const sv = (t, at = {}, ...k) => { const n = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [x, y] of Object.entries(at)) n.setAttribute(x, y); n.append(...k); return n; };
  const label = (x, y, t, c) => { const n = sv('text', { x, y, 'text-anchor': 'end', class: c }); n.textContent = t; return n; };
  function drawWater() {
    const W = Math.round(wlb.clientWidth); if (!W) return;
    const sm = W < 600, pad = sm ? 10 : 24, k = sm ? 2 : W < 1000 ? 3 : 4, slot = (W - pad * 2) / 17, p = Math.min(slot * .88 / k, sm ? 12 : 18), r = p * .36, pu = p * (sm ? 1.7 : 1.45), ru = Math.min(r * 1.35, slot / k * .5);
    const cols = secs.map((s) => { const v = acts.filter((a) => a.g === s.g); return { s, up: v.filter((a) => a.date), dn: v.filter((a) => !a.date) }; }), rows = (n) => Math.ceil(n / k);
    const sky = Math.max(sm ? 84 : 112, Math.max(...cols.map((c) => rows(c.up.length))) * pu + 38), deep = Math.max(...cols.map((c) => rows(c.dn.length))) * p, isz = Math.min(slot * .84, 24), H = Math.round(sky + 18 + deep + isz + 22);
    const grad = (id, st) => sv('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, ...st.map(([o, c]) => sv('stop', { offset: o, class: c }))), wave = Array.from({ length: Math.ceil(W / 14) + 2 }, (_, i) => `${i ? 'L' : 'M'}${i * 14} ${(sky + Math.sin(i * .75) * 1.8).toFixed(1)}`).join('');
    marks = []; const up = sv('g'), dn = sv('g'), ic = sv('g', { class: 'gic' });
    cols.forEach((c, g) => { const x0 = pad + slot * (g + .5);
      c.up.forEach((a, i) => { const inRow = Math.min(k, c.up.length - Math.floor(i / k) * k), x = x0 + (i % k - (inRow - 1) / 2) * p * 1.3 + Math.sin(i * 2.4) * p * .3, y = sky - 12 - (Math.floor(i / k) + .5) * pu - (i % k) * pu / k, n = sv('g', {}, sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: (ru * 2.1).toFixed(2), class: 'halo' }), sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: ru.toFixed(2), class: 'up0' })); up.append(n); marks.push({ a, x, y, r: ru, n }); });
      c.dn.forEach((a, i) => { const x = x0 + (i % k - (k - 1) / 2) * p, y = sky + 14 + (Math.floor(i / k) + .5) * p, n = sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: r.toFixed(2), class: 'dn0' }); dn.append(n); marks.push({ a, x, y, r, n }); });
      ic.append(sv('use', { href: '#' + c.s.icon, x: (x0 - isz / 2).toFixed(1), y: (H - isz - 10).toFixed(1), width: isz.toFixed(1), height: isz.toFixed(1) })); });
    ring = sv('circle', { class: 'hl', r: 0 });
    wlb.replaceChildren(sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' }, sv('defs', {}, grad('wlS', [[0, 's0'], [1, 's1']]), grad('wlW', [[0, 'w0'], [1, 'w1']])), sv('rect', { width: W, height: sky + 4, fill: 'url(#wlS)' }), up, sv('path', { d: `${wave}V${H}H0Z`, fill: 'url(#wlW)', class: 'wv' }), dn, ic, label(W - pad - 6, 30, `ลงวันและห้องแล้ว ${acts.filter((a) => a.date).length}`, 'tx0'), label(W - pad - 6, H - isz - 26, `รอประกาศ ${acts.filter((a) => !a.date).length}`, 'tx1'), ring));
    if (!risen) marks.filter((m) => m.a.date).forEach((m) => { m.n.style.opacity = 0; }); pick = -1;
  }
  function riseUp() { if (risen) return; risen = true; marks.filter((m) => m.a.date).forEach((m, i) => { m.n.style.opacity = ''; anim(m.n, [{ transform: 'translateY(54px)', opacity: 0 }, { transform: 'translateY(26px)', opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], { duration: 1500, delay: 350 + i * 120, fill: 'backwards', easing: 'cubic-bezier(.2,.7,.2,1)' }); }); }
  function choose(i) {
    const m = marks[i]; if (!m || i === pick) return; pick = i; ring.setAttribute('cx', m.x); ring.setAttribute('cy', m.y); ring.setAttribute('r', m.r + 3.5);
    wlc.replaceChildren(el('span', {}, el('b', { text: `${m.a.name} ${m.a.lv}` }), ' ' + G.get(m.a.g).name), m.a.date ? el('span', { class: 'set', text: `พ. 20 ม.ค. 9.00 น. ห้อง ${m.a.r}` }) : el('span', { text: 'รอประกาศวันและห้อง' }), el('button', { type: 'button', class: 'tx', on: { click: () => openAt(m.a) } }, 'เปิดรายละเอียด', icon('i-right')));
  }
  const near = (e) => { const r = wlb.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let b = -1, d = 1e9; marks.forEach((m, i) => { const q = (m.x - x) ** 2 + (m.y - y) ** 2; if (q < d) { d = q; b = i; } }); return d < 900 ? b : -1; };
  const openAt = (a) => { if (wide.matches) { reset(); S.g = a.g; S.max = 60; apply(); $('#find').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); } open(a.id); };
  wl.hidden = false; wlb.tabIndex = 0; wlb.setAttribute('role', 'group'); wlb.setAttribute('aria-label', `แผนภาพ ${acts.length} รายการ ลงวันและห้องแล้ว ${acts.filter((a) => a.date).length} รายการ ใช้ปุ่มลูกศรซ้ายขวาเลื่อนดูทีละรายการ`);
  new ResizeObserver(drawWater).observe(wlb); drawWater(); watch(wl); onSee.push((n) => { if (n === wl) riseUp(); });
  wlb.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') choose(near(e)); }); wlb.addEventListener('click', (e) => choose(near(e)));
  wlb.addEventListener('keydown', (e) => { const s = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (s) { e.preventDefault(); choose((Math.max(pick, s > 0 ? -1 : 0) + s + marks.length) % marks.length); } if (e.key === 'Enter' && pick >= 0) openAt(marks[pick].a); });

  /* ---------- พิมพ์ป้ายหน้าห้อง ---------- */
  const bSign = $('#bSign'), signs = $('#signs'); bSign.hidden = false;
  bSign.onclick = () => { if (inLine) { outside('#days'); return; }
    signs.replaceChildren(...acts.filter((a) => a.date).sort((a, b) => a.r.localeCompare(b.r)).map((a) => el('section', { class: 'sign' }, el('p', { text: 'งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 · สพม. หนองคาย' }), el('b', { text: a.r }), el('h2', { text: a.name }), el('p', { text: `${G.get(a.g).name} ${a.lv} · รหัส ${a.id}` }), el('strong', { text: whenText(a) }), el('small', { text: 'ข้อมูลจากเว็บทางการ ณ 30 ธ.ค. 2569 ตรวจวันและห้องอีกครั้งก่อนติดป้าย' }))));
    signs.hidden = false; root.classList.add('printsign'); addEventListener('afterprint', () => { root.classList.remove('printsign'); signs.hidden = true; signs.replaceChildren(); }, { once: true }); print();
  };

  /* ---------- ตัวเลขและโรงเรียน ---------- */
  onSee.push((n) => { if (calm.matches || !n.matches('.nums')) return; $$('[data-n]', n).forEach((d) => { const end = d.textContent, to = +end.replace(/\D/g, ''), t0 = performance.now(); d.style.minWidth = d.offsetWidth + 'px'; (function f(t) { const k = Math.min(1, (t - t0) / 1300), v = Math.round(to * (1 - (1 - k) ** 4)); d.textContent = k < 1 ? v.toLocaleString('en-US') : end; if (k < 1) requestAnimationFrame(f); })(t0); }); });
  const schS = $('#schS'), schN = $$('#nums dd'), whole = schN.map((n) => n.textContent), wholeB = $('#schB').textContent;
  schS.append(...schools.map((x, i) => el('option', { value: i, text: x.name }))); $('#pick').hidden = false;
  function school(i, move) {
    const x = schools[i], nums = x ? [x.t, x.s, x.k].map(String) : whole; $('#schA').textContent = x ? `โรงเรียน${x.name} · กลุ่ม ${x.g}` : 'ทั้งเขต'; schN.forEach((n, j) => { n.style.minWidth = ''; n.textContent = nums[j]; });
    $('#schB').textContent = !x ? wholeB : (x.t ? 'ข้อมูลในเว็บทางการ ณ 30 ธ.ค. 2569' : 'ยังไม่พบทีมในเว็บทางการ ณ 30 ธ.ค. 2569') + (phase(Date.now()) === 1 ? ' เพิ่มทีมและแก้ชื่อได้ถึง 4 ม.ค. ก่อน 16.30 น.' : '');
    if (move) anim($('#nums'), [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 300 });
  }
  schS.onchange = () => { school(schS.value === '' ? -1 : +schS.value, true); store.set('art74_school', schS.value === '' ? '' : schools[+schS.value].name); };
  { const i = schools.findIndex((x) => x.name === store.get('art74_school')); if (i >= 0) { schS.value = i; school(i); } }

  /* ---------- จอใหญ่หน้างาน (โปรเจกเตอร์/ทีวี) ---------- */
  let tvT, tvS, tvK, tvI, lock;
  function openTv(from) {
    const box = el('div', { class: 'tvs' }), c = el('div', { class: 'tvc' }), d = el('div', { class: 'tvd' }), m = el('div', { class: 'tvm' });
    tv.replaceChildren(el('div', { class: 'sky' }), box, el('button', { type: 'button', class: 'tvx', 'aria-label': 'ปิดจอใหญ่', on: { click: () => closeTv() } }, icon('i-x')), el('div', { class: 'tvb' }, el('div', {}, c, d), m, el('div', { class: 'tvq' }, el('img', { src: 'qr.svg', width: 33, height: 33, alt: 'QR เปิดหน้านี้บนมือถือ' }), el('span', { text: 'สแกนเพื่อค้นห้องของคุณ' })), el('p', { class: 'tvf', text: 'งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 · โรงเรียนชุมพลโพนพิสัย · ต้นแบบ ข้อมูล 30 ธ.ค. 2569' })));
    tv.showModal(); if (from !== 'load') { history.pushState({ tv: 1 }, '', '#tv'); tv.requestFullscreen?.().catch(() => {}); } navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    tvS = window.Scene?.mount(box, { night: root.classList.contains('night') });
    const set = acts.filter((a) => a.date); let i = -1, page = 0;
    const list = () => { const t = Date.now(), day = today(t), now = set.filter((a) => a.date === day), src = now.length ? now : set, pages = Math.max(1, Math.ceil(src.length / 4)); const part = src.slice(page * 4, page * 4 + 4); page = (page + 1) % pages; return [el('h2', { text: now.length ? 'รายการวันนี้' : 'ลงห้องแล้ว ' + dShort.format(at(set[0].date + 'T12:00:00')) }), el('ul', {}, part.map((a) => el('li', {}, el('b', { text: `ห้อง ${a.r}` }), el('span', { text: `${a.name.replace('การแข่งขัน', '')} ${a.lv}` }))))]; };
    const count = () => { const t = Date.now(), p = phase(t), days = Math.ceil(((p === 1 ? CLOSE : OPEN) - t) / 864e5); return p === 1 ? [el('h2', { text: `ปิดรับสมัครในอีก ${days} วัน` }), el('p', { class: 'tvd', text: '4 มกราคม 2570 ก่อน 16.30 น.' })] : p === 2 ? [el('h2', { text: `อีก ${days} วัน เจอกันที่โพนพิสัย` }), el('p', { class: 'tvd', text: '20–22 มกราคม 2570' })] : [el('h2', { text: p === 3 ? 'ขอให้สนุกกับการแข่งขัน' : 'ขอบคุณทุกโรงเรียน' }), el('p', { class: 'tvd', text: '20–22 มกราคม 2570' })]; };
    const card = () => [el('h2', { text: 'พกบัตรนักเรียนมาทุกครั้ง' }), el('p', { class: 'tvd', text: 'ใช้แทนบัตรผู้เข้าแข่งขันตลอดงาน' })], deck = [count, list, card, list];
    const next = (step = 1) => { i = (i + step + deck.length) % deck.length; const k = deck[i](); const go = () => { m.replaceChildren(...k); anim(m, [{ opacity: 0, transform: 'translateY(4vh)' }, { opacity: 1, transform: 'none' }], { duration: 620 }); }; const a = m.childElementCount && anim(m, [{ opacity: 1 }, { opacity: 0 }], { duration: 260 }); a ? a.onfinish = go : go(); tvS?.launch(3); };
    let n = 0, hold = false; const tick = () => { const t = Date.now(); c.textContent = hm.format(t).replace(':', '.') + ' น.'; d.textContent = dLong.format(t) + ' ' + fmt({ year: 'numeric' }).format(t).replace(/\D/g, ''); if (!hold && n++ % 9 === 0) next(); }; tick(); tvT = setInterval(tick, 1000);
    tvK = (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { n = 1; next(e.key === 'ArrowRight' ? 1 : -1); } if (e.key === ' ') { e.preventDefault(); hold = !hold; toast(hold ? 'พักจอไว้' : 'เล่นต่อ'); } }; addEventListener('keydown', tvK);
    const wake = () => { tv.classList.remove('idle'); clearTimeout(tvI); tvI = setTimeout(() => tv.classList.add('idle'), 3000); }; tv.onpointermove = wake; wake();
  }
  function closeTv(viaBack) { if (!tv.open) return; clearInterval(tvT); clearTimeout(tvI); removeEventListener('keydown', tvK); tvS?.destroy(); lock?.release().catch(() => {}); lock = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); tv.close(); tv.replaceChildren(); if (!viaBack && history.state?.tv) history.back(); else if (location.hash === '#tv') history.replaceState(null, '', location.pathname + location.search); }
  tv.addEventListener('cancel', (e) => { e.preventDefault(); closeTv(); }); $('#bTv').hidden = false; $('#bTv').onclick = () => inLine ? outside('#tv') : openTv();

  /* ---------- เปิดจากลิงก์ที่ส่งต่อ ---------- */
  const m = /^#a(\d{3,4})$/.exec(location.hash);
  if (m && byId.has(m[1])) { S.g = byId.get(m[1]).g; S.max = 60; apply(); requestAnimationFrame(() => { $('#find').scrollIntoView({ behavior: 'auto' }); open(m[1], wide.matches ? 'load' : 'pop'); }); } else if (/^#my=[\d.]+$/.test(location.hash)) { given = new Set(location.hash.slice(4).split('.').filter((x) => byId.has(x)).slice(0, 60)); if (!given.size) given = null; S.max = 60; apply(); requestAnimationFrame(() => $('#find').scrollIntoView({ behavior: 'auto' })); } else if (location.hash === '#tv') openTv('load'); else if (/^#(g|lv|set|zero|q)=/.test(location.hash)) {
    const h = new URLSearchParams(location.hash.slice(1)), g = +h.get('g'); if (G.has(g)) S.g = g; if (['1', '2'].includes(h.get('lv'))) S.lv = h.get('lv'); S.set = h.has('set'); S.zero = h.has('zero'); S.q = (h.get('q') || '').trim().slice(0, 60); ui.q.value = S.q; S.max = 60; apply(); requestAnimationFrame(() => $('#find').scrollIntoView({ behavior: 'auto' }));
  }
})();
