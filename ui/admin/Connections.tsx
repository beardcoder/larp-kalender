/** AI clients (MCP), API tokens and the public feeds. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import type { AdminConnections } from "../../lib/shared/admin.ts";
import { ask } from "../components/Dialog.tsx";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { LEAVE } from "../lib/motion.ts";
import { copy, CopyField, fmtDateTime, Head, Reveal } from "./bits.tsx";
import { action as withApi, api, load, problemOf, useAct } from "./data.ts";

export const loader = ({ request }: LoaderFunctionArgs) => load<AdminConnections>("/connections", request);

type Input = { intent: "create"; name: string } | { intent: "revoke"; id: number } | { intent: "disconnect"; clientId: string };

export const action = withApi(async (input: Input) => {
  if (input.intent === "create") return api<{ token: string }>("POST", "/tokens", { name: input.name });
  if (input.intent === "revoke") {
    await api("DELETE", `/tokens/${input.id}`);
    toast("Token widerrufen");
  } else {
    await api("DELETE", `/connections/${encodeURIComponent(input.clientId)}`);
    toast("Verbindung getrennt");
  }
  return null;
});

const schedulePrompt = (origin: string) => `Recherchiere LARP-Veranstaltungen in Deutschland, Österreich und der Schweiz für die nächsten 12 Monate, bei denen man sich als Spieler oder NSC anmelden kann, und pflege sie im LARP-Kalender (${origin}).

So gehst du vor:
1. Rufe im Connector „LARP-Kalender“ zuerst list_events auf, damit du weißt, was schon eingetragen ist.
2. Suche im Web nach neuen und geänderten Veranstaltungen: Veranstalter-Websites, LARP-Terminkalender und -Portale, Vereinsseiten, Foren und Social Media.
3. Trage neue Veranstaltungen mit create_events ein. Wichtig: Titel, Datum (YYYY-MM-DD), Ort (PLZ, Stadt, Bundesland, Land), Genres, Art, direkter Anmeldelink (registrationUrl), Anmeldestatus, Preise, Mindestalter, Veranstalter, eine kurze deutsche Beschreibung (summary) und die Quelle (sourceUrl).
4. Wenn create_events eine Veranstaltung als bereits vorhanden meldet, prüfe die Angaben und aktualisiere sie bei Änderungen mit update_event (z. B. Anmeldung jetzt offen, ausgebucht, abgesagt, neue Preise).
5. Erfinde keine Daten. Lass unbekannte Felder leer.

Fasse am Ende kurz zusammen: wie viele neu eingetragen, welche aktualisiert, welche übersprungen.`;

/** A line with a button that takes something away, after a question. */
function Item({ name, details, button, question, input }: { name: string; details: ReactNode; button: string; question: string; input: Input }) {
  const { act, busy } = useAct();
  return (
    <motion.li exit={{ height: 0, opacity: 0, paddingBlock: 0, transition: LEAVE }}>
      <div>
        <strong>{name}</strong>
        <span>{details}</span>
      </div>
      <button className="btn ghost small danger" disabled={busy} onClick={async () => (await ask({ title: question, text: `„${name}“ hat danach keinen Zugriff mehr.`, action: button, danger: true })) && act(input)}>
        {button}
      </button>
    </motion.li>
  );
}

function Tokens({ tokens }: Pick<AdminConnections, "tokens">) {
  const { act, busy, data } = useAct();
  const token = problemOf(data) ? null : (data as { token: string } | undefined)?.token;
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (token) form.current!.reset();
  }, [token]);
  return (
    <section className="card">
      <h2>API-Tokens</h2>
      <p>Für Skripte und KI-Clients, die feste Header statt OAuth nutzen. Ein Token gilt wie dein Login – gib ihn nicht weiter.</p>
      <Reveal>
        {token ? (
          <div className="callout" role="status">
            <p>
              <strong>Neuer Token – jetzt kopieren, er wird nur einmal angezeigt:</strong>
            </p>
            <CopyField label="Token" value={token} />
          </div>
        ) : null}
      </Reveal>
      <form
        ref={form}
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          act({ intent: "create", name: String(new FormData(e.currentTarget).get("name")) } satisfies Input);
        }}
      >
        <input name="name" placeholder="Wofür? z. B. „Import-Skript“" required minLength={2} maxLength={80} aria-label="Name des Tokens" autoComplete="off" />
        <button className="btn primary small" disabled={busy}>
          Token erstellen
        </button>
      </form>
      <ul className="item-list">
        <AnimatePresence initial={false}>
          {tokens.map((t) => (
            <Item
              key={t.id}
              name={t.name}
              details={`${t.prefix}… · erstellt ${fmtDateTime(t.createdAt)} · zuletzt genutzt ${fmtDateTime(t.lastUsedAt)}`}
              button="Widerrufen"
              question="Token widerrufen?"
              input={{ intent: "revoke", id: t.id }}
            />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

export function Connections() {
  const { origin, tokens, connections } = useLoaderData<typeof loader>();
  const mcpUrl = `${origin}/mcp`;
  const prompt = schedulePrompt(origin);
  return (
    <>
      <Head title="KI & Schnittstellen" lead="Verbinde Claude oder ChatGPT mit dem Kalender. Die KI kann dann Veranstaltungen suchen, eintragen und aktualisieren – in deinem Namen." />

      <section className="card">
        <h2>MCP-Server</h2>
        <CopyField label="Server-URL" value={mcpUrl} />
        <p>Die Anmeldung läuft über OAuth: Beim Verbinden öffnet sich ein Fenster, in dem du dich mit deinem Redaktionszugang anmeldest und den Zugriff erlaubst.</p>
      </section>

      <section className="card steps">
        <h2>ChatGPT mit geplanter Aufgabe</h2>
        <ol>
          <li>In ChatGPT unter Einstellungen → Apps & Konnektoren → Erweitert den Entwicklermodus aktivieren.</li>
          <li>„Konnektor erstellen“: Name „LARP-Kalender“, Server-URL von oben, Authentifizierung OAuth. Danach anmelden und Zugriff erlauben.</li>
          <li>Neuen Chat starten, den Konnektor aktivieren und diese Aufgabe einplanen, z. B. „wöchentlich montags um 7 Uhr“:</li>
        </ol>
        <pre className="prompt">{prompt}</pre>
        <button type="button" className="btn ghost small" onClick={() => copy(prompt, "Prompt kopiert")}>
          <Icon name="copy" size={16} /> Prompt kopieren
        </button>
      </section>

      <section className="card steps">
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

      <Tokens tokens={tokens} />

      <section className="card">
        <h2>Verbundene Anwendungen</h2>
        {connections.length ? null : <p>Noch keine Anwendung über OAuth verbunden.</p>}
        <ul className="item-list">
          <AnimatePresence initial={false}>
            {connections.map((c) => (
              <Item
                key={c.clientId}
                name={c.name}
                details={`verbunden ${fmtDateTime(c.createdAt)} · zuletzt aktiv ${fmtDateTime(c.lastUsedAt)}`}
                button="Trennen"
                question="Verbindung trennen?"
                input={{ intent: "disconnect", clientId: c.clientId }}
              />
            ))}
          </AnimatePresence>
        </ul>
      </section>

      <section className="card">
        <h2>Öffentliche Feeds</h2>
        <CopyField label="iCal-Abo" value={`${origin}/kalender.ics`} />
        <CopyField label="CSV" value={`${origin}/veranstaltungen.csv`} />
        <CopyField label="JSON" value={`${origin}/api/events`} />
        <CopyField label="RSS" value={`${origin}/feed.xml`} />
      </section>
    </>
  );
}
