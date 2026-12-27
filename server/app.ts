/**
 * The Hono application: security headers and CORS, compression, CSRF protection for forms, static files from
 * the build, and the route groups (JSON API, feeds/MCP/OAuth, admin backend, app pages).
 */

import { serveStatic } from "@hono/bun";
import { Hono, type Context } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { getApp } from "../lib/server/app.ts";
import { THEME_COLORS } from "../lib/shared/theme.ts";
import pkg from "../package.json" with { type: "json" };
import { DIST } from "./assets.ts";
import { admin } from "./admin/routes.tsx";
import { appPages, renderApp } from "./pages/app.tsx";
import { api } from "./routes/api.ts";
import { integrations } from "./routes/integrations.ts";
import { baseUrl } from "./session.ts";

// German messages for validation errors of the API.
z.config(z.locales.de());

export const app = new Hono();

const PUBLIC_DIR = new URL("../public", import.meta.url).pathname;

/* ---------- headers for every response ---------- */

app.use(
  secureHeaders({
    referrerPolicy: "strict-origin-when-cross-origin",
    xFrameOptions: "DENY",
    // Feeds, the public API and icons are read from other origins (calendar apps, widgets).
    crossOriginResourcePolicy: false,
    // The reverse proxy decides about HSTS for the domain.
    strictTransportSecurity: false,
    permissionsPolicy: { camera: [], microphone: [], geolocation: ["self"] },
  }),
);

app.use(async (c, next) => {
  await next();
  if (!c.res.headers.has("x-robots-tag"))
    c.header("x-robots-tag", getApp().cfg.allowIndexing && !c.req.path.startsWith("/admin") ? "all" : "noindex, nofollow, noarchive");
});

// Public, read-only data may be fetched from any origin.
const openCors = cors({ origin: "*", allowMethods: ["GET", "HEAD", "OPTIONS"] });
for (const path of ["/api/events", "/api/events/*", "/kalender.ics", "/termin/:slug/kalender.ics", "/.well-known/*", "/feed.xml", "/veranstaltungen.csv"])
  app.use(path, openCors);

app.use(compress());

/**
 * Forms (admin backend, OAuth consent) must come from this site. JSON requests cannot be sent cross-site without
 * CORS, which this server does not allow for them, so the middleware checks only form submissions.
 */
// Forms posted by a browser must come from this site. Endpoints for other servers authenticate with tokens or
// PKCE instead of cookies and are called without an Origin header (OAuth token exchange, MCP).
const sameSiteForms = csrf({
  origin: (origin, c) => origin === new URL(c.req.url).origin || origin === baseUrl(c),
  secFetchSite: "same-origin",
});
const TOKEN_ENDPOINTS = /^\/(?:oauth\/(?:token|revoke|register)|mcp)\/?$/;
app.use("*", (c, next) => (TOKEN_ENDPOINTS.test(c.req.path) ? next() : sameSiteForms(c, next)));

/* ---------- static files ---------- */

app.use(
  "/assets/*",
  serveStatic({
    root: DIST,
    precompressed: true,
    onFound: (_path, c) => c.header("cache-control", "public, max-age=31536000, immutable"),
  }),
);
app.use("/icons/*", serveStatic({ root: PUBLIC_DIR, onFound: (_p, c) => c.header("cache-control", "public, max-age=604800") }));
app.get(
  "/sw.js",
  serveStatic({
    root: DIST,
    path: "sw.js",
    precompressed: true,
    onFound: (_p, c) => {
      c.header("cache-control", "no-cache");
      c.header("service-worker-allowed", "/");
    },
  }),
);
app.get("/favicon.ico", serveStatic({ root: PUBLIC_DIR, path: "icons/favicon.ico" }));

app.get("/manifest.webmanifest", (c) =>
  c.json(
    {
      name: "LARP-Kalender",
      short_name: "LARP-Kalender",
      description: "Kommende LARP-Veranstaltungen mit Anmeldelinks",
      lang: "de",
      start_url: "/?source=pwa",
      scope: "/",
      id: "/",
      display: "standalone",
      orientation: "portrait-primary",
      background_color: THEME_COLORS.light,
      theme_color: THEME_COLORS.light,
      categories: ["entertainment", "lifestyle", "events"],
      // A shortcut or a link opened from outside goes to the running app (ui/main.tsx) instead of loading it again.
      launch_handler: { client_mode: ["focus-existing", "auto"] },
      // "Teilen" in other apps offers the calendar: the shared page fills the form for suggestions.
      share_target: { action: "/vorschlagen", method: "GET", params: { title: "title", text: "text", url: "url" } },
      screenshots: [
        { src: "/icons/screens/termine.png", sizes: "786x1704", type: "image/png", form_factor: "narrow", label: "Alle Termine auf einen Blick" },
        { src: "/icons/screens/termin.png", sizes: "786x1704", type: "image/png", form_factor: "narrow", label: "Ein Termin mit Anmeldung und Fristen" },
        { src: "/icons/screens/kalender.png", sizes: "786x1704", type: "image/png", form_factor: "narrow", label: "Der Monat im Kalender" },
        { src: "/icons/screens/desktop.png", sizes: "1440x900", type: "image/png", form_factor: "wide", label: "Liste und Termin nebeneinander" },
      ],
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      ],
      shortcuts: [
        { name: "Kalender", url: "/kalender", icons: [{ src: "/icons/shortcut-calendar.png", sizes: "96x96", type: "image/png" }] },
        { name: "Mitteilungen", url: "/benachrichtigungen", icons: [{ src: "/icons/shortcut-bell.png", sizes: "96x96", type: "image/png" }] },
        { name: "Merkliste", url: "/merkliste", icons: [{ src: "/icons/shortcut-bookmark.png", sizes: "96x96", type: "image/png" }] },
        { name: "Veranstaltung vorschlagen", url: "/vorschlagen", icons: [{ src: "/icons/shortcut-suggest.png", sizes: "96x96", type: "image/png" }] },
      ],
    },
    200,
    { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" },
  ),
);

app.get("/robots.txt", (c) =>
  c.text(getApp().cfg.allowIndexing ? "User-agent: *\nAllow: /\nDisallow: /admin\n" : "User-agent: *\nDisallow: /\n"),
);

app.get("/health", (c) => {
  getApp();
  c.header("cache-control", "no-store");
  return c.json({ ok: true, version: pkg.version, uptime: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576) });
});

/* ---------- routes ---------- */

app.route("/api", api);
app.route("/", integrations);
app.route("/admin", admin);
app.route("/", appPages);

const isApi = (c: Context) => c.req.path.startsWith("/api/") || c.req.path === "/mcp" || c.req.path.startsWith("/oauth/");

app.notFound((c) => (isApi(c) ? c.json({ error: "Nicht gefunden." }, 404) : c.req.method === "GET" ? renderApp(c, 404) : c.text("Nicht gefunden.", 404)));

/** Field names of the API in the words of the app's forms. */
const FIELD_LABELS: Record<string, string> = {
  title: "Name", startDate: "Erster Tag", endDate: "Letzter Tag", registrationUrl: "Anmeldung", websiteUrl: "Website",
  postalCode: "PLZ", city: "Ort", venue: "Gelände", organizer: "Veranstalter", eventType: "Art", genres: "Genre",
  priceText: "Preis", summary: "Kurzbeschreibung", submitter: "Kontakt", email: "E-Mail", password: "Passwort", name: "Name",
};

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    // Validation failures of defineHandler(): the first message, in German, for the app's forms.
    if (err.status === 400 && err.cause && typeof err.cause === "object" && "issues" in err.cause) {
      const slots = (err.cause as { issues: { issues: { message: string; path?: PropertyKey[] }[] }[] }).issues;
      const first = slots[0]?.issues[0];
      const field = first?.path?.length ? String(first.path[0]) : "";
      const label = field ? (FIELD_LABELS[field] ?? "") : "";
      const message = first ? (label && !first.message.startsWith(label) ? `${label}: ${first.message}` : first.message) : "Ungültige Eingabe.";
      return c.json({ error: message }, 400);
    }
    return err.getResponse();
  }
  console.error(`[error] ${c.req.method} ${c.req.path}`, err);
  return isApi(c) ? c.json({ error: "Interner Fehler." }, 500) : c.text("Interner Fehler.", 500);
});
