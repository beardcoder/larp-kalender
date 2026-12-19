/**
 * Notification center: announced activity from the server (same for everyone, last 30 days) plus reminders for
 * bookmarked events, computed on the device with the same rules as the push reminders. Only the ids of seen and
 * dismissed entries are stored, on the device, and pruned once they leave the feed.
 */

import { computed, effect } from "hono/jsx/signal";
import { reminderFor, type ReminderKind } from "../../lib/shared/reminders.ts";
import type { AppData } from "../../lib/shared/types.ts";
import { $data, useData } from "./data.ts";
import { $favorites } from "./state.ts";
import { persisted, update } from "./store.ts";

export interface Notice {
  id: string;
  kind: "new" | "change" | "reminder";
  reminder?: ReminderKind;
  eventId: number;
  slug: string;
  title: string;
  text: string;
  /** ISO timestamp (activity) or ISO date (reminders). */
  at: string;
  favorite: boolean;
  cancelled: boolean;
}

interface Seen {
  /** False until the first complete list was stored: on the first visit nothing counts as unread. */
  seeded: boolean;
  ids: string[];
}

const $seen = persisted<Seen>("lk.seen", { seeded: false, ids: [] });
const $dismissed = persisted<string[]>("lk.dismissed", []);

function collect({ events, activity, today }: Pick<AppData, "events" | "activity" | "today">, favorites: number[]) {
  const byId = new Map(events.map((e) => [e.id, e]));
  const reminders: Notice[] = [];
  for (const id of favorites) {
    const e = byId.get(id);
    const r = e && reminderFor(e, today);
    if (e && r)
      reminders.push({ id: `${r.kind}-${e.id}`, kind: "reminder", reminder: r.kind, eventId: e.id, slug: e.slug, title: r.title, text: r.body, at: r.since, favorite: true, cancelled: false });
  }
  reminders.sort((a, b) => byId.get(a.eventId)!.startDate.localeCompare(byId.get(b.eventId)!.startDate));
  const items: Notice[] = activity.map((i) => ({
    ...i,
    favorite: favorites.includes(i.eventId),
    cancelled: i.kind === "change" && /^abgesagt/i.test(i.text),
  }));
  return { reminders, items, ids: [...reminders, ...items].map((n) => n.id) };
}

function unreadOf(ids: string[], seen: Seen, dismissed: string[]): Set<string> {
  if (!seen.seeded) return new Set();
  const hidden = new Set(dismissed);
  const known = new Set(seen.ids);
  return new Set(ids.filter((id) => !hidden.has(id) && !known.has(id)));
}

/** Notices for the current data (from the page on the server, from `$data` in the browser) and the unread ones. */
export function useNotices() {
  const all = collect(useData(), $favorites.value);
  const dismissed = $dismissed.value;
  const hidden = new Set(dismissed);
  const visible = (n: Notice) => !hidden.has(n.id);
  return { reminders: all.reminders.filter(visible), activity: all.items.filter(visible), unread: unreadOf(all.ids, $seen.value, dismissed) };
}

/** Browser only: ids of unread notices for the current data. */
export const $unread = computed(() => unreadOf(collect($data.value, $favorites.value).ids, $seen.value, $dismissed.value));

/**
 * Browser only: seeds the seen list on the first visit, forgets ids that left the feed (so local storage stays
 * tiny) and keeps the unread count on the app icon.
 */
export function startNotices(): void {
  effect(() => {
    const { ids } = collect($data.value, $favorites.value);
    const seen = $seen.value;
    const dismissed = $dismissed.value;
    if (!seen.seeded) return void ($seen.value = { seeded: true, ids });
    const current = new Set(ids);
    if (seen.ids.some((id) => !current.has(id))) $seen.value = { seeded: true, ids: seen.ids.filter((id) => current.has(id)) };
    if (dismissed.some((id) => !current.has(id))) $dismissed.value = dismissed.filter((id) => current.has(id));
    setAppBadge(unreadOf(ids, seen, dismissed).size);
  });
}

export function dismiss(ids: string[]): void {
  update($seen, (s) => ({ ...s, ids: [...new Set([...s.ids, ...ids])] }));
  update($dismissed, (d) => [...new Set([...d, ...ids])]);
}

export function markSeen(ids: string[]): void {
  update($seen, (s) => ({ seeded: true, ids: [...new Set([...s.ids, ...ids])] }));
}

/** Unread count on the app icon (Badging API, where supported). */
export function setAppBadge(count: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  void (count ? nav.setAppBadge?.(count) : nav.clearAppBadge?.())?.catch(() => undefined);
}
