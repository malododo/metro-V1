/* V14 (SITE-04) : reçoit les alertes envoyées par le serveur et les montre ; un toucher ouvre la bonne page d'OptiGo.
   Rien d'autre : pas de pages gardées ici (l'appli gère elle-même le hors ligne), donc jamais une vieille version. */
const BASE = new URL("./", self.location.href).pathname; // « /app/ »
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch (err) { /* un message illisible : le titre seul (iOS exige une notification à chaque envoi) */ }
  e.waitUntil(self.registration.showNotification(d.title || "OptiGo", { body: d.body || "", tag: d.id || "optigo", icon: BASE + "icon-192.png", data: { url: d.url || "/dashboard" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const path = String((e.notification.data || {}).url || "/dashboard");
  const to = new URL(BASE + path.replace(/^\/+/, ""), self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = all.find((c) => new URL(c.url).pathname.startsWith(BASE));
    if (open) {
      await open.focus();
      open.postMessage({ optigo: "open", url: path });
    } else await self.clients.openWindow(to);
  })());
});
