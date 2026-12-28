/// <reference lib="webworker" />
/**
 * Service worker: precached app shell (hashed bundle, styles, fonts), pages network-first with the last copy
 * as offline fallback, and push notifications. Built by scripts/build.ts, which fills in the version and the
 * hashed file list.
 */

declare const self: ServiceWorkerGlobalScope;

/** Filled in by the build. */
declare const __VERSION__: string;
declare const __PRECACHE__: string[];

const SHELL = `lk-shell-${__VERSION__}`;
const PAGES = "lk-pages";
const OFFLINE_PAGES = ["/", "/kalender", "/merkliste", "/benachrichtigungen", "/mehr"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await (await caches.open(SHELL)).addAll(__PRECACHE__);
      // Pages are refreshed on every visit; a failure here must not block the update.
      await (await caches.open(PAGES)).addAll(OFFLINE_PAGES).catch(() => undefined);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== PAGES) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/** Network first; the cached copy (or the start page) when offline. */
async function networkFirst(request: Request): Promise<Response> {
  try {
    const response = await fetch(request);
    if (response.ok) void caches.open(PAGES).then((c) => c.put(request, response.clone()));
    return response;
  } catch {
    return (await caches.match(request, { ignoreSearch: true })) ?? (await caches.match("/")) ?? Response.error();
  }
}

/** Hashed files never change: cache first. */
async function cacheFirst(request: Request): Promise<Response> {
  const hit = await caches.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) void caches.open(SHELL).then((c) => c.put(request, response.clone()));
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (/^\/(admin|oauth|mcp|api)/.test(url.pathname)) return;
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) event.respondWith(cacheFirst(request));
  else if (request.mode === "navigate") event.respondWith(networkFirst(request));
});

interface PushData {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

self.addEventListener("push", (event) => {
  let data: PushData = { title: "LARP-Kalender", body: "", url: "/" };
  try {
    data = { ...data, ...(event.data?.json() as Partial<PushData>) };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  const nav = self.navigator as WorkerNavigator & { setAppBadge?: () => Promise<void> };
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: data.tag,
        data: { url: data.url },
        lang: "de",
      }),
      data.tag === "test" ? undefined : nav.setAppBadge?.().catch(() => undefined),
      // Open windows refresh right away.
      self.clients.matchAll({ type: "window" }).then((list) => list.forEach((c) => c.postMessage({ type: "push", title: data.title }))),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data as { url?: string } | null)?.url ?? "/", self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const client = list.find((c) => c.focused) ?? list[0];
      if (!client) return self.clients.openWindow(url.href);
      // Navigate inside the running app (keeps its state, no reload).
      client.postMessage({ type: "navigate", url: url.pathname + url.search });
      return client.focus();
    }),
  );
});

export {};
