/**
 * App data (events, activity, account) and the calls to the server. The page embeds the data for the first render;
 * afterwards the app refreshes it from /api/app when the server hints at changes, on pull-to-refresh and when the
 * app comes back to the foreground.
 */

import { createContext, useContext } from "hono/jsx";
import { signal } from "hono/jsx/signal";
import type { Account, AppData, LarpEvent } from "../../lib/shared/types.ts";
import { $favorites, $lastVisit } from "./state.ts";
import { watch } from "./store.ts";

export interface ViewData extends AppData {
  /** Events created after this moment are marked "Neu" (previous visit; null on the first visit and on the server). */
  newSince: string | null;
  /** Events outside the upcoming list that were opened directly (past events). */
  extra?: LarpEvent[];
}

/** Boot data embedded in the page: the app data plus an event opened directly that is not in the upcoming list. */
export interface Boot extends AppData {
  extra?: LarpEvent[];
}

const EMPTY: AppData = { events: [], activity: [], today: "1970-01-01", account: null };

/** Browser only: the app data, written on boot and by every refresh. The server render passes its data as props. */
export const $data = signal<AppData>(EMPTY);
export const $newSince = signal<string | null>(null);
/** Browser only: events loaded one by one (opened directly or by a link), by slug; null = not found. */
export const $extra = signal<Record<string, LarpEvent | null>>({});

/** Looks an event up by slug; loads it from the server when it is not part of the upcoming list (past events). */
export function findEvent(data: ViewData, slug: string): LarpEvent | null | undefined {
  const known = data.events.find((e) => e.slug === slug) ?? data.extra?.find((e) => e.slug === slug);
  if (known || typeof window === "undefined") return known ?? null;
  const cached = $extra.value[slug];
  if (cached !== undefined || loading.has(slug)) return cached;
  loading.add(slug);
  void fetch(`/api/events/${encodeURIComponent(slug)}`)
    .then((r): Promise<{ event: LarpEvent | null }> | { event: null } => (r.ok ? r.json() : { event: null }))
    .catch(() => ({ event: null }))
    .then(({ event }) => ($extra.value = { ...$extra.peek(), [slug]: event }))
    .finally(() => loading.delete(slug));
  return undefined;
}

const loading = new Set<string>();

/** The data screens render: the server's per-request data, or `$data` in the browser (provided by App). */
export const DataContext = createContext<ViewData>({ events: [], activity: [], today: "1970-01-01", account: null, newSince: null });
export const useData = () => useContext(DataContext);

export class ApiError extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError("Keine Verbindung. Bitte später erneut versuchen.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "Das hat nicht geklappt. Bitte erneut versuchen.");
  return data;
}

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
function setAccount(account: Account | null, data: AppData = $data.peek()): void {
  $data.value = { ...data, account };
  if (!account) {
    syncedFor = null;
    return;
  }
  if (syncedFor === account.email) return;
  syncedFor = account.email;
  const union = [...new Set([...account.favorites, ...$favorites.peek()])];
  const local = $favorites.peek();
  if (union.length !== local.length || union.some((id, i) => id !== local[i])) $favorites.value = union;
}

/** Every bookmark change of a signed-in visitor is saved to the account. */
export function startFavoriteSync(): void {
  watch($favorites, (ids) => {
    if (!syncedFor) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void call("PUT", "/api/account/favorites", { ids }).catch(() => undefined), 600);
  });
}

export function initData({ extra, ...boot }: Boot): void {
  setAccount(boot.account, boot);
  if (extra?.length) $extra.value = Object.fromEntries(extra.map((e) => [e.slug, e]));
  $newSince.value = $lastVisit.peek();
  // Remember this visit for the "Neu" markers of the next one.
  setTimeout(() => ($lastVisit.value = new Date().toISOString()), 10_000);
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
  $favorites.value = [];
  setAccount(null);
}

export async function rotateFeedToken(): Promise<void> {
  setAccount((await call<AccountReply>("POST", "/api/account/feed-token")).account);
}

export async function suggestEvent(input: Record<string, unknown>): Promise<void> {
  await call("POST", "/api/suggestions", input);
}
