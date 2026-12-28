/** A list row that swipes to the left for one action (like Mail on iOS): to bookmark an event, or to remove the row. */

import { motion, useIsPresent, useMotionValue, useTransform } from "motion/react";
import { useLayoutEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { haptic } from "../lib/haptics.ts";
import { glide, LEAVE, POP, rubber, together, useSwipe } from "../lib/motion.ts";
import { Icon, type IconName } from "./Icon.tsx";

interface Props {
  className: string;
  icon: IconName;
  label: string;
  /** The action takes the row out of the list: it slides away, and the ones below close the gap. */
  removes?: boolean;
  /** Space between the rows, which goes with a removed one. */
  gap: number;
  onAction: () => void;
  /** The link that moves. */
  row: AnchorHTMLAttributes<HTMLAnchorElement> & { "aria-current"?: "page" };
  /** Further handlers of the link (long press). */
  handlers?: Parameters<typeof together>[1];
  scale?: ReturnType<typeof useMotionValue<number>>;
  children: ReactNode;
  after?: ReactNode;
}

export function SwipeItem({ className, icon, label, removes = false, gap, onAction, row, handlers = {}, scale, children, after }: Props) {
  const item = useRef<HTMLLIElement>(null);
  const present = useIsPresent();
  const x = useMotionValue(0);
  const visible = useTransform(x, [-3, 0], [1, 0]);
  const reveal = useTransform(x, [-72, -12], [1, 0]);
  const [armed, setArmed] = useState(false);
  const past = useRef(false);
  const arm = (on: boolean) => {
    if (on === past.current) return;
    past.current = on;
    setArmed(on);
    haptic("light");
  };

  // Taken back while it was leaving.
  useLayoutEffect(() => {
    if (present && x.get()) void glide(x, 0);
  }, [present]);

  const swipe = useSwipe({
    axis: "x",
    direction: -1,
    onMove: (d) => {
      x.set(d < 0 ? d : rubber(d, 20));
      arm(-d > item.current!.offsetWidth * 0.3);
    },
    onEnd: (d, speed, cancelled) => {
      const go = !cancelled && (past.current || (speed < -650 && d < -48));
      if (go && !past.current) haptic("light");
      if (go && removes) return void glide(x, -item.current!.offsetWidth - 24, { type: "spring", stiffness: 500, damping: 50 }).then(onAction);
      if (go) onAction();
      void glide(x, 0).then(() => {
        past.current = false;
        setArmed(false);
      });
    },
  });

  return (
    <motion.li
      ref={item}
      className={className}
      initial={removes ? { height: 0, marginTop: -gap, opacity: 0 } : false}
      animate={removes ? { height: "auto", marginTop: 0, opacity: 1 } : undefined}
      exit={{ height: 0, marginTop: -gap, opacity: 0, transition: { duration: 0.26, ease: [0.32, 0.72, 0, 1], opacity: LEAVE } }}
    >
      <motion.div className={`swipe-action${removes ? " is-remove" : ""}`} style={{ opacity: visible }} aria-hidden="true">
        <motion.span className="swipe-icon" initial={false} animate={{ scale: armed ? 1.25 : 1 }} transition={POP}>
          <Icon name={icon} />
        </motion.span>
        <motion.span style={{ opacity: reveal }}>{label}</motion.span>
      </motion.div>
      <motion.a {...(row as object)} {...together(swipe, handlers)} style={{ x, scale }}>
        {children}
      </motion.a>
      {after}
    </motion.li>
  );
}
