/**
 * A list row that swipes both ways (like Mail on iOS): to the left for one action, to bookmark an event or to remove
 * the row, and to the right to stay open with a few buttons.
 */

import { motion, useIsPresent, useMotionValue, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { haptic } from "../lib/haptics.ts";
import { glide, LEAVE, POP, rubber, together, useSwipe } from "../lib/motion.ts";
import { Icon, type IconName } from "./Icon.tsx";

export interface Tool {
  label: string;
  icon: IconName;
  run: (e: MouseEvent) => void;
}

/** Width of a button behind the row; the same in app.css. */
const TOOL = 84;

interface Props {
  className: string;
  icon: IconName;
  label: string;
  /** The action takes the row out of the list: it slides away, and the ones below close the gap. */
  removes?: boolean;
  /** Space between the rows, which goes with a removed one. */
  gap: number;
  onAction: () => void;
  /** Buttons that a swipe to the right uncovers. */
  tools?: Tool[];
  /** The link that moves. */
  row: AnchorHTMLAttributes<HTMLAnchorElement> & { "aria-current"?: "page" };
  /** Further handlers of the link (long press). */
  handlers?: Parameters<typeof together>[1];
  scale?: ReturnType<typeof useMotionValue<number>>;
  children: ReactNode;
  after?: ReactNode;
}

export function SwipeItem({ className, icon, label, removes = false, gap, onAction, tools = [], row, handlers = {}, scale, children, after }: Props) {
  const item = useRef<HTMLLIElement>(null);
  const present = useIsPresent();
  const x = useMotionValue(0);
  const visible = useTransform(x, [-3, 0], [1, 0]);
  const reveal = useTransform(x, [-72, -12], [1, 0]);
  const toolsVisible = useTransform(x, [0, 3], [0, 1]);
  const width = tools.length * TOOL;
  const [open, setOpen] = useState(false);
  /** Where the row was when the finger caught it. */
  const base = useRef(0);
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

  // Touching anything else puts the row back, scrolling as well.
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "pointerdown" && item.current!.contains(e.target as Node)) return;
      setOpen(false);
      void glide(x, 0);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const swipe = useSwipe({
    axis: "x",
    takes: (direction) => {
      base.current = x.get();
      return direction < 0 || width > 0;
    },
    onMove: (d) => {
      const at = base.current + d;
      x.set(at <= width ? at : width + rubber(at - width, 48));
      arm(-at > item.current!.offsetWidth * 0.3);
    },
    onEnd: (d, speed, cancelled) => {
      const at = base.current + d;
      const stays = !cancelled && at > 0 && speed > -300 && (at > width * 0.4 || speed > 450);
      setOpen(stays);
      if (stays) return void glide(x, width);
      const go = !cancelled && (past.current || (speed < -650 && at < -48));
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
      {width ? (
        <motion.div className="swipe-tools" style={{ opacity: toolsVisible }} inert={!open}>
          {tools.map((tool) => (
            <button
              type="button"
              key={tool.label}
              onClick={(e) => {
                tool.run(e);
                setOpen(false);
                void glide(x, 0);
              }}
            >
              <Icon name={tool.icon} />
              {tool.label}
            </button>
          ))}
        </motion.div>
      ) : null}
      <motion.a
        {...(row as object)}
        {...together(swipe, handlers)}
        style={{ x, scale }}
        // Open, a tap on the row only puts it back.
        onClick={(e) => {
          if (!open) return;
          e.preventDefault();
          setOpen(false);
          void glide(x, 0);
        }}
      >
        {children}
      </motion.a>
      {after}
    </motion.li>
  );
}
