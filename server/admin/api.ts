/**
 * JSON API of the editorial backend: events, AI connections and API tokens, users, own profile. Everything but the
 * sign-in needs a session with a staff role. It is JSON only: other sites cannot send that along with the cookie
 * (see csrf in server/app.ts).
 */

import { Hono, type Context } from "hono";
import { defineHandler, defineMiddleware } from "hono/handler";
import { z } from "zod";
import { getApp } from "../../lib/server/app.ts";
import { addDays, eventCreateSchema, eventStats, eventUpdateSchema, EventValidationError, listAdminEvents, today, type EventFilter } from "../../lib/server/events.ts";
import { listConnections, revokeConnection } from "../../lib/server/oauth.ts";
import { limits } from "../../lib/server/rate-limit.ts";
import { createApiToken, createUser, deleteApiToken, deleteUser, listApiTokens, listUsers, updateUser, verifyLogin } from "../../lib/server/users.ts";
import { EVENT_TABS, type AdminConnections, type AdminEventLine, type AdminEvents, type AdminMe, type EventTab, type Problem } from "../../lib/shared/admin.ts";
import type { AdminLarpEvent, User } from "../../lib/shared/types.ts";
import { USER_ROLES, keys } from "../../lib/shared/vocab.ts";
import pkg from "../../package.json" with { type: "json" };
import { baseUrl, clientIp, currentUser, isStaff, signIn, signOut } from "../session.ts";

type Env = { Variables: { user: User } };

export const adminApi = new Hono<Env>();

const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429, error: string, more: Omit<Problem, "error"> = {}) => c.json({ error, ...more } satisfies Problem, status);

/* ---------- access ---------- */

adminApi.use(async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
});

adminApi.post(
  "/login",
  defineHandler({ json: z.object({ email: z.string().max(200), password: z.string().max(200) }) })(async (c, { json }) => {
    if (!limits.login.allow(clientIp(c))) return fail(c, 429, "Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.");
    const user = await verifyLogin(getApp().db, json.email, json.password);
    if (!user) return fail(c, 401, "E-Mail oder Passwort ist falsch.");
    if (!isStaff(user)) return fail(c, 403, "Dieses Konto hat keinen Zugang zur Redaktion.");
    signIn(c, user.id);
    return { ok: true };
  }),
);

adminApi.post("/logout", (c) => {
  signOut(c);
  return c.json({ ok: true });
});

/** Requires a session with a staff role and passes the user on as `c.var.user`. */
const staff = defineMiddleware<Env>(async (c, next) => {
  const user = currentUser(c);
  if (!user || !isStaff(user)) return fail(c, 401, "Nicht angemeldet.");
  c.set("user", user);
  await next();
});

adminApi.use(staff);

const adminOnly = defineMiddleware<Env>(async (c, next) => {
  if (c.var.user.role !== "admin") return fail(c, 403, "Nur für Administratoren.");
  await next();
});

adminApi.get("/me", (c) => c.json({ user: c.var.user, drafts: eventStats(getApp().db).drafts, version: pkg.version } satisfies AdminMe));

/* ---------- events ---------- */

const FILTERS: Record<EventTab, () => EventFilter> = {
  upcoming: () => ({ statuses: ["published", "cancelled"] }),
  drafts: () => ({ statuses: ["draft"], includePast: true }),
  past: () => ({ includePast: true, to: addDays(today(), -1), order: "desc" }),
};

const line = (e: AdminLarpEvent): AdminEventLine => ({
  id: e.id, title: e.title, startDate: e.startDate, endDate: e.endDate, city: e.city, eventType: e.eventType, status: e.status,
  registrationStatus: e.registrationStatus, registrationUrl: e.registrationUrl, source: e.source, createdByName: e.createdByName,
});

adminApi.get("/events", (c) => {
  const tab = EVENT_TABS.find((t) => t === c.req.query("tab")) ?? "upcoming";
  const { db, push } = getApp();
  const { upcoming, openRegistration, drafts } = eventStats(db);
  let events = listAdminEvents(db, { ...FILTERS[tab](), q: c.req.query("q")?.trim() || undefined, limit: 1000 });
  // The date filter takes in what overlaps with it; an event that still runs is not over.
  if (tab === "past") events = events.filter((e) => e.endDate < today());
  return c.json({ events: events.map(line), stats: { upcoming, openRegistration, drafts, push: push.count() } } satisfies AdminEvents);
});

adminApi.get("/events/:id{[0-9]+}", (c) => {
  const event = getApp().getEvent(Number(c.req.param("id")));
  return event ? c.json({ event }) : fail(c, 404, "Diese Veranstaltung gibt es nicht mehr.");
});

/** Runs a change of an event; invalid data comes back with a message for every field. */
async function change(c: Context<Env>, run: (body: unknown) => Response) {
  try {
    return run(await c.req.json().catch(() => null));
  } catch (err) {
    if (err instanceof z.ZodError) {
      const fields = Object.fromEntries(err.issues.toReversed().map((i) => [String(i.path[0] ?? ""), i.message]));
      return fail(c, 400, "Bitte prüfe die markierten Angaben.", { fields });
    }
    if (err instanceof EventValidationError) return fail(c, 400, err.message);
    throw err;
  }
}

/** `?force=1` creates the event although similar ones exist. */
adminApi.post("/events", (c) =>
  change(c, (body) => {
    const result = getApp().createEvent(eventCreateSchema.parse(body), c.var.user, "manual", c.req.query("force") === "1");
    if (result.created) return c.json({ event: result.event }, 201);
    const duplicates = result.duplicates.map(({ event: e, reason }) => ({ id: e.id, title: e.title, startDate: e.startDate, endDate: e.endDate, reason }));
    return fail(c, 409, "Möglicherweise schon eingetragen.", { duplicates });
  }),
);

/** `?checked=1` also notes that the details were compared with the source. */
adminApi.patch("/events/:id{[0-9]+}", (c) =>
  change(c, (body) => {
    const event = getApp().updateEvent(Number(c.req.param("id")), eventUpdateSchema.parse(body), c.var.user, c.req.query("checked") === "1");
    return event ? c.json({ event }) : fail(c, 404, "Diese Veranstaltung gibt es nicht mehr.");
  }),
);

adminApi.delete("/events/:id{[0-9]+}", (c) => {
  getApp().deleteEvent(Number(c.req.param("id")));
  return c.json({ ok: true });
});

/* ---------- AI connections and API tokens (everyone their own) ---------- */

adminApi.get("/connections", (c) => {
  const { db } = getApp();
  return c.json({ origin: baseUrl(c), tokens: listApiTokens(db, c.var.user.id), connections: listConnections(db, c.var.user.id) } satisfies AdminConnections);
});

/** The answer carries the token itself, this once. */
adminApi.post(
  "/tokens",
  defineHandler({ json: z.object({ name: z.string().trim().min(2, "Bitte einen Namen angeben.").max(80) }) })(staff, (c, { json }) => ({
    token: createApiToken(getApp().db, c.var.user.id, json.name).token,
  })),
);

adminApi.delete("/tokens/:id{[0-9]+}", (c) => {
  deleteApiToken(getApp().db, c.var.user.id, Number(c.req.param("id")));
  return c.json({ ok: true });
});

adminApi.delete("/connections/:clientId", (c) => {
  revokeConnection(getApp().db, c.var.user.id, c.req.param("clientId"));
  return c.json({ ok: true });
});

/* ---------- users (administrators only) ---------- */

const password = z.string().min(10, "Passwort: mindestens 10 Zeichen").max(200);
const name = z.string().trim().min(2, "Name: mindestens 2 Zeichen").max(100);
const role = z.enum(keys(USER_ROLES));

adminApi.use("/users/*", adminOnly);
adminApi.use("/users", adminOnly);

adminApi.get("/users", (c) => c.json({ users: listUsers(getApp().db) }));

adminApi.post(
  "/users",
  defineHandler({ json: z.object({ email: z.string().trim().email("Bitte eine gültige E-Mail-Adresse angeben."), name, password, role: role.default("editor") }) })(async (c, { json }) => {
    try {
      return { user: await createUser(getApp().db, json) };
    } catch {
      return fail(c, 409, "Diese E-Mail-Adresse wird bereits verwendet.");
    }
  }),
);

/** The own account is changed in the profile, so nobody locks themselves out here. */
const someoneElse = defineMiddleware<Env>(async (c, next) => {
  if (Number(c.req.param("id")) === c.var.user.id) return fail(c, 400, "Dein eigenes Konto änderst du unter Profil.");
  await next();
});

adminApi.patch(
  "/users/:id{[0-9]+}",
  defineHandler({ json: z.object({ role, disabled: z.boolean(), password }).partial() })(someoneElse, async (c, { json }) => {
    const user = await updateUser(getApp().db, Number(c.req.param("id")), json);
    return user ? { user } : fail(c, 404, "Dieses Konto gibt es nicht mehr.");
  }),
);

adminApi.delete("/users/:id{[0-9]+}", someoneElse, (c) => {
  deleteUser(getApp().db, Number(c.req.param("id")));
  return c.json({ ok: true });
});

/* ---------- own profile ---------- */

adminApi.patch(
  "/profile",
  defineHandler({ json: z.object({ name, password: password.optional(), currentPassword: z.string().max(200).default("") }) })(staff, async (c, { json }) => {
    const { db } = getApp();
    const { user } = c.var;
    if (json.password && !(await verifyLogin(db, user.email, json.currentPassword))) return fail(c, 400, "Das aktuelle Passwort ist falsch.");
    await updateUser(db, user.id, { name: json.name, password: json.password });
    // A password change ends all sessions; keep this one.
    if (json.password) signIn(c, user.id);
    return { ok: true };
  }),
);
