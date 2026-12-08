// Service worker do Marcaí: guarda a "casca" do app para abrir rápido e permitir instalar.
const VERSAO = 'marcai-v3';
const ARQUIVOS = ['/app.html', '/index.html', '/css/style.css', '/js/config.js', '/js/core.js', '/js/estado.js', '/js/app.js',
  '/js/agenda.js', '/js/cadastros.js', '/js/financeiro.js', '/js/whatsapp.js', '/js/conta.js', '/js/login.js',
  '/icons/icon-192.png', '/icons/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Rede primeiro (dados sempre atualizados); se estiver sem internet, usa a cópia guardada
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(VERSAO).then((cache) => cache.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('/app.html')))
  );
});
