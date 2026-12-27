/**
 * The app shell: a stack navigator like a native app. Every tab root that was visited stays mounted (keeps its
 * scroll position), pushed screens slide over it and can be swiped back from the left edge, and on wide screens
 * an opened event appears beside the list (split view). The same tree renders on the server for the first paint.
 */

import { memo, useLayoutEffect, type Child } from "hono/jsx";
import { computed, signal } from "hono/jsx/signal";
import { Icon, type IconName } from "./components/Icon.tsx";
import { OverlayHost } from "./components/Overlays.tsx";
import { monthWorld, Scene, SceneSprite } from "./components/Scene.tsx";
import { ScreenContext } from "./components/Screen.tsx";
import { Toasts } from "./components/Toasts.tsx";
import { $data, $newSince, DataContext, useData, type ViewData } from "./lib/data.ts";
import { useMount } from "./lib/dom.ts";
import { EASE_IN, edgeSwipe, tween } from "./lib/gestures.ts";
import { haptic } from "./lib/haptics.ts";
import { $unread } from "./lib/notices.ts";
import { $nav, $wide, back, isTab, openTab, parse, TABS, TITLES, type Nav, type NavState, type Route, type TabName } from "./lib/router.ts";
import { CalendarScreen } from "./screens/Calendar.tsx";
import { DetailScreen } from "./screens/Detail.tsx";
import { FavoritesScreen } from "./screens/Favorites.tsx";
import { ListScreen } from "./screens/List.tsx";
import { AccountScreen, ExportScreen, MoreScreen, PushScreen, SubscribeScreen } from "./screens/More.tsx";
import { NotificationsScreen } from "./screens/Notifications.tsx";
import { NotFoundScreen, SuggestScreen } from "./screens/Suggest.tsx";

/** What the server knows for its render: the request's data and the stack for its URL. */
export interface Ssr {
  data: ViewData;
  nav: NavState;
}

/** Browser: the data screens read. Kept as one object until the data changes, so screens re-render only then. */
const $view = computed<ViewData>(() => ({ ...$data.value, newSince: $newSince.value }));

const TAB_ICONS: Record<TabName, [IconName, IconName]> = {
  list: ["list", "list"],
  calendar: ["calendar", "calendar"],
  favorites: ["bookmark", "bookmarkFill"],
  more: ["more", "more"],
};

function RouteScreen({ route }: { route: Route }) {
  switch (route.name) {
    case "list":
      return <ListScreen onlyNew={route.onlyNew} />;
    case "calendar":
      return <CalendarScreen month={route.month} />;
    case "favorites":
      return <FavoritesScreen />;
    case "more":
      return <MoreScreen />;
    case "detail":
      return <DetailScreen slug={route.slug!} />;
    case "notifications":
      return <NotificationsScreen />;
    case "suggest":
      return <SuggestScreen url={route.url} />;
    case "account":
      return <AccountScreen />;
    case "subscribe":
      return <SubscribeScreen url={route.url} />;
    case "push":
      return <PushScreen />;
    case "export":
      return <ExportScreen />;
    default:
      return <NotFoundScreen />;
  }
}

/* ---------- navigation chrome ---------- */

function TabBar({ active, hidden }: { active: TabName; hidden: boolean }) {
  return (
    <nav class={`tabbar${hidden ? " is-hidden" : ""}`} aria-label="Hauptnavigation">
      {TABS.map((t) => {
        const on = t.name === active;
        return (
          <a
            key={t.name}
            href={t.path}
            class={`tab${on ? " is-on" : ""}`}
            aria-current={on ? "page" : undefined}
            onClick={(e: MouseEvent) => {
              e.preventDefault();
              haptic("light");
              openTab(t.name);
            }}
          >
            <Icon name={TAB_ICONS[t.name][on ? 1 : 0]} size={26} />
            <span>{t.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

/** Wide screens: a quiet sidebar instead of the tab bar. */
function Sidebar({ active, unread }: { active: TabName; unread: number }) {
  return (
    <aside class="sidebar">
      <a class="brand" href="/" onClick={(e: MouseEvent) => (e.preventDefault(), openTab("list"))}>
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="30" height="30">
            <path d="M3 24 L11 13 L16 19 L21 11 L29 24 Z" fill="currentColor" />
            <circle cx="23" cy="8" r="3" fill="currentColor" opacity=".55" />
          </svg>
        </span>
        <span class="brand-name">
          LARP
          <br />
          Kalender
        </span>
      </a>
      <nav class="side-nav" aria-label="Hauptnavigation">
        {TABS.map((t) => {
          const on = t.name === active;
          return (
            <a
              key={t.name}
              href={t.path}
              class={`side-link${on ? " is-on" : ""}`}
              aria-current={on ? "page" : undefined}
              onClick={(e: MouseEvent) => {
                e.preventDefault();
                openTab(t.name);
              }}
            >
              <Icon name={TAB_ICONS[t.name][on ? 1 : 0]} size={22} />
              <span>{t.label}</span>
            </a>
          );
        })}
        <a class="side-link" href="/benachrichtigungen">
          <Icon name="bell" size={22} />
          <span>Mitteilungen</span>
          {unread ? <span class="side-badge">{unread > 9 ? "9+" : unread}</span> : null}
        </a>
      </nav>
      <a class="btn primary side-cta" href="/vorschlagen" aria-label="Veranstaltung vorschlagen">
        <Icon name="plus" size={20} />
        <span>Vorschlagen</span>
      </a>
    </aside>
  );
}

/** Split view beside the list while no event is open: the season as a poster. */
function AsideEmpty() {
  const picture = monthWorld(Number(useData().today.slice(5, 7)) - 1);
  return (
    <div class="aside-empty" aria-hidden="true">
      <div class={`season world-${picture.world}`}>
        <Scene {...picture} />
        <p>Wähle einen Termin, um ihn hier zu sehen.</p>
      </div>
    </div>
  );
}

/** The motifs never change: render the sprite once, not on every navigation. */
const Sprite = memo(SceneSprite);

/* ---------- the stack ---------- */

function ScreenFrame({ url, kind, active, info, children }: { url: string; kind: string; active: boolean; info: { tab?: TabName; backLabel?: string; url?: string }; children: Child }) {
  return (
    <section class={`screen ${kind}`} data-url={url} hidden={!active} aria-hidden={active ? undefined : "true"}>
      <ScreenContext.Provider value={info}>{children}</ScreenContext.Provider>
    </section>
  );
}

const titleOf = (url: string) => TITLES[parse(url).name];

/** Runs the transition of the last navigation once the DOM shows the new stack. */
function animate(stage: HTMLElement, nav: Nav, done: () => void): void {
  const { transition: t, state } = nav;
  const screens = [...stage.querySelectorAll<HTMLElement>(":scope > .screen:not([hidden])")];
  const byUrl = (url: string) => screens.find((s) => s.dataset.url === url) ?? null;
  const wide = $wide.peek();
  const lane = (url: string) => (wide && parse(url).name === "detail" ? "aside" : "main");

  if (!t.animate || t.kind === "none" || t.kind === "replace") return done();

  if (t.kind === "tab") {
    const root = byUrl(state.root);
    if (root) void tween(root, "opacity", "0", "1", 220).then(() => (root.style.opacity = ""));
    return done();
  }

  if (t.kind === "push") {
    const top = state.layers.at(-1)!;
    const el = byUrl(top);
    if (!el) return done();
    if (lane(top) === "aside") {
      void tween(el, "transform", "translate3d(24px,0,0)", "translate3d(0,0,0)", 300).then(() => (el.style.transform = ""));
      void tween(el, "opacity", "0", "1", 200).then(() => (el.style.opacity = ""));
      return done();
    }
    const below = state.layers.slice(0, -1).filter((l) => lane(l) === "main").at(-1) ?? state.root;
    const under = byUrl(below);
    el.classList.add("is-entering");
    under?.classList.add("is-covered");
    void Promise.all([
      tween(el, "transform", "translate3d(100%,0,0)", "translate3d(0,0,0)", 420),
      under ? tween(under, "transform", "translate3d(0,0,0)", "translate3d(-30%,0,0)", 420) : null,
    ]).then(() => {
      el.classList.remove("is-entering");
      el.style.transform = "";
      if (under) {
        under.classList.remove("is-covered");
        under.style.transform = "";
      }
      done();
    });
    return;
  }

  // pop: the popped screens are still rendered (ghosts) until they slid out
  const leaving = t.popped.map(byUrl).filter((x): x is HTMLElement => !!x);
  const topLeaving = leaving.at(-1);
  if (!topLeaving) return done();
  if (lane(t.popped.at(-1)!) === "aside") {
    void tween(topLeaving, "opacity", "1", "0", 160, EASE_IN).then(done);
    return;
  }
  const below = state.layers.filter((l) => lane(l) === "main").at(-1) ?? state.root;
  const under = byUrl(below);
  leaving.slice(0, -1).forEach((el) => (el.style.visibility = "hidden"));
  topLeaving.classList.add("is-leaving");
  under?.classList.add("is-uncovering");
  void Promise.all([
    tween(topLeaving, "transform", topLeaving.style.transform || "translate3d(0,0,0)", "translate3d(100%,0,0)", 340),
    under ? tween(under, "transform", "translate3d(-30%,0,0)", "translate3d(0,0,0)", 340) : null,
  ]).then(() => {
    if (under) {
      under.classList.remove("is-uncovering");
      under.style.transform = "";
    }
    done();
  });
}

function Stage({ nav, unread }: { nav: Nav; unread: number }) {
  const { state, transition } = nav;
  const rootRoute = parse(state.root);
  const activeTab = (isTab(rootRoute.name) ? rootRoute.name : "list") as TabName;

  // Tabs visited in this session stay mounted, each with its last URL (e.g. the calendar month).
  const roots = signal<Map<TabName, string>>(new Map()).peek();
  roots.set(activeTab, state.root);
  const tabs = TABS.filter((t) => roots.has(t.name));

  // Screens that were popped stay on stage until their exit animation finished.
  const settled = signal(0);
  const popping = transition.kind === "pop" && transition.animate && settled.value !== nav.seq;
  const layers = popping ? [...state.layers, ...transition.popped] : state.layers;
  const top = state.layers.at(-1);
  const topRoute = top ? parse(top) : null;

  useLayoutEffect(() => {
    const stage = document.querySelector<HTMLElement>(".stage");
    if (!stage) return;
    animate(stage, nav, () => (settled.value = nav.seq));
    const title = stage.querySelector(`:scope > .screen[data-url="${CSS.escape(top ?? state.root)}"] .navbar-title`)?.textContent;
    document.title = title && title !== "Termine" ? `${title} · LARP-Kalender` : "LARP-Kalender";
  }, [nav.seq]);

  const mount = useMount<HTMLElement>((stage) =>
    edgeSwipe(
      stage,
      () => {
        const { state: s } = $nav.peek();
        const wide = $wide.peek();
        const main = s.layers.filter((l) => !(wide && parse(l).name === "detail"));
        const topUrl = s.layers.at(-1);
        if (!topUrl || (wide && parse(topUrl).name === "detail") || !main.length) return null;
        const find = (url: string) => stage.querySelector<HTMLElement>(`:scope > .screen[data-url="${CSS.escape(url)}"]`);
        const el = find(topUrl);
        return el ? { top: el, under: find(main.at(-2) ?? s.root) } : null;
      },
      () => back({ animate: false }),
    ),
  );

  return (
    <div class={`app${topRoute?.name === "detail" ? " has-detail" : ""}${layers.length ? " has-layers" : ""}`}>
      <Sidebar active={activeTab} unread={unread} />
      <main class="stage" ref={mount}>
        {tabs.map((t) => {
          const url = roots.get(t.name)!;
          return (
            <ScreenFrame key={`tab-${t.name}`} url={url} kind="is-root" active={t.name === activeTab} info={{ tab: t.name }}>
              <RouteScreen route={parse(url)} />
            </ScreenFrame>
          );
        })}
        {layers.map((url, i) => {
          const route = parse(url);
          return (
            <ScreenFrame
              key={`layer-${url}`}
              url={url}
              kind={`is-layer${route.name === "detail" ? " is-detail" : ""}${i >= state.layers.length ? " is-ghost" : ""}`}
              active
              info={{ backLabel: titleOf(i ? layers[i - 1]! : state.root), url }}
            >
              <RouteScreen route={route} />
            </ScreenFrame>
          );
        })}
        <AsideEmpty />
      </main>
      <TabBar active={activeTab} hidden={topRoute?.name === "detail"} />
    </div>
  );
}

const NO_TRANSITION = { kind: "none", animate: false, popped: [] } as const;

export function App({ ssr }: { ssr?: Ssr }) {
  const data = ssr ? ssr.data : $view.value;
  const nav: Nav = ssr ? { state: ssr.nav, transition: { ...NO_TRANSITION, popped: [] }, seq: 0 } : $nav.value;
  const unread = ssr ? 0 : $unread.value.size;
  return (
    <DataContext.Provider value={data}>
      <Sprite />
      <Stage nav={nav} unread={unread} />
      <OverlayHost />
      <Toasts />
    </DataContext.Provider>
  );
}
