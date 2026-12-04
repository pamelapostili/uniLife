/*
 * Service worker de UniLife.
 *
 * Estrategias de caché:
 *  - Páginas (navegación): primero red; sin conexión se usa la última versión
 *    guardada de la app y, si no hay, la página offline.html.
 *  - Código de la app (/_expo/static, /assets): primero caché. Los nombres
 *    llevan hash, así que nunca quedan desactualizados.
 *  - Imágenes (avatares, fotos de chat): se muestran desde caché y se
 *    actualizan en segundo plano.
 *  - API de Supabase: solo se guarda la lectura pública del catálogo de
 *    convenios de Empleo. Login, perfiles, favoritos, chats y realtime no.
 *
 * Al cambiar algo de este archivo, sube VERSION para que los usuarios reciban
 * el aviso de "nueva versión disponible".
 */
const VERSION = "v2";
const SHELL_CACHE = `unilife-shell-${VERSION}`;
const STATIC_CACHE = `unilife-static-${VERSION}`;
const IMAGE_CACHE = `unilife-img-${VERSION}`;
const EMPLOYMENT_CACHE = `unilife-empleo-${VERSION}`;
const MAX_IMAGES = 150;

const SHELL = [
  "/",
  "/offline.html",
  "/manifest.json",
  "/favicon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  const keep = [SHELL_CACHE, STATIC_CACHE, IMAGE_CACHE, EMPLOYMENT_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// La app manda este mensaje cuando el usuario toca "Actualizar".
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    // Es una SPA: todas las rutas devuelven el mismo index.html.
    if (response.ok) cache.put("/", response.clone());
    return response;
  } catch {
    return (await cache.match("/")) || (await cache.match("/offline.html"));
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(cacheName)).put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok || response.type === "opaque") {
        cache.put(request, response.clone());
        trimCache(cacheName, MAX_IMAGES);
      }
      return response;
    })
    .catch(() => cached);
  return cached || network;
}

async function networkFirstCatalog(request) {
  const cache = await caches.open(EMPLOYMENT_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/_expo/static/") || url.pathname.startsWith("/assets/")) {
      event.respondWith(cacheFirst(request, STATIC_CACHE));
    } else if (url.pathname !== "/sw.js") {
      event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
    }
    return;
  }

  // Imágenes externas: avatares (dicebear) y fotos guardadas en Supabase Storage.
  const isEmploymentCatalog = url.hostname.endsWith(".supabase.co")
    && url.pathname === "/rest/v1/convenios";
  if (isEmploymentCatalog) {
    event.respondWith(networkFirstCatalog(request));
    return;
  }

  const isImage = request.destination === "image";
  const isStorage = url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/public/");
  if (isImage || isStorage) {
    event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE));
  }
  // Todo lo demás (API, login, realtime) va directo a la red.
});

// Notificaciones push enviadas desde un servidor (Web Push).
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "UniLife", {
      body: data.body || "Tienes una novedad",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag,
      data: { url: data.url || "/" },
    })
  );
});

// Al tocar una notificación se abre (o se enfoca) la app en la pantalla indicada.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
