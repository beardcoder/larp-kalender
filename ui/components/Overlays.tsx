/**
 * Bottom sheets and the context menu, rendered once at the root of the app (outside the animated screens).
 * Opening one adds a history entry, so the back button or gesture closes it instead of leaving the screen.
 */

import { AnimatePresence, motion, useIsPresent, useMotionValue, usePresence, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, type FC } from "react";
import { haptic } from "../lib/haptics.ts";
import { AWAY, FADE, followPull, glide, LEAVE, SNAP, useSwipe } from "../lib/motion.ts";
import { popOverlay, pushOverlay, useOverlayEntry } from "../lib/router.ts";
import { atom, useStore } from "../lib/store.ts";
import { Icon, type IconName } from "./Icon.tsx";

export interface MenuItem {
  label: string;
  icon: IconName;
  run: () => void;
  destructive?: boolean;
}

export type SheetBody = FC<{ close: () => void }>;

type Overlay =
  | { kind: "sheet"; id: number; title: string; Body: SheetBody }
  | { kind: "menu"; id: number; title: string; subtitle?: string; items: MenuItem[]; x: number; y: number };

export const $overlay = atom<Overlay | null>(null);
let nextId = 1;
let waiting: (() => void)[] = [];
/** What had the focus before, to give it back. */
let opener: HTMLElement | null = null;

function open(o: Overlay): void {
  if (!$overlay.get()) {
    pushOverlay();
    opener = document.activeElement as HTMLElement | null;
  }
  $overlay.set(o);
}

export const openSheet = (title: string, Body: SheetBody) => open({ kind: "sheet", id: nextId++, title, Body });
export const openMenu = (title: string, items: MenuItem[], x: number, y: number, subtitle?: string) =>
  open({ kind: "menu", id: nextId++, title, subtitle, items, x, y });

/** Closes the open overlay; resolves once its history entry is gone (safe to navigate afterwards). */
export function closeOverlay(): Promise<void> {
  if (!$overlay.get()) return Promise.resolve();
  return new Promise((resolve) => {
    waiting.push(resolve);
    popOverlay();
  });
}

const close = () => void closeOverlay();

/** The history entry is gone, by one of the buttons here or by going back. */
function finish(): void {
  $overlay.set(null);
  const done = waiting;
  waiting = [];
  for (const fn of done) fn();
}

/**
 * Backdrop handlers that close only for a tap that began on the backdrop: the finger that opened a menu with a
 * long press lifts over the backdrop, and its click must not close the menu right away.
 */
function useBackdropTap() {
  const down = useRef(false);
  return {
    onPointerDown: () => void (down.current = true),
    onClick: () => {
      if (down.current) close();
      down.current = false;
    },
  };
}

const onEscape = (e: React.KeyboardEvent) => void (e.key === "Escape" && close());

/** From below on phones, following the finger back down; a window in the middle of larger screens. */
function Sheet({ o }: { o: Extract<Overlay, { kind: "sheet" }> }) {
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [present, remove] = usePresence();
  const floats = useRef(false);
  /** 0 = open, 1 = moved down by its own height. */
  const down = useMotionValue(1);
  const y = useTransform(down, [0, 1], ["0%", "100%"]);
  const shown = useMotionValue(0);
  const leaving = useRef<Promise<unknown> | null>(null);

  const leave = () => {
    if (!floats.current) return Promise.all([glide(down, 1, AWAY), glide(shown, 0, { duration: 0.28 })]);
    return Promise.all([glide(down, down.get() + 0.04, LEAVE), glide(shown, 0, LEAVE)]);
  };

  useLayoutEffect(() => {
    if (!present) return void (leaving.current ?? leave()).then(remove);
    floats.current = matchMedia("(min-width: 760px)").matches;
    down.jump(floats.current ? 0.05 : 1);
    void glide(down, 0);
    void glide(shown, 1, { duration: 0.28 });
    sheet.current!.focus({ preventScroll: true });
  }, [present]);

  const pull = {
    onMove: (d: number) => {
      const part = Math.max(d, 0) / sheet.current!.offsetHeight;
      down.set(part);
      shown.set(1 - part);
    },
    onEnd: (d: number, speed: number, cancelled = false) => {
      if (!cancelled && (d > sheet.current!.offsetHeight * 0.25 || (speed > 500 && d > 30))) {
        haptic("light");
        leaving.current = leave();
        return close();
      }
      void glide(down, 0);
      void glide(shown, 1, FADE);
    },
  };
  const swipe = useSwipe({ axis: "y", takes: (d) => d > 0, ...pull });
  const latest = useRef(pull);
  latest.current = pull;
  useEffect(
    () =>
      followPull(body.current!, {
        accepts: (target) => !target.closest("input[type=range], textarea, select, .chips-scroll"),
        onMove: (d) => latest.current.onMove(d),
        onEnd: (d, speed) => latest.current.onEnd(d, speed),
      }),
    [],
  );

  return (
    <div className="overlay" onKeyDown={onEscape} inert={!present}>
      <motion.div className="backdrop" style={{ opacity: shown }} {...useBackdropTap()} />
      <motion.div
        ref={sheet}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={o.title}
        tabIndex={-1}
        style={{ y, opacity: floats.current ? shown : 1 }}
      >
        <div className="sheet-handle" {...swipe}>
          <div className="sheet-grabber" aria-hidden="true" />
          <header className="sheet-head">
            <h2>{o.title}</h2>
            <button type="button" className="icon-btn subtle" onClick={close} aria-label="Schließen">
              <Icon name="close" size={20} />
            </button>
          </header>
        </div>
        <div className="sheet-body" ref={body}>
          <o.Body close={close} />
        </div>
      </motion.div>
    </div>
  );
}

function Menu({ o }: { o: Extract<Overlay, { kind: "menu" }> }) {
  const menu = useRef<HTMLDivElement>(null);
  const present = useIsPresent();

  // Keep the menu on screen, near the finger, and let it grow from there.
  useLayoutEffect(() => {
    const m = menu.current!;
    const [w, h] = [m.offsetWidth, m.offsetHeight];
    const x = Math.min(Math.max(o.x - w / 2, 12), innerWidth - w - 12);
    const y = o.y + h + 24 > innerHeight ? Math.max(o.y - h - 12, 12) : o.y + 12;
    m.style.left = `${x}px`;
    m.style.top = `${y}px`;
    m.style.transformOrigin = `${o.x - x}px ${o.y < y ? 0 : h}px`;
    m.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, []);

  const pick = (item: MenuItem) => {
    haptic("light");
    void closeOverlay().then(item.run);
  };

  return (
    <motion.div className="overlay" onKeyDown={onEscape} initial="closed" animate="open" exit="closed" inert={!present}>
      <motion.div className="backdrop backdrop-blur" variants={{ closed: { opacity: 0 }, open: { opacity: 1 } }} transition={FADE} {...useBackdropTap()} />
      <motion.div
        ref={menu}
        className="menu"
        role="menu"
        aria-label={o.title}
        variants={{ closed: { opacity: 0, scale: 0.85, transition: LEAVE }, open: { opacity: 1, scale: 1, transition: { ...SNAP, opacity: { duration: 0.14 } } } }}
      >
        <div className="menu-head">
          <strong>{o.title}</strong>
          {o.subtitle ? <span>{o.subtitle}</span> : null}
        </div>
        {o.items.map((item) => (
          <button type="button" role="menuitem" className={`menu-item${item.destructive ? " is-destructive" : ""}`} onClick={() => pick(item)} key={item.label}>
            <span>{item.label}</span>
            <Icon name={item.icon} size={20} />
          </button>
        ))}
      </motion.div>
    </motion.div>
  );
}

export function OverlayHost() {
  const o = useStore($overlay);
  const entry = useOverlayEntry();
  useLayoutEffect(() => {
    if (!entry) finish();
  }, [entry]);
  // The app below is inert while an overlay is open and takes the focus back afterwards.
  useEffect(() => {
    if (o || !opener) return;
    if (opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }, [o]);
  return <AnimatePresence>{!o ? null : o.kind === "sheet" ? <Sheet o={o} key={o.id} /> : <Menu o={o} key={o.id} />}</AnimatePresence>;
}
