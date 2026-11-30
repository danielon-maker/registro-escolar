/* Service worker: guarda la app en el teléfono para que abra sin internet.
 * - Archivos de la app: primero intenta la red (así siempre tienes la versión nueva) y si no hay señal usa la copia guardada.
 * - Librerías externas (PDF, Excel): se guardan la primera vez y después se usan de la copia.
 * - Las llamadas al servidor (Apps Script) no pasan por aquí: de esas se encarga offline.js.
 */
var CACHE = 'registro-escolar-v1';
var APP = ['./', 'index.html', 'styles.css', 'config.js', 'calc.js', 'pegado.js', 'graficas.js', 'offline.js', 'app.js',
  'aviso-privacidad.html', 'manifest.webmanifest', 'icon.svg'];
var LIBRERIAS = [
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(APP).then(function () {
      // Las librerías se intentan guardar, pero si alguna falla no detiene la instalación
      return Promise.all(LIBRERIAS.map(function (u) { return c.add(u).catch(function () {}); }));
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    // Red primero; si no hay, la copia guardada
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) { var copia = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copia); }); }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) {
        return r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error());
      });
    }));
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    // Copia guardada primero
    e.respondWith(caches.match(req).then(function (r) {
      return r || fetch(req).then(function (res) {
        if (res && res.ok) { var copia = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copia); }); }
        return res;
      });
    }));
  }
});
