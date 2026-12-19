/**
 * Editorial backend: events (list, edit, publish, delete), AI connections and API tokens, users, own profile.
 * Plain HTML forms posted to the server (post/redirect/get); every handler checks the role itself.
 */

import { Hono, type Context } from "hono";
import { defineMiddleware } from "hono/handler";
import { z } from "zod";
import { getApp } from "../../lib/server/app.ts";
import { addDays, eventCreateSchema, eventStats, eventUpdateSchema, EventValidationError, listAdminEvents, today, type DuplicateCandidate, type EventFilter } from "../../lib/server/events.ts";
import { listConnections, revokeConnection } from "../../lib/server/oauth.ts";
import { limits } from "../../lib/server/rate-limit.ts";
import { createApiToken, createUser, deleteApiToken, deleteUser, listApiTokens, listUsers, updateUser, verifyLogin } from "../../lib/server/users.ts";
import { formatDateRange } from "../../lib/shared/format.ts";
import type { AdminLarpEvent, User } from "../../lib/shared/types.ts";
import { COUNTRIES, EVENT_STATUS, EVENT_TYPES, GENRES, REGISTRATION_STATUS, USER_ROLES, keys } from "../../lib/shared/vocab.ts";
import { Icon } from "../../ui/components/Icon.tsx";
import { baseUrl, clientIp, currentUser, isStaff, signIn, signOut } from "../session.ts";
import { bare, CopyField, done, ErrorLine, fmtDateTime, Head, page } from "./layout.tsx";

type Env = { Variables: { user: User } };

export const admin = new Hono<Env>();

/* ---------- access ---------- */

const staff = defineMiddleware<Env>(async (c, next) => {
  const user = currentUser(c);
  if (!user || !isStaff(user)) return c.req.method === "GET" ? c.redirect("/admin/login", 303) : c.text("Nicht erlaubt.", 403);
  c.set("user", user);
  await next();
});

const adminOnly = defineMiddleware<Env>(async (c, next) => {
  if (c.var.user.role !== "admin") return c.text("Nur für Administratoren.", 403);
  await next();
});

/** Form fields as trimmed strings. */
async function formOf(c: Context): Promise<{ get: (k: string) => string; all: (k: string) => string[]; raw: FormData }> {
  const raw = await c.req.formData();
  return {
    raw,
    get: (k) => String(raw.get(k) ?? "").trim(),
    all: (k) => raw.getAll(k).map(String),
  };
}

const zodText = (err: z.ZodError) => err.issues.map((i) => `${i.path.join(".") || "Eingabe"}: ${i.message}`).join("; ");

/* ---------- sign-in ---------- */

function LoginPage({ error, email }: { error?: string; email?: string }) {
  return (
    <main class="login">
      <form class="card form" method="post" action="/admin/login">
        <img src="/icons/icon.svg" alt="" width="52" height="52" />
        <h1>Redaktion</h1>
        <label class="field">
          <span>E-Mail</span>
          <input name="email" type="email" autocomplete="username" required autofocus value={email ?? ""} />
        </label>
        <label class="field">
          <span>Passwort</span>
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        <ErrorLine error={error} />
        <button class="btn primary block">Anmelden</button>
        <a class="quiet-link" href="/">
          Zurück zum Kalender
        </a>
      </form>
    </main>
  );
}

admin.get("/login", (c) => {
  if (isStaff(currentUser(c))) return c.redirect("/admin", 303);
  return bare(c, "Anmelden", <LoginPage />);
});

admin.post("/login", async (c) => {
  const f = await formOf(c);
  if (!limits.login.allow(clientIp(c))) return bare(c, "Anmelden", <LoginPage error="Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen." email={f.get("email")} />, 429);
  const user = await verifyLogin(getApp().db, f.get("email"), String(f.raw.get("password") ?? ""));
  if (!user) return bare(c, "Anmelden", <LoginPage error="E-Mail oder Passwort ist falsch." email={f.get("email")} />, 401);
  if (!isStaff(user)) return bare(c, "Anmelden", <LoginPage error="Dieses Konto hat keinen Zugang zur Redaktion." email={f.get("email")} />, 403);
  signIn(c, user.id);
  return c.redirect("/admin", 303);
});

admin.post("/abmelden", (c) => {
  signOut(c);
  return c.redirect("/admin/login", 303);
});

admin.use("*", staff);

/* ---------- events ---------- */

const TABS = {
  upcoming: { label: "Kommend", filter: (): EventFilter => ({ statuses: ["published", "cancelled"] }) },
  drafts: { label: "Vorschläge & Entwürfe", filter: (): EventFilter => ({ statuses: ["draft"], includePast: true }) },
  past: { label: "Vergangen", filter: (): EventFilter => ({ includePast: true, to: addDays(today(), -1), order: "desc" }) },
} as const;
type Tab = keyof typeof TABS;

const SOURCE: Record<string, string> = { mcp: "KI", suggestion: "Vorschlag", api: "API", manual: "Backend" };

admin.get("/", (c) => {
  const tab: Tab = (c.req.query("tab") ?? "") in TABS ? (c.req.query("tab") as Tab) : "upcoming";
  const q = c.req.query("q")?.trim() || undefined;
  const { db, push } = getApp();
  const stats = eventStats(db);
  let events = listAdminEvents(db, { ...TABS[tab].filter(), q, limit: 1000 });
  if (tab === "past") events = events.filter((e) => e.endDate < today());

  return page({
    c,
    user: c.var.user,
    title: "Veranstaltungen",
    children: (
      <>
        <Head
          title="Veranstaltungen"
          actions={
            <a class="btn primary" href="/admin/veranstaltung/neu">
              <Icon name="plus" size={18} /> Neue Veranstaltung
            </a>
          }
        />
        <dl class="stats">
          <div>
            <dt>kommend</dt>
            <dd>{stats.upcoming}</dd>
          </div>
          <div>
            <dt>Anmeldung offen</dt>
            <dd>{stats.openRegistration}</dd>
          </div>
          <div class={stats.drafts ? "is-due" : ""}>
            <dt>zu prüfen</dt>
            <dd>{stats.drafts}</dd>
          </div>
          <div>
            <dt>Push-Abos</dt>
            <dd>{push.count()}</dd>
          </div>
        </dl>

        <div class="toolbar">
          <nav class="segmented" aria-label="Ansicht">
            {Object.entries(TABS).map(([key, t]) => (
              <a href={`/admin?tab=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}`} class={tab === key ? "is-on" : ""} aria-current={tab === key ? "page" : undefined}>
                {t.label}
                {key === "drafts" && stats.drafts ? <span class="badge">{stats.drafts}</span> : null}
              </a>
            ))}
          </nav>
          <form class="search" action="/admin" role="search">
            <Icon name="search" size={18} />
            <input type="hidden" name="tab" value={tab} />
            <input type="search" name="q" placeholder="Titel, Ort, Veranstalter" value={q ?? ""} aria-label="Suchen" />
          </form>
        </div>

        {!events.length ? (
          <p class="empty-note">{q ? "Nichts gefunden." : "Keine Einträge."}</p>
        ) : (
          <ul class="event-table" role="list">
            {events.map((e) => (
              <li class={`event-line${e.status === "cancelled" ? " is-cancelled" : ""}`}>
                <span class="when">{formatDateRange(e.startDate, e.endDate)}</span>
                <a class="what" href={`/admin/veranstaltung/${e.id}`}>
                  <strong>{e.title}</strong>
                  <span>{[e.city, EVENT_TYPES[e.eventType], e.status === "cancelled" ? "abgesagt" : ""].filter(Boolean).join(" · ")}</span>
                </a>
                <span class="reg">
                  <span class={`pill reg-${e.registrationStatus}`}>{REGISTRATION_STATUS[e.registrationStatus]}</span>
                  {!e.registrationUrl ? <span class="warn">kein Anmeldelink</span> : null}
                </span>
                <span class="src">
                  {SOURCE[e.source] ?? e.source}
                  {e.createdByName ? <small>{e.createdByName}</small> : null}
                </span>
                <span class="act">
                  {e.status === "draft" ? (
                    <form method="post" action={`/admin/veranstaltung/${e.id}/veroeffentlichen`}>
                      <button class="btn small primary">Veröffentlichen</button>
                    </form>
                  ) : (
                    <a class="btn small ghost" href={`/admin/veranstaltung/${e.id}`}>
                      Bearbeiten
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </>
    ),
  });
});

const TEXT_FIELDS = [
  "title", "summary", "description", "startDate", "endDate", "startTime", "endTime", "eventType", "organizer", "venue", "street",
  "postalCode", "city", "region", "country", "websiteUrl", "registrationUrl", "registrationOpens", "registrationDeadline",
  "registrationStatus", "priceText", "imageUrl", "contactEmail", "status", "sourceUrl", "notesInternal",
] as const;
const NUMBER_FIELDS = ["lat", "lng", "priceMin", "priceMax", "minAge", "capacity"] as const;

/** Form fields -> event payload: empty means "clear", numbers accept a decimal comma. */
function eventPayload(f: Awaited<ReturnType<typeof formOf>>): Record<string, unknown> {
  const p: Record<string, unknown> = {
    genres: f.all("genres"),
    tags: f.get("tags").split(",").map((t) => t.trim()).filter(Boolean),
  };
  for (const k of TEXT_FIELDS) p[k] = f.get(k) || null;
  for (const k of NUMBER_FIELDS) p[k] = f.get(k) ? Number(f.get(k).replace(",", ".")) : null;
  for (const k of ["eventType", "registrationStatus", "status", "country"]) if (p[k] === null) delete p[k];
  return p;
}

/** Form values as strings: from the last submission (kept after errors) or from the saved event. */
function valuesOf(e: AdminLarpEvent | null): Record<string, string> {
  const base: object = e ?? { eventType: "con", registrationStatus: "unknown", status: "published", country: "DE" };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) out[k] = v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ") : String(v);
  out.genres = (e?.genres ?? []).join(",");
  return out;
}

interface FormState {
  values?: Record<string, string>;
  error?: string;
  duplicates?: DuplicateCandidate[];
}

const SOURCE_LONG: Record<string, string> = { mcp: "KI (MCP)", suggestion: "Vorschlagsformular", api: "API", manual: "Backend" };

function EventForm({ event, state = {} }: { event: AdminLarpEvent | null; state?: FormState }) {
  const v = state.values ?? valuesOf(event);
  const genres = v.genres ? v.genres.split(",") : [];
  const field = (name: string, label: string, o: { type?: string; required?: boolean; placeholder?: string; wide?: boolean; step?: string } = {}) => (
    <label class={`field${o.wide ? " wide" : ""}`}>
      <span>
        {label}
        {o.required ? " *" : ""}
      </span>
      <input name={name} type={o.type ?? "text"} required={o.required} placeholder={o.placeholder} step={o.step} value={v[name] ?? ""} />
    </label>
  );
  const select = (name: string, label: string, options: Record<string, string>) => (
    <label class="field">
      <span>{label}</span>
      <select name={name}>
        {Object.entries(options).map(([k, l]) => (
          <option value={k} selected={v[name] === k}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  const area = (name: string, label: string, rows: number, maxLength?: number) => (
    <label class="field wide">
      <span>{label}</span>
      <textarea name={name} rows={rows} maxlength={maxLength}>
        {v[name] ?? ""}
      </textarea>
    </label>
  );

  return (
    <>
      <Head
        back={{ href: "/admin", label: "Alle Veranstaltungen" }}
        title={event ? event.title : "Neue Veranstaltung"}
        lead={
          event
            ? `Angelegt ${fmtDateTime(event.createdAt)}${event.createdByName ? ` von ${event.createdByName}` : ""} über ${SOURCE_LONG[event.source] ?? event.source} · geändert ${fmtDateTime(event.updatedAt)}${event.lastCheckedAt ? ` · geprüft ${fmtDateTime(event.lastCheckedAt)}` : ""}`
            : undefined
        }
        actions={
          event && event.status !== "draft" ? (
            <a class="btn ghost small" href={`/termin/${event.slug}`} target="_blank">
              Ansehen <Icon name="external" size={16} />
            </a>
          ) : undefined
        }
      />

      <form class="form event-form" method="post" action={event ? `/admin/veranstaltung/${event.id}` : "/admin/veranstaltung"} id="event-form" data-dirty-guard>
        {/* Enter in a field submits with the first submit button: make that plain "save". */}
        <button class="sr-only" name="intent" value="save" tabindex={-1} aria-hidden="true" />

        {event?.status === "draft" ? (
          <div class="callout">
            <p>
              <strong>Entwurf.</strong> {event.notesInternal ?? "Noch nicht öffentlich sichtbar."}
            </p>
            <button class="btn primary small" name="intent" value="publish">
              Prüfen und veröffentlichen
            </button>
          </div>
        ) : null}

        {state.duplicates?.length ? (
          <div class="callout is-warn" role="alert">
            <p>
              <strong>Möglicherweise schon eingetragen:</strong>
            </p>
            <ul>
              {state.duplicates.map((d) => (
                <li>
                  <a href={`/admin/veranstaltung/${d.event.id}`}>{d.event.title}</a> – {formatDateRange(d.event.startDate, d.event.endDate)} ({d.reason})
                </li>
              ))}
            </ul>
            <button class="btn small" name="intent" value="duplicate">
              Trotzdem anlegen
            </button>
          </div>
        ) : null}

        <fieldset class="card">
          <legend>Grunddaten</legend>
          {field("title", "Titel", { required: true, wide: true })}
          {area("summary", "Kurzbeschreibung (1–2 Sätze)", 2, 300)}
          {area("description", "Beschreibung", 6)}
          {select("eventType", "Art", EVENT_TYPES)}
          {field("organizer", "Veranstalter")}
          <div class="field wide">
            <span>Genres</span>
            <div class="chips">
              {Object.entries(GENRES).map(([k, l]) => (
                <label class="chip">
                  <input type="checkbox" name="genres" value={k} checked={genres.includes(k)} />
                  {l}
                </label>
              ))}
            </div>
          </div>
          {field("tags", "Schlagworte (kommagetrennt)", { wide: true, placeholder: "Anfängerfreundlich, Zelten, Vollverpflegung" })}
        </fieldset>

        <fieldset class="card">
          <legend>Termin</legend>
          {field("startDate", "Erster Tag", { type: "date", required: true })}
          {field("endDate", "Letzter Tag", { type: "date" })}
          {field("startTime", "Beginn", { type: "time" })}
          {field("endTime", "Ende", { type: "time" })}
        </fieldset>

        <fieldset class="card">
          <legend>Anmeldung</legend>
          {field("registrationUrl", "Anmeldelink", { type: "url", wide: true, placeholder: "https://" })}
          {select("registrationStatus", "Status", REGISTRATION_STATUS)}
          {field("registrationOpens", "Anmeldung öffnet", { type: "date" })}
          {field("registrationDeadline", "Anmeldeschluss", { type: "date" })}
          {field("priceText", "Preise (Text)", { placeholder: "SC 140 €, NSC 60 €" })}
          {field("priceMin", "Preis ab (€)", { type: "number", step: "0.01" })}
          {field("priceMax", "Preis bis (€)", { type: "number", step: "0.01" })}
        </fieldset>

        <fieldset class="card">
          <legend>Ort</legend>
          {field("venue", "Veranstaltungsort", { wide: true })}
          {field("street", "Straße")}
          {field("postalCode", "PLZ")}
          {field("city", "Ort")}
          {field("region", "Bundesland / Region")}
          {select("country", "Land", COUNTRIES)}
          {field("lat", "Breitengrad", { type: "number", step: "any", placeholder: "wird automatisch ermittelt" })}
          {field("lng", "Längengrad", { type: "number", step: "any", placeholder: "wird automatisch ermittelt" })}
        </fieldset>

        <fieldset class="card">
          <legend>Weitere Angaben</legend>
          {field("websiteUrl", "Website", { type: "url", placeholder: "https://" })}
          {field("contactEmail", "Kontakt-E-Mail", { type: "email" })}
          {field("imageUrl", "Bild-URL", { type: "url", placeholder: "https://" })}
          {field("minAge", "Mindestalter", { type: "number" })}
          {field("capacity", "Max. Teilnehmende", { type: "number" })}
        </fieldset>

        <fieldset class="card">
          <legend>Intern</legend>
          {select("status", "Sichtbarkeit", EVENT_STATUS)}
          {field("sourceUrl", "Quelle", { type: "url", placeholder: "Wo stehen die Infos?" })}
          {area("notesInternal", "Notizen (nicht öffentlich)", 3)}
        </fieldset>

        <ErrorLine error={state.error} />

        <div class="form-bar">
          {event ? (
            <button type="submit" form="delete-form" class="btn ghost danger">
              Löschen
            </button>
          ) : null}
          <span class="spacer" />
          {event ? (
            <button class="btn ghost" name="intent" value="check">
              <Icon name="check" size={18} /> Speichern & geprüft
            </button>
          ) : null}
          <button class="btn primary" name="intent" value="save">
            Speichern
          </button>
        </div>
      </form>

      {event ? (
        <form id="delete-form" method="post" action={`/admin/veranstaltung/${event.id}/loeschen`} data-confirm={`„${event.title}“ endgültig löschen?`} />
      ) : null}
    </>
  );
}

const eventPage = (c: Context<Env>, event: AdminLarpEvent | null, state?: FormState, status: 200 | 400 | 409 = 200) => {
  c.status(status);
  return page({ c, user: c.var.user, title: event?.title ?? "Neue Veranstaltung", children: <EventForm event={event} state={state} /> });
};

admin.get("/veranstaltung/neu", (c) => eventPage(c, null));

admin.get("/veranstaltung/:id{[0-9]+}", (c) => {
  const event = getApp().getEvent(Number(c.req.param("id")));
  return event ? eventPage(c, event) : c.notFound();
});

/** Create (no id) or update; intents: save, check (mark as checked), publish, duplicate (create despite duplicates). */
async function saveEvent(c: Context<Env>, id: number | null) {
  const app = getApp();
  const existing = id ? app.getEvent(id) : null;
  if (id && !existing) return c.notFound();
  const f = await formOf(c);
  const intent = f.get("intent");
  const values = Object.fromEntries([...f.raw].filter(([k]) => k !== "genres").map(([k, v]) => [k, String(v)]));
  values.genres = f.all("genres").join(",");
  const payload = eventPayload(f);
  if (intent === "publish") payload.status = "published";
  try {
    if (existing) {
      const parsed = eventUpdateSchema.safeParse(payload);
      if (!parsed.success) return eventPage(c, existing, { values, error: zodText(parsed.error) }, 400);
      app.updateEvent(existing.id, parsed.data, c.var.user, intent === "check");
      return done(c, `/admin/veranstaltung/${existing.id}`, intent === "publish" ? "Veröffentlicht" : intent === "check" ? "Gespeichert und als geprüft markiert" : "Gespeichert");
    }
    const parsed = eventCreateSchema.safeParse(payload);
    if (!parsed.success) return eventPage(c, null, { values, error: zodText(parsed.error) }, 400);
    const result = app.createEvent(parsed.data, c.var.user, "manual", intent === "duplicate");
    if (!result.created) return eventPage(c, null, { values, duplicates: result.duplicates }, 409);
    return done(c, `/admin/veranstaltung/${result.event.id}`, "Veranstaltung angelegt");
  } catch (e) {
    if (e instanceof EventValidationError) return eventPage(c, existing, { values, error: e.message }, 400);
    throw e;
  }
}

admin.post("/veranstaltung", (c) => saveEvent(c, null));
admin.post("/veranstaltung/:id{[0-9]+}", (c) => saveEvent(c, Number(c.req.param("id"))));

admin.post("/veranstaltung/:id{[0-9]+}/veroeffentlichen", (c) => {
  getApp().updateEvent(Number(c.req.param("id")), { status: "published" }, c.var.user);
  return done(c, c.req.header("referer")?.includes("/admin") ? new URL(c.req.header("referer")!).pathname + new URL(c.req.header("referer")!).search : "/admin", "Veröffentlicht");
});

admin.post("/veranstaltung/:id{[0-9]+}/loeschen", (c) => {
  getApp().deleteEvent(Number(c.req.param("id")));
  return done(c, "/admin", "Gelöscht");
});

/* ---------- AI connections, API tokens, feeds ---------- */

const schedulePrompt = (origin: string) => `Recherchiere LARP-Veranstaltungen in Deutschland, Österreich und der Schweiz für die nächsten 12 Monate, bei denen man sich als Spieler oder NSC anmelden kann, und pflege sie im LARP-Kalender (${origin}).

So gehst du vor:
1. Rufe im Connector „LARP-Kalender“ zuerst list_events auf, damit du weißt, was schon eingetragen ist.
2. Suche im Web nach neuen und geänderten Veranstaltungen: Veranstalter-Websites, LARP-Terminkalender und -Portale, Vereinsseiten, Foren und Social Media.
3. Trage neue Veranstaltungen mit create_events ein. Wichtig: Titel, Datum (YYYY-MM-DD), Ort (PLZ, Stadt, Bundesland, Land), Genres, Art, direkter Anmeldelink (registrationUrl), Anmeldestatus, Preise, Mindestalter, Veranstalter, eine kurze deutsche Beschreibung (summary) und die Quelle (sourceUrl).
4. Wenn create_events eine Veranstaltung als bereits vorhanden meldet, prüfe die Angaben und aktualisiere sie bei Änderungen mit update_event (z. B. Anmeldung jetzt offen, ausgebucht, abgesagt, neue Preise).
5. Erfinde keine Daten. Lass unbekannte Felder leer.

Fasse am Ende kurz zusammen: wie viele neu eingetragen, welche aktualisiert, welche übersprungen.`;

function connectionsPage(c: Context<Env>, extra: { token?: string; error?: string } = {}) {
  const user = c.var.user;
  const { db } = getApp();
  const origin = baseUrl(c);
  const mcpUrl = `${origin}/mcp`;
  const tokens = listApiTokens(db, user.id);
  const connections = listConnections(db, user.id);
  const prompt = schedulePrompt(origin);
  return page({
    c,
    user,
    title: "KI & Schnittstellen",
    children: (
      <>
        <Head title="KI & Schnittstellen" lead="Verbinde Claude oder ChatGPT mit dem Kalender. Die KI kann dann Veranstaltungen suchen, eintragen und aktualisieren – in deinem Namen." />

        <section class="card">
          <h2>MCP-Server</h2>
          <CopyField label="Server-URL" value={mcpUrl} />
          <p>Die Anmeldung läuft über OAuth: Beim Verbinden öffnet sich ein Fenster, in dem du dich mit deinem Redaktionszugang anmeldest und den Zugriff erlaubst.</p>
        </section>

        <section class="card steps">
          <h2>ChatGPT mit geplanter Aufgabe</h2>
          <ol>
            <li>In ChatGPT unter Einstellungen → Apps & Konnektoren → Erweitert den Entwicklermodus aktivieren.</li>
            <li>„Konnektor erstellen“: Name „LARP-Kalender“, Server-URL von oben, Authentifizierung OAuth. Danach anmelden und Zugriff erlauben.</li>
            <li>Neuen Chat starten, den Konnektor aktivieren und diese Aufgabe einplanen, z. B. „wöchentlich montags um 7 Uhr“:</li>
          </ol>
          <pre class="prompt">{prompt}</pre>
          <button type="button" class="btn ghost small" data-copy={prompt} data-copied="Prompt kopiert">
            <Icon name="copy" size={16} /> Prompt kopieren
          </button>
        </section>

        <section class="card steps">
          <h2>Claude</h2>
          <ol>
            <li>claude.ai: Einstellungen → Konnektoren → „Benutzerdefinierten Konnektor hinzufügen“, Server-URL eintragen, verbinden.</li>
            <li>Claude Code (Terminal):</li>
          </ol>
          <CopyField label="Befehl" value={`claude mcp add --transport http --scope user larp-kalender ${mcpUrl}`} />
          <p>
            Ohne OAuth geht es auch mit einem API-Token: <code>--header "Authorization: Bearer lk_…"</code>
          </p>
        </section>

        <section class="card">
          <h2>API-Tokens</h2>
          <p>Für Skripte und KI-Clients, die feste Header statt OAuth nutzen. Ein Token gilt wie dein Login – gib ihn nicht weiter.</p>
          {extra.token ? (
            <div class="callout">
              <p>
                <strong>Neuer Token – jetzt kopieren, er wird nur einmal angezeigt:</strong>
              </p>
              <CopyField label="Token" value={extra.token} />
            </div>
          ) : null}
          <form class="inline-form" method="post" action="/admin/verbindungen/token">
            <input name="name" placeholder="Wofür? z. B. „Import-Skript“" required minlength={2} aria-label="Name des Tokens" />
            <button class="btn primary small">Token erstellen</button>
          </form>
          <ErrorLine error={extra.error} />
          {tokens.length ? (
            <ul class="item-list">
              {tokens.map((t) => (
                <li>
                  <div>
                    <strong>{t.name}</strong>
                    <span>
                      {t.prefix}… · erstellt {fmtDateTime(t.createdAt)} · zuletzt genutzt {fmtDateTime(t.lastUsedAt)}
                    </span>
                  </div>
                  <form method="post" action={`/admin/verbindungen/token/${t.id}/loeschen`} data-confirm={`Token „${t.name}“ widerrufen?`}>
                    <button class="btn ghost small danger">Widerrufen</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section class="card">
          <h2>Verbundene Anwendungen</h2>
          {connections.length ? (
            <ul class="item-list">
              {connections.map((con) => (
                <li>
                  <div>
                    <strong>{con.name}</strong>
                    <span>
                      verbunden {fmtDateTime(con.createdAt)} · zuletzt aktiv {fmtDateTime(con.lastUsedAt)}
                    </span>
                  </div>
                  <form method="post" action="/admin/verbindungen/trennen" data-confirm={`Zugriff für „${con.name}“ entziehen?`}>
                    <input type="hidden" name="clientId" value={con.clientId} />
                    <button class="btn ghost small danger">Trennen</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p>Noch keine Anwendung über OAuth verbunden.</p>
          )}
        </section>

        <section class="card">
          <h2>Öffentliche Feeds</h2>
          <CopyField label="iCal-Abo" value={`${origin}/kalender.ics`} />
          <CopyField label="CSV" value={`${origin}/veranstaltungen.csv`} />
          <CopyField label="JSON" value={`${origin}/api/events`} />
          <CopyField label="RSS" value={`${origin}/feed.xml`} />
        </section>
      </>
    ),
  });
}

admin.get("/verbindungen", (c) => connectionsPage(c));

admin.post("/verbindungen/token", async (c) => {
  const name = (await formOf(c)).get("name");
  if (name.length < 2) return connectionsPage(c, { error: "Bitte einen Namen angeben." });
  // Shown once, on this response only: no redirect.
  const { token } = createApiToken(getApp().db, c.var.user.id, name.slice(0, 80));
  return connectionsPage(c, { token });
});

admin.post("/verbindungen/token/:id{[0-9]+}/loeschen", (c) => {
  deleteApiToken(getApp().db, c.var.user.id, Number(c.req.param("id")));
  return done(c, "/admin/verbindungen", "Token widerrufen");
});

admin.post("/verbindungen/trennen", async (c) => {
  revokeConnection(getApp().db, c.var.user.id, (await formOf(c)).get("clientId"));
  return done(c, "/admin/verbindungen", "Verbindung getrennt");
});

/* ---------- users (administrators only) ---------- */

const userCreateSchema = z.object({
  email: z.string().trim().email("Bitte eine gültige E-Mail-Adresse angeben."),
  name: z.string().trim().min(2, "Name: mindestens 2 Zeichen").max(100),
  password: z.string().min(10, "Passwort: mindestens 10 Zeichen").max(200),
  role: z.enum(keys(USER_ROLES)).default("editor"),
});

function usersPage(c: Context<Env>, error?: string) {
  const me = c.var.user;
  const users = listUsers(getApp().db);
  return page({
    c,
    user: me,
    title: "Benutzer",
    children: (
      <>
        <Head title="Benutzer" lead="Redaktion pflegt Veranstaltungen und verbindet KI-Clients. Administratoren verwalten zusätzlich Benutzer. Mitglieder nutzen nur die öffentliche App." />
        <ul class="item-list card">
          {users.map((u) => (
            <li class={u.disabled ? "is-disabled" : ""}>
              <div>
                <strong>
                  {u.name}
                  {u.disabled ? " (gesperrt)" : ""}
                </strong>
                <span>
                  {u.email} · zuletzt angemeldet {fmtDateTime(u.lastLoginAt)}
                </span>
              </div>
              {u.id === me.id ? (
                <span class="pill">Das bist du</span>
              ) : (
                <div class="item-actions">
                  <form method="post" action={`/admin/benutzer/${u.id}`}>
                    <select name="role" aria-label={`Rolle von ${u.name}`} data-autosubmit>
                      {Object.entries(USER_ROLES).map(([k, l]) => (
                        <option value={k} selected={u.role === k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </form>
                  <form method="post" action={`/admin/benutzer/${u.id}`} data-password-prompt={`Neues Passwort für ${u.name} (mind. 10 Zeichen):`}>
                    <input type="hidden" name="password" />
                    <button class="btn ghost small">Passwort</button>
                  </form>
                  <form method="post" action={`/admin/benutzer/${u.id}`}>
                    <input type="hidden" name="disabled" value={u.disabled ? "0" : "1"} />
                    <button class="btn ghost small">{u.disabled ? "Aktivieren" : "Sperren"}</button>
                  </form>
                  <form method="post" action={`/admin/benutzer/${u.id}/loeschen`} data-confirm={`${u.name} löschen? Veranstaltungen bleiben erhalten.`}>
                    <button class="btn ghost small danger">Löschen</button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>

        <form class="card form narrow" method="post" action="/admin/benutzer">
          <h2>Benutzer hinzufügen</h2>
          <label class="field">
            <span>Name</span>
            <input name="name" required minlength={2} />
          </label>
          <label class="field">
            <span>E-Mail</span>
            <input name="email" type="email" required />
          </label>
          <label class="field">
            <span>Startpasswort</span>
            <input name="password" type="text" required minlength={10} autocomplete="new-password" placeholder="mindestens 10 Zeichen" />
          </label>
          <label class="field">
            <span>Rolle</span>
            <select name="role">
              {Object.entries(USER_ROLES).map(([k, l]) => (
                <option value={k} selected={k === "editor"}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <ErrorLine error={error} />
          <button class="btn primary">Anlegen</button>
        </form>
      </>
    ),
  });
}

admin.get("/benutzer", adminOnly, (c) => usersPage(c));

admin.post("/benutzer", adminOnly, async (c) => {
  const parsed = userCreateSchema.safeParse(Object.fromEntries((await formOf(c)).raw));
  if (!parsed.success) return usersPage(c, parsed.error.issues[0]!.message);
  try {
    await createUser(getApp().db, parsed.data);
  } catch {
    return usersPage(c, "Diese E-Mail-Adresse wird bereits verwendet.");
  }
  return done(c, "/admin/benutzer", "Benutzer angelegt");
});

admin.post("/benutzer/:id{[0-9]+}", adminOnly, async (c) => {
  const id = Number(c.req.param("id"));
  if (id === c.var.user.id) return done(c, "/admin/benutzer", "Dein eigenes Konto änderst du unter Profil.");
  const f = await formOf(c);
  const patch: { role?: User["role"]; disabled?: boolean; password?: string } = {};
  if (f.get("role") in USER_ROLES) patch.role = f.get("role") as User["role"];
  if (f.get("disabled")) patch.disabled = f.get("disabled") === "1";
  if (f.raw.has("password")) {
    const password = String(f.raw.get("password") ?? "");
    if (password.length < 10) return done(c, "/admin/benutzer", "Passwort: mindestens 10 Zeichen");
    patch.password = password;
  }
  await updateUser(getApp().db, id, patch);
  return done(c, "/admin/benutzer", "Gespeichert");
});

admin.post("/benutzer/:id{[0-9]+}/loeschen", adminOnly, (c) => {
  const id = Number(c.req.param("id"));
  if (id !== c.var.user.id) deleteUser(getApp().db, id);
  return done(c, "/admin/benutzer", "Benutzer gelöscht");
});

/* ---------- own profile ---------- */

function profilePage(c: Context<Env>, error?: string) {
  const user = c.var.user;
  return page({
    c,
    user,
    title: "Profil",
    children: (
      <>
        <Head title="Profil" />
        <form class="card form narrow" method="post" action="/admin/profil">
          <label class="field">
            <span>Name</span>
            <input name="name" value={user.name} required minlength={2} />
          </label>
          <label class="field">
            <span>E-Mail</span>
            <input value={user.email} disabled />
          </label>
          <label class="field">
            <span>Aktuelles Passwort</span>
            <input name="currentPassword" type="password" autocomplete="current-password" />
          </label>
          <label class="field">
            <span>Neues Passwort</span>
            <input name="password" type="password" minlength={10} autocomplete="new-password" placeholder="optional, mindestens 10 Zeichen" />
          </label>
          <ErrorLine error={error} />
          <button class="btn primary">Speichern</button>
        </form>
      </>
    ),
  });
}

admin.get("/profil", (c) => profilePage(c));

admin.post("/profil", async (c) => {
  const user = c.var.user;
  const f = await formOf(c);
  const name = f.get("name");
  const password = String(f.raw.get("password") ?? "");
  if (name.length < 2) return profilePage(c, "Name: mindestens 2 Zeichen");
  if (password) {
    if (password.length < 10) return profilePage(c, "Passwort: mindestens 10 Zeichen");
    if (!(await verifyLogin(getApp().db, user.email, String(f.raw.get("currentPassword") ?? "")))) return profilePage(c, "Das aktuelle Passwort ist falsch.");
  }
  await updateUser(getApp().db, user.id, { name, password: password || undefined });
  // A password change ends all sessions; keep this one.
  if (password) signIn(c, user.id);
  return done(c, "/admin/profil", "Gespeichert");
});
