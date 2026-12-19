/** "Mehr": settings-style lists, with pushed screens for the account, calendar subscription, notifications and export. */

import { signal } from "hono/jsx/signal";
import { GENRES, type Genre } from "../../lib/shared/vocab.ts";
import { Icon } from "../components/Icon.tsx";
import { Screen } from "../components/Screen.tsx";
import { toast } from "../components/Toasts.tsx";
import { Group, Row, Segmented, SubscribeLinks, Switch } from "../components/ui.tsx";
import { ApiError, deleteAccount, login, logout, register, rotateFeedToken, updateProfile, useData } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";
import { $pushPrefs, disablePush, enablePush, needsInstallForPush, pushSupported, testPush, type PushPrefs } from "../lib/push.ts";
import { $favorites, $filters, $theme, activeFilterCount, toggleIn, type Filters, type Theme } from "../lib/state.ts";
import { isBrowser, update } from "../lib/store.ts";

/* ---------- install prompt (Chrome/Android hands it out once per page load) ---------- */

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const $install = signal<{ installed: boolean; prompt: InstallPrompt | null }>({ installed: true, prompt: null });
if (isBrowser) {
  $install.value = { installed: matchMedia("(display-mode: standalone)").matches, prompt: null };
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    $install.value = { ...$install.peek(), prompt: e as InstallPrompt };
  });
  addEventListener("appinstalled", () => ($install.value = { installed: true, prompt: null }));
}

async function install(): Promise<void> {
  const { prompt } = $install.peek();
  if (!prompt) return;
  await prompt.prompt();
  $install.value = { installed: (await prompt.userChoice).outcome === "accepted", prompt: null };
}

const pushSupport = () => (!isBrowser ? null : pushSupported() ? "yes" : needsInstallForPush() ? "install" : "no");

export function MoreScreen() {
  const { account, events } = useData();
  const theme = $theme.value;
  const prefs = $pushPrefs.value;
  const { installed, prompt } = $install.value;
  const ios = isBrowser && /iphone|ipad|ipod/i.test(navigator.userAgent);

  return (
    <Screen title="Mehr">
      <Group>
        <a class="profile-row" href="/mehr/konto">
          <span class="avatar" aria-hidden="true">
            {account ? account.name.slice(0, 1).toUpperCase() : <Icon name="user" size={22} />}
          </span>
          <span class="profile-text">
            <strong>{account ? account.name : "Anmelden"}</strong>
            <span>{account ? account.email : "Merkliste auf allen Geräten"}</span>
          </span>
          <Icon name="chevron" size={18} class="row-chevron" />
        </a>
      </Group>

      <Group title="Kalender">
        <Row icon="calendar" label="Abonnieren" detail="iCal" href="/mehr/abo" />
        <Row icon="bell" label="Benachrichtigungen" detail={prefs.enabled ? "An" : "Aus"} href="/mehr/benachrichtigungen" />
        <Row icon="download" label="Export und RSS" href="/mehr/export" />
      </Group>

      <Group title="Mitmachen">
        <Row icon="plus" label="Veranstaltung vorschlagen" href="/vorschlagen" tone="accent" />
      </Group>

      {!installed ? (
        <Group
          title="App"
          foot={prompt ? undefined : ios ? "In Safari auf „Teilen“ und dann „Zum Home-Bildschirm“ tippen." : "Im Browsermenü „App installieren“ wählen."}
        >
          {prompt ? <Row icon="install" label="Als App installieren" onClick={() => void install()} tone="accent" /> : <Row icon="install" label="Als App installieren" />}
        </Group>
      ) : null}

      <Group title="Darstellung">
        <div class="group-pad">
          <Segmented<Theme>
            label="Farbschema"
            value={theme}
            onChange={(v) => ($theme.value = v)}
            options={[
              ["auto", "System"],
              ["light", "Hell"],
              ["dark", "Dunkel"],
            ]}
          />
        </div>
      </Group>

      <Group>
        <Row icon="settings" label="Redaktion" href="/admin" external={false} />
      </Group>
      <p class="colophon">
        LARP-Kalender · {events.length} kommende Termine
        <br />
        Angaben ohne Gewähr – maßgeblich sind die Veranstalter.
      </p>
    </Screen>
  );
}

/* ---------- Konto ---------- */

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : "Das hat nicht geklappt. Bitte erneut versuchen.");

/** Reads a form, runs the call, and shows its error inline or a toast on success. */
function useSubmit(run: (form: FormData) => Promise<unknown>, done?: string) {
  const busy = signal(false);
  const error = signal<string | null>(null);
  const onSubmit = async (e: Event) => {
    e.preventDefault();
    if (busy.peek()) return;
    busy.value = true;
    error.value = null;
    try {
      await run(new FormData(e.currentTarget as HTMLFormElement));
      if (done) toast(done);
      haptic("success");
    } catch (err) {
      error.value = errorText(err);
      haptic("warning");
    } finally {
      busy.value = false;
    }
  };
  return { busy, error, onSubmit };
}

const field = (f: FormData, name: string) => String(f.get(name) ?? "");

function SignIn() {
  const mode = signal<"login" | "register">("login");
  const form = useSubmit(async (f) => {
    if (mode.peek() === "login") await login(field(f, "email"), field(f, "password"));
    else await register({ name: field(f, "name"), email: field(f, "email"), password: field(f, "password"), website: field(f, "website") });
  });
  const registering = mode.value === "register";
  return (
    <>
      <p class="screen-intro">Mit einem Konto ist deine Merkliste auf allen Geräten da, mit eigenem Kalender-Feed.</p>
      <div class="group-pad">
        <Segmented
          label="Anmelden oder registrieren"
          value={mode.value}
          onChange={(v) => ((mode.value = v), (form.error.value = null))}
          options={[
            ["login", "Anmelden"],
            ["register", "Konto erstellen"],
          ]}
        />
      </div>
      <form class="form" onSubmit={form.onSubmit} key={mode.value}>
        <div class="form-group">
          {registering ? (
            <label class="field">
              <span>Name</span>
              <input name="name" required minlength={2} maxlength={60} autocomplete="nickname" />
            </label>
          ) : null}
          <label class="field">
            <span>E-Mail</span>
            <input name="email" type="email" required autocomplete="username" inputmode="email" />
          </label>
          <label class="field">
            <span>Passwort</span>
            <input
              name="password"
              type="password"
              required
              minlength={registering ? 10 : 1}
              placeholder={registering ? "mindestens 10 Zeichen" : undefined}
              autocomplete={registering ? "new-password" : "current-password"}
            />
          </label>
        </div>
        <label class="hp" aria-hidden="true">
          Website
          <input name="website" tabindex={-1} autocomplete="off" />
        </label>
        {form.error.value ? (
          <p class="form-error" role="alert">
            {form.error.value}
          </p>
        ) : null}
        <button class="btn primary block" disabled={form.busy.value}>
          {form.busy.value ? "Einen Moment …" : registering ? "Konto erstellen" : "Anmelden"}
        </button>
      </form>
    </>
  );
}

function Profile() {
  const { account } = useData();
  const user = account!;
  const count = $favorites.value.length;
  const save = useSubmit(
    (f) => updateProfile({ name: field(f, "name"), password: field(f, "password"), currentPassword: field(f, "currentPassword") }),
    "Gespeichert",
  );
  const remove = useSubmit(async (f) => {
    if (!confirm("Konto und gespeicherte Merkliste endgültig löschen?")) return;
    await deleteAccount(field(f, "password"));
    toast("Konto gelöscht");
  });

  return (
    <>
      <div class="account-card">
        <span class="avatar large" aria-hidden="true">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <strong>{user.name}</strong>
        <span>{user.email}</span>
        <span class="account-sync">
          <Icon name="check" size={14} /> Merkliste synchronisiert · {count} {count === 1 ? "Termin" : "Termine"}
        </span>
      </div>

      <Group>
        {user.staff ? <Row icon="settings" label="Zur Redaktion" href="/admin" /> : null}
        <Row icon="calendar" label="Merkliste im Kalender" href="/mehr/abo?merkliste=1" />
        <Row icon="user" label="Abmelden" onClick={() => void logout().then(() => toast("Abgemeldet"))} />
      </Group>

      <form class="form" onSubmit={save.onSubmit}>
        <h2 class="group-title">Profil</h2>
        <div class="form-group">
          <label class="field">
            <span>Name</span>
            <input name="name" value={user.name} required minlength={2} maxlength={60} />
          </label>
          <label class="field">
            <span>Neues Passwort</span>
            <input name="password" type="password" minlength={10} placeholder="optional, mind. 10 Zeichen" autocomplete="new-password" />
          </label>
          <label class="field">
            <span>Aktuelles Passwort</span>
            <input name="currentPassword" type="password" placeholder="nur für Passwortänderung" autocomplete="current-password" />
          </label>
        </div>
        {save.error.value ? (
          <p class="form-error" role="alert">
            {save.error.value}
          </p>
        ) : null}
        <button class="btn block" disabled={save.busy.value}>
          Speichern
        </button>
      </form>

      {!user.staff ? (
        <form class="form" onSubmit={remove.onSubmit}>
          <h2 class="group-title">Konto löschen</h2>
          <div class="form-group">
            <label class="field">
              <span>Passwort</span>
              <input name="password" type="password" required placeholder="zur Bestätigung" autocomplete="current-password" />
            </label>
          </div>
          {remove.error.value ? (
            <p class="form-error" role="alert">
              {remove.error.value}
            </p>
          ) : null}
          <button class="btn danger block" disabled={remove.busy.value}>
            Konto und Merkliste löschen
          </button>
        </form>
      ) : null}
    </>
  );
}

export function AccountScreen() {
  const { account } = useData();
  return <Screen title={account ? "Konto" : "Anmelden"}>{account ? <Profile /> : <SignIn />}</Screen>;
}

/* ---------- Abonnieren ---------- */

function filterParams(f: Filters): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.genres.length) p.genre = f.genres.join(",");
  if (f.types.length) p.type = f.types.join(",");
  if (f.countries.length) p.country = f.countries.join(",");
  if (f.openOnly) p.registration = "open,waitlist";
  if (f.q) p.q = f.q;
  return p;
}

export function SubscribeScreen({ url }: { url: string }) {
  const { account } = useData();
  const filters = $filters.value;
  const favorites = $favorites.value;
  const opts = signal({ deadlines: true, useFilters: false, which: new URL(url, "http://app").searchParams.get("merkliste") === "1" ? "favorites" : "all" });
  const o = opts.value;
  const set = (patch: Partial<typeof o>) => update(opts, (v) => ({ ...v, ...patch }));
  const active = activeFilterCount(filters) > 0 || !!filters.q;
  const deadlines: Record<string, string> = o.deadlines ? { deadlines: "1" } : {};
  const params: Record<string, string> =
    o.which === "favorites"
      ? account
        ? { feed: account.feedToken, name: "LARP – Meine Merkliste", ...deadlines }
        : { ids: favorites.join(",") || "0", name: "LARP – Meine Merkliste", ...deadlines }
      : { ...(o.useFilters ? filterParams(filters) : {}), ...deadlines };

  return (
    <Screen title="Abonnieren">
      <p class="screen-intro">Termine erscheinen in deiner Kalender-App und aktualisieren sich von selbst, auch Absagen und neue Veranstaltungen.</p>
      <div class="group-pad">
        <Segmented
          label="Welche Termine"
          value={o.which}
          onChange={(v) => set({ which: v })}
          options={[
            ["all", "Alle Termine"],
            ["favorites", "Merkliste"],
          ]}
        />
      </div>
      <Group>
        <Switch checked={o.deadlines} onChange={(v) => set({ deadlines: v })}>
          Anmeldeschlüsse als eigene Termine
        </Switch>
        {o.which === "all" && active ? (
          <Switch checked={o.useFilters} onChange={(v) => set({ useFilters: v })} hint="Genres, Arten, Länder und Suche aus der Terminliste">
            Nur passend zu meinen Filtern
          </Switch>
        ) : null}
      </Group>
      <SubscribeLinks params={params} />
      {o.which === "favorites" ? (
        <p class="group-foot">
          {account ? (
            <>
              Dein persönlicher Feed: neu gemerkte Termine kommen von selbst dazu. Teile den Link nicht.{" "}
              <button
                type="button"
                class="link-btn"
                onClick={() => {
                  if (confirm("Neuen Link erzeugen? Bestehende Abos mit dem alten Link hören dann auf zu funktionieren."))
                    void rotateFeedToken().then(() => toast("Neuer Abo-Link erzeugt"));
                }}
              >
                Link zurücksetzen
              </button>
            </>
          ) : (
            <>
              Ohne Konto enthält der Link genau die jetzt gemerkten Termine. <a href="/mehr/konto">Mit Konto</a> wächst er mit.
            </>
          )}
        </p>
      ) : null}
    </Screen>
  );
}

/* ---------- Benachrichtigungen (Push) ---------- */

export function PushScreen() {
  const prefs = $pushPrefs.value;
  const busy = signal(false);
  const support = pushSupport();
  const set = (patch: Partial<PushPrefs>) => update($pushPrefs, (p) => ({ ...p, ...patch }));
  const toggle = async (on: boolean) => {
    busy.value = true;
    try {
      await (on ? enablePush() : disablePush());
      if (on) toast("Benachrichtigungen aktiviert");
    } catch (err) {
      toast((err as Error).message);
    } finally {
      busy.value = false;
    }
  };

  return (
    <Screen title="Benachrichtigungen">
      <p class="screen-intro">
        Neue Veranstaltungen, wichtige Änderungen (Anmeldung offen, ausgebucht, abgesagt, neues Datum) und Erinnerungen an deine Merkliste. Alles steht auch unter{" "}
        <a href="/benachrichtigungen">Mitteilungen</a>.
      </p>
      {support === "install" ? (
        <Group foot="Auf iPhone und iPad gibt es Push nur für die installierte App: in Safari „Teilen“ → „Zum Home-Bildschirm“.">
          <Row icon="install" label="Erst zum Home-Bildschirm hinzufügen" />
        </Group>
      ) : support === "no" ? (
        <Group foot="Dieser Browser unterstützt keine Push-Benachrichtigungen.">
          <Row icon="info" label="Nicht verfügbar" />
        </Group>
      ) : (
        <>
          <Group>
            <Switch checked={prefs.enabled} disabled={busy.value || !support} onChange={(v) => void toggle(v)}>
              Push-Benachrichtigungen
            </Switch>
          </Group>
          {prefs.enabled ? (
            <>
              <Group title="Melden">
                <Switch checked={prefs.notifyNew} onChange={(v) => set({ notifyNew: v })}>
                  Neue Veranstaltungen
                </Switch>
                <Switch checked={prefs.notifyUpdates !== false} onChange={(v) => set({ notifyUpdates: v })}>
                  Änderungen an Veranstaltungen
                </Switch>
                <Switch checked={prefs.reminders} onChange={(v) => set({ reminders: v })} hint="Anmeldestart, Anmeldeschluss und eine Woche vorher">
                  Erinnerungen für die Merkliste
                </Switch>
              </Group>
              {prefs.notifyNew || prefs.notifyUpdates !== false ? (
                <Group
                  title="Nur diese Genres"
                  foot={`${prefs.genres.length ? "Nur für die gewählten Genres." : "Ohne Auswahl: alle Genres."} Änderungen an gemerkten Terminen kommen immer, solange Erinnerungen an sind.`}
                >
                  <div class="chips wrap group-pad">
                    {(Object.keys(GENRES) as Genre[]).map((g) => (
                      <button
                        type="button"
                        key={g}
                        class={`chip${prefs.genres.includes(g) ? " is-on" : ""}`}
                        aria-pressed={prefs.genres.includes(g)}
                        onClick={() => set({ genres: toggleIn(prefs.genres, g) })}
                      >
                        {GENRES[g]}
                      </button>
                    ))}
                  </div>
                </Group>
              ) : null}
              <Group>
                <Row icon="bell" label="Testnachricht senden" onClick={() => void testPush().then((ok) => toast(ok ? "Testnachricht gesendet" : "Senden fehlgeschlagen"))} />
              </Group>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/* ---------- Export ---------- */

export function ExportScreen() {
  const qs = new URLSearchParams(filterParams($filters.value)).toString();
  return (
    <Screen title="Export">
      <p class="screen-intro">Tabellen für Excel, Numbers oder LibreOffice. Der RSS-Feed meldet neu eingetragene Veranstaltungen.</p>
      <Group>
        <Row icon="download" label="Alle Termine (CSV)" href="/veranstaltungen.csv" download />
        {qs ? <Row icon="filter" label="Gefilterte Termine (CSV)" href={`/veranstaltungen.csv?${qs}`} download /> : null}
        <Row icon="rss" label="RSS-Feed" href="/feed.xml" external />
      </Group>
      <Group title="Für Entwickler" foot="JSON mit denselben Filtern wie der Kalender-Feed, z. B. ?genre=fantasy&from=2026-01-01.">
        <Row icon="link" label="/api/events" href="/api/events" external />
      </Group>
    </Screen>
  );
}
