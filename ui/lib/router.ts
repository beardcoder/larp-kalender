/**
 * Navigation like a native app: four tab roots (list, calendar, bookmarks, more) and a stack of pushed screens
 * (event detail, notifications, settings pages) on top. The stack lives in `history.state`, so browser back,
 * Android's back button and reloads all keep working; transitions know whether they push, pop or switch tabs.
 */

import { signal } from "hono/jsx/signal";
import { isBrowser, update } from "./store.ts";

export type TabName = "list" | "calendar" | "favorites" | "more";
export type RouteName = TabName | "notifications" | "suggest" | "detail" | "account" | "subscribe" | "push" | "export" | "notfound";

export interface Route {
  name: RouteName;
  url: string;
  slug?: string;
  month?: string;
  onlyNew?: boolean;
}

export const TABS: { name: TabName; path: string; label: string }[] = [
  { name: "list", path: "/", label: "Termine" },
  { name: "calendar", path: "/kalender", label: "Kalender" },
  { name: "favorites", path: "/merkliste", label: "Merkliste" },
  { name: "more", path: "/mehr", label: "Mehr" },
];

const LAYERS: Record<string, RouteName> = {
  "/benachrichtigungen": "notifications",
  "/vorschlagen": "suggest",
  "/mehr/konto": "account",
  "/mehr/abo": "subscribe",
  "/mehr/benachrichtigungen": "push",
  "/mehr/export": "export",
};

export function parse(url: string): Route {
  const u = new URL(url, "http://app");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  const tab = TABS.find((t) => t.path === path);
  if (tab) {
    const month = u.searchParams.get("monat");
    return {
      name: tab.name,
      url,
      month: month && /^\d{4}-\d{2}$/.test(month) ? month : undefined,
      onlyNew: u.searchParams.get("neu") === "1",
    };
  }
  const detail = /^\/termin\/([^/]+)$/.exec(path);
  if (detail) return { name: "detail", url, slug: decodeURIComponent(detail[1]!) };
  return { name: LAYERS[path] ?? "notfound", url };
}

export const isTab = (name: RouteName): name is TabName => TABS.some((t) => t.name === name);

/** Titles used for back buttons and the document title. */
export const TITLES: Record<RouteName, string> = {
  list: "Termine",
  calendar: "Kalender",
  favorites: "Merkliste",
  more: "Mehr",
  notifications: "Mitteilungen",
  suggest: "Vorschlagen",
  detail: "Termin",
  account: "Konto",
  subscribe: "Abonnieren",
  push: "Benachrichtigungen",
  export: "Export",
  notfound: "Nicht gefunden",
};

export interface NavState {
  root: string;
  layers: string[];
}

export interface Transition {
  kind: "push" | "pop" | "tab" | "replace" | "none";
  animate: boolean;
  /** Screens that left the stack (kept on screen for the exit animation). */
  popped: string[];
}

export interface Nav {
  state: NavState;
  transition: Transition;
  seq: number;
}

/** Stack for a URL opened directly (link, reload, notification). */
export function stateFromUrl(url: string): NavState {
  const route = parse(url);
  if (isTab(route.name)) return { root: url, layers: [] };
  return { root: url.startsWith("/mehr/") ? "/mehr" : "/", layers: [url] };
}

export const topUrl = (s: NavState) => s.layers.at(-1) ?? s.root;

export const $nav = signal<Nav>({ state: { root: "/", layers: [] }, transition: { kind: "none", animate: false, popped: [] }, seq: 0 });

/** Wide screens show the event detail next to the list (split view) instead of on top of it. */
export const wideQuery = isBrowser ? matchMedia("(min-width: 1100px)") : null;
export const $wide = signal(wideQuery?.matches ?? false);
wideQuery?.addEventListener("change", (e) => ($wide.value = e.matches));

/** Taps on the active tab: scroll that screen to the top. */
export const $scrollTop = signal({ tab: "" as TabName | "", n: 0 });

interface HistoryState extends NavState {
  lk: 1;
  /** Number of app entries before this one (0 = opened from outside). */
  idx: number;
}

const readHistory = (): HistoryState | null => {
  const s = history.state as HistoryState | null;
  return s?.lk === 1 && typeof s.root === "string" && Array.isArray(s.layers) ? s : null;
};

let idx = 0;
let selfBack = false;
let skipNextAnimation = false;

/** iOS Safari (not installed) animates its own back swipe; a second animation on top would look broken. */
const systemSwipesBack = () =>
  isBrowser && /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches;

const reduced = () => isBrowser && matchMedia("(prefers-reduced-motion: reduce)").matches;

function classify(prev: NavState, next: NavState): Omit<Transition, "animate"> {
  if (prev.root !== next.root && parse(prev.root).name !== parse(next.root).name) return { kind: "tab", popped: [] };
  const common = prev.layers.findIndex((l, i) => next.layers[i] !== l);
  const shared = common === -1 ? prev.layers.length : common;
  if (next.layers.length > prev.layers.length && shared === prev.layers.length) return { kind: "push", popped: [] };
  if (next.layers.length < prev.layers.length && shared === next.layers.length) return { kind: "pop", popped: prev.layers.slice(shared) };
  return { kind: "replace", popped: [] };
}

function commit(next: NavState, mode: "push" | "replace", animate = true): void {
  const prev = $nav.peek();
  const t = classify(prev.state, next);
  if (mode === "push") history.pushState({ lk: 1, idx: ++idx, ...next } satisfies HistoryState, "", topUrl(next));
  else history.replaceState({ lk: 1, idx, ...next } satisfies HistoryState, "", topUrl(next));
  $nav.value = { state: next, transition: { ...t, animate: animate && !reduced() }, seq: prev.seq + 1 };
}

/** Opens a URL inside the app: switches tabs, pushes screens, replaces the month of the calendar etc. */
export function navigate(url: string, opts: { replace?: boolean } = {}): void {
  const hashLayer = legacyHash(url);
  if (hashLayer) url = hashLayer;
  const { state } = $nav.peek();
  const route = parse(url);
  if (isTab(route.name)) {
    const current = parse(state.root);
    if (current.name === route.name && !state.layers.length) {
      // Same tab, other parameters (month, ?neu=1): no new history entry.
      if (url === state.root) return update($scrollTop, (s) => ({ tab: route.name as TabName, n: s.n + 1 }));
      return commit({ root: url, layers: [] }, "replace");
    }
    if (current.name === route.name) return commit({ root: url, layers: [] }, "replace");
    return commit({ root: url, layers: [] }, opts.replace ? "replace" : "push");
  }
  if (url === topUrl(state)) return;
  const top = state.layers.at(-1);
  const topIsDetail = !!top && parse(top).name === "detail";
  if ($wide.peek() && topIsDetail) {
    // Split view: another event replaces the one beside the list; other screens close it first.
    if (route.name === "detail") return commit({ root: state.root, layers: [...state.layers.slice(0, -1), url] }, "replace");
    return commit({ root: state.root, layers: [...state.layers.slice(0, -1), url] }, "push");
  }
  if (opts.replace) return commit({ root: state.root, layers: [...state.layers.slice(0, -1), url] }, "replace");
  commit({ root: state.root, layers: [...state.layers, url] }, "push");
}

/** Leaves the top screen. `animate: false` when a swipe gesture already animated it away. */
export function back(opts: { animate?: boolean; from?: string } = {}): void {
  const { state } = $nav.peek();
  if (!state.layers.length) return;
  // Split view: a screen in the main lane goes back while an event is open beside it; both close.
  const at = opts.from ? state.layers.lastIndexOf(opts.from) : -1;
  if (at >= 0 && at < state.layers.length - 1) return commit({ root: state.root, layers: state.layers.slice(0, at) }, "replace", opts.animate !== false);
  const h = readHistory();
  if (h && h.idx > 0) {
    // The screen below was opened inside the app: a real history step back keeps forward/back consistent.
    selfBack = true;
    skipNextAnimation = opts.animate === false;
    history.back();
    return;
  }
  commit({ root: state.root, layers: state.layers.slice(0, -1) }, "replace", opts.animate !== false);
}

/** Tab bar: switch tabs, or on the active tab go back to its root and then to the top. */
export function openTab(tab: TabName): void {
  const { state } = $nav.peek();
  const path = TABS.find((t) => t.name === tab)!.path;
  if (parse(state.root).name === tab) {
    if (state.layers.length) return commit({ root: state.root, layers: [] }, "replace");
    return update($scrollTop, (s) => ({ tab, n: s.n + 1 }));
  }
  // Each tab remembers its last URL (e.g. the calendar month).
  commit({ root: lastRoots.get(tab) ?? path, layers: [] }, "push");
}

const lastRoots = new Map<TabName, string>();
if (isBrowser)
  $nav.subscribe((nav) => {
    lastRoots.set(parse(nav.state.root).name as TabName, nav.state.root);
  });

/** Old links to sections of the "Mehr" page. */
function legacyHash(url: string): string | null {
  const [path, hash] = url.split("#");
  if (path !== "/mehr" || !hash) return null;
  return { konto: "/mehr/konto", benachrichtigungen: "/mehr/benachrichtigungen", abonnieren: "/mehr/abo" }[hash] ?? null;
}

/** Handlers that may claim a popstate before the router sees it (overlays). */
export const popInterceptors: (() => boolean)[] = [];

export function initRouter(): void {
  const here = location.pathname + location.search;
  const legacy = legacyHash(here + location.hash);
  const existing = readHistory();
  const state = legacy ? stateFromUrl(legacy) : existing && topUrl(existing) === here ? existing : stateFromUrl(here);
  idx = existing && !legacy ? existing.idx : 0;
  history.replaceState({ lk: 1, idx, ...state } satisfies HistoryState, "", topUrl(state));
  $nav.value = { state: { root: state.root, layers: state.layers }, transition: { kind: "none", animate: false, popped: [] }, seq: 1 };

  window.addEventListener("popstate", () => {
    // An open sheet or menu consumes the back step (Android back button, browser back).
    if (popInterceptors.some((fn) => fn())) return;
    const h = readHistory();
    const next: NavState = h ? { root: h.root, layers: h.layers } : stateFromUrl(location.pathname + location.search);
    idx = h?.idx ?? 0;
    const prev = $nav.peek();
    const t = classify(prev.state, next);
    const animate = !skipNextAnimation && (selfBack || !systemSwipesBack()) && !reduced();
    selfBack = false;
    skipNextAnimation = false;
    $nav.value = { state: next, transition: { ...t, animate }, seq: prev.seq + 1 };
  });

  // Internal links navigate inside the app.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || "native" in a.dataset) return;
    const href = a.getAttribute("href");
    if (!href?.startsWith("/") || href.startsWith("//")) return;
    if (/^\/(admin|api|oauth|mcp|feed\.xml|kalender\.ics|veranstaltungen\.csv)/.test(href) || /\.(ics|csv|xml)(\?|$)/.test(href)) return;
    e.preventDefault();
    navigate(href);
  });
}
