/**
 * App state in small stores outside of React: modules write them, components read them with `useStore()`.
 *
 * The server never writes a store: it renders with their initial values and passes the data of the request through
 * props and context (see App.tsx). Hydration reads the initial values too, so it meets the same markup, and React
 * then renders again with what this device has stored.
 */

import { useSyncExternalStore } from "react";

export const isBrowser = typeof window !== "undefined";

export interface Store<T> {
  get(): T;
  /** Calls `fn` on every change (not for the current value); returns the unsubscribe function. */
  subscribe(fn: () => void): () => void;
  /** The value on the server and while hydrating. */
  initial(): T;
}

export interface Atom<T> extends Store<T> {
  set(next: T | ((prev: T) => T)): void;
}

export function atom<T>(initial: T): Atom<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    initial: () => initial,
    set(next) {
      const to = typeof next === "function" ? (next as (prev: T) => T)(value) : next;
      if (Object.is(to, value)) return;
      value = to;
      for (const fn of [...listeners]) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

type Values<S extends readonly Store<unknown>[]> = { [K in keyof S]: S[K] extends Store<infer T> ? T : never };

/** A value derived from other stores; computed again only after one of them changed. */
export function computed<const S extends readonly Store<unknown>[], T>(sources: S, fn: (...values: Values<S>) => T): Store<T> {
  const memo = (read: (s: Store<unknown>) => unknown) => {
    let last: unknown[] | null = null;
    let value: T;
    return () => {
      const now = sources.map(read);
      if (!last || now.some((v, i) => !Object.is(v, last![i]))) {
        last = now;
        value = fn(...(now as Values<S>));
      }
      return value;
    };
  };
  return {
    get: memo((s) => s.get()),
    initial: memo((s) => s.initial()),
    subscribe(changed) {
      const offs = sources.map((s) => s.subscribe(changed));
      return () => offs.forEach((off) => off());
    },
  };
}

/** Reads a store in a component and renders it again on changes. */
export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get, store.initial);

const never = () => () => undefined;

/** False on the server and for the first render in the browser: for markup that depends on the device. */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/** An atom mirrored to localStorage and kept in step with other tabs of the app. */
export function persisted<T>(key: string, initial: T): Atom<T> {
  const store = atom(initial);
  if (!isBrowser) return store;
  const read = (): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  };
  store.set(() => read());
  let reading = false;
  store.subscribe(() => {
    if (reading) return;
    try {
      localStorage.setItem(key, JSON.stringify(store.get()));
    } catch {
      /* storage unavailable (private mode) */
    }
  });
  window.addEventListener("storage", (e) => {
    if (e.key !== key) return;
    reading = true;
    store.set(() => read());
    reading = false;
  });
  return store;
}
