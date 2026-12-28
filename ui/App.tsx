/**
 * The app shell: a stack navigator like a native app. Every tab root that was visited stays mounted (keeps its
 * scroll position), pushed screens slide over it and can be swiped back from the left edge, and on wide screens
 * an opened event appears beside the list (split view). The same tree renders on the server for the first paint.
 */

import { animate, AnimatePresence, motion, MotionConfig, motionValue, useMotionValue, useMotionValueEvent, usePresence, usePresenceData, useTransform, type MotionValue } from "motion/react";
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useParams, useRoutes, useSearchParams, type RouteObject } from "react-router";
import { DialogHost } from "./components/Dialog.tsx";
import { BesideContext } from "./components/event-bits.tsx";
import { Icon, type IconName } from "./components/Icon.tsx";
import { $overlay, OverlayHost } from "./components/Overlays.tsx";
import { monthWorld, Scene, SceneSprite } from "./components/Scene.tsx";
import { ScreenContext, type ScreenInfo } from "./components/Screen.tsx";
import { Toasts } from "./components/Toasts.tsx";
import { $data, $newSince, DataContext, useData, type Boot, type ViewData } from "./lib/data.ts";
import { haptic } from "./lib/haptics.ts";
import { AWAY, FADE, glide, reducedMotion, SLIDE, SNAP, together, useSwipe } from "./lib/motion.ts";
import { $unread } from "./lib/notices.ts";
import { $wide, back, isDetail, navigate, openTab, pageOf, PAGES, tabOf, TABS, topUrl, useLinks, useStack, type Move, type Nav, type PageName, type TabName } from "./lib/router.ts";
import { computed, useHydrated, useStore } from "./lib/store.ts";
import { usePageOnStrip, useStrip } from "./lib/strip.ts";
import { useNeighbours } from "./lib/lineup.ts";
import { CalendarScreen } from "./screens/Calendar.tsx";
import { DetailScreen } from "./screens/Detail.tsx";
import { FavoritesScreen } from "./screens/Favorites.tsx";
import { ListScreen } from "./screens/List.tsx";
import { AccountScreen, ExportScreen, MoreScreen, PushScreen, SubscribeScreen } from "./screens/More.tsx";
import { NotificationsScreen } from "./screens/Notifications.tsx";
import { NotFoundScreen, SuggestScreen } from "./screens/Suggest.tsx";

/** The data screens read. Kept as one object until the data changes, so screens re-render only then. */
const $view = computed([$data, $newSince], (data, newSince): ViewData => ({ ...data, newSince }));

const TAB_ICONS: Record<TabName, [IconName, IconName]> = {
  list: ["list", "list"],
  calendar: ["calendar", "calendar"],
  favorites: ["bookmark", "bookmarkFill"],
  more: ["more", "more"],
};

/* ---------- the screens of the pages ---------- */

/** Reads the URL for a screen, which is memoized: it renders again when its part of the URL or the data changes. */
function fromUrl<P extends object>(Screen: (props: P) => ReactNode, props: (params: Readonly<Record<string, string | undefined>>, query: URLSearchParams) => P) {
  const Memoized = memo(Screen) as unknown as (props: P) => ReactNode;
  return function UrlScreen() {
    return <Memoized {...props(useParams(), useSearchParams()[0])} />;
  };
}

const none = () => ({});
const month = (value: string | null) => (value && /^\d{4}-\d{2}$/.test(value) ? value : undefined);

const SCREENS: Record<PageName, () => ReactNode> = {
  list: fromUrl(ListScreen, (_, query) => ({ onlyNew: query.get("neu") === "1" })),
  calendar: fromUrl(CalendarScreen, (_, query) => ({ month: month(query.get("monat")) })),
  favorites: fromUrl(FavoritesScreen, none),
  more: fromUrl(MoreScreen, none),
  detail: fromUrl(DetailScreen, ({ slug }) => ({ slug: slug! })),
  notifications: fromUrl(NotificationsScreen, none),
  // What another app shared (share_target of the manifest).
  suggest: fromUrl(SuggestScreen, (_, query) => ({ title: query.get("title") ?? "", text: query.get("text") ?? "", link: query.get("url") ?? "" })),
  account: fromUrl(AccountScreen, none),
  subscribe: fromUrl(SubscribeScreen, (_, query) => ({ favorites: query.get("merkliste") === "1" })),
  push: fromUrl(PushScreen, none),
  export: fromUrl(ExportScreen, none),
  notfound: fromUrl(NotFoundScreen, none),
};

const ROUTES: RouteObject[] = PAGES.map(({ id, path }) => ({ id, path, Component: SCREENS[id] }));

/** The screen for a URL of the stack, whatever the address bar shows. */
const RouteScreen = memo(function RouteScreen({ url }: { url: string }) {
  return useRoutes(ROUTES, url);
});

/* ---------- navigation chrome ---------- */

/** The tabs answer to taps, and to a finger that slides along them: the one it rests on opens when it lets go. */
function TabBar({ active, hidden }: { active: TabName; hidden: boolean }) {
  const bar = useRef<HTMLElement>(null);
  const start = useRef(0);
  const [aim, setAim] = useState<TabName | null>(null);
  // Not Motion's own tap gesture: it misses the end of a press that the bar took over for the slide.
  const [pressed, setPressed] = useState<TabName | null>(null);
  const release = () => setPressed(null);
  const aimed = useRef<TabName | null>(null);
  const point = (tab: TabName | null) => {
    if (tab === aimed.current) return;
    if (tab && aimed.current) haptic("light");
    aimed.current = tab;
    setAim(tab);
  };
  const swipe = useSwipe({
    axis: "x",
    takes: (_, e) => ((start.current = e.clientX), true),
    onMove: (d) => {
      const under = [...bar.current!.children].findIndex((tab) => start.current + d < tab.getBoundingClientRect().right);
      point(TABS.at(under)!.id);
    },
    onEnd: (_, __, cancelled) => {
      const tab = aimed.current;
      point(null);
      if (tab && tab !== active && !cancelled) openTab(tab);
    },
  });
  return (
    <motion.nav
      ref={bar}
      className={`tabbar${hidden ? " is-hidden" : ""}`}
      aria-label="Hauptnavigation"
      initial={false}
      animate={{ y: hidden ? "100%" : "0%" }}
      transition={SLIDE}
      inert={hidden}
      {...together(swipe, { onPointerUp: release, onPointerCancel: release, onPointerLeave: release })}
    >
      {TABS.map((t) => {
        const on = t.id === (aim ?? active);
        return (
          <motion.a
            key={t.id}
            href={t.path}
            className={`tab${on ? " is-on" : ""}`}
            aria-current={t.id === active ? "page" : undefined}
            initial={false}
            animate={t.id === aim ? "aim" : t.id === pressed && !aim ? "press" : "rest"}
            onPointerDown={() => setPressed(t.id)}
            onClick={(e) => {
              e.preventDefault();
              haptic("light");
              openTab(t.id);
            }}
          >
            <motion.span className="tab-icon" variants={{ rest: { scale: 1, y: 0 }, aim: { scale: 1.18, y: -2 }, press: { scale: 0.84, y: 1 } }} transition={SNAP}>
              <Icon name={TAB_ICONS[t.id][on ? 1 : 0]} size={26} />
            </motion.span>
            <span>{t.title}</span>
          </motion.a>
        );
      })}
    </motion.nav>
  );
}

/** Wide screens: a quiet sidebar instead of the tab bar. */
function Sidebar({ active, unread }: { active: TabName; unread: number }) {
  const place = TABS.findIndex((t) => t.id === active);
  return (
    <aside className="sidebar">
      <a className="brand" href="/" onClick={(e) => (e.preventDefault(), openTab("list"))}>
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="30" height="30">
            <path d="M3 24 L11 13 L16 19 L21 11 L29 24 Z" fill="currentColor" />
            <circle cx="23" cy="8" r="3" fill="currentColor" opacity=".55" />
          </svg>
        </span>
        <span className="brand-name">
          LARP
          <br />
          Kalender
        </span>
      </a>
      <nav className="side-nav" aria-label="Hauptnavigation">
        <motion.span
          className="side-marker"
          aria-hidden="true"
          initial={false}
          animate={{ y: `calc(${place * 100}% + ${place * 2}px)` }}
          transition={SNAP}
        />
        {TABS.map((t) => {
          const on = t.id === active;
          return (
            <a
              key={t.id}
              href={t.path}
              className={`side-link${on ? " is-on" : ""}`}
              aria-current={on ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                openTab(t.id);
              }}
            >
              <Icon name={TAB_ICONS[t.id][on ? 1 : 0]} size={22} />
              <span>{t.title}</span>
            </a>
          );
        })}
        <a className="side-link" href="/benachrichtigungen">
          <Icon name="bell" size={22} />
          <span>Mitteilungen</span>
          {unread ? <span className="side-badge">{unread > 9 ? "9+" : unread}</span> : null}
        </a>
      </nav>
      <a className="btn primary side-cta" href="/vorschlagen" aria-label="Veranstaltung vorschlagen">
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
    <div className="aside-empty" aria-hidden="true">
      <div className={`season world-${picture.world}`}>
        <Scene {...picture} />
        <p>Wähle einen Termin, um ihn hier zu sehen.</p>
      </div>
    </div>
  );
}

/** The motifs never change: render the sprite once, not on every navigation. */
const Sprite = memo(SceneSprite);

/* ---------- the stack ---------- */

/** The screen of a URL, which knows where it stands in the stack. */
function Page({ url, tab, backLabel, top }: { url: string } & Omit<ScreenInfo, "url">) {
  const info = useMemo((): ScreenInfo => (tab ? { tab, top } : { backLabel, url, top }), [tab, backLabel, url, top]);
  return (
    <ScreenContext.Provider value={info}>
      <RouteScreen url={url} />
    </ScreenContext.Provider>
  );
}

/** What the screen above does to this one: it moves aside and darkens as far as it is covered (0 to 1). */
function Pane({ covered, children }: { covered: MotionValue<number>; children: ReactNode }) {
  const x = useTransform(covered, [0, 1], ["0%", "-30%"]);
  const dim = useTransform(covered, [0, 1], [0, 0.12]);
  return (
    <>
      <motion.div className="screen-pane" style={{ x }}>
        {children}
      </motion.div>
      <motion.div className="screen-dim" style={{ opacity: dim }} aria-hidden="true" />
    </>
  );
}

interface TabRootProps {
  tab: TabName;
  url: string;
  active: boolean;
  /** A screen lies over this one. */
  blocked: boolean;
  top: boolean;
  move: Move;
  covered: MotionValue<number>;
}

function TabRoot({ tab, url, active, blocked, top, move, covered }: TabRootProps) {
  const frame = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (active && move === "tab" && !reducedMotion()) void animate(frame.current!, { opacity: [0, 1] }, FADE);
  }, [active]);
  return (
    <section ref={frame} className="screen is-root" data-url={url} hidden={!active} inert={!active || blocked}>
      <Pane covered={covered}>
        <Page url={url} tab={tab} top={top} />
      </Pane>
    </section>
  );
}

/** What happened to the stack, for the screens entering and leaving it. */
interface StackChange {
  move: Move;
  /** Number of screens on it now. */
  height: number;
}

/** Width of the strip along the left edge where a swipe always goes back. */
const EDGE = 28;

/** Where a swipe means something else: text to select, chips that scroll sideways. */
const OWN_SWIPES = "input, textarea, select, .no-pull";

/** Keeps the list below at the event that is shown, so that one comes back to it. */
function follow(url: string, behavior: ScrollBehavior): void {
  const row = document.querySelector(`.screen.is-root:not([hidden]) .event-row[href="${CSS.escape(url)}"]`);
  const scroller = row?.closest(".scroller");
  if (!row || !scroller) return;
  const [r, s] = [row.getBoundingClientRect(), scroller.getBoundingClientRect()];
  // Clear of the bar and the month above, and of the tab bar below.
  const [top, bottom] = [s.top + 116, s.bottom - 96];
  const off = r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
  if (off) scroller.scrollBy({ top: off, behavior });
}

/** An event beside others: they lie on a strip, in the order of the list they come from. */
function EventPage({ strip, place, url, backLabel, top }: { strip: MotionValue<number>; place: number; url: string; backLabel: string; top: boolean }) {
  const { x, present } = usePageOnStrip(strip, place);
  return (
    <motion.div className="screen-page" data-url={url} style={{ x }} inert={!top || !present}>
      <Page url={url} backLabel={backLabel} top={top && present} />
    </motion.div>
  );
}

interface LayerProps {
  url: string;
  /** URL of the tab at the bottom of the stack. */
  root: string;
  /** Place in the stack, from 0. */
  depth: number;
  backLabel: string;
  /** Beside the list (split view) instead of over it. */
  aside: boolean;
  /** Another screen lies over this one. */
  blocked: boolean;
  top: boolean;
  covered: MotionValue<number>;
  below: MotionValue<number>;
}

/**
 * A pushed screen: slides in from the right, follows a swipe back and takes the screen below with it. Events page to
 * their neighbours instead, so there a swipe goes back from the left edge, or if nothing comes before.
 */
function Layer({ url, root, depth, backLabel, aside, blocked, top, covered, below }: LayerProps) {
  const frame = useRef<HTMLElement>(null);
  const [present, remove] = usePresence();
  // Not a prop: a screen on its way out keeps the props it had.
  const { move, height } = usePresenceData() as StackChange;
  /** 0 = in place, 1 = off to the right. */
  const out = useMotionValue(0);
  const x = useTransform(out, [0, 1], ["0%", "100%"]);
  const opacity = useMotionValue(1);
  /** The way out that a swipe began. */
  const leaving = useRef<Promise<void> | null>(null);

  // A screen that took this one's place already moves the screen below.
  const replaced = () => !present && height > depth;
  useMotionValueEvent(out, "change", (v) => {
    if (!aside && !replaced()) below.set(1 - v);
  });

  useLayoutEffect(() => {
    if (present) {
      if (leaving.current) return void ((leaving.current = null), glide(out, 0));
      if (move === "push" && !reducedMotion()) {
        if (aside) {
          opacity.jump(0);
          out.jump(0.05);
          void glide(opacity, 1, FADE);
        } else out.jump(1);
        void glide(out, 0);
      }
      if (!aside) below.set(1 - out.get());
      return;
    }
    const gone = () => {
      if (!aside && !replaced()) below.set(0);
      remove!();
    };
    if (leaving.current) void leaving.current.then(gone);
    // AnimatePresence only listens once this commit is through.
    else if (move !== "pop" || reducedMotion()) queueMicrotask(gone);
    else void (aside ? glide(opacity, 0, { duration: 0.15 }) : glide(out, 1, AWAY)).then(gone);
  }, [present]);

  // Resizing between the split view and a single column.
  useLayoutEffect(() => {
    if (present) below.set(aside ? 0 : 1 - out.get());
  }, [aside]);

  const isEvent = isDetail(url);
  const { index, before, after } = useNeighbours(isEvent ? url : null, root);
  const pages = useStrip({
    id: url,
    index,
    before: !!before,
    after: !!after,
    box: frame,
    onTurn: (direction) => {
      const next = direction > 0 ? after! : before!;
      navigate(next, { replace: true });
      if (!depth) follow(next, aside ? "smooth" : "auto");
    },
  });

  const fromEdge = useRef(false);
  const paging = useRef(false);
  const swipe = useSwipe({
    axis: "x",
    accepts: (e) => {
      fromEdge.current = e.clientX - frame.current!.getBoundingClientRect().left <= EDGE;
      return !blocked && present && !$overlay.get() && !(e.target as Element).closest(OWN_SWIPES);
    },
    takes: (direction) => {
      paging.current = isEvent && !fromEdge.current && (direction < 0 || !!before);
      return paging.current || (direction > 0 && !aside);
    },
    onMove: (d) => (paging.current ? pages.onMove(d) : out.set(Math.min(Math.max(d / frame.current!.offsetWidth, 0), 1))),
    onEnd: (d, speed, cancelled) => {
      if (paging.current) return pages.onEnd(d, speed, cancelled);
      const leave = !cancelled && (d > frame.current!.offsetWidth * 0.35 || (speed > 450 && d > 40));
      if (!leave) return void glide(out, 0);
      haptic("light");
      leaving.current = glide(out, 1, AWAY);
      back();
    },
  });

  return (
    <motion.section
      ref={frame}
      className={`screen is-layer${isEvent ? " is-detail" : ""}`}
      data-url={url}
      style={{ x, opacity }}
      // On its way out it no longer catches taps meant for the screen below.
      inert={blocked || !present}
      {...swipe}
    >
      <Pane covered={covered}>
        {isEvent ? (
          <AnimatePresence>
            {[pages.peek < 0 ? before! : null, url, pages.peek > 0 ? after! : null].map((page, i) =>
              page ? <EventPage key={page} url={page} strip={pages.strip} place={pages.place + i - 1} backLabel={backLabel} top={top && page === url} /> : null,
            )}
          </AnimatePresence>
        ) : (
          <Page url={url} backLabel={backLabel} top={top} />
        )}
      </Pane>
    </motion.section>
  );
}

/** One value per depth of the stack (0 = the tab root): how far the screen there is covered by the one above. */
function useCovers(): (depth: number) => MotionValue<number> {
  const values = useRef<MotionValue<number>[]>([]);
  return (depth) => (values.current[depth] ??= motionValue(0));
}

const Stage = memo(function Stage({ nav, unread }: { nav: Nav; unread: number }) {
  const { stack, ids, roots, move } = nav;
  const { root, layers } = stack;
  const wide = useStore($wide);
  const covers = useCovers();
  const activeTab = tabOf(root)!;
  const top = topUrl(stack);
  const detailOpen = isDetail(top);
  const change = useMemo((): StackChange => ({ move, height: layers.length }), [move, layers.length]);

  // Screens in the lane of the list; an event beside it covers nothing.
  const main = layers.filter((l) => !(wide && isDetail(l)));

  return (
    <div className={`app${detailOpen ? " has-detail" : ""}${layers.length ? " has-layers" : ""}`} inert={!!useStore($overlay)}>
      <Sidebar active={activeTab} unread={unread} />
      <main className="stage">
        <BesideContext.Provider value={wide && detailOpen ? top : undefined}>
          {TABS.filter((t) => roots[t.id]).map((t) => (
            <TabRoot
              key={t.id}
              tab={t.id}
              url={roots[t.id]!}
              active={t.id === activeTab}
              blocked={main.length > 0}
              top={t.id === activeTab && !layers.length}
              move={move}
              covered={covers(0)}
            />
          ))}
          <AnimatePresence initial={false} custom={change}>
            {layers.map((url, i) => (
              <Layer
                key={ids[i]}
                url={url}
                root={root}
                depth={i}
                backLabel={pageOf(i ? layers[i - 1]! : root).title}
                aside={wide && isDetail(url)}
                blocked={main.includes(url) && main.at(-1) !== url}
                top={url === top}
                covered={covers(i + 1)}
                below={covers(i)}
              />
            ))}
          </AnimatePresence>
        </BesideContext.Provider>
        <AsideEmpty />
      </main>
      <TabBar active={activeTab} hidden={detailOpen} />
    </div>
  );
});

/** `data` is what the page was rendered with; the first render in the browser repeats it, then the stores lead. */
export function App({ data }: { data: Boot }) {
  const hydrated = useHydrated();
  const live = useStore($view);
  const view = useMemo((): ViewData => (hydrated ? live : { ...data, newSince: null }), [hydrated, live, data]);
  const nav = useStack(hydrated);
  useLinks();
  return (
    <MotionConfig reducedMotion="user" transition={SLIDE}>
      <DataContext.Provider value={view}>
        <Sprite />
        <Stage nav={nav} unread={useStore($unread).size} />
        <OverlayHost />
        <Toasts />
        <DialogHost />
      </DataContext.Provider>
    </MotionConfig>
  );
}
