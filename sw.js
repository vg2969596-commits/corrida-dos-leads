// Recebe as notificações mesmo com o app fechado.
// Não guarda páginas em cache, para ninguém ficar preso em versão antiga.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (evento) => evento.waitUntil(self.clients.claim()));

self.addEventListener("push", (evento) => {
  const aviso = evento.data?.json() ?? {};
  evento.waitUntil(
    self.registration.showNotification(aviso.titulo ?? "Corrida dos Leads", {
      body: aviso.texto ?? "Confira a meta da equipe.",
      icon: "icons/icon-192.png",
      badge: "icons/aviso-96.png",
      tag: "meta",
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  evento.waitUntil(
    self.clients.matchAll({ type: "window" }).then((janelas) => {
      const aberta = janelas.find((j) => j.url.startsWith(self.registration.scope));
      return aberta ? aberta.focus() : self.clients.openWindow(self.registration.scope);
    }),
  );
});
