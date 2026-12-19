/** DOM lifecycle for components: state lives in signals, DOM work (gestures, animations) in mount effects. */

import { useLayoutEffect, useRef, type RefObject } from "hono/jsx";

/**
 * A ref for an element: `fn` runs once after the element and its children are in the document, and the function
 * it returns runs when the element unmounts. (A ref callback runs before the children are attached, and an
 * inline one again on every render.)
 */
export function useMount<T extends Element>(fn: (el: T) => void | (() => void)): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    return el ? (fn(el) ?? undefined) : undefined;
  }, []);
  return ref;
}
