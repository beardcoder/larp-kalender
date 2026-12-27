# LARP-Kalender

Calendar of upcoming LARP events with registration links. Events are maintained through an admin backend or by AI
assistants via MCP (Claude, ChatGPT – e.g. a scheduled ChatGPT task that researches and adds new events).

Live: https://larp.letsbenow.de (not indexed by search engines)

## Features

- **Public PWA** (German) that behaves like a native app: a stack navigator with push/pop slide transitions and swipe
  back from the left edge, tab roots that stay mounted (each keeps its scroll position), large titles that collapse into
  the navigation bar, pull to refresh, swipe a row left to bookmark (or remove, with undo), long press or right
  click for a context menu, bottom sheets that follow the finger and close with the back gesture, a month calendar paged
  by swiping, haptics where the device has them, toasts with undo. On wide screens a sidebar replaces the tab bar and an
  opened event appears beside the list (split view).
- **Nordic design**: white cards on frost, spruce green for actions, ochre for "soon", falu red for what needs attention,
  Schibsted Grotesk and Familjen Grotesk (self-hosted). Every event gets a picture in the manner of Nordic travel posters,
  drawn from its data: the genre picks the motif, genre and season the colours (`ui/components/Scene.tsx`,
  `ui/styles/scenes.css`). The next event and every event page are posters: the ground of the picture carries on as the
  paper for the text. Light and dark, following the system or chosen in the app.
- **Content**: agenda grouped by month, month calendar, event detail, genre/type/country filters, radius search around a
  postcode/town (`/api/places`, proxied to OpenStreetMap Nominatim with cache and 1 req/s throttle) or the device
  location, sorting by distance, bookmarks, "new since last visit" markers, event suggestion form (lands as draft).
- **Notifications**: web push (new events and relevant changes – registration open, waitlist/sold out, cancelled, new
  date or place – batched per device and filtered by genre; changes of bookmarked events always; reminders: registration
  opens, deadline in ≤3 days, start in ≤7 days), in-app notification center (`/benachrichtigungen`, fed by
  `/api/notifications` plus on-device reminders – works without push too, unread count on the bell and on the app icon
  via the Badging API; only seen/dismissed ids are kept on the device), live updates while the app is open
  (Server-Sent Events on `/api/live`, connected only while the app is visible), offline fallback, installable.
- **Accounts**: one login for app and backend. Visitors can register as *member* (`/mehr/konto`) to sync bookmarks
  across devices and get a private, auto-updating bookmark feed (`/kalender.ics?feed=<token>`).
  Only *admin* and *editor* accounts can open `/admin`, create API tokens, use MCP or connect AI clients.
- **Calendar export**: subscribable iCal feed `/kalender.ics` (filters `genre`, `type`, `country`,
  `registration`, `q`, `ids`, `deadlines=1` adds registration deadlines as separate entries), single event
  `.ics`, Google/Outlook links, CSV export `/veranstaltungen.csv` (Excel friendly, `;` + BOM, `?sep=,`), RSS
  `/feed.xml`, JSON `/api/events`.
- **Admin backend** `/admin` (German, server-rendered forms that work without JavaScript): events with
  drafts/suggestions review, duplicate warnings, users with roles (admin/editor/member), personal API tokens, OAuth
  connections, MCP setup guide incl. a ready-to-use ChatGPT task prompt.
- **MCP server** `/mcp` (Streamable HTTP, stateless) with OAuth 2.1 (dynamic client registration, PKCE) for
  claude.ai and ChatGPT connectors, or Bearer API tokens (`lk_…`) for Claude Code and scripts.
- Duplicate detection (same link or similar title within a week) for every create.
- Background geocoding via OpenStreetMap Nominatim (for radius search and maps).
- `noindex` everywhere (`X-Robots-Tag`, meta tag, `robots.txt`) unless `ALLOW_INDEXING=true`.
- One Bun process with SQLite, ~60 MB RSS.

## Stack

[Hono](https://hono.dev) on Bun · `hono/jsx` for server rendering, `hono/jsx/dom` with `hono/jsx/signal` in the
browser (the same components render on both sides) · bun:sqlite · Zod · MCP TypeScript SDK · web-push.
`Bun.build` bundles the browser code and styles; there is no other build tool.

## Project layout

| Path | What lives there |
| --- | --- |
| `server/app.ts` | The Hono app: security headers, CORS for public feeds, compression, CSRF check for forms, static files, error handling. `server/index.ts` starts it with `Bun.serve`. |
| `server/routes/api.ts` | JSON API of the app (`defineHandler` + Zod): events, app data, notifications, live (SSE), places, push, accounts, suggestions. |
| `server/routes/integrations.ts` | Feeds (iCal, CSV, RSS), the MCP endpoint and the OAuth 2.1 server for AI clients. |
| `server/pages/app.tsx` | App pages: every app URL renders the shell on the server (`jsxRenderer`) with its data embedded, Open Graph tags per event. |
| `server/admin/` | Editorial backend: server-rendered pages and plain form posts (post/redirect/get with flash messages). |
| `ui/` | The browser app. `App.tsx` is the stack navigator, `screens/` the screens, `components/` shared pieces, `lib/` signals (data, router, device state, push, notices) and gestures. `admin.ts` is the backend's small script, `sw.ts` the service worker. |
| `ui/styles/` | `base.css` (tokens, fonts, buttons) shared by `app.css` and `admin.css`. |
| `lib/server/` | Framework-free domain code: database, events, users, push, feeds, OAuth, MCP, geocoding. `getApp()` is the per-process singleton. |
| `lib/shared/` | Vocabularies, types, date formatting and reminder rules used on both sides. |
| `scripts/build.ts` | Builds `dist/`: hashed bundles, styles and fonts, the service worker with its precache list, `.br`/`.gz` copies. |

State in the browser lives in signals: server data in `ui/lib/data.ts`, the navigation stack in `ui/lib/router.ts`
(kept in `history.state`, so back/forward and reloads restore it), device-only state (bookmarks, filters, radius,
theme) in localStorage-backed signals. Gestures and animations work on the DOM directly (`ui/lib/gestures.ts`) and
never re-render. Forms of other sites are refused (`hono/csrf`); the app's own JSON calls carry the session cookie
(`SameSite=Lax`).

## MCP tools

| Tool | Purpose |
| --- | --- |
| `list_events` | Compact list of events (default: upcoming) to know what exists. |
| `get_event` | Full event by id or slug. |
| `find_duplicates` | Check whether an event already exists. |
| `create_event` / `create_events` | Add one / up to 25 events; refuses likely duplicates. |
| `update_event` | Change fields, marks the event as checked. |
| `delete_event` | Delete (use `status=cancelled` for cancellations). |
| `calendar_info` | Stats, vocabularies, feed links. |
| `search` / `fetch` | Generic tools for ChatGPT deep research compatibility. |

Connect Claude Code: `claude mcp add --transport http --scope user larp-kalender https://larp.letsbenow.de/mcp`

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PUBLIC_URL` | from request | Public base URL, e.g. `https://larp.letsbenow.de`. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | – | Bootstrap admin, created on start when no user exists. |
| `CONTACT_EMAIL` | `ADMIN_EMAIL` | Contact for web push (VAPID) and Nominatim. |
| `DATA_DIR` | `./.data` | SQLite location (VAPID keys are stored in the DB). |
| `GEOCODE` | `true` | Geocode addresses via Nominatim. |
| `ALLOW_INDEXING` | `false` | Allow search engines. |
| `OAUTH_REDIRECT_HOSTS` | – | Extra hosts allowed as OAuth redirect targets (built in: claude.ai, claude.com, chatgpt.com, chat.openai.com, platform.openai.com; http://localhost always). |
| `HOST` / `PORT` | `0.0.0.0` / `3000` | HTTP listener. |

## Development

```bash
bun install
cp .env.example .env
bun run seed:demo          # fictional demo events (local only)
bun run dev                # builds and watches ui/, restarts the server: http://localhost:3000
bun test
bun run typecheck
bun run build && bun run start
```

Users on the command line: `PASSWORD=… bun scripts/user.ts create <email> <name> [admin|editor|member]` and
`PASSWORD=… bun scripts/user.ts password <email>`.

Icons (favicons, app/maskable/Apple icons, notification badge, shortcut icons, `og-image.png`) and the iPhone launch
images (sizes in `lib/shared/launch.ts`) are generated with `bun scripts/make-icons.ts` (renders with Playwright's
Chromium, packs `favicon.ico` with ImageMagick). `bun scripts/make-screenshots.ts <url>` takes the pictures of the
install dialog from a running app.

iOS reads the status bar style, the launch images and the icon only when the app is added to the Home Screen; an
existing icon has to be removed and added again to pick up changes to them.

## Deployment

Coolify on `forge.letsbenow.de`: project **LARP-Kalender**, application built from the `Dockerfile` on `main`
(auto deploy on push), persistent volume at `/data`, domain `https://larp.letsbenow.de`.

```bash
coolify deploy name "LARP-Kalender" --context letsbenow
```

`docker-compose.yml` is an alternative for running it behind the Coolify Traefik proxy without the Coolify app.
