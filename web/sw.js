// The build injects the complete file list and a content-derived release ID.
const prefix = "gb-rust|" + self.registration.scope + "|";
const cacheName = prefix + release;
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const requests = Object.entries(assets).map(
        ([path, hash]) =>
          new Request(new URL(path, self.registration.scope), {
            integrity: "sha256-" + hash,
            cache: "reload",
            redirect: "error",
          }),
      );
      await cache.addAll(requests);
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    !url.href.startsWith(self.registration.scope)
  )
    return;
  const path =
    url.href.slice(self.registration.scope.length).split("?")[0] ||
    "index.html";
  if (!Object.hasOwn(assets, path)) return;
  event.respondWith(
    caches
      .open(cacheName)
      .then(
        async (c) =>
          (await c.match(new URL(path, self.registration.scope))) ||
          Response.error(),
      ),
  );
});
