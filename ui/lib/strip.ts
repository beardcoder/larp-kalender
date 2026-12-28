/**
 * Pages that lie side by side on a strip: the months of the calendar, the events of a list. One value moves the
 * strip, under the finger or on its spring, so the page that leaves and the one that comes always touch, however
 * fast one pages. The neighbour is only there while something of it can be seen.
 */

import { useMotionValue, useMotionValueEvent, usePresence, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { haptic } from "./haptics.ts";
import { glide, rubber, SLIDE } from "./motion.ts";

interface StripOptions {
  /** The page shown, and where it stands among the others. */
  id: string;
  index: number;
  /** Whether there is a page before and after it. */
  before: boolean;
  after: boolean;
  /** What the pages fill; a swipe across it moves them by one. */
  box: RefObject<HTMLElement | null>;
  /** Shows the next (1) or the previous (-1) page. */
  onTurn: (direction: 1 | -1) => void;
  /** Pages that change by something else than a swipe slide as well, instead of just being there. */
  alwaysSlides?: boolean;
}

export function useStrip({ id, index, before, after, box, onTurn, alwaysSlides = false }: StripOptions) {
  // Places count from where the strip began: the next page shown is always a neighbour, wherever it stands.
  const [spot, setSpot] = useState({ id, index, place: 0 });
  if (spot.id !== id || spot.index !== index) setSpot({ id, index, place: spot.id === id ? spot.place : spot.place + (Math.sign(index - spot.index) || 1) });
  const { place } = spot;
  const [peek, setPeek] = useState<-1 | 0 | 1>(0);
  const strip = useMotionValue(0);
  /** Where the strip was when the finger caught it. */
  const held = useRef<number | null>(null);
  /** The swipe that turned the page: its speed in pages per second. */
  const swiped = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (strip.get() !== place) {
      if (alwaysSlides || swiped.current !== null) void glide(strip, place, { ...SLIDE, velocity: swiped.current ?? 0 });
      else strip.jump(place);
    }
    swiped.current = null;
  }, [place]);

  return {
    strip,
    place,
    /** The neighbour to show beside the page: 1 = the next, -1 = the previous, 0 = none. */
    peek,
    onMove(distance: number) {
      held.current ??= strip.get();
      const off = held.current - distance / box.current!.offsetWidth - place;
      const reaches = off > 0 ? after : before;
      strip.set(place + Math.sign(off) * (reaches ? Math.min(Math.abs(off), 1) : rubber(Math.abs(off), 0.3)));
      setPeek(!off || !reaches ? 0 : off > 0 ? 1 : -1);
    },
    onEnd(distance: number, speed: number, cancelled: boolean) {
      const width = box.current!.offsetWidth;
      const direction = distance < 0 ? 1 : -1;
      const far = Math.abs(distance) > width * 0.25;
      const flicked = Math.abs(speed) > 450 && Math.abs(distance) > 24 && Math.sign(speed) === Math.sign(distance);
      held.current = null;
      setPeek(0);
      if (cancelled || !(far || flicked) || !(direction > 0 ? after : before)) return void glide(strip, place);
      haptic("light");
      swiped.current = -speed / width;
      onTurn(direction);
    },
  };
}

/** One page on the strip, in an AnimatePresence: its position, and it goes once the strip has carried it out of sight. */
export function usePageOnStrip(strip: MotionValue<number>, place: number) {
  const [present, remove] = usePresence();
  const x = useTransform(strip, (at) => `${(place - at) * 100}%`);
  const check = () => {
    if (!present && Math.abs(place - strip.get()) > 0.995) remove();
  };
  useMotionValueEvent(strip, "change", check);
  // AnimatePresence only listens once this commit is through.
  useLayoutEffect(() => queueMicrotask(check), [present]);
  return { x, present };
}
