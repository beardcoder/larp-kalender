/**
 * Browser entry: reads the data the page was rendered with and hydrates the app over the server's markup. Then the
 * app-wide side effects: theme, bookmark sync, notices, live refresh, service worker.
 */

import { hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.tsx";
import { toast } from "./components/Toasts.tsx";
import { initData, refresh, startFavoriteSync, type Boot } from "./lib/data.ts";
import { startNotices } from "./lib/notices.ts";
import { startPushSync } from "./lib/push.ts";
import { navigate } from "./lib/router.ts";
import { $theme, applyTheme } from "./lib/state.ts";
import { watchViewport } from "./lib/viewport.ts";

const bootEl = document.getElementById("boot");
const boot = JSON.parse(bootEl?.textContent || "{}") as Boot;

initData(boot);
hydrateRoot(
  document.getElementById("app")!,
  // Taps answer at once: navigations are not deferred as React transitions.
  <BrowserRouter useTransitions={false}>
    <App data={boot} />
  </BrowserRouter>,
);
document.documentElement.classList.add("is-ready");
watchViewport();

const theme = () => applyTheme($theme.get());
theme();
$theme.subscribe(theme);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
startFavoriteSync();
startNotices();

/* ---------- live: the server hints that events or activity changed ---------- */

let source: EventSource | null = null;
let wasOpen = false;
const reload = () => void refresh();

function openLive(): void {
  if (source) return;
  source = new EventSource("/api/live");
  source.addEventListener("events", reload);
  source.addEventListener("activity", reload);
  // A reconnect may have missed hints: refresh once it is back.
  source.addEventListener("open", () => (wasOpen ? reload() : (wasOpen = true)));
}

function closeLive(): void {
  source?.close();
  source = null;
}

document.addEventListener("visibilitychange", () => (document.visibilityState === "visible" ? openLive() : closeLive()));
addEventListener("online", reload);
if (document.visibilityState === "visible") openLive();

/* ---------- service worker: offline shell, push, notification taps ---------- */

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then(() => startPushSync())
    .catch((err) => console.warn("Service worker registration failed", err));
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data as { type?: string; url?: string; title?: string } | null;
    if (msg?.type === "push") {
      reload();
      if (msg.title) toast(msg.title);
    } else if (msg?.type === "navigate" && msg.url?.startsWith("/")) navigate(msg.url);
  });
}

/* ---------- launches: shortcuts and shared links reach the running app ---------- */

interface LaunchQueue {
  setConsumer(consumer: (params: { targetURL?: string }) => void): void;
}

const startedAt = performance.now();
(window as Window & { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(({ targetURL }) => {
  // The launch that opened this page arrives here as well.
  if (!targetURL || performance.now() - startedAt < 1500) return;
  const url = new URL(targetURL);
  // The app's icon only brings the app back, on the screen it was left on.
  if (url.origin === location.origin && !url.searchParams.has("source")) navigate(url.pathname + url.search);
});
