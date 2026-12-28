/**
 * The editorial backend is a React app of its own (ui/admin.tsx) on top of the JSON API next door. The server only
 * hands out this frame, and sends visitors without a session to the sign-in right away.
 */

import { Hono, type Context } from "hono";
import { THEME_COLORS } from "../../lib/shared/theme.ts";
import { assets } from "../assets.ts";
import { renderDocument } from "../render.ts";
import { currentUser, isStaff } from "../session.ts";
import { adminApi } from "./api.ts";

function Shell() {
  const { files, imports } = assets();
  return (
    <html lang="de">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="robots" content="noindex, nofollow" />
        <meta name="theme-color" content={THEME_COLORS.light} media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content={THEME_COLORS.dark} media="(prefers-color-scheme: dark)" />
        <title>Redaktion – LARP-Kalender</title>
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href={files["admin.css"]} />
        {imports["admin.js"]!.map((href) => (
          <link key={href} rel="modulepreload" href={href} />
        ))}
        <script type="module" src={files["admin.js"]} />
      </head>
      <body>
        <div id="admin" />
        <noscript>Die Redaktion braucht JavaScript.</noscript>
      </body>
    </html>
  );
}

export const admin = new Hono();

admin.route("/api", adminApi);

const shell = (c: Context) => {
  c.header("cache-control", "private, no-cache");
  return c.html(renderDocument(<Shell />));
};

admin.get("/login", (c) => (isStaff(currentUser(c)) ? c.redirect("/admin", 303) : shell(c)));

for (const path of ["/", "/veranstaltung/neu", "/veranstaltung/:id{[0-9]+}", "/verbindungen", "/benutzer", "/profil"])
  admin.get(path, (c) => {
    if (isStaff(currentUser(c))) return shell(c);
    const url = new URL(c.req.url);
    const back = url.pathname.slice("/admin".length) + url.search;
    return c.redirect(back.length > 1 ? `/admin/login?weiter=${encodeURIComponent(back)}` : "/admin/login", 303);
  });
