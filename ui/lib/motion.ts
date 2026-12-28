/** Movement of the interface: one set of springs, and the gestures that move things by hand through motion values. */

import { animate, type MotionValue, type Transition } from "motion/react";
import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { haptic } from "./haptics.ts";
import { useHydrated } from "./store.ts";

/** Screens, sheets and pages: no overshoot, takes over the speed of the finger. */
export const SLIDE: Transition = { type: "spring", stiffness: 420, damping: 42, mass: 1 };
/** The same for what leaves the screen by a part of itself: gone once nobody can see the rest of the way. */
export const AWAY: Transition = { ...SLIDE, restDelta: 0.006, restSpeed: 0.2 };
/** Small things that answer a tap: thumbs, badges, the mark on a tab. */
export const SNAP: Transition = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 };
/** The same with a little overshoot, for confirmations. */
export const POP: Transition = { type: "spring", stiffness: 520, damping: 18, mass: 0.7 };
export const FADE: Transition = { duration: 0.2, ease: "easeOut" };
/** Leaving is quicker than arriving. */
export const LEAVE: Transition = { duration: 0.18, ease: [0.4, 0, 1, 1] };

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Moves a motion value, keeping the speed it has; resolves when it arrived (never, if something else took it over).
 * `MotionConfig` only covers the `animate` prop, so this asks for reduced motion itself.
 */
export function glide(value: MotionValue<number>, to: number, transition: Transition = SLIDE): Promise<void> {
  if (reducedMotion()) {
    value.jump(to);
    return Promise.resolve();
  }
  // Values between 0 and 1 stand for a whole screen: finish them to a fraction of a pixel.
  const precise = Math.abs(to - value.get()) <= 2 ? { restDelta: 0.0005, restSpeed: 0.005 } : {};
  return new Promise((onComplete) => void animate(value, to, { ...precise, ...transition, onComplete } as Transition));
}

/** Whether a component appeared while the app was in use, not with the page: only then it may animate in. */
export function useArrived(): boolean {
  const hydrated = useHydrated();
  return useState(hydrated)[0];
}

/** Rubber band resistance beyond a limit (like iOS overscroll). */
export const rubber = (d: number, limit: number) => (d <= 0 ? 0 : limit * (1 - 1 / ((d * 0.55) / limit + 1)));

/** Speed at the end of a gesture in px/s, from its last points. */
class Trail {
  private points: [time: number, at: number][] = [];
  add(time: number, at: number): void {
    this.points = [...this.points.filter(([t]) => time - t < 90), [time, at]];
  }
  speed(now: number): number {
    const [first, last] = [this.points[0], this.points.at(-1)];
    // A finger that rested before it let go does not flick.
    if (!first || !last || last[0] === first[0] || now - last[0] > 60) return 0;
    return ((last[1] - first[1]) / (last[0] - first[0])) * 1000;
  }
}

type Handlers = Partial<Record<string, (e: never) => void>>;

/** Puts several sets of event handlers on one element. */
export function together<A extends Handlers, B extends Handlers>(a: A, b: B): A & B {
  const all: Record<string, (e: never) => void> = { ...a } as never;
  for (const [name, fn] of Object.entries(b)) {
    const first = all[name];
    all[name] = first ? (e) => (first(e), fn!(e)) : fn!;
  }
  return all as unknown as A & B;
}

/* ---------- swipes along one axis ---------- */

interface SwipeHandlers {
  axis: "x" | "y";
  /** Whether this press may become the swipe at all (where it started, what is open …). */
  accepts?: (e: PointerEvent<HTMLElement>) => boolean;
  /** Asked once the finger moves along the axis: whether this element wants a swipe in this direction. */
  takes?: (direction: 1 | -1, e: PointerEvent<HTMLElement>) => boolean;
  /** Movement along the axis since the swipe took hold. */
  onMove: (distance: number) => void;
  /** Released: distance in px and speed in px/s. `cancelled` when the browser took the gesture over. */
  onEnd: (distance: number, speed: number, cancelled: boolean) => void;
}

/** Movement needed before the axis is decided. */
const SLOP = 9;

/** The finger that already swipes something: of elements inside each other, the innermost that wants it gets it. */
let taken: number | null = null;

/**
 * Handlers for an element that follows the finger along one axis and leaves the other one to scrolling (it needs the
 * matching `touch-action`). They write motion values, so nothing renders while the finger moves; the mouse is left
 * out, and a click right after a swipe is swallowed, so links do not open.
 */
export function useSwipe({ axis, accepts, takes, onMove, onEnd }: SwipeHandlers) {
  const s = useRef({ phase: "off" as "off" | "waiting" | "swiping", x: 0, y: 0, distance: 0, trail: new Trail(), swallow: false }).current;
  const end = (e: PointerEvent<HTMLElement>) => {
    const swiped = s.phase === "swiping" && e.isPrimary;
    if (e.isPrimary) s.phase = "off";
    if (!swiped) return;
    s.swallow = true;
    setTimeout(() => (s.swallow = false), 60);
    onEnd(s.distance, s.trail.speed(e.timeStamp), e.type === "pointercancel");
  };
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (!e.isPrimary) return;
      taken = null;
      s.phase = e.pointerType !== "mouse" && (!accepts || accepts(e)) ? "waiting" : "off";
      [s.x, s.y] = [e.clientX, e.clientY];
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (s.phase === "off" || !e.isPrimary) return;
      const moved = { x: e.clientX - s.x, y: e.clientY - s.y };
      if (s.phase === "waiting") {
        if (taken === e.pointerId) return void (s.phase = "off");
        const along = Math.abs(moved[axis]);
        const across = Math.abs(moved[axis === "x" ? "y" : "x"]);
        if (across > SLOP && across > along) return void (s.phase = "off");
        if (along < SLOP || along < across * 1.3) return;
        if (takes && !takes(moved[axis] > 0 ? 1 : -1, e)) return void (s.phase = "off");
        s.phase = "swiping";
        taken = e.pointerId;
        s.trail = new Trail();
        e.currentTarget.setPointerCapture(e.pointerId);
        [s.x, s.y] = [e.clientX, e.clientY]; // no jump when the swipe takes hold
        moved.x = moved.y = 0;
      }
      s.distance = moved[axis];
      s.trail.add(e.timeStamp, s.distance);
      onMove(s.distance);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture(e: MouseEvent) {
      if (!s.swallow) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/* ---------- long press (touch) and right click: context menu ---------- */

/** `onHold` tells when a finger rests on the element and when it is gone, for the element to give way under it. */
export function useLongPress(onPress: (x: number, y: number) => void, onHold?: (down: boolean) => void) {
  const s = useRef({ timer: null as ReturnType<typeof setTimeout> | null, x: 0, y: 0, fired: false }).current;
  const cancel = () => {
    if (!s.timer) return;
    clearTimeout(s.timer);
    s.timer = null;
    onHold?.(false);
  };
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      // A press that opened the menu usually ends on the menu's backdrop, so its click never reaches the row:
      // forget it on the next press, or the next tap on this row would be swallowed.
      s.fired = false;
      if (e.pointerType === "mouse") return;
      cancel();
      [s.x, s.y] = [e.clientX, e.clientY];
      onHold?.(true);
      s.timer = setTimeout(() => {
        cancel();
        s.fired = true;
        haptic("medium");
        onPress(s.x, s.y);
      }, 480);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    // Right click on desktop; Android also reports a long press on links as contextmenu.
    onContextMenu(e: MouseEvent) {
      e.preventDefault();
      if (s.fired) return;
      cancel();
      s.fired = (e.nativeEvent as globalThis.PointerEvent).pointerType !== "mouse" && e.button !== 2;
      onPress(e.clientX, e.clientY);
    },
    onClickCapture(e: MouseEvent) {
      if (!s.fired) return;
      s.fired = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/* ---------- pulling a scroll container that is already at its top ---------- */

interface PullHandlers {
  onMove: (distance: number) => void;
  onEnd: (distance: number, speed: number) => void;
  /** Whether the pull may start with this touch. */
  accepts?: (target: Element) => boolean;
}

/**
 * Follows a finger that pulls down while `scroller` cannot scroll up any further (refreshing, closing a sheet).
 * Scrolling belongs to the browser until then, which pointer events cannot take over, so this listens to touches.
 */
export function followPull(scroller: HTMLElement, { onMove, onEnd, accepts }: PullHandlers): () => void {
  let phase: "off" | "waiting" | "pulling" = "off";
  let start = { x: 0, y: 0 };
  let distance = 0;
  let trail = new Trail();

  const down = (e: TouchEvent) => {
    const t = e.touches[0]!;
    phase = e.touches.length === 1 && scroller.scrollTop <= 0 && (!accepts || accepts(e.target as Element)) ? "waiting" : "off";
    start = { x: t.clientX, y: t.clientY };
  };
  const move = (e: TouchEvent) => {
    if (phase === "off") return;
    const t = e.touches[0]!;
    if (phase === "waiting") {
      const dy = t.clientY - start.y;
      if (dy < -4 || Math.abs(t.clientX - start.x) > Math.abs(dy) || scroller.scrollTop > 0) return void (phase = "off");
      if (dy < 6) return;
      phase = "pulling";
      start.y = t.clientY;
      trail = new Trail();
    }
    e.preventDefault();
    distance = Math.max(t.clientY - start.y, 0);
    trail.add(e.timeStamp, distance);
    onMove(distance);
  };
  const up = (e: TouchEvent) => {
    const pulled = phase === "pulling";
    phase = "off";
    if (pulled) onEnd(distance, trail.speed(e.timeStamp));
  };

  scroller.addEventListener("touchstart", down, { passive: true });
  scroller.addEventListener("touchmove", move, { passive: false });
  scroller.addEventListener("touchend", up);
  scroller.addEventListener("touchcancel", up);
  return () => {
    scroller.removeEventListener("touchstart", down);
    scroller.removeEventListener("touchmove", move);
    scroller.removeEventListener("touchend", up);
    scroller.removeEventListener("touchcancel", up);
  };
}
