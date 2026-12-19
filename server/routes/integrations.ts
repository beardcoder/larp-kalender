/** Calendar feeds, CSV/RSS export, the MCP endpoint and the OAuth 2.1 server for AI clients. */

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono, type Context } from "hono";
import { getFavorites, userIdByFeedToken } from "../../lib/server/account.ts";
import { getApp } from "../../lib/server/app.ts";
import { listPublicEvents, toPublicEvent, today } from "../../lib/server/events.ts";
import { renderCsv, renderIcs, renderRss } from "../../lib/server/feeds.ts";
import { cached, filterFromQuery } from "../../lib/server/http.ts";
import { createMcpServer } from "../../lib/server/mcp.ts";
import {
  authorizationServerMetadata,
  handleAuthorizeGet,
  handleAuthorizePost,
  handleRegister,
  handleRevoke,
  handleToken,
  protectedResourceMetadata,
  wwwAuthenticate,
} from "../../lib/server/oauth.ts";
import { limits } from "../../lib/server/rate-limit.ts";
import { baseUrl, clientIp, isStaff, requestBearerUser, sessionCookieHeader, sessionToken } from "../session.ts";

export const integrations = new Hono();

/* ---------- feeds ---------- */

/** Subscribable iCal feed; `feed=<token>` is the private bookmark feed of a member account. */
integrations.get("/kalender.ics", (c) => {
  const q = new URL(c.req.url).searchParams;
  const { db } = getApp();
  const f = filterFromQuery(q);
  // Subscriptions keep recently past events so they do not vanish from calendars right away.
  if (!f.from && !f.includePast) f.from = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const feed = q.get("feed");
  if (feed) {
    const userId = userIdByFeedToken(db, feed);
    f.ids = userId ? getFavorites(db, userId) : [];
    if (!f.ids.length) f.ids = [-1];
  }
  const name = q.get("name")?.slice(0, 60) || (f.ids ? "LARP – Meine Merkliste" : "LARP-Kalender");
  return cached(c.req.raw, () => renderIcs(listPublicEvents(db, f), { base: baseUrl(c), name, deadlines: q.get("deadlines") === "1" }), {
    "content-type": "text/calendar; charset=utf-8",
    "content-disposition": 'inline; filename="larp-kalender.ics"',
  });
});

integrations.get("/termin/:slug/kalender.ics", (c) => {
  const e = getApp().getEvent(c.req.param("slug"));
  if (!e || e.status === "draft") return c.text("Nicht gefunden.", 404);
  return c.body(renderIcs([toPublicEvent(e)], { base: baseUrl(c), name: e.title, deadlines: true }), 200, {
    "content-type": "text/calendar; charset=utf-8",
    "content-disposition": `attachment; filename="${e.slug}.ics"`,
  });
});

integrations.get("/veranstaltungen.csv", (c) => {
  const q = new URL(c.req.url).searchParams;
  return cached(c.req.raw, () => renderCsv(listPublicEvents(getApp().db, filterFromQuery(q)), baseUrl(c), q.get("sep") === "," ? "," : ";"), {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="larp-veranstaltungen-${today()}.csv"`,
  });
});

integrations.get("/feed.xml", (c) =>
  cached(
    c.req.raw,
    () => {
      const events = listPublicEvents(getApp().db, { statuses: ["published"], limit: 2000 })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50);
      return renderRss(events, baseUrl(c));
    },
    { "content-type": "application/rss+xml; charset=utf-8" },
  ),
);

/* ---------- MCP over Streamable HTTP, stateless: a fresh server per request, authenticated by Bearer token ---------- */

integrations.on(["GET", "POST", "DELETE"], "/mcp", async (c) => {
  const user = requestBearerUser(c);
  if (!user)
    return c.json({ error: "unauthorized", error_description: "Bearer token required." }, 401, { "www-authenticate": wwwAuthenticate(baseUrl(c)) });
  if (!isStaff(user)) return c.json({ error: "forbidden", error_description: "Only editors and administrators can use MCP." }, 403);

  const server = createMcpServer(getApp(), user, baseUrl(c));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const response = await transport.handleRequest(c.req.raw);
  if (c.req.method !== "GET") {
    await transport.close();
    await server.close();
  }
  return response;
});

/* ---------- OAuth 2.1 ---------- */

const authServerMetadata = (c: Context) => c.json(authorizationServerMetadata(baseUrl(c)));
integrations.get("/.well-known/oauth-authorization-server", authServerMetadata);
integrations.get("/.well-known/oauth-authorization-server/*", authServerMetadata);
integrations.get("/.well-known/openid-configuration", authServerMetadata);
integrations.get("/.well-known/oauth-protected-resource", (c) => c.json(protectedResourceMetadata(baseUrl(c))));
integrations.get("/.well-known/oauth-protected-resource/*", (c) => c.json(protectedResourceMetadata(baseUrl(c))));

integrations.get("/oauth/authorize", (c) => handleAuthorizeGet(getApp().db, c.req.raw, sessionToken(c)));

integrations.post("/oauth/authorize", async (c) => {
  let token: string | null = null;
  const res = await handleAuthorizePost(
    getApp().db,
    c.req.raw,
    sessionToken(c),
    (t) => (token = t),
    () => limits.login.allow(clientIp(c)),
  );
  if (token) res.headers.append("set-cookie", sessionCookieHeader(token));
  return res;
});

integrations.post("/oauth/register", async (c) => {
  if (!limits.oauthRegister.allow(clientIp(c))) return c.json({ error: "slow_down", error_description: "Too many registrations." }, 429);
  return handleRegister(getApp().db, c.req.raw);
});

integrations.post("/oauth/token", (c) => handleToken(getApp().db, c.req.raw));
integrations.post("/oauth/revoke", (c) => handleRevoke(getApp().db, c.req.raw));
