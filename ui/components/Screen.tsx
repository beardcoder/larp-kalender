/**
 * One screen of the app: a navigation bar that gains its title once the large title scrolls away (like iOS; on tab
 * roots, which have no back button, the large title shares the row of the bar's buttons),
 * a back button on pushed screens, its own scroll container (so every screen keeps its position),
 * pull to refresh, and an optional bar pinned to the bottom.
 */

import { createContext, useContext, type Child } from "hono/jsx";
import { useMount } from "../lib/dom.ts";
import { pullToRefresh } from "../lib/gestures.ts";
import { $scrollTop, back, type TabName } from "../lib/router.ts";
import { watch } from "../lib/store.ts";
import { Icon } from "./Icon.tsx";

export interface ScreenInfo {
  /** Set on tab roots. */
  tab?: TabName;
  /** Title of the screen below, for the back button (pushed screens only). */
  backLabel?: string;
  /** URL of a pushed screen. */
  url?: string;
}

export const ScreenContext = createContext<ScreenInfo>({});
export const useScreen = () => useContext(ScreenContext);

/** Scroll distance after which the bar takes over from a large title in its own row. */
const INLINE_TITLE = 32;

interface Props {
  title: string;
  /** Large title content; false hides it (title only in the bar). */
  large?: Child | false;
  /** Shown below the large title. */
  lead?: Child;
  actions?: Child;
  onRefresh?: () => Promise<unknown>;
  footer?: Child;
  /** Content above the large title, full width (detail hero). */
  hero?: Child;
  class?: string;
  children?: Child;
}

export function Screen({ title, large, lead, actions, onRefresh, footer, hero, class: cls = "", children }: Props) {
  const { tab, backLabel, url } = useScreen();
  const compact = large === false;
  const inline = !!tab && !compact;

  const mount = useMount<HTMLDivElement>((root) => {
    const bar = root.querySelector<HTMLElement>(".navbar")!;
    const scroller = root.querySelector<HTMLElement>(".scroller")!;
    const sentinel = root.querySelector<HTMLElement>(".sentinel")!;
    const offs: (() => void)[] = [];

    // The bar shows the title once the large title is hidden behind it, and a hairline once content scrolls below.
    // Classes are toggled directly: scrolling never re-renders the screen.
    const hero = root.querySelector<HTMLElement>(".hero");
    const onScroll = () => {
      const y = scroller.scrollTop;
      const edge = bar.offsetHeight;
      if (!edge) return; // not laid out (hidden screen)
      if (inline) {
        // Solid once the title is mostly gone, before anything below it reaches the buttons.
        bar.classList.toggle("is-shaded", y > INLINE_TITLE);
        bar.classList.toggle("is-scrolled", y > INLINE_TITLE);
        return;
      }
      // A hero behind the bar (phone) keeps it clear until the picture scrolled away; one below it (wide) does not.
      const heroBottom = hero ? hero.offsetTop + hero.offsetHeight - y : 0;
      const behind = !!hero && hero.offsetTop < edge;
      bar.classList.toggle("is-shaded", behind ? heroBottom < edge : y > 2);
      bar.classList.toggle("is-scrolled", hero ? heroBottom < edge : compact ? y > 24 : sentinel.offsetTop - y < edge);
    };
    onScroll();
    requestAnimationFrame(onScroll);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    offs.push(() => scroller.removeEventListener("scroll", onScroll));

    const ptr = root.querySelector<HTMLElement>(".ptr");
    if (onRefresh && ptr && matchMedia("(pointer: coarse)").matches)
      offs.push(pullToRefresh(scroller, root.querySelector<HTMLElement>(".content")!, ptr, onRefresh));

    // Tapping the active tab scrolls its root screen back to the top.
    if (tab) offs.push(watch($scrollTop, (s) => s.tab === tab && scroller.scrollTo({ top: 0, behavior: "smooth" })));

    return () => offs.forEach((off) => off());
  });

  const toTop = (e: MouseEvent) =>
    (e.currentTarget as HTMLElement).closest(".screen-inner")?.querySelector(".scroller")?.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <div class={`screen-inner${inline ? " is-inline" : ""} ${cls}`} ref={mount}>
      <header class="navbar">
        <div class="navbar-side navbar-start">
          {backLabel !== undefined ? (
            <button type="button" class="back-btn" onClick={() => back({ from: url })} aria-label={`Zurück zu ${backLabel}`}>
              <Icon name="back" size={24} />
              <span>{backLabel}</span>
            </button>
          ) : null}
        </div>
        <button type="button" class="navbar-title" tabindex={-1} aria-hidden="true" onClick={toTop}>
          {title}
        </button>
        <div class="navbar-side navbar-end">{actions}</div>
      </header>
      <div class="scroller">
        {onRefresh ? (
          <div class="ptr" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" pathLength={100} />
            </svg>
          </div>
        ) : null}
        <div class="content">
          {hero}
          {!compact ? (
            <header class="large-head">
              <h1 class="large-title">{large ?? title}</h1>
              {lead}
            </header>
          ) : null}
          <div class="sentinel" />
          {children}
        </div>
      </div>
      {footer ? <div class="screen-footer">{footer}</div> : null}
    </div>
  );
}
