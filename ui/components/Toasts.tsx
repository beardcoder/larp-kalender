/** Short confirmations at the bottom, optionally with an action ("Rückgängig"). They leave on their own or with a swipe. */

import { AnimatePresence, motion, useMotionValue } from "motion/react";
import { glide, LEAVE, rubber, SNAP, useSwipe } from "../lib/motion.ts";
import { atom, useStore } from "../lib/store.ts";

interface ToastData {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

const $toasts = atom<ToastData[]>([]);
let nextId = 1;

const remove = (id: number) => $toasts.set((list) => list.filter((t) => t.id !== id));

export function toast(text: string, action?: ToastData["action"]): void {
  const id = nextId++;
  $toasts.set((list) => [...list.slice(-1), { id, text, action }]);
  setTimeout(() => remove(id), action ? 5000 : 2800);
}

function Toast({ id, text, action }: ToastData) {
  const y = useMotionValue(0);
  const swipe = useSwipe({
    axis: "y",
    onMove: (d) => y.set(d > 0 ? d : -rubber(-d, 24)),
    onEnd: (d, speed, cancelled) => (!cancelled && (d > 24 || speed > 300) ? remove(id) : void glide(y, 0, SNAP)),
  });
  return (
    <motion.div
      className="toast-slot"
      initial={{ opacity: 0, height: 0, scale: 0.94 }}
      animate={{ opacity: 1, height: "auto", scale: 1 }}
      exit={{ opacity: 0, height: 0, scale: 0.94, transition: LEAVE }}
      transition={SNAP}
    >
      <motion.div className="toast" style={{ y }} {...swipe}>
        <span>{text}</span>
        {action ? (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              action.run();
              remove(id);
            }}
          >
            {action.label}
          </button>
        ) : null}
      </motion.div>
    </motion.div>
  );
}

export function Toasts() {
  const list = useStore($toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>
        {list.map((t) => (
          <Toast key={t.id} {...t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
