/**
 * The app's pages. Every app URL renders the same React app on the server with the data embedded for the browser,
 * which hydrates it and then navigates without page loads.
 */

import { Hono, type Context } from "hono";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { getApp } from "../../lib/server/app.ts";
import { toPublicEvent } from "../../lib/server/events.ts";
import { formatDateRange } from "../../lib/shared/format.ts";
import { LAUNCH_SCREENS, launchFile, launchMedia } from "../../lib/shared/launch.ts";
import { THEME_COLORS } from "../../lib/shared/theme.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { App } from "../../ui/App.tsx";
import type { Boot } from "../../ui/lib/data.ts";
import { pageOf, type PageName } from "../../ui/lib/router.ts";
import { assets } from "../assets.ts";
import { renderDocument } from "../render.ts";
import { appData } from "../routes/api.ts";
import { baseUrl } from "../session.ts";

export const DESCRIPTION = "Alle kommenden LARP-Veranstaltungen mit Anmeldelinks – filtern, merken, als Kalender abonnieren.";

interface Head {
  title?: string;
  description?: string;
  image?: string;
  /** Path of the page, for og:url. */
  path?: string;
}

/** Applies the stored colour scheme before the first paint (no flash of the wrong theme). */
const themeScript = `try{var t=JSON.parse(localStorage.getItem("lk.theme")||'"auto"');if(t!=="auto")document.documentElement.dataset.theme=t;var d=t==="dark"||(t==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);document.querySelector('meta[name="theme-color"]').setAttribute("content",d?"${THEME_COLORS.dark}":"${THEME_COLORS.light}")}catch(e){}`;

/** JSON inside a script element: `<` and line separators escaped so the data cannot end the element. */
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

interface DocumentProps {
  head: Head;
  boot: Boot;
  /** Address of the site, for links in previews. */
  base: string;
  iPhone: boolean;
  /** Markup of the app; a tree of its own, so the browser hydrates just that. */
  html: string;
}

function Document({ head, boot, base, iPhone, html }: DocumentProps) {
  const { files, imports, preload } = assets();
  const title = head.title ? `${head.title} – LARP-Kalender` : "LARP-Kalender";
  const description = head.description ?? DESCRIPTION;
  const indexing = getApp().cfg.allowIndexing;
  return (
    <html lang="de">
      <head>
        <meta charSet="utf-8" />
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
                <link key={launchFile(s, scheme)} rel="apple-touch-startup-image" media={launchMedia(s, scheme)} href={`/icons/launch/${launchFile(s, scheme)}`} />
              )),
            )
          : null}
        <link rel="alternate" type="application/rss+xml" title="Neue Veranstaltungen" href="/feed.xml" />
        <link rel="alternate" type="text/calendar" title="LARP-Kalender" href="/kalender.ics" />
        {preload.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
        <link rel="stylesheet" href={files["app.css"]} />
        {imports["main.js"]!.map((href) => (
          <link key={href} rel="modulepreload" href={href} />
        ))}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script type="module" src={files["main.js"]} />
      </head>
      <body>
        <div className="top-edge" aria-hidden="true" />
        <div id="app" dangerouslySetInnerHTML={{ __html: html }} />
        <script type="application/json" id="boot" dangerouslySetInnerHTML={{ __html: scriptJson(boot) }} />
      </body>
    </html>
  );
}

/** Title, description and image of an event page (link previews in messengers). */
function eventHead(e: LarpEvent): Head {
  const description = [formatDateRange(e.startDate, e.endDate), [e.venue, e.city].filter(Boolean).join(", "), e.summary]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 300);
  return { title: e.title, description, image: e.imageUrl ?? undefined, path: `/termin/${e.slug}` };
}

/** Titles of the pages in search results and link previews, where they differ from those in the app. */
const TITLES: Partial<Record<PageName, string>> = { list: undefined, suggest: "Veranstaltung vorschlagen" };

/** Renders the app for the request's URL; unknown pages and missing events answer 404 with the app around it. */
export function renderApp(c: Context, status: 200 | 404 = 200) {
  const url = new URL(c.req.url);
  const path = url.pathname + url.search;
  const page = pageOf(path);
  const head: Head = { path: url.pathname, title: page.id in TITLES ? TITLES[page.id] : page.title };
  const boot: Boot = { ...appData(c), renderedAt: Date.now() };

  if (page.id === "notfound") status = 404;
  if (page.id === "detail") {
    const slug = c.req.param("slug") ?? "";
    let e = boot.events.find((x) => x.slug === slug);
    if (!e) {
      const found = getApp().getEvent(slug);
      if (found && found.status !== "draft") boot.extra = [(e = toPublicEvent(found))];
    }
    if (e) Object.assign(head, eventHead(e));
    else {
      status = 404;
      boot.missing = slug;
      head.title = "Nicht gefunden";
    }
  }

  const html = renderToString(
    <StaticRouter location={path}>
      <App data={boot} />
    </StaticRouter>,
  );
  const iPhone = /iPhone/.test(c.req.header("user-agent") ?? "");
  // Personal data (account) in the page: never stored by shared caches.
  c.header("cache-control", "private, no-cache");
  return c.html(renderDocument(<Document head={head} boot={boot} base={baseUrl(c)} iPhone={iPhone} html={html} />), status);
}

export const appPages = new Hono();

for (const path of ["/", "/kalender", "/merkliste", "/mehr", "/mehr/:page", "/benachrichtigungen", "/vorschlagen", "/termin/:slug"])
  appPages.get(path, (c) => renderApp(c));
