// Service worker: รับ Web Push แล้วแสดงแจ้งเตือน (ทำงานได้แม้ปิดหน้าเว็บ)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('classkhab-') && k !== CACHE && k !== IMG_CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// ---- ใช้ออฟไลน์: "เน็ตก่อน ถ้าเน็ตไม่มีค่อยใช้ที่เก็บไว้" ----
// ออนไลน์ = ได้ไฟล์ล่าสุดเสมอ (อัปโหลดขึ้น GitHub แล้วเห็นทันที) ออฟไลน์ = เปิดหน้าเว็บและตารางที่เคยโหลดไว้ได้
// เก็บเฉพาะไฟล์ของเว็บเอง + ไลบรารี/ฟอนต์ที่หน้าเว็บใช้; ไม่แตะ API ของ Supabase (ตารางสำรองเก็บใน localStorage ฝั่งหน้าเว็บ) และไม่เก็บหน้าแอดมิน
const CACHE = 'classkhab-v1';
const CDN_HOSTS = ['cdn.tailwindcss.com', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

// ---- รูปจาก Storage (โพสต์/โปรไฟล์/ร้านค้า): จำตามชื่อไฟล์ ไม่ใช่ตามลิงก์ ----
// ลิงก์ชั่วคราวเปลี่ยน token ได้ทุกครั้ง แต่ชื่อไฟล์ไม่ซ้ำและไม่ถูกเขียนทับ เคยโหลดแล้วจึงใช้ของในเครื่องได้เลย (22 ธ.ค. 2569)
// เก็บไม่เกิน 7 วัน / 300 รูป หน้าเว็บล้างให้ตอนออกจากระบบ · ไม่เก็บเอกสารคำร้อง (grade-fix) และ QR ร้าน
const IMG_CACHE = 'classkhab-img-v1', IMG_MAX = 300, IMG_AGE = 7 * 86400e3;
const IMG_PATH = /^\/storage\/v1\/object\/sign\/(social-photos|avatars|market)\/[^/]+$/;
const imgBusy = new Map();   // รูปเดียวกันขอพร้อมกันหลายจุด โหลดครั้งเดียว

async function imgLoad(url, key) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (res.status !== 200) return res;
  const body = await res.blob(), type = res.headers.get('content-type') || body.type;
  const made = () => new Response(body, { headers: { 'content-type': type, 'x-ck-at': String(Date.now()) } });
  if (/^image\//.test(type)) {
    try {
      const cache = await caches.open(IMG_CACHE);
      await cache.put(key, made());
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - IMG_MAX))) await cache.delete(k);
    } catch (e) { /* พื้นที่เต็ม: แสดงรูปได้ตามปกติ แค่ไม่จำ */ }
  }
  return made();
}

async function imgFirst(req, u) {
  const key = u.origin + u.pathname;
  try {
    const hit = await (await caches.open(IMG_CACHE)).match(key);
    if (hit && Date.now() - Number(hit.headers.get('x-ck-at')) < IMG_AGE) return hit;
  } catch (e) { /* เปิดแคชไม่ได้ โหลดตามปกติ */ }
  let p = imgBusy.get(key);
  if (!p) { p = imgLoad(req.url, key).finally(() => imgBusy.delete(key)); imgBusy.set(key, p); }
  return (await p).clone();
}

// เปิดเว็บครั้งแรก ไฟล์โหลดไปก่อน service worker จะคุมหน้า: หน้าเว็บส่งรายชื่อมาให้เก็บ จะได้เปิดออฟไลน์ได้ตั้งแต่ครั้งแรก
const SKIP_PATH = /\/(admin\.html|sw\.js|music\.mp4)$/;
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'precache' || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of event.data.urls.slice(0, 40)) {
      try {
        const u = new URL(url, self.registration.scope), same = u.origin === self.location.origin;
        if ((!same && !CDN_HOSTS.includes(u.hostname)) || (same && SKIP_PATH.test(u.pathname)) || /\.(mp4|webm|mp3)$/.test(u.pathname) || (await cache.match(u.href))) continue;
        const res = await fetch(u.href, same ? {} : { mode: 'no-cors' });
        if (res.status === 200 || res.type === 'opaque') await cache.put(u.href, res);
      } catch (e) { /* ไฟล์นี้เก็บไม่ได้ ข้าม */ }
    }
  })());
});

// เน็ตต่อติดแต่ไม่วิ่ง: ถ้าเคยเก็บไฟล์นี้ไว้ รอไม่เกิน 4 วิแล้วใช้ของเดิม (ของใหม่ยังโหลดต่อและเก็บไว้รอบหน้า)
const NET_WAIT = 4000;
async function networkFirst(req, event) {
  const cache = await caches.open(CACHE);
  let put;
  const net = fetch(req).then((res) => {
    if (res && (res.status === 200 || res.type === 'opaque')) put = cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  event.waitUntil(net.then(() => put, () => {}));
  // หน้าเว็บที่มีพารามิเตอร์ (map.html?tour=1) ใช้ไฟล์หน้าเดียวกันก่อน ไม่มีจริง ๆ ค่อยถอยไปหน้าแรก
  // ลำดับ: ลิงก์ตรงตัว → หน้าเดียวกันแบบไม่มีพารามิเตอร์ → สำเนาที่มีพารามิเตอร์อื่น
  const own = async () => (await cache.match(req)) || (req.mode === 'navigate'
    ? (await cache.match(req.url.split('?')[0])) || (await cache.match(req, { ignoreSearch: true })) : undefined);
  const saved = await own();
  if (saved) return Promise.race([net.catch(() => saved), new Promise((done) => setTimeout(() => done(saved), NET_WAIT))]);
  try {
    return await net;
  } catch (err) {
    const home = req.mode === 'navigate' ? (await cache.match('./')) || (await cache.match('index.html')) : undefined;
    if (home) return home;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.hostname.endsWith('.supabase.co') && IMG_PATH.test(u.pathname)) { event.respondWith(imgFirst(req, u)); return; }
  const same = u.origin === self.location.origin;
  if (!same && !CDN_HOSTS.includes(u.hostname)) return;
  if (same && SKIP_PATH.test(u.pathname)) return;
  event.respondWith(networkFirst(req, event));
});

self.addEventListener('push', (event) => {
  let d = { title: 'ClassKhab', body: '', url: './' };
  try { d = { ...d, ...event.data.json() }; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  event.waitUntil(
    self.registration.showNotification(d.title, {
      body: d.body,
      icon: d.url && String(d.url).indexOf('delivery.html') > -1 ? 'delivery-192.png' : 'icon-192.png',   // งานส่งอาหาร = ไอคอนแอปคนส่ง
      badge: 'icon-192.png',
      vibrate: [400, 150, 400, 150, 700],   // สั่นยาวขึ้นให้รู้ตัว (เสียงกำหนดโดยเครื่อง เว็บเปลี่ยนเสียงเองไม่ได้)
      silent: false,
      requireInteraction: true,             // คอม: แจ้งเตือนค้างจนกดปิด ไม่หายเองใน 5 วิ
      tag: d.tag || 'classkhab',
      renotify: true,
      data: { url: d.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // เปิดหน้าเดียวกับลิงก์ก่อน (แอปคนส่ง delivery.html แยกจากหน้าหลัก) ไม่มีค่อยใช้หน้าที่เปิดอยู่ (เฉพาะลิงก์ของหน้าหลัก)
      const path = new URL(target).pathname;
      // ลิงก์ที่มีพารามิเตอร์ (?hw= ?quiz= ?ss=1 ?gf=1 ?food=1&dlchat= ?chat=) ต้องพาหน้าที่เปิดค้างไปยังลิงก์นั้นด้วย
      // (เดิมแค่ focus แอปที่เปิดค้างอยู่ จึงไม่เปิดการบ้าน/ควิซ/แชตที่แจ้งเตือน · แก้ 14 ธ.ค. 2569)
      const deep = new URL(target).search.length > 1;
      const go = (c) => (deep && c.url !== target && 'navigate' in c
        ? c.focus().then(() => c.navigate(target)).catch(() => c.focus())
        : c.focus());
      for (const c of list) if ('focus' in c && new URL(c.url).pathname === path) return go(c);
      if (!/delivery\.html$/.test(path)) for (const c of list) if ('focus' in c) return go(c);
      return self.clients.openWindow(target);
    })
  );
});
