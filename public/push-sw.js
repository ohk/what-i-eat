// Custom push handling, imported into the generated Workbox service worker
// via `workbox.importScripts` in vite.config.ts.

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { title: "What I Eat", body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "What I Eat";
  const options = {
    body: payload.body || "Time to log your meal.",
    icon: "/icon.svg",
    badge: "/icon.svg",
    data: { url: payload.url || "/meals" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/meals";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            client.navigate(url);
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(url);
        }
      }),
  );
});
