importScripts('/js/config.js');
importScripts('/js/db.js');

const CACHE = 'todo-pwa-v2';

const APP_SHELL = [
  '/',
  '/index.html',
  '/offline.html',
  '/css/styles.css',
  '/js/config.js',
  '/js/db.js',
  '/js/camara.js',
  '/js/notificaciones.js',
  '/js/app.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const peticion = event.request;
  if (peticion.method !== 'GET') return;
  if (peticion.url.startsWith(FIREBASE_URL.replace(/\/$/, ''))) return;

  if (peticion.mode === 'navigate') {
    event.respondWith(
      fetch(peticion)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((cache) => cache.put(peticion, copia));
          return resp;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/offline.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(peticion).then((cached) => {
      if (cached) return cached;
      return fetch(peticion).then((resp) => {
        if (resp.ok && peticion.url.startsWith(self.location.origin)) {
          const copia = resp.clone();
          caches.open(CACHE).then((cache) => cache.put(peticion, copia));
        }
        return resp;
      });
    })
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag !== 'sync-tareas') return;
  event.waitUntil(
    sincronizarCola().then((enviadas) => {
      if (enviadas > 0) {
        self.registration.showNotification('Tareas sincronizadas', {
          body: enviadas + ' cambio(s) enviados a la nube al recuperar la conexión.',
          icon: '/icons/icon-192.png',
          tag: 'firstpwa'
        }).catch(() => {});
      }
      return self.clients.matchAll().then((clientes) =>
        clientes.forEach((c) => c.postMessage({ tipo: 'sync-completo', enviadas }))
      );
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientes) => {
      const abierto = clientes.find((c) => 'focus' in c);
      if (abierto) return abierto.focus();
      return self.clients.openWindow(destino);
    })
  );
});
