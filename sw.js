// Service worker: дозволяє встановити додаток на телефон і швидко відкривати його.
// Сюди ж у наступному етапі додаються пуш-сповіщення (подія 'push').
const CACHE = 'alimat-v40';
const ASSETS = ['./', 'index.html', 'css/app.css', 'config.js', 'icon.svg', 'js/core.js', 'js/demo-api.js', 'js/supa-api.js', 'js/app.js', 'js/library.js', 'js/accounts.js', 'js/connect2.js', 'js/housing.js', 'js/i18n/v2.js', 'js/pay.js', 'js/i18n/pay.js', 'js/costs.js', 'js/i18n/costs.js', 'js/security.js', 'js/partners.js', 'js/i18n/partners.js', 'js/hrcomp.js', 'js/i18n/hrcomp.js', 'js/recruit.js', 'js/i18n/recruit.js', 'logo.webp',
  'js/i18n/uk.js', 'js/i18n/pl.js', 'js/i18n/en.js', 'js/i18n/ru.js', 'js/i18n/es.js', 'js/i18n/ro.js', 'js/i18n/ne.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;     // дані Supabase — завжди з мережі
  // сторінку завжди перевіряємо на сервері (без кешу браузера), щоб нова версія підхоплювалася одразу
  const fresh = e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('.html') || u.pathname.endsWith('config.js');
  e.respondWith((fresh ? fetch(u.href, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request)).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
