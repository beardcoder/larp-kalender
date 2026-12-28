/** The events before and after one, for paging through them: in the order of the list it was opened from. */

import { useLayoutEffect, useRef } from "react";
import { useData } from "./data.ts";
import { tabOf } from "./router.ts";
import { $favorites, $filters, $position, applyFilters } from "./state.ts";
import { useStore } from "./store.ts";

interface Neighbours {
  /** Place in the list, -1 if it is in none. */
  index: number;
  /** URLs. */
  before?: string;
  after?: string;
}

/** `root` is the URL of the tab below; without a URL there are no neighbours. */
export function useNeighbours(url: string | null, root: string): Neighbours {
  const { events, newSince } = useData();
  const favorites = useStore($favorites);
  const filters = useStore($filters);
  const origin = useStore($position);
  const last = useRef<string[]>([]);

  let list: string[] = [];
  if (url) {
    const onlyNew = filters.onlyNew || /[?&]neu=1\b/.test(root);
    const shown = tabOf(root) === "favorites" ? events.filter((e) => favorites.includes(e.id)) : applyFilters(events, { ...filters, onlyNew }, origin, newSince);
    const urls = (of: typeof events) => of.map((e) => `/termin/${e.slug}`);
    // Not in the list any more (bookmark removed): keep the order it had. Never was (notification): all events.
    list = [urls(shown), last.current, urls(events)].find((l) => l.includes(url)) ?? [];
  }
  useLayoutEffect(() => {
    last.current = list;
  });
  const index = url ? list.indexOf(url) : -1;
  return index < 0 ? { index } : { index, before: list[index - 1], after: list[index + 1] };
}
