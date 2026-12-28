/**
 * App data (events, activity, account) and the calls to the server. The page embeds the data for the first render;
 * afterwards the app refreshes it from /api/app when the server hints at changes, on pull-to-refresh and when the
 * app comes back to the foreground.
 */

import { createContext, useContext, useEffect } from "react";
import type { Account, AppData, LarpEvent } from "../../lib/shared/types.ts";
import { call } from "./api.ts";
import { $favorites, $lastVisit } from "./state.ts";
import { atom, useStore } from "./store.ts";

export interface ViewData extends AppData {
  /** Events created after this moment are marked "Neu" (previous visit; null on the first visit and on the server). */
  newSince: string | null;
  /** Events outside the upcoming list that were opened directly (past events). */
  extra?: LarpEvent[];
  /** Time of the server render, while hydrating it: "vor 3 Stunden" must come out the same on both sides. */
  renderedAt?: number;
}

/** Boot data embedded in the page: the app data plus an event opened directly that is not in the upcoming list. */
export interface Boot extends AppData {
  extra?: LarpEvent[];
  /** Slug of an event page that does not exist. */
  missing?: string;
  renderedAt: number;
}

const EMPTY: AppData = { events: [], activity: [], today: "1970-01-01", account: null };

/** Browser only: the app data, written on boot and by every refresh. The server render passes its data as props. */
export const $data = atom<AppData>(EMPTY);
export const $newSince = atom<string | null>(null);
/** Browser only: events loaded one by one (opened directly or by a link), by slug; null = not found. */
export const $extra = atom<Record<string, LarpEvent | null>>({});

const loading = new Set<string>();

function loadEvent(slug: string): void {
  if (loading.has(slug) || slug in $extra.get()) return;
  loading.add(slug);
  void fetch(`/api/events/${encodeURIComponent(slug)}`)
    .then((r): Promise<{ event: LarpEvent | null }> | { event: null } => (r.ok ? r.json() : { event: null }))
    .catch(() => ({ event: null }))
    .then(({ event }) => $extra.set((x) => ({ ...x, [slug]: event })))
    .finally(() => loading.delete(slug));
}

/**
 * An event by slug; loaded from the server when it is not part of the upcoming list (past events).
 * undefined = still loading, null = there is no such event.
 */
export function useEvent(slug: string): LarpEvent | null | undefined {
  const { events, extra, renderedAt } = useData();
  const loaded = useStore($extra)[slug];
  const known = events.find((e) => e.slug === slug) ?? extra?.find((e) => e.slug === slug) ?? loaded;
  // The server looked everything up already.
  const missing = known === undefined && renderedAt === undefined;
  useEffect(() => {
    if (missing) loadEvent(slug);
  }, [missing, slug]);
  return missing ? undefined : (known ?? null);
}

/** The data screens render: the server's per-request data, or `$data` in the browser (provided by App). */
export const DataContext = createContext<ViewData>({ events: [], activity: [], today: "1970-01-01", account: null, newSince: null });
export const useData = () => useContext(DataContext);

let refreshing: Promise<boolean> | null = null;

/** Reloads the app data (the browser revalidates with the ETag, so unchanged data costs a 304). */
export function refresh(): Promise<boolean> {
  refreshing ??= fetch("/api/app", { cache: "no-cache", credentials: "same-origin" })
    .then(async (res) => {
      if (!res.ok) return false;
      const next = (await res.json()) as AppData;
      setAccount(next.account, next);
      return true;
    })
    .catch(() => false)
    .finally(() => (refreshing = null));
  return refreshing;
}

/* ---------- account and synced bookmarks ---------- */

let syncedFor: string | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Sets the account; on sign-in, bookmarks of the device and of the account are merged once. */
function setAccount(account: Account | null, data: AppData = $data.get()): void {
  $data.set({ ...data, account });
  if (!account) {
    syncedFor = null;
    return;
  }
  if (syncedFor === account.email) return;
  syncedFor = account.email;
  const union = [...new Set([...account.favorites, ...$favorites.get()])];
  const local = $favorites.get();
  if (union.length !== local.length || union.some((id, i) => id !== local[i])) $favorites.set(union);
}

/** Every bookmark change of a signed-in visitor is saved to the account. */
export function startFavoriteSync(): void {
  $favorites.subscribe(() => {
    if (!syncedFor) return;
    const ids = $favorites.get();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void call("PUT", "/api/account/favorites", { ids }).catch(() => undefined), 600);
  });
}

export function initData({ extra, missing, renderedAt: _, ...data }: Boot): void {
  setAccount(data.account, data);
  if (extra?.length) $extra.set(Object.fromEntries(extra.map((e) => [e.slug, e])));
  if (missing) $extra.set({ [missing]: null });
  $newSince.set($lastVisit.get());
  // Remember this visit for the "Neu" markers of the next one.
  setTimeout(() => $lastVisit.set(new Date().toISOString()), 10_000);
}

type AccountReply = { account: Account | null };

export async function login(email: string, password: string): Promise<void> {
  setAccount((await call<AccountReply>("POST", "/api/auth/login", { email, password })).account);
}

export async function register(input: { name: string; email: string; password: string; website: string }): Promise<void> {
  setAccount((await call<AccountReply>("POST", "/api/auth/register", input)).account);
}

export async function logout(): Promise<void> {
  await call("POST", "/api/auth/logout");
  setAccount(null);
}

export async function updateProfile(input: { name: string; password: string; currentPassword: string }): Promise<void> {
  setAccount((await call<AccountReply>("PATCH", "/api/account", input)).account);
}

export async function deleteAccount(password: string): Promise<void> {
  await call("POST", "/api/account/delete", { password });
  $favorites.set([]);
  setAccount(null);
}

export async function rotateFeedToken(): Promise<void> {
  setAccount((await call<AccountReply>("POST", "/api/account/feed-token")).account);
}

export async function suggestEvent(input: Record<string, unknown>): Promise<void> {
  await call("POST", "/api/suggestions", input);
}
