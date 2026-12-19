/**
 * Bottom sheets and the context menu, rendered once at the root of the app (outside the animated screens).
 * Opening one adds a history entry, so the back button or gesture closes it instead of leaving the screen.
 */

import type { FC } from "hono/jsx";
import { signal } from "hono/jsx/signal";
import { useMount } from "../lib/dom.ts";
import { dragSheet, EASE_IN, reducedMotion, tween } from "../lib/gestures.ts";
import { haptic } from "../lib/haptics.ts";
import { popInterceptors } from "../lib/router.ts";
import { isBrowser } from "../lib/store.ts";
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

const $overlay = signal<Overlay | null>(null);
let nextId = 1;
let pending: (() => void)[] = [];
/** Exit animation of the open overlay, registered by it when it mounts. */
let animateOut: (() => void) | null = null;
let closing = false;

function open(o: Overlay): void {
  if (!$overlay.peek()) history.pushState({ ...(history.state as object), overlay: true }, "");
  closing = false;
  document.documentElement.classList.add("has-overlay");
  $overlay.value = o;
}

export const openSheet = (title: string, Body: SheetBody) => open({ kind: "sheet", id: nextId++, title, Body });
export const openMenu = (title: string, items: MenuItem[], x: number, y: number, subtitle?: string) =>
  open({ kind: "menu", id: nextId++, title, subtitle, items, x, y });

/** Closes the open overlay; resolves once its history entry is gone (safe to navigate afterwards). */
export function closeOverlay(): Promise<void> {
  if (!$overlay.peek()) return Promise.resolve();
  return new Promise((resolve) => {
    pending.push(resolve);
    if ((history.state as { overlay?: boolean } | null)?.overlay) history.back();
    else finish();
  });
}

function finish(): void {
  if (!$overlay.peek() || closing) return;
  closing = true;
  document.documentElement.classList.remove("has-overlay");
  animateOut?.();
  setTimeout(() => {
    closing = false;
    animateOut = null;
    $overlay.value = null;
    const done = pending;
    pending = [];
    for (const fn of done) fn();
  }, reducedMotion() ? 0 : 230);
}

if (isBrowser)
  popInterceptors.push(() => {
    if (!$overlay.peek()) return false;
    finish();
    return true;
  });

const desktop = () => matchMedia("(min-width: 760px)").matches;

/**
 * Backdrop handlers that close only for a tap that began on the backdrop: the finger that opened a menu with a
 * long press lifts over the backdrop, and its click must not close the menu right away.
 */
function backdropTap(close: () => void) {
  let down = false;
  return {
    onPointerDown: () => (down = true),
    onClick: () => {
      if (down) close();
      down = false;
    },
  };
}

function Sheet({ o }: { o: Extract<Overlay, { kind: "sheet" }> }) {
  const close = () => void closeOverlay();
  const mount = useMount<HTMLDivElement>((overlay) => {
    const sheet = overlay.querySelector<HTMLElement>(".sheet")!;
    const body = overlay.querySelector<HTMLElement>(".sheet-body")!;
    const backdrop = overlay.querySelector<HTMLElement>(".backdrop")!;
    sheet.focus({ preventScroll: true });
    void tween(sheet, "transform", desktop() ? "translate3d(0,24px,0) scale(.98)" : "translate3d(0,100%,0)", "translate3d(0,0,0)", 420).then(
      () => (sheet.style.transform = ""),
    );
    void tween(backdrop, "opacity", "0", "1", 300);
    animateOut = () => {
      void tween(sheet, "transform", sheet.style.transform || "translate3d(0,0,0)", desktop() ? "translate3d(0,16px,0) scale(.98)" : "translate3d(0,100%,0)", 220, EASE_IN);
      void tween(backdrop, "opacity", backdrop.style.opacity || "1", "0", 220);
    };
    return dragSheet(sheet, body, backdrop, close);
  });

  return (
    <div class="overlay" ref={mount} onKeyDown={(e: KeyboardEvent) => e.key === "Escape" && close()}>
      <div class="backdrop" {...backdropTap(close)} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={o.title} tabindex={-1}>
        <div class="sheet-grabber" aria-hidden="true" />
        <header class="sheet-head">
          <h2>{o.title}</h2>
          <button type="button" class="icon-btn subtle" onClick={close} aria-label="Schließen">
            <Icon name="close" size={20} />
          </button>
        </header>
        <div class="sheet-body">
          <o.Body close={close} />
        </div>
      </div>
    </div>
  );
}

function Menu({ o }: { o: Extract<Overlay, { kind: "menu" }> }) {
  const mount = useMount<HTMLDivElement>((overlay) => {
    const m = overlay.querySelector<HTMLElement>(".menu")!;
    const backdrop = overlay.querySelector<HTMLElement>(".backdrop")!;
    // Keep the menu on screen, near the finger.
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const x = Math.min(Math.max(o.x - w / 2, 12), innerWidth - w - 12);
    const y = o.y + h + 24 > innerHeight ? Math.max(o.y - h - 12, 12) : o.y + 12;
    m.style.left = `${x}px`;
    m.style.top = `${y}px`;
    m.style.transformOrigin = `${o.x - x}px ${o.y < y ? 0 : h}px`;
    m.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    void tween(m, "transform", "scale(.85)", "scale(1)", 300);
    void tween(m, "opacity", "0", "1", 160);
    void tween(backdrop, "opacity", "0", "1", 200);
    animateOut = () => {
      void tween(m, "opacity", "1", "0", 160, EASE_IN);
      void tween(backdrop, "opacity", "1", "0", 200, EASE_IN);
    };
  });

  const pick = (item: MenuItem) => {
    haptic("light");
    void closeOverlay().then(item.run);
  };

  return (
    <div class="overlay" ref={mount} onKeyDown={(e: KeyboardEvent) => e.key === "Escape" && void closeOverlay()}>
      <div class="backdrop backdrop-blur" {...backdropTap(() => void closeOverlay())} />
      <div class="menu" role="menu" aria-label={o.title}>
        <div class="menu-head">
          <strong>{o.title}</strong>
          {o.subtitle ? <span>{o.subtitle}</span> : null}
        </div>
        {o.items.map((item) => (
          <button
            type="button"
            role="menuitem"
            class={`menu-item${item.destructive ? " is-destructive" : ""}`}
            onClick={() => pick(item)}
            key={item.label}
          >
            <span>{item.label}</span>
            <Icon name={item.icon} size={20} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function OverlayHost() {
  const o = $overlay.value;
  if (!o) return null;
  return o.kind === "sheet" ? <Sheet o={o} key={o.id} /> : <Menu o={o} key={o.id} />;
}
