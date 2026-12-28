/** "Mehr": settings-style lists, with pushed screens for the account, calendar subscription, notifications and export. */

import { useRef, useState, type FormEvent } from "react";
import { GENRES, type Genre } from "../../lib/shared/vocab.ts";
import { ask } from "../components/Dialog.tsx";
import { Icon } from "../components/Icon.tsx";
import { Screen } from "../components/Screen.tsx";
import { toast } from "../components/Toasts.tsx";
import { Group, Row, Segmented, SubscribeLinks, Switch } from "../components/ui.tsx";
import { errorText } from "../lib/api.ts";
import { deleteAccount, login, logout, register, rotateFeedToken, updateProfile, useData } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";
import { $pushPrefs, disablePush, enablePush, needsInstallForPush, pushSupported, testPush, type PushPrefs } from "../lib/push.ts";
import { $favorites, $filters, $theme, activeFilterCount, toggleIn, type Filters, type Theme } from "../lib/state.ts";
import { atom, isBrowser, useHydrated, useStore } from "../lib/store.ts";

/* ---------- install prompt (Chrome/Android hands it out once per page load) ---------- */

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const $install = atom<{ installed: boolean; prompt: InstallPrompt | null }>({ installed: true, prompt: null });
if (isBrowser) {
  $install.set({ installed: matchMedia("(display-mode: standalone)").matches, prompt: null });
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    $install.set((i) => ({ ...i, prompt: e as InstallPrompt }));
  });
  addEventListener("appinstalled", () => $install.set({ installed: true, prompt: null }));
}

async function install(): Promise<void> {
  const { prompt } = $install.get();
  if (!prompt) return;
  await prompt.prompt();
  $install.set({ installed: (await prompt.userChoice).outcome === "accepted", prompt: null });
}

export function MoreScreen() {
  const { account, events } = useData();
  const theme = useStore($theme);
  const prefs = useStore($pushPrefs);
  const { installed, prompt } = useStore($install);
  const ios = useHydrated() && /iphone|ipad|ipod/i.test(navigator.userAgent);

  return (
    <Screen title="Mehr">
      <Group>
        <a className="profile-row" href="/mehr/konto">
          <span className="avatar" aria-hidden="true">
            {account ? account.name.slice(0, 1).toUpperCase() : <Icon name="user" size={22} />}
          </span>
          <span className="profile-text">
            <strong>{account ? account.name : "Anmelden"}</strong>
            <span>{account ? account.email : "Merkliste auf allen Geräten"}</span>
          </span>
          <Icon name="chevron" size={18} className="row-chevron" />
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
        <div className="group-pad">
          <Segmented<Theme>
            label="Farbschema"
            value={theme}
            onChange={(v) => $theme.set(v)}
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
      <p className="colophon">
        LARP-Kalender · {events.length} kommende Termine
        <br />
        Angaben ohne Gewähr – maßgeblich sind die Veranstalter.
      </p>
    </Screen>
  );
}

/* ---------- Konto ---------- */

/** Reads a form, runs the call, and shows its error inline or a toast on success. */
function useSubmit(run: (form: FormData) => Promise<unknown>, done?: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await run(new FormData(e.currentTarget));
      if (done) toast(done);
      haptic("success");
    } catch (err) {
      setError(errorText(err));
      haptic("warning");
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, onSubmit };
}

/** Shows why a form was not accepted. */
const FormError = ({ text }: { text: string | null }) =>
  text ? (
    <p className="form-error" role="alert">
      {text}
    </p>
  ) : null;

const field = (f: FormData, name: string) => String(f.get(name) ?? "");

function SignIn() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const form = useSubmit(async (f) => {
    if (mode === "login") await login(field(f, "email"), field(f, "password"));
    else await register({ name: field(f, "name"), email: field(f, "email"), password: field(f, "password"), website: field(f, "website") });
  });
  const registering = mode === "register";
  return (
    <>
      <p className="screen-intro">Mit einem Konto ist deine Merkliste auf allen Geräten da, mit eigenem Kalender-Feed.</p>
      <div className="group-pad">
        <Segmented
          label="Anmelden oder registrieren"
          value={mode}
          onChange={(v) => {
            setMode(v);
            form.setError(null);
          }}
          options={[
            ["login", "Anmelden"],
            ["register", "Konto erstellen"],
          ]}
        />
      </div>
      <form className="form" onSubmit={form.onSubmit} key={mode}>
        <div className="form-group">
          {registering ? (
            <label className="field">
              <span>Name</span>
              <input name="name" required minLength={2} maxLength={60} autoComplete="nickname" />
            </label>
          ) : null}
          <label className="field">
            <span>E-Mail</span>
            <input name="email" type="email" required autoComplete="username" inputMode="email" />
          </label>
          <label className="field">
            <span>Passwort</span>
            <input
              name="password"
              type="password"
              required
              minLength={registering ? 10 : 1}
              placeholder={registering ? "mindestens 10 Zeichen" : undefined}
              autoComplete={registering ? "new-password" : "current-password"}
            />
          </label>
        </div>
        <label className="hp" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        <FormError text={form.error} />
        <button className="btn primary block" disabled={form.busy}>
          {form.busy ? "Einen Moment …" : registering ? "Konto erstellen" : "Anmelden"}
        </button>
      </form>
    </>
  );
}

function Profile() {
  const { account } = useData();
  const user = account!;
  const count = useStore($favorites).length;
  const save = useSubmit(
    (f) => updateProfile({ name: field(f, "name"), password: field(f, "password"), currentPassword: field(f, "currentPassword") }),
    "Gespeichert",
  );
  const remove = useSubmit(async (f) => {
    if (!(await ask({ title: "Konto löschen?", text: "Dein Konto und die gespeicherte Merkliste werden endgültig gelöscht.", action: "Löschen", danger: true }))) return;
    await deleteAccount(field(f, "password"));
    toast("Konto gelöscht");
  });

  return (
    <>
      <div className="account-card">
        <span className="avatar large" aria-hidden="true">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <strong>{user.name}</strong>
        <span>{user.email}</span>
        <span className="account-sync">
          <Icon name="check" size={14} /> Merkliste synchronisiert · {count} {count === 1 ? "Termin" : "Termine"}
        </span>
      </div>

      <Group>
        {user.staff ? <Row icon="settings" label="Zur Redaktion" href="/admin" /> : null}
        <Row icon="calendar" label="Merkliste im Kalender" href="/mehr/abo?merkliste=1" />
        <Row icon="user" label="Abmelden" onClick={() => void logout().then(() => toast("Abgemeldet"))} />
      </Group>

      <form className="form" onSubmit={save.onSubmit}>
        <h2 className="group-title">Profil</h2>
        <div className="form-group">
          <label className="field">
            <span>Name</span>
            <input name="name" defaultValue={user.name} required minLength={2} maxLength={60} />
          </label>
          <label className="field">
            <span>Neues Passwort</span>
            <input name="password" type="password" minLength={10} placeholder="optional, mind. 10 Zeichen" autoComplete="new-password" />
          </label>
          <label className="field">
            <span>Aktuelles Passwort</span>
            <input name="currentPassword" type="password" placeholder="nur für Passwortänderung" autoComplete="current-password" />
          </label>
        </div>
        <FormError text={save.error} />
        <button className="btn block" disabled={save.busy}>
          Speichern
        </button>
      </form>

      {!user.staff ? (
        <form className="form" onSubmit={remove.onSubmit}>
          <h2 className="group-title">Konto löschen</h2>
          <div className="form-group">
            <label className="field">
              <span>Passwort</span>
              <input name="password" type="password" required placeholder="zur Bestätigung" autoComplete="current-password" />
            </label>
          </div>
          <FormError text={remove.error} />
          <button className="btn danger block" disabled={remove.busy}>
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

export function SubscribeScreen({ favorites: marked }: { favorites: boolean }) {
  const { account } = useData();
  const filters = useStore($filters);
  const favorites = useStore($favorites);
  const [o, setOptions] = useState({ deadlines: true, useFilters: false, which: marked ? "favorites" : "all" });
  const set = (patch: Partial<typeof o>) => setOptions((v) => ({ ...v, ...patch }));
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
      <p className="screen-intro">Termine erscheinen in deiner Kalender-App und aktualisieren sich von selbst, auch Absagen und neue Veranstaltungen.</p>
      <div className="group-pad">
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
        <p className="group-foot">
          {account ? (
            <>
              Dein persönlicher Feed: neu gemerkte Termine kommen von selbst dazu. Teile den Link nicht.{" "}
              <button
                type="button"
                className="link-btn"
                onClick={async () => {
                  if (!(await ask({ title: "Neuen Link erzeugen?", text: "Bestehende Abos mit dem alten Link hören dann auf zu funktionieren.", action: "Erzeugen" }))) return;
                  await rotateFeedToken().then(
                    () => toast("Neuer Abo-Link erzeugt"),
                    (err) => toast(errorText(err)),
                  );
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
  const prefs = useStore($pushPrefs);
  const [busy, setBusy] = useState(false);
  const support = !useHydrated() ? null : pushSupported() ? "yes" : needsInstallForPush() ? "install" : "no";
  const set = (patch: Partial<PushPrefs>) => $pushPrefs.set((p) => ({ ...p, ...patch }));
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      await (on ? enablePush() : disablePush());
      if (on) toast("Benachrichtigungen aktiviert");
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Benachrichtigungen">
      <p className="screen-intro">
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
            <Switch checked={prefs.enabled} disabled={busy || !support} onChange={(v) => void toggle(v)}>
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
                  <div className="chips wrap group-pad">
                    {(Object.keys(GENRES) as Genre[]).map((g) => (
                      <button
                        type="button"
                        key={g}
                        className={`chip${prefs.genres.includes(g) ? " is-on" : ""}`}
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
  const qs = new URLSearchParams(filterParams(useStore($filters))).toString();
  return (
    <Screen title="Export">
      <p className="screen-intro">Tabellen für Excel, Numbers oder LibreOffice. Der RSS-Feed meldet neu eingetragene Veranstaltungen.</p>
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
