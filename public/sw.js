/* Service Worker fuer Browser-Benachrichtigungen des Panels. Zeigt Push-Meldungen an
 * und oeffnet beim Klick das Panel. Keine Zwischenspeicherung, kein Offline-Betrieb. */

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "TwitchPanel", {
      body: data.body || "",
      icon: "/favicon.ico",
      // Gleiche Meldungen ersetzen sich, statt den Bildschirm zu fluten.
      tag: data.tag || "twitchpanel-alert",
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/inbox" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/inbox", self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
