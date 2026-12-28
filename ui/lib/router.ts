/**
 * Navigation like a native app, on top of React Router: four tab roots (list, calendar, bookmarks, more) and a
 * stack of pushed screens (event detail, notifications, settings pages) over them.
 *
 * The URL is always that of the top screen; the stack below it travels in `location.state`, so browser back,
 * Android's back button and reloads keep working. `useStack()` turns React Router's location into that stack and
 * tells how the last navigation moved through it. The functions here navigate from anywhere (menus, notifications).
 */

import { useLayoutEffect, useMemo, useState } from "react";
import { matchRoutes, NavigationType, useLocation, useNavigate, useNavigationType, type Location, type NavigateFunction } from "react-router";
import { atom, isBrowser } from "./store.ts";

/** All pages of the app; App.tsx puts the screens to them. The first four are the tabs. */
export const PAGES = [
  { id: "list", path: "/", title: "Termine" },
  { id: "calendar", path: "/kalender", title: "Kalender" },
  { id: "favorites", path: "/merkliste", title: "Merkliste" },
  { id: "more", path: "/mehr", title: "Mehr" },
  { id: "detail", path: "/termin/:slug", title: "Termin" },
  { id: "notifications", path: "/benachrichtigungen", title: "Mitteilungen" },
  { id: "suggest", path: "/vorschlagen", title: "Vorschlagen" },
  { id: "account", path: "/mehr/konto", title: "Konto" },
  { id: "subscribe", path: "/mehr/abo", title: "Abonnieren" },
  { id: "push", path: "/mehr/benachrichtigungen", title: "Benachrichtigungen" },
  { id: "export", path: "/mehr/export", title: "Export" },
  { id: "notfound", path: "*", title: "Nicht gefunden" },
] as const;

export type PageName = (typeof PAGES)[number]["id"];
export type TabName = "list" | "calendar" | "favorites" | "more";
type Page = (typeof PAGES)[number];

export const TABS = PAGES.slice(0, 4) as unknown as { id: TabName; path: string; title: string }[];

export function pageOf(url: string): Page {
  const [match] = matchRoutes(PAGES as unknown as { id: string; path: string }[], url) ?? [];
  return PAGES.find((p) => p.id === match?.route.id) ?? PAGES.at(-1)!;
}

export const tabOf = (url: string): TabName | undefined => TABS.find((t) => t.id === pageOf(url).id)?.id;
export const isDetail = (url: string) => pageOf(url).id === "detail";

/* ---------- the stack ---------- */

export interface Stack {
  /** URL of the tab at the bottom. */
  root: string;
  /** URLs of the screens pushed over it. */
  layers: string[];
}

/** What the app keeps in `location.state`. */
export interface Place extends Stack {
  /** Entries of the app before this one (0 = opened from outside). */
  depth: number;
  /** An open sheet or menu has an entry of its own, so that going back closes it. */
  overlay?: boolean;
}

export type Move = "push" | "pop" | "tab" | "replace" | "none";

export interface Nav {
  stack: Stack;
  /** One per layer. An event that takes the place of another keeps its screen, which pages from one to the other. */
  ids: string[];
  /** Tabs visited so far with their last URL (e.g. the calendar month); they stay mounted. */
  roots: Partial<Record<TabName, string>>;
  /** How the stack got here, for the screens to move accordingly. */
  move: Move;
}

export const topUrl = (s: Stack) => s.layers.at(-1) ?? s.root;

/** The stack under a URL opened directly (link, reload, notification). */
export function stackFor(url: string): Stack {
  if (tabOf(url)) return { root: url, layers: [] };
  return { root: url.startsWith("/mehr/") ? "/mehr" : "/", layers: [url] };
}

const same = (a: Stack, b: Stack) => a.root === b.root && a.layers.length === b.layers.length && a.layers.every((l, i) => l === b.layers[i]);

function moveBetween(from: Stack, to: Stack): Move {
  if (from.root !== to.root && tabOf(from.root) !== tabOf(to.root)) return "tab";
  const kept = to.layers.findIndex((l, i) => from.layers[i] !== l);
  const shared = kept === -1 ? to.layers.length : kept;
  if (to.layers.length > from.layers.length && shared === from.layers.length) return "push";
  if (to.layers.length < from.layers.length && shared === to.layers.length) return "pop";
  return "replace";
}

const idsOf = (to: Stack, from?: Nav) =>
  to.layers.map((url, i) => {
    const before = from?.stack.layers[i];
    return before && (before === url || (isDetail(before) && isDetail(url))) ? from!.ids[i]! : `${i} ${url}`;
  });

const urlOf = (l: Location) => l.pathname + l.search;

/** What the functions below act on; useStack() keeps it up to date. */
let here: { nav: Nav; place: Place; url: string; go: NavigateFunction };
/** The app itself stepped back, as opposed to the browser. */
let ownStep = false;

/** iOS Safari (not installed) animates its own back swipe; a second animation on top would look broken. */
const systemSwipesBack = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches;

/**
 * The stack for the current location. `hydrated` is false while the app still repeats the server's render, which
 * knows only the URL.
 */
export function useStack(hydrated: boolean): Nav {
  const location = useLocation();
  const type = useNavigationType();
  const go = useNavigate();
  const url = urlOf(location);

  const place = useMemo((): Place => {
    const kept = hydrated ? (location.state as Place | null) : null;
    return kept && Array.isArray(kept.layers) && topUrl(kept) === url ? kept : { ...stackFor(url), depth: 0 };
  }, [location, hydrated, url]);

  const [entry] = useState(location);
  const [nav, setNav] = useState<Nav>(() => ({ stack: place, ids: idsOf(place), roots: { [tabOf(place.root)!]: place.root }, move: "none" }));
  let current = nav;
  if (!same(nav.stack, place)) {
    // Nothing moves when hydration only brought back a stack that was there before a reload.
    const still = location === entry || (type === NavigationType.Pop && !ownStep && systemSwipesBack());
    current = {
      stack: { root: place.root, layers: place.layers },
      ids: idsOf(place, nav),
      roots: { ...nav.roots, [tabOf(place.root)!]: place.root },
      move: still ? "none" : moveBetween(nav.stack, place),
    };
    setNav(current);
  }

  useLayoutEffect(() => {
    here = { nav: current, place, url, go };
    ownStep = false;
  });
  return current;
}

/* ---------- navigating ---------- */

/** Wide screens show the event detail next to the list (split view) instead of on top of it. */
const wideQuery = isBrowser ? matchMedia("(min-width: 1100px)") : null;
export const $wide = atom(false);
if (wideQuery) {
  $wide.set(wideQuery.matches);
  wideQuery.addEventListener("change", (e) => $wide.set(e.matches));
}

/** Taps on the active tab: scroll that screen to the top. */
export const $scrollTop = atom({ tab: "" as TabName | "", n: 0 });
const scrollUp = (tab: TabName) => $scrollTop.set((s) => ({ tab, n: s.n + 1 }));

function show(stack: Stack, mode: "push" | "replace"): void {
  const depth = here.place.depth + (mode === "push" ? 1 : 0);
  here.go(topUrl(stack), { replace: mode === "replace", state: { root: stack.root, layers: stack.layers, depth } satisfies Place });
}

/** Opens a URL inside the app: switches tabs, pushes screens, replaces the month of the calendar etc. */
export function navigate(url: string, opts: { replace?: boolean } = {}): void {
  const { stack } = here.nav;
  const { root, layers } = stack;
  const tab = tabOf(url);
  if (tab) {
    if (tabOf(root) !== tab) return show({ root: url, layers: [] }, opts.replace ? "replace" : "push");
    // Same tab, other parameters (month, ?neu=1): no new history entry.
    return url === root && !layers.length ? scrollUp(tab) : show({ root: url, layers: [] }, "replace");
  }
  const top = topUrl(stack);
  if (url === top) return;
  // Split view: another event replaces the one beside the list; other screens close it first.
  const besideList = $wide.get() && isDetail(top);
  const swap = opts.replace || besideList;
  show({ root, layers: [...(swap ? layers.slice(0, -1) : layers), url] }, opts.replace || (besideList && isDetail(url)) ? "replace" : "push");
}

/** Leaves the top screen, or the screen `from` and all above it. */
export function back(from?: string): void {
  const { root, layers } = here.nav.stack;
  if (!layers.length) return;
  // Split view: a screen in the main lane goes back while an event is open beside it; both close.
  const at = from ? layers.lastIndexOf(from) : -1;
  if (at >= 0 && at < layers.length - 1) return show({ root, layers: layers.slice(0, at) }, "replace");
  // Opened from outside: there is no step back inside the app.
  if (!here.place.depth) return show({ root, layers: layers.slice(0, -1) }, "replace");
  ownStep = true;
  void here.go(-1);
}

/** Tab bar: switch tabs, or on the active tab go back to its root and then to the top. */
export function openTab(tab: TabName): void {
  const { stack, roots } = here.nav;
  if (tabOf(stack.root) !== tab) return show({ root: roots[tab] ?? TABS.find((t) => t.id === tab)!.path, layers: [] }, "push");
  if (stack.layers.length) show({ root: stack.root, layers: [] }, "replace");
  else scrollUp(tab);
}

/** Adds the history entry of an overlay over the same screen. */
export const pushOverlay = () => void here.go(here.url, { state: { ...here.nav.stack, depth: here.place.depth + 1, overlay: true } satisfies Place });
export const popOverlay = () => void here.go(-1);
export const useOverlayEntry = () => !!(useLocation().state as Place | null)?.overlay;

/** Old links to sections of the "Mehr" page. */
const OLD_SECTIONS: Record<string, string> = { "#konto": "/mehr/konto", "#benachrichtigungen": "/mehr/benachrichtigungen", "#abonnieren": "/mehr/abo" };

/** Internal links navigate inside the app: rows, texts and server-rendered markup alike use plain `<a href>`. */
export function useLinks(): void {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    if (pathname === "/mehr" && OLD_SECTIONS[hash]) navigate(OLD_SECTIONS[hash], { replace: true });
  }, [pathname, hash]);
  useLayoutEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href?.startsWith("/") || href.startsWith("//")) return;
      if (/^\/(admin|api|oauth|mcp|feed\.xml|kalender\.ics|veranstaltungen\.csv)/.test(href) || /\.(ics|csv|xml)(\?|$)/.test(href)) return;
      e.preventDefault();
      navigate(href);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}
