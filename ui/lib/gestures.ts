/**
 * Touch gestures with native feel, without a gesture library: swipe actions on list rows, pull to refresh,
 * dragging sheets down, long press for the context menu and paging (calendar months). Animations use the
 * Web Animations API and respect prefers-reduced-motion.
 */

import { haptic } from "./haptics.ts";

export const EASE_OUT = "cubic-bezier(0.32, 0.72, 0, 1)";
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves an element to `to` (inline style stays at the end value) and resolves when the animation finished. */
export async function tween(el: HTMLElement, prop: "transform" | "opacity" | "height", from: string, to: string, ms = 320, easing = EASE_OUT): Promise<void> {
  el.style[prop] = to;
  if (reducedMotion()) return;
  await el
    .animate([{ [prop]: from }, { [prop]: to }], { duration: ms, easing })
    .finished.catch(() => undefined);
}

/** Rubber band resistance beyond a limit (like iOS overscroll). */
const rubber = (d: number, limit: number) => (d <= 0 ? 0 : limit * (1 - 1 / ((d * 0.55) / limit + 1)));

/* ---------- swipe actions on list rows ---------- */

export interface SwipeOptions {
  /** Called when the row was swiped past the threshold (or flicked). */
  onAction: () => void;
  /** Slide the row out instead of springing back (removal). */
  removes?: boolean;
}

/**
 * Drag a row to the left to reveal its action (like Mail on iOS). Vertical scrolling keeps working
 * (`touch-action: pan-y` on the row); clicks right after a drag are swallowed so links do not open.
 */
export function swipeRow(row: HTMLElement, item: HTMLElement, opts: SwipeOptions): () => void {
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dx = 0;
  let pointer: number | null = null;
  let dragging = false;
  let armed = false;
  let swallow = false;

  const set = (x: number) => {
    row.style.transform = x ? `translate3d(${x}px,0,0)` : "";
    item.style.setProperty("--reveal", String(Math.min(Math.abs(Math.min(x, 0)) / Math.max(item.offsetWidth * 0.3, 1), 1)));
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === "mouse" || pointer !== null) return;
    pointer = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startT = performance.now();
    dx = 0;
    dragging = false;
    armed = false;
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    const mx = e.clientX - startX;
    const my = e.clientY - startY;
    if (!dragging) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return void (pointer = null); // vertical scroll
      if (mx > 10 || Math.abs(mx) < 10 || Math.abs(mx) < Math.abs(my) * 1.3) return; // only leftwards
      dragging = true;
      item.classList.add("is-swiping");
      row.setPointerCapture(e.pointerId);
      startX = e.clientX; // no jump when the drag takes over
    }
    const raw = e.clientX - startX;
    dx = raw < 0 ? -Math.min(-raw, item.offsetWidth * 0.9) : -rubber(-raw, 20);
    set(dx);
    const past = dx < -item.offsetWidth * 0.3;
    if (past !== armed) {
      armed = past;
      item.classList.toggle("is-armed", armed);
      haptic("light");
    }
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    if (!dragging) return;
    dragging = false;
    swallow = true;
    setTimeout(() => (swallow = false), 60);
    item.classList.remove("is-swiping");
    const velocity = dx / Math.max(performance.now() - startT, 1); // px per ms
    const fire = armed || (velocity < -0.65 && dx < -48);
    if (fire && opts.removes) {
      void (async () => {
        await tween(row, "transform", row.style.transform || "none", `translate3d(${-item.offsetWidth - 24}px,0,0)`, 200, EASE_IN);
        item.style.overflow = "hidden";
        await tween(item, "height", `${item.offsetHeight}px`, "0px", 220);
        opts.onAction();
      })();
      return;
    }
    if (fire) {
      if (!armed) haptic("light");
      opts.onAction();
    }
    item.classList.add("is-settling");
    void tween(row, "transform", row.style.transform || "none", "translate3d(0,0,0)", 380).then(() => {
      row.style.transform = "";
      item.classList.remove("is-armed", "is-settling");
      item.style.removeProperty("--reveal");
    });
  };

  const click = (e: MouseEvent) => {
    if (!swallow) return;
    e.preventDefault();
    e.stopPropagation();
  };

  row.addEventListener("pointerdown", down);
  row.addEventListener("pointermove", move);
  row.addEventListener("pointerup", up);
  row.addEventListener("pointercancel", up);
  row.addEventListener("click", click, true);
  return () => {
    row.removeEventListener("pointerdown", down);
    row.removeEventListener("pointermove", move);
    row.removeEventListener("pointerup", up);
    row.removeEventListener("pointercancel", up);
    row.removeEventListener("click", click, true);
  };
}

/* ---------- long press (touch) and right click: context menu ---------- */

export function longPress(el: HTMLElement, onPress: (x: number, y: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start = { x: 0, y: 0 };
  let fired = false;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    el.classList.remove("is-pressing");
  };
  const down = (e: PointerEvent) => {
    // A press that opened the menu usually ends on the menu's backdrop, so its click never reaches the row:
    // forget it on the next press, or the next tap on this row would be swallowed.
    fired = false;
    if (e.pointerType === "mouse") return;
    start = { x: e.clientX, y: e.clientY };
    cancel();
    el.classList.add("is-pressing");
    timer = setTimeout(() => {
      timer = null;
      fired = true;
      el.classList.remove("is-pressing");
      haptic("medium");
      onPress(start.x, start.y);
    }, 480);
  };
  const move = (e: PointerEvent) => {
    if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  };
  const click = (e: MouseEvent) => {
    if (!fired) return;
    fired = false;
    e.preventDefault();
    e.stopPropagation();
  };
  // Right click on desktop; Android also reports a long press on links as contextmenu.
  const context = (e: MouseEvent) => {
    e.preventDefault();
    if (fired) return;
    cancel();
    fired = (e as PointerEvent).pointerType !== "mouse" && e.button !== 2;
    onPress(e.clientX, e.clientY);
  };

  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", cancel);
  el.addEventListener("pointercancel", cancel);
  el.addEventListener("pointerleave", cancel);
  el.addEventListener("click", click, true);
  el.addEventListener("contextmenu", context);
  return () => {
    cancel();
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", cancel);
    el.removeEventListener("pointercancel", cancel);
    el.removeEventListener("pointerleave", cancel);
    el.removeEventListener("click", click, true);
    el.removeEventListener("contextmenu", context);
  };
}

/* ---------- pull to refresh ---------- */

const PULL_THRESHOLD = 76;

/**
 * Pull down at the top of a scroll container to refresh. The content follows the finger with resistance,
 * the indicator turns, and holds a spinner until `onRefresh` settles. Touch only.
 */
export function pullToRefresh(scroller: HTMLElement, content: HTMLElement, indicator: HTMLElement, onRefresh: () => Promise<unknown>): () => void {
  let startY = 0;
  let startX = 0;
  let pull = 0;
  let tracking = false;
  let pulling = false;
  let armed = false;
  let busy = false;

  const render = (y: number) => {
    content.style.transform = y ? `translate3d(0,${y}px,0)` : "";
    const p = Math.min(y / PULL_THRESHOLD, 1);
    indicator.style.opacity = String(Math.min(p * 1.5, 1));
    indicator.style.setProperty("--pull", String(p));
    indicator.style.transform = `translate3d(-50%,${Math.max(y - 44, -40)}px,0)`;
  };

  const settle = async (to: number) => {
    const from = pull;
    pull = to;
    if (reducedMotion()) return render(to);
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = (t: number) => {
        const k = Math.min((t - t0) / 300, 1);
        const e = 1 - Math.pow(1 - k, 3);
        render(from + (to - from) * e);
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  };

  const start = (e: TouchEvent) => {
    if (busy || e.touches.length !== 1 || scroller.scrollTop > 0) return;
    if ((e.target as Element).closest(".no-pull")) return;
    startY = e.touches[0]!.clientY;
    startX = e.touches[0]!.clientX;
    tracking = true;
    pulling = false;
    armed = false;
  };

  const move = (e: TouchEvent) => {
    if (!tracking) return;
    const dy = e.touches[0]!.clientY - startY;
    const dx = e.touches[0]!.clientX - startX;
    if (!pulling) {
      if (dy < -4 || Math.abs(dx) > Math.abs(dy) || scroller.scrollTop > 0) return void (tracking = false);
      if (dy < 6) return;
      pulling = true;
      startY = e.touches[0]!.clientY;
      indicator.classList.remove("is-busy");
    }
    e.preventDefault();
    pull = rubber(Math.max(e.touches[0]!.clientY - startY, 0), 150);
    render(pull);
    if (pull >= PULL_THRESHOLD !== armed) {
      armed = pull >= PULL_THRESHOLD;
      indicator.classList.toggle("is-armed", armed);
      if (armed) haptic("light");
    }
  };

  const end = async () => {
    if (!tracking) return;
    tracking = false;
    if (!pulling) return;
    pulling = false;
    indicator.classList.remove("is-armed");
    if (!armed) return void settle(0);
    busy = true;
    indicator.classList.add("is-busy");
    await settle(56);
    const started = Date.now();
    try {
      await onRefresh();
    } finally {
      // A spinner that disappears instantly reads as "nothing happened".
      await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - started))));
      indicator.classList.remove("is-busy");
      await settle(0);
      busy = false;
    }
  };

  scroller.addEventListener("touchstart", start, { passive: true });
  scroller.addEventListener("touchmove", move, { passive: false });
  scroller.addEventListener("touchend", end);
  scroller.addEventListener("touchcancel", end);
  return () => {
    scroller.removeEventListener("touchstart", start);
    scroller.removeEventListener("touchmove", move);
    scroller.removeEventListener("touchend", end);
    scroller.removeEventListener("touchcancel", end);
  };
}

/* ---------- bottom sheets: drag down to close ---------- */

/**
 * The sheet follows the finger when the drag starts on its header or while its content is scrolled to the top;
 * released far enough (or flicked) it closes, otherwise it springs back.
 */
export function dragSheet(sheet: HTMLElement, body: HTMLElement, backdrop: HTMLElement | null, onClose: () => void): () => void {
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dy = 0;
  let tracking = false;
  let dragging = false;
  let fromHeader = false;

  const set = (y: number) => {
    sheet.style.transform = y ? `translate3d(0,${y}px,0)` : "";
    if (backdrop) backdrop.style.opacity = String(Math.max(1 - y / sheet.offsetHeight, 0));
  };

  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) return void (tracking = false);
    const target = e.target as HTMLElement;
    if (target.closest("input[type=range], textarea, select, .chips-scroll")) return void (tracking = false);
    tracking = true;
    dragging = false;
    dy = 0;
    startX = e.touches[0]!.clientX;
    startY = e.touches[0]!.clientY;
    startT = performance.now();
    fromHeader = !body.contains(target);
  };

  const move = (e: TouchEvent) => {
    if (!tracking) return;
    const t = e.touches[0]!;
    const my = t.clientY - startY;
    const mx = t.clientX - startX;
    if (!dragging) {
      if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) return void (tracking = false);
      if (my < 6) {
        if (my < -6) tracking = false; // scrolling up: the content's turn
        return;
      }
      if (!fromHeader && body.scrollTop > 0) return void (tracking = false);
      dragging = true;
      startY = t.clientY;
      startT = performance.now();
    }
    e.preventDefault();
    dy = Math.max(t.clientY - startY, 0);
    set(dy);
  };

  const end = () => {
    if (!tracking) return;
    tracking = false;
    if (!dragging) return;
    dragging = false;
    const velocity = dy / Math.max(performance.now() - startT, 1);
    if (dy > sheet.offsetHeight * 0.25 || (velocity > 0.5 && dy > 30)) {
      haptic("light");
      onClose();
      return;
    }
    void tween(sheet, "transform", sheet.style.transform || "none", "translate3d(0,0,0)", 340).then(() => (sheet.style.transform = ""));
    if (backdrop) void tween(backdrop, "opacity", backdrop.style.opacity || "1", "1", 240).then(() => (backdrop.style.opacity = ""));
  };

  sheet.addEventListener("touchstart", start, { passive: true });
  sheet.addEventListener("touchmove", move, { passive: false });
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
  return () => {
    sheet.removeEventListener("touchstart", start);
    sheet.removeEventListener("touchmove", move);
    sheet.removeEventListener("touchend", end);
    sheet.removeEventListener("touchcancel", end);
  };
}

/* ---------- horizontal paging (calendar months) ---------- */

/**
 * Swipe a panel sideways to page: it follows the finger, and past a quarter of its width (or on a flick)
 * slides out while the next page slides in from the other side.
 */
export function pager(el: HTMLElement, onPage: (dir: 1 | -1) => void): () => void {
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dx = 0;
  let tracking = false;
  let dragging = false;

  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    tracking = true;
    dragging = false;
    dx = 0;
    startX = e.touches[0]!.clientX;
    startY = e.touches[0]!.clientY;
    startT = performance.now();
  };
  const move = (e: TouchEvent) => {
    if (!tracking) return;
    const t = e.touches[0]!;
    const mx = t.clientX - startX;
    const my = t.clientY - startY;
    if (!dragging) {
      if (Math.abs(my) > 8 && Math.abs(my) > Math.abs(mx)) return void (tracking = false);
      if (Math.abs(mx) < 8) return;
      dragging = true;
      startX = t.clientX;
    }
    e.preventDefault();
    dx = t.clientX - startX;
    el.style.transform = `translate3d(${dx}px,0,0)`;
    el.style.opacity = String(1 - Math.min(Math.abs(dx) / el.offsetWidth, 1) * 0.5);
  };
  const end = async () => {
    if (!tracking) return;
    tracking = false;
    if (!dragging) return;
    dragging = false;
    const w = el.offsetWidth;
    const velocity = Math.abs(dx) / Math.max(performance.now() - startT, 1);
    if (Math.abs(dx) > w * 0.25 || (velocity > 0.5 && Math.abs(dx) > 30)) {
      const dir = dx < 0 ? 1 : -1;
      haptic("light");
      await tween(el, "transform", el.style.transform, `translate3d(${-dir * w * 0.6}px,0,0)`, 160, EASE_IN);
      onPage(dir);
      el.style.opacity = "";
      await tween(el, "transform", `translate3d(${dir * w * 0.6}px,0,0)`, "translate3d(0,0,0)", 300);
      el.style.transform = "";
    } else {
      el.style.opacity = "";
      await tween(el, "transform", el.style.transform, "translate3d(0,0,0)", 300);
      el.style.transform = "";
    }
  };
  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", end);
  return () => {
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", end);
    el.removeEventListener("touchcancel", end);
  };
}

/* ---------- swipe back from the left edge (pushed screens) ---------- */

export interface EdgeTarget {
  /** The screen on top, dragged to the right. */
  top: HTMLElement;
  /** The screen below, uncovered with a parallax offset. */
  under: HTMLElement | null;
}

const EDGE = 28;

/**
 * Drag a pushed screen to the right from the left edge to go back, like a navigation controller.
 * `target()` answers which screens move (null: nothing to go back to); `onBack` runs once the top screen left.
 */
export function edgeSwipe(stage: HTMLElement, target: () => EdgeTarget | null, onBack: () => void): () => void {
  let t: EdgeTarget | null = null;
  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dx = 0;
  let dragging = false;

  const place = (x: number) => {
    if (!t) return;
    const w = t.top.offsetWidth;
    const p = Math.min(Math.max(x / w, 0), 1);
    t.top.style.transform = `translate3d(${Math.max(x, 0)}px,0,0)`;
    t.top.style.setProperty("--edge-shadow", String(1 - p));
    if (t.under) {
      t.under.style.transform = `translate3d(${-30 * (1 - p)}%,0,0)`;
      t.under.style.setProperty("--dim", String(0.12 * (1 - p)));
    }
  };

  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1 || reducedMotion()) return;
    const touch = e.touches[0]!;
    if (touch.clientX > EDGE || document.documentElement.classList.contains("has-overlay")) return;
    t = target();
    if (!t) return;
    startX = touch.clientX;
    startY = touch.clientY;
    startT = performance.now();
    dx = 0;
    dragging = false;
  };

  const move = (e: TouchEvent) => {
    if (!t) return;
    const touch = e.touches[0]!;
    const mx = touch.clientX - startX;
    const my = touch.clientY - startY;
    if (!dragging) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return void (t = null);
      if (mx < 6) return;
      dragging = true;
      t.top.classList.add("is-dragging");
      t.under?.classList.add("is-uncovering");
    }
    e.preventDefault();
    dx = mx;
    place(dx);
  };

  const end = async () => {
    const cur = t;
    t = null;
    if (!cur || !dragging) return;
    dragging = false;
    const w = cur.top.offsetWidth;
    const velocity = dx / Math.max(performance.now() - startT, 1);
    const leave = dx > w * 0.35 || (velocity > 0.45 && dx > 40);
    const from = cur.top.style.transform;
    const underFrom = cur.under?.style.transform ?? "";
    const ms = leave ? Math.max(160, Math.min(320, ((w - dx) / w) * 360)) : 280;
    if (leave) haptic("light");
    await Promise.all([
      tween(cur.top, "transform", from, leave ? `translate3d(${w}px,0,0)` : "translate3d(0,0,0)", ms),
      cur.under ? tween(cur.under, "transform", underFrom, leave ? "translate3d(0,0,0)" : "translate3d(-30%,0,0)", ms) : null,
    ]);
    cur.top.classList.remove("is-dragging");
    cur.under?.classList.remove("is-uncovering");
    if (cur.under) {
      cur.under.style.transform = "";
      cur.under.style.removeProperty("--dim");
    }
    if (leave) {
      // The screen stays off-screen until the router removed it.
      onBack();
    } else {
      cur.top.style.transform = "";
      cur.top.style.removeProperty("--edge-shadow");
    }
  };

  stage.addEventListener("touchstart", start, { passive: true });
  stage.addEventListener("touchmove", move, { passive: false });
  stage.addEventListener("touchend", end);
  stage.addEventListener("touchcancel", end);
  return () => {
    stage.removeEventListener("touchstart", start);
    stage.removeEventListener("touchmove", move);
    stage.removeEventListener("touchend", end);
    stage.removeEventListener("touchcancel", end);
  };
}
