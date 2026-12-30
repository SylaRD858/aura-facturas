'use strict';
// Solo para los avisos del teléfono. No guarda páginas ni datos.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let a = { titulo: 'Aura Facturas', texto: 'Hay algo para atender. Abre la app para verlo.', url: '/' }; try { const r = await fetch('/api/avisos', { cache: 'no-store' }); if (r.ok) a = await r.json(); } catch { /* sin red */ }
  await self.registration.showNotification(a.titulo, { body: a.texto, icon: '/logo.png', data: a.url, tag: 'hoy' });
})()));
self.addEventListener('notificationclick', (e) => { e.notification.close(); const u = new URL(e.notification.data || '/', location.origin).href; e.waitUntil(clients.matchAll({ type: 'window' }).then((l) => { const c = l.find((x) => x.url.startsWith(location.origin)); return c ? c.focus() : clients.openWindow(u); })); });
