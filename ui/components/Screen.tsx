/**
 * One screen of the app: a navigation bar that gains its title once the large title scrolls away (like iOS; on tab
 * roots, which have no back button, the large title shares the row of the bar's buttons),
 * a back button on pushed screens, its own scroll container (so every screen keeps its position),
 * pull to refresh, and an optional bar pinned to the bottom.
 */

import { motion, useMotionValue, useTransform } from "motion/react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { haptic } from "../lib/haptics.ts";
import { followPull, glide, rubber, useArrived } from "../lib/motion.ts";
import { $scrollTop, back, type TabName } from "../lib/router.ts";
import { Icon } from "./Icon.tsx";

export interface ScreenInfo {
  /** Set on tab roots. */
  tab?: TabName;
  /** Title of the screen below, for the back button (pushed screens only). */
  backLabel?: string;
  /** URL of a pushed screen. */
  url?: string;
  /** The screen the URL belongs to; it names the page. */
  top: boolean;
}

export const ScreenContext = createContext<ScreenInfo>({ top: false });
export const useScreen = () => useContext(ScreenContext);

/** Scroll distance after which the bar takes over from a large title in its own row. */
const INLINE_TITLE = 32;

interface Props {
  title: string;
  /** Large title content; false hides it (title only in the bar). */
  large?: ReactNode | false;
  /** Shown below the large title. */
  lead?: ReactNode;
  actions?: ReactNode;
  onRefresh?: () => Promise<unknown>;
  footer?: ReactNode;
  /** Content above the large title, full width (detail hero). */
  hero?: ReactNode;
  className?: string;
  /** For gestures across everything that scrolls. */
  handlers?: HTMLAttributes<HTMLDivElement>;
  children?: ReactNode;
}

export function Screen({ title, large, lead, actions, onRefresh, footer, hero, className = "", handlers, children }: Props) {
  const { tab, backLabel, url, top } = useScreen();
  const compact = large === false;
  const inline = !!tab && !compact;
  const bar = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const arrived = useArrived();
  const { pull, turn, busy, armed } = usePullToRefresh(scroller, onRefresh);
  const spinner = useTransform(pull, [0, 44, 400], [-40, 0, 356]);
  const spinnerOpacity = useTransform(pull, [0, THRESHOLD * 0.66], [0, 1]);

  // The bar shows the title once the large title is hidden behind it, and a hairline once content scrolls below.
  // Classes are toggled directly: scrolling never re-renders the screen.
  useLayoutEffect(() => {
    const [nav, scroll] = [bar.current!, scroller.current!];
    const onScroll = () => {
      const y = scroll.scrollTop;
      const edge = nav.offsetHeight;
      if (!edge) return; // not laid out (hidden screen)
      if (inline) {
        // Solid once the title is mostly gone, before anything below it reaches the buttons.
        nav.classList.toggle("is-shaded", y > INLINE_TITLE);
        nav.classList.toggle("is-scrolled", y > INLINE_TITLE);
        return;
      }
      // A hero behind the bar keeps it clear until the picture scrolled away; one below it does not.
      const picture = scroll.querySelector<HTMLElement>(".hero");
      const bottom = picture ? picture.offsetTop + picture.offsetHeight - y : 0;
      const behind = !!picture && picture.offsetTop < edge;
      nav.classList.toggle("is-shaded", behind ? bottom < edge : y > 2);
      nav.classList.toggle("is-scrolled", picture ? bottom < edge : compact ? y > 24 : sentinel.current!.offsetTop - y < edge);
    };
    onScroll();
    const later = requestAnimationFrame(onScroll);
    scroll.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(later);
      scroll.removeEventListener("scroll", onScroll);
    };
  }, [inline, compact]);

  useEffect(() => {
    if (top) document.title = title === "Termine" ? "LARP-Kalender" : `${title} · LARP-Kalender`;
  }, [title, top]);

  // Tapping the active tab scrolls its root screen back to the top.
  const toTop = () => scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
  useEffect(() => (tab ? $scrollTop.subscribe(() => $scrollTop.get().tab === tab && toTop()) : undefined), [tab]);

  return (
    <div className={`screen-inner${inline ? " is-inline" : ""} ${className}`}>
      <header className="navbar" ref={bar}>
        <div className="navbar-side navbar-start">
          {backLabel !== undefined ? (
            <button type="button" className="back-btn" onClick={() => back(url)} aria-label={`Zurück zu ${backLabel}`}>
              <Icon name="back" size={24} />
              <span>{backLabel}</span>
            </button>
          ) : null}
        </div>
        <button type="button" className="navbar-title" tabIndex={-1} aria-hidden="true" onClick={toTop}>
          {title}
        </button>
        <div className="navbar-side navbar-end">{actions}</div>
      </header>
      <div className="scroller" ref={scroller} {...handlers}>
        {onRefresh ? (
          <motion.div className={`ptr${busy ? " is-busy" : ""}${armed ? " is-armed" : ""}`} style={{ x: "-50%", y: spinner, opacity: spinnerOpacity }} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <motion.circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ pathLength: turn }} />
            </svg>
          </motion.div>
        ) : null}
        <motion.div className="content" style={{ y: pull }}>
          {hero}
          {!compact ? (
            <header className="large-head">
              <h1 className="large-title">{large ?? title}</h1>
              {lead}
            </header>
          ) : null}
          <div className="sentinel" ref={sentinel} />
          {children}
        </motion.div>
      </div>
      {footer ? (
        <motion.div className="screen-footer" initial={arrived && top ? { y: "100%" } : false} animate={{ y: "0%" }}>
          {footer}
        </motion.div>
      ) : null}
    </div>
  );
}

/* ---------- pull to refresh ---------- */

const THRESHOLD = 64;

/**
 * Pull down at the top of the screen to refresh (touch only). The content follows the finger with resistance, the
 * ring fills, and a spinner stays until `onRefresh` settles.
 */
function usePullToRefresh(scroller: RefObject<HTMLElement | null>, onRefresh?: () => Promise<unknown>) {
  const pull = useMotionValue(0);
  const turn = useTransform(pull, [0, THRESHOLD], [0, 0.82]);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    if (!refresh.current || !matchMedia("(pointer: coarse)").matches) return;
    let running = false;
    let past = false;
    const arm = (on: boolean) => {
      if (on === past) return;
      past = on;
      setArmed(on);
      if (on) haptic("light");
    };
    return followPull(scroller.current!, {
      accepts: (target) => !running && !target.closest(".no-pull"),
      onMove: (d) => {
        pull.set(rubber(d, 150));
        arm(pull.get() >= THRESHOLD);
      },
      onEnd: async () => {
        const go = past;
        arm(false);
        if (!go) return glide(pull, 0);
        running = true;
        setBusy(true);
        const started = Date.now();
        try {
          await Promise.all([glide(pull, 56), refresh.current!()]);
        } finally {
          // A spinner that disappears instantly reads as "nothing happened".
          await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - started))));
          setBusy(false);
          await glide(pull, 0);
          running = false;
        }
      },
    });
  }, []);
  return { pull, turn, busy, armed };
}
