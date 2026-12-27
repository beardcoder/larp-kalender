/**
 * The app's pages. Every app URL renders the same shell on the server (Hono JSX, the components of ui/) with the
 * data embedded for the browser, which then takes over and navigates without page loads.
 */

import { Hono, type Context } from "hono";
import { raw } from "hono/html";
import { jsxRenderer, useRequestContext } from "hono/jsx-renderer";
import { getApp } from "../../lib/server/app.ts";
import { toPublicEvent } from "../../lib/server/events.ts";
import { formatDateRange } from "../../lib/shared/format.ts";
import { LAUNCH_SCREENS, launchFile, launchMedia } from "../../lib/shared/launch.ts";
import { THEME_COLORS } from "../../lib/shared/theme.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { App } from "../../ui/App.tsx";
import type { Boot } from "../../ui/lib/data.ts";
import { parse, stateFromUrl } from "../../ui/lib/router.ts";
import { assets } from "../assets.ts";
import { appData } from "../routes/api.ts";
import { baseUrl } from "../session.ts";

export const DESCRIPTION = "Alle kommenden LARP-Veranstaltungen mit Anmeldelinks – filtern, merken, als Kalender abonnieren.";

export interface Head {
  title?: string;
  description?: string;
  image?: string;
  /** Path of the page, for og:url. */
  path?: string;
}

declare module "hono" {
  interface ContextRenderer {
    (content: string | Promise<string>, props: { head: Head; boot?: Boot }): Response | Promise<Response>;
  }
}

/** Applies the stored colour scheme before the first paint (no flash of the wrong theme). */
const themeScript = `try{var t=JSON.parse(localStorage.getItem("lk.theme")||'"auto"');if(t!=="auto")document.documentElement.dataset.theme=t;var d=t==="dark"||(t==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);document.querySelector('meta[name="theme-color"]').setAttribute("content",d?"${THEME_COLORS.dark}":"${THEME_COLORS.light}")}catch(e){}`;

/** JSON inside a script element: `<` and line separators escaped so the data cannot end the element. */
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export const appPages = new Hono();

appPages.use(
  "*",
  jsxRenderer(({ children, head, boot }) => {
    const files = assets();
    const base = baseUrl(useRequestContext());
    const title = head.title ? `${head.title} – LARP-Kalender` : "LARP-Kalender";
    const description = head.description ?? DESCRIPTION;
    const indexing = getApp().cfg.allowIndexing;
    const iPhone = /iPhone/.test(useRequestContext().req.header("user-agent") ?? "");
    return (
      <html lang="de">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>{title}</title>
          <meta name="description" content={description} />
          <meta name="robots" content={indexing ? "index, follow" : "noindex, nofollow, noarchive"} />
          <meta name="theme-color" content={THEME_COLORS.light} />
          <meta name="color-scheme" content="light dark" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-title" content="LARP-Kalender" />
          {/* Not "black-translucent": iOS then blurs the navigation bar for good (see .top-edge in app.css). */}
          <meta name="apple-mobile-web-app-status-bar-style" content="default" />
          {/* No links made up by the browser out of dates, prices and addresses. */}
          <meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content="LARP-Kalender" />
          <meta property="og:title" content={head.title ?? "LARP-Kalender"} />
          <meta property="og:description" content={description} />
          <meta property="og:url" content={`${base}${head.path ?? "/"}`} />
          <meta property="og:image" content={head.image ?? `${base}/icons/og-image.png`} />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="manifest" href="/manifest.webmanifest" />
          <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
          <link rel="icon" href="/icons/favicon.ico" sizes="any" />
          <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
          {iPhone
            ? LAUNCH_SCREENS.flatMap((s) =>
                (["light", "dark"] as const).map((scheme) => (
                  <link rel="apple-touch-startup-image" media={launchMedia(s, scheme)} href={`/icons/launch/${launchFile(s, scheme)}`} />
                )),
              )
            : null}
          <link rel="alternate" type="application/rss+xml" title="Neue Veranstaltungen" href="/feed.xml" />
          <link rel="alternate" type="text/calendar" title="LARP-Kalender" href="/kalender.ics" />
          {files.preload.map((href) => (
            <link rel="preload" href={href} as="font" type="font/woff2" crossorigin="anonymous" />
          ))}
          <link rel="stylesheet" href={files.files["app.css"]} />
          <script>{raw(themeScript)}</script>
          <script type="module" src={files.files["main.js"]} />
        </head>
        <body>
          <div class="top-edge" aria-hidden="true" />
          <div id="app">{children}</div>
          {boot ? <script type="application/json" id="boot">{raw(scriptJson(boot))}</script> : null}
        </body>
      </html>
    );
  }),
);

/** Title, description and image of an event page (link previews in messengers). */
function eventHead(e: LarpEvent): Head {
  const description = [formatDateRange(e.startDate, e.endDate), [e.venue, e.city].filter(Boolean).join(", "), e.summary]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 300);
  return { title: e.title, description, image: e.imageUrl ?? undefined, path: `/termin/${e.slug}` };
}

/** Renders the app for the request's URL; unknown pages and missing events answer 404 with the app around it. */
export function renderApp(c: Context, status: 200 | 404 = 200) {
  const url = new URL(c.req.url);
  const path = url.pathname + url.search;
  const route = parse(path);
  const data = appData(c);
  const head: Head = { path: url.pathname };
  let extra: LarpEvent[] | undefined;

  if (route.name === "notfound") status = 404;
  if (route.name === "detail") {
    let e = data.events.find((x) => x.slug === route.slug);
    if (!e) {
      const found = getApp().getEvent(route.slug!);
      if (found && found.status !== "draft") extra = [(e = toPublicEvent(found))];
    }
    if (e) Object.assign(head, eventHead(e));
    else {
      status = 404;
      head.title = "Nicht gefunden";
    }
  } else if (route.name !== "list") head.title = { calendar: "Kalender", favorites: "Merkliste", more: "Mehr", notifications: "Mitteilungen", suggest: "Veranstaltung vorschlagen", account: "Konto", subscribe: "Abonnieren", push: "Benachrichtigungen", export: "Export", notfound: "Nicht gefunden" }[route.name];

  const boot: Boot = { ...data, extra };
  c.status(status);
  // Personal data (account) in the page: never stored by shared caches.
  c.header("cache-control", "private, no-cache");
  return c.render(<App ssr={{ data: { ...data, extra, newSince: null }, nav: stateFromUrl(path) }} />, { head, boot });
}

for (const path of ["/", "/kalender", "/merkliste", "/mehr", "/mehr/:page", "/benachrichtigungen", "/vorschlagen", "/termin/:slug"])
  appPages.get(path, (c) => renderApp(c));
