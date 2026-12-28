/** "Vorschlagen": a short form for missing events; they land as drafts for the editors. */

import { useState, type FormEvent } from "react";
import { EVENT_TYPES, GENRES, type Genre } from "../../lib/shared/vocab.ts";
import { EmptyState } from "../components/event-bits.tsx";
import { Screen } from "../components/Screen.tsx";
import { errorText } from "../lib/api.ts";
import { suggestEvent } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";

/** What another app shared. Android often puts the link into the text. */
interface Shared {
  title: string;
  text: string;
  link: string;
}

function fieldsFrom({ title, text, link }: Shared): { title?: string; websiteUrl?: string } {
  const url = link || /https?:\/\/\S+/.exec(text)?.[0] || "";
  const name = (title || text.replace(/https?:\/\/\S+/g, "")).replace(/\s+/g, " ").trim().slice(0, 200);
  return { title: name || undefined, websiteUrl: /^https?:\/\//.test(url) ? url : undefined };
}

export function SuggestScreen(props: Shared) {
  const shared = fieldsFrom(props);
  const [state, setState] = useState<"form" | "busy" | "sent">("form");
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (state === "busy") return;
    const form = new FormData(ev.currentTarget);
    const input: Record<string, unknown> = { genres: form.getAll("genres") };
    for (const [k, v] of form) if (k !== "genres" && typeof v === "string") input[k] = v;
    setState("busy");
    setError(null);
    try {
      await suggestEvent(input);
      haptic("success");
      setState("sent");
    } catch (err) {
      haptic("warning");
      setError(errorText(err));
      setState("form");
    }
  };

  if (state === "sent")
    return (
      <Screen title="Vorschlagen" large={false}>
        <EmptyState title="Danke für deinen Vorschlag" picture={{ world: "summer", motif: "castle", seed: 4 }}>
          <p>Wir prüfen die Angaben und tragen die Veranstaltung ein.</p>
          <div className="button-row">
            <button type="button" className="btn" onClick={() => setState("form")}>
              Weitere vorschlagen
            </button>
            <a className="btn ghost" href="/">
              Zu den Terminen
            </a>
          </div>
        </EmptyState>
      </Screen>
    );

  return (
    <Screen title="Vorschlagen" large="Veranstaltung vorschlagen" lead={<p className="lead">Pflicht sind nur Name und Datum. Der Anmeldelink hilft am meisten.</p>}>
      <form className="form" onSubmit={onSubmit}>
        <div className="form-group">
          <label className="field">
            <span>Name *</span>
            <input name="title" required minLength={3} maxLength={200} autoComplete="off" placeholder="Name der Veranstaltung" defaultValue={shared.title} />
          </label>
          <label className="field">
            <span>Erster Tag *</span>
            <input name="startDate" type="date" required />
          </label>
          <label className="field">
            <span>Letzter Tag</span>
            <input name="endDate" type="date" />
          </label>
        </div>
        <div className="form-group">
          <label className="field">
            <span>Anmeldung</span>
            <input name="registrationUrl" type="url" placeholder="https://" inputMode="url" />
          </label>
          <label className="field">
            <span>Website</span>
            <input name="websiteUrl" type="url" placeholder="https://" inputMode="url" defaultValue={shared.websiteUrl} />
          </label>
        </div>
        <div className="form-group">
          <label className="field">
            <span>PLZ</span>
            <input name="postalCode" maxLength={12} inputMode="numeric" autoComplete="postal-code" />
          </label>
          <label className="field">
            <span>Ort</span>
            <input name="city" maxLength={120} />
          </label>
          <label className="field">
            <span>Gelände</span>
            <input name="venue" maxLength={200} placeholder="Burg, Zeltplatz, Jugendherberge" />
          </label>
          <label className="field">
            <span>Veranstalter</span>
            <input name="organizer" maxLength={200} />
          </label>
          <label className="field">
            <span>Art</span>
            <select name="eventType" defaultValue="con">
              {Object.entries(EVENT_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="field-group">
          <legend>Genre</legend>
          <div className="chips wrap">
            {(Object.keys(GENRES) as Genre[]).map((g) => (
              <label key={g} className="chip check-chip">
                <input type="checkbox" name="genres" value={g} />
                {GENRES[g]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="form-group">
          <label className="field">
            <span>Preis</span>
            <input name="priceText" maxLength={200} placeholder="SC 120 €, NSC 60 €" />
          </label>
          <label className="field stacked">
            <span>Kurzbeschreibung</span>
            <textarea name="summary" maxLength={300} rows={3} />
          </label>
          <label className="field">
            <span>Kontakt</span>
            <input name="submitter" maxLength={200} placeholder="optional, nur für Rückfragen" />
          </label>
        </div>
        <label className="hp" aria-hidden="true">
          Website (leer lassen)
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn primary block big" type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Wird gesendet …" : "Vorschlag senden"}
        </button>
      </form>
    </Screen>
  );
}

export function NotFoundScreen() {
  return (
    <Screen title="Nicht gefunden" large={false}>
      <EmptyState title="Diese Seite gibt es nicht" picture={{ world: "mist", motif: "manor", seed: 23 }}>
        <p>Der Link ist vielleicht veraltet.</p>
        <a className="btn" href="/">
          Zu den Terminen
        </a>
      </EmptyState>
    </Screen>
  );
}
