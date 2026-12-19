/**
 * App state lives in Hono JSX signals (`hono/jsx/signal`). Signals created here are module level:
 * the browser writes them, while the server render always reads their initial value, so per-request
 * data reaches the server render through props and context instead (see App.tsx).
 */

import { signal, untracked, type ReadonlySignal, type Signal } from "hono/jsx/signal";

export type { ReadonlySignal, Signal } from "hono/jsx/signal";

export const isBrowser = typeof window !== "undefined";

/** Write a signal from its current value without tracking it. */
export function update<T>(s: Signal<T>, fn: (prev: T) => T): void {
  s.value = fn(s.peek());
}

/** A signal mirrored to localStorage and kept in step with other tabs of the app. */
export function persisted<T>(key: string, initial: T): Signal<T> {
  const read = (): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  };
  const s = signal(isBrowser ? read() : initial);
  if (!isBrowser) return s;
  let writing = false;
  untracked(() => s.subscribe((value) => {
    if (writing) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable (private mode) */
    }
  }));
  window.addEventListener("storage", (e) => {
    if (e.key !== key) return;
    writing = true;
    s.value = read();
    queueMicrotask(() => (writing = false));
  });
  return s;
}

/**
 * Calls `fn` whenever the signal changes (not for its current value). Safe to call from ref callbacks and event
 * handlers: the subscription never attaches to a rendering component. Returns the unsubscribe function.
 */
export function watch<T>(s: ReadonlySignal<T>, fn: (value: T) => void): () => void {
  let first = true;
  return untracked(() =>
    s.subscribe((v) => {
      if (first) first = false;
      else fn(v);
    }),
  );
}
