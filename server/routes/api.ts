/**
 * JSON API: public event data (also used by external widgets), the app's data endpoint, live updates, place search,
 * web push, and the member endpoints of the app (sign-in, profile, synced bookmarks, suggestions).
 *
 * Handlers follow Hono's `defineHandler()` style: request bodies are validated with zod before the handler runs;
 * a failed validation becomes a 400 with a German message (see `onError` in server/app.ts).
 */

import { Hono, type Context } from "hono";
import { defineHandler, defineMiddleware } from "hono/handler";
import { z } from "zod";
import { feedToken, setFavorites } from "../../lib/server/account.ts";
import { getApp } from "../../lib/server/app.ts";
import { eventCreateSchema, listPublicEvents, toPublicEvent, today } from "../../lib/server/events.ts";
import { PlaceSearch } from "../../lib/server/geocode.ts";
import { cached, filterFromQuery, privateJson } from "../../lib/server/http.ts";
import { subscriptionSchema } from "../../lib/server/push.ts";
import { limits, type RateLimiter } from "../../lib/server/rate-limit.ts";
import { createUser, deleteUser, updateUser, verifyLogin } from "../../lib/server/users.ts";
import type { AppData, User } from "../../lib/shared/types.ts";
import { accountOf, clientIp, currentUser, isStaff, signIn, signOut } from "../session.ts";

export const api = new Hono();

/** Everything the app renders: upcoming events, recent activity and the signed-in account. */
export function appData(c: Context): AppData {
  const { db, push } = getApp();
  return { events: listPublicEvents(db, {}), activity: push.activity(), today: today(), account: accountOf(currentUser(c)) };
}

const fail = (c: Context, error: string, status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503 = 400) => c.json({ error }, status);

/** Rejects a client that called too often (per IP, fixed window). */
const rateLimit = (limiter: RateLimiter, error: string) =>
  defineMiddleware(async (c, next) => {
    if (!limiter.allow(clientIp(c))) return fail(c, error, 429);
    await next();
  });

/** Requires a signed-in visitor and passes them on as `c.var.user`. */
const member = defineMiddleware<{ Variables: { user: User } }>(async (c, next) => {
  const user = currentUser(c);
  if (!user) return fail(c, "Nicht angemeldet.", 401);
  c.set("user", user);
  await next();
});

/** Bots fill in the hidden `website` field; they get a success answer and nothing happens. */
const honeypot = (answer: object) =>
  defineMiddleware(async (c, next) => {
    const b = (await c.req.json().catch(() => null)) as { website?: unknown } | null;
    if (typeof b?.website === "string" && b.website) return c.json(answer);
    await next();
  });

/* ---------- public data ---------- */

api.get("/events", (c) => {
  const filter = filterFromQuery(new URL(c.req.url).searchParams);
  return cached(c.req.raw, () => ({ events: listPublicEvents(getApp().db, filter), today: today() }), { "content-type": "application/json" });
});

api.get("/events/:id", (c) => {
  const e = getApp().getEvent(c.req.param("id"));
  return e && e.status !== "draft" ? c.json({ event: toPublicEvent(e) }) : fail(c, "Nicht gefunden.", 404);
});

api.get("/app", (c) => privateJson(c.req.raw, appData(c)));

api.get("/notifications", (c) => {
  const { push } = getApp();
  return cached(c.req.raw, () => ({ items: push.activity(), today: today() }), { "content-type": "application/json" }, push.activityVersion());
});

/** Server-Sent Events: hints for open app windows to refresh. */
api.get("/live", (c) => getApp().live.stream(c.req.raw));

let places: PlaceSearch | null = null;

/** Place search for the radius filter (postcode or town -> coordinates), proxied so visitor IPs stay here. */
api.get(
  "/places",
  defineHandler({ query: z.object({ q: z.string().default("") }) })(async (c, { query }) => {
    if (query.q.trim().length < 2) return { places: [] };
    if (!limits.places.allow(clientIp(c))) return fail(c, "Zu viele Suchanfragen. Bitte später erneut versuchen.", 429);
    places ??= new PlaceSearch(getApp().cfg.contactEmail);
    try {
      return { places: await places.search(query.q) };
    } catch (err) {
      console.warn("[places]", (err as Error).message);
      return fail(c, "Ortssuche gerade nicht erreichbar.", 502);
    }
  }),
);

/* ---------- web push ---------- */

const endpointBody = z.object({ endpoint: z.string().url().max(2000) });

api.get("/push/key", defineHandler(() => ({ publicKey: getApp().push.publicKey })));

api.post(
  "/push/subscribe",
  defineHandler({ json: subscriptionSchema })(rateLimit(limits.push, "Zu viele Anfragen."), (c, { json }) =>
    getApp().push.subscribe(json) ? { ok: true } : fail(c, "Benachrichtigungen sind gerade nicht verfügbar.", 503),
  ),
);

api.post(
  "/push/unsubscribe",
  defineHandler({ json: endpointBody })((_c, { json }) => {
    getApp().push.unsubscribe(json.endpoint);
    return { ok: true };
  }),
);

api.post(
  "/push/test",
  defineHandler({ json: endpointBody })(async (c, { json }) => ({
    ok: limits.pushTest.allow(clientIp(c)) && (await getApp().push.test(json.endpoint)),
  })),
);

/* ---------- member account (JSON only: cross-site forms cannot send it, see csrf in server/app.ts) ---------- */

api.post(
  "/auth/login",
  defineHandler({ json: z.object({ email: z.string().max(200), password: z.string().max(200) }) })(
    rateLimit(limits.login, "Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen."),
    async (c, { json }) => {
      const user = await verifyLogin(getApp().db, json.email, json.password);
      if (!user) return fail(c, "E-Mail oder Passwort ist falsch.", 401);
      signIn(c, user.id);
      return { account: accountOf(user) };
    },
  ),
);

const registerSchema = z.object({
  email: z.string().trim().email("Bitte eine gültige E-Mail-Adresse angeben."),
  name: z.string().trim().min(2, "Name: mindestens 2 Zeichen").max(60, "Name: höchstens 60 Zeichen"),
  password: z.string().min(10, "Passwort: mindestens 10 Zeichen").max(200),
});

api.post(
  "/auth/register",
  defineHandler({ json: registerSchema })(
    honeypot({ account: null }),
    rateLimit(limits.signup, "Zu viele Registrierungen. Bitte später erneut versuchen."),
    async (c, { json }) => {
      try {
        const user = await createUser(getApp().db, { ...json, role: "member" });
        signIn(c, user.id);
        return { account: accountOf(user) };
      } catch {
        return fail(c, "Für diese E-Mail-Adresse gibt es schon ein Konto. Melde dich an.", 409);
      }
    },
  ),
);

api.post(
  "/auth/logout",
  defineHandler((c) => {
    signOut(c);
    return { ok: true };
  }),
);

const profileSchema = z.object({
  name: z.string().trim().min(2, "Name: 2 bis 60 Zeichen").max(60, "Name: 2 bis 60 Zeichen"),
  password: z.union([z.literal(""), z.string().min(10, "Passwort: mindestens 10 Zeichen").max(200)]).default(""),
  currentPassword: z.string().max(200).default(""),
});

api.patch(
  "/account",
  defineHandler({ json: profileSchema })(member, async (c, { json }) => {
    const user = c.var.user;
    if (json.password && !(await verifyLogin(getApp().db, user.email, json.currentPassword)))
      return fail(c, "Das aktuelle Passwort ist falsch.", 403);
    const updated = await updateUser(getApp().db, user.id, { name: json.name, password: json.password || undefined });
    // A password change ends all sessions; keep this device signed in.
    if (json.password) signIn(c, user.id);
    return { account: accountOf(updated) };
  }),
);

api.post(
  "/account/delete",
  defineHandler({ json: z.object({ password: z.string().max(200) }) })(member, async (c, { json }) => {
    const user = c.var.user;
    if (isStaff(user)) return fail(c, "Redaktionskonten werden im Backend verwaltet.", 403);
    if (!(await verifyLogin(getApp().db, user.email, json.password))) return fail(c, "Das Passwort ist falsch.", 403);
    deleteUser(getApp().db, user.id);
    signOut(c);
    return { ok: true };
  }),
);

/** Replaces the bookmarks of the signed-in account (the device list is the source, merged on sign-in). */
api.put(
  "/account/favorites",
  defineHandler({ json: z.object({ ids: z.array(z.coerce.number().int().positive()).max(2000) }) })(member, (c, { json }) => ({
    favorites: setFavorites(getApp().db, c.var.user.id, json.ids),
  })),
);

api.post(
  "/account/feed-token",
  defineHandler(member, (c) => {
    feedToken(getApp().db, c.var.user.id, true);
    return { account: accountOf(c.var.user) };
  }),
);

/* ---------- suggestions from the public form (land as drafts) ---------- */

/** Form values arrive as strings; empty fields are left out so optional fields stay optional. */
const trimmedStrings = (v: unknown) => {
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "website") continue;
    if (Array.isArray(x)) out[k] = x;
    else if (typeof x === "string" && x.trim()) out[k] = x.trim();
  }
  return out;
};

const suggestionSchema = z.preprocess(
  trimmedStrings,
  eventCreateSchema
    .pick({
      title: true, startDate: true, endDate: true, city: true, postalCode: true, venue: true, organizer: true,
      websiteUrl: true, registrationUrl: true, genres: true, eventType: true, summary: true, priceText: true,
    })
    .extend({ submitter: z.string().trim().max(200).optional() }),
);

api.post(
  "/suggestions",
  defineHandler({ json: suggestionSchema })(
    honeypot({ ok: true }),
    rateLimit(limits.suggest, "Zu viele Vorschläge in kurzer Zeit. Bitte später erneut versuchen."),
    (c, { json }) => {
      const { submitter, ...data } = json;
      try {
        getApp().createEvent(
          { ...data, status: "draft", notesInternal: `Vorschlag über das Formular${submitter ? ` von ${submitter}` : ""}.` },
          null,
          "suggestion",
          true,
        );
      } catch (e) {
        return fail(c, (e as Error).message);
      }
      return { ok: true };
    },
  ),
);
