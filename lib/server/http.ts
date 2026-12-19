/** Framework-free HTTP helpers: ETag caching and query filters for feeds and the JSON API. */

import type { z } from "zod";
import { getApp } from "./app.ts";
import { eventStats, today, type EventFilter } from "./events.ts";

const list = (v: string | null): string[] | undefined => (v?.trim() ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);

export function filterFromQuery(q: URLSearchParams): EventFilter {
  return {
    from: q.get("from") || undefined,
    to: q.get("to") || undefined,
    includePast: q.get("past") === "1" || q.get("past") === "true",
    genres: list(q.get("genre") ?? q.get("genres")),
    types: list(q.get("type") ?? q.get("types")),
    countries: list(q.get("country")),
    registration: list(q.get("registration")),
    ids: list(q.get("ids"))?.map(Number).filter(Number.isInteger),
    q: q.get("q") || undefined,
  };
}

const etagOf = (raw: string) => `W/"${new Bun.CryptoHasher("sha1").update(raw).digest("hex").slice(0, 20)}"`;

/** Weak ETag over the event data version, the date and the query: feeds and API answer 304 when nothing changed. */
export function cached(request: Request, body: () => string | object, headers: Record<string, string>, extra = ""): Response {
  const s = eventStats(getApp().db);
  const etag = etagOf(`${s.lastUpdate}|${s.total}|${today()}|${new URL(request.url).search}|${extra}`);
  const h = { etag, "cache-control": "public, max-age=0, must-revalidate", ...headers };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: h });
  const b = body();
  return new Response(typeof b === "string" ? b : JSON.stringify(b), { headers: h });
}

/** JSON with an ETag over the body itself, for per-user responses (private, revalidated on every use). */
export function privateJson(request: Request, body: unknown): Response {
  const text = JSON.stringify(body);
  const etag = etagOf(text);
  const headers = { etag, "cache-control": "private, no-cache", "content-type": "application/json" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(text, { headers });
}

export const zodMessage = (err: z.ZodError) => err.issues.map((i) => `${i.path.join(".") || "Eingabe"}: ${i.message}`).join("; ");
