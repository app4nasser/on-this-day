// في مثل هذا اليوم — Service Worker: العمل بدون إنترنت + إشعارات الذكريات
// عند تعديل أي ملف في التطبيق غيّر رقم الإصدار هنا ليتحدث عند المستخدمين
const VERSION = 'otd-web-v3';
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png',
  './fonts/Tajawal-Regular.ttf',
  './fonts/Tajawal-Medium.ttf',
  './fonts/Tajawal-Bold.ttf',
  './fonts/Tajawal-ExtraBold.ttf',
  './fonts/Amiri-Bold.ttf'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // صفحة التطبيق: من الإنترنت إن توفر (لأخذ آخر نسخة) وإلا من الذاكرة
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
        (await caches.open(VERSION)).put('./index.html', res.clone());
        return res;
      } catch (e) {
        return (await caches.match('./index.html')) || (await caches.match('./'));
      }
    })());
    return;
  }

  // باقي الملفات: من الذاكرة أولاً
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
      return res;
    } catch (e) {
      return new Response('', { status: 504 });
    }
  })());
});

/* ---------------- إشعارات الذكريات ---------------- */
// يقرأ ملخصاً صغيراً (اليوم ← السنوات) يحفظه التطبيق — بدون أي صور
function idbGet(key) {
  return new Promise(resolve => {
    const r = indexedDB.open('otd', 3);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
    r.onerror = () => resolve(undefined);
    r.onsuccess = () => {
      try {
        const g = r.result.transaction('kv', 'readonly').objectStore('kv').get(key);
        g.onsuccess = () => resolve(g.result);
        g.onerror = () => resolve(undefined);
      } catch (e) { resolve(undefined); }
    };
  });
}
function idbSet(key, val) {
  return new Promise(resolve => {
    const r = indexedDB.open('otd', 3);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
    r.onerror = () => resolve();
    r.onsuccess = () => {
      try {
        const t = r.result.transaction('kv', 'readwrite');
        t.objectStore('kv').put(val, key);
        t.oncomplete = () => resolve();
        t.onerror = () => resolve();
      } catch (e) { resolve(); }
    };
  });
}

async function checkMemories() {
  if (self.Notification && Notification.permission !== 'granted') return;
  if ((await idbGet('notify')) === false) return;
  const now = new Date();
  const h = now.getHours();
  const slot = h >= 18 ? 2 : h >= 12 ? 1 : h >= 8 ? 0 : -1;   // ٨ صباحاً · ١٢ ظهراً · ٦ مساءً
  if (slot < 0) return;
  const stamp = now.toDateString() + '#' + slot;
  if ((await idbGet('lastNotified')) === stamp) return;
  const idx = (await idbGet('memIndex')) || {};
  const years = (idx[(now.getMonth() + 1) + '-' + now.getDate()] || []).filter(y => y < now.getFullYear());
  if (!years.length) return;
  const texts = ['صباح الخير ☀️ توجد ذكريات في مثل هذا اليوم', 'اطلع على ذكرياتك في مثل هذا اليوم 📸', 'ذكرياتك من السنوات الماضية بانتظارك ✨'];
  await self.registration.showNotification('في مثل هذا اليوم', {
    body: texts[slot],
    icon: './icons/icon-192.png',
    badge: './icons/favicon.png',
    tag: 'otd-memories',
    lang: 'ar',
    dir: 'rtl'
  });
  await idbSet('lastNotified', stamp);
}

self.addEventListener('periodicsync', event => {
  if (event.tag === 'otd-memories') event.waitUntil(checkMemories());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('./');
  })());
});
