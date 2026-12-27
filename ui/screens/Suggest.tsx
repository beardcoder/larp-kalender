/** "Vorschlagen": a short form for missing events; they land as drafts for the editors. */

import { signal } from "hono/jsx/signal";
import { EVENT_TYPES, GENRES, type Genre } from "../../lib/shared/vocab.ts";
import { EmptyState } from "../components/event-bits.tsx";
import { Screen } from "../components/Screen.tsx";
import { ApiError, suggestEvent } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";

/** What another app shared (share_target of the manifest). Android often puts the link into the text. */
export function sharedFields(url: string): { title?: string; websiteUrl?: string } {
  const q = new URL(url, "http://app").searchParams;
  const text = q.get("text") ?? "";
  const link = (q.get("url") || /https?:\/\/\S+/.exec(text)?.[0]) ?? "";
  const title = (q.get("title") || text.replace(/https?:\/\/\S+/g, "")).replace(/\s+/g, " ").trim().slice(0, 200);
  return { title: title || undefined, websiteUrl: /^https?:\/\//.test(link) ? link : undefined };
}

export function SuggestScreen({ url }: { url: string }) {
  const shared = sharedFields(url);
  const state = signal<"form" | "busy" | "sent">("form");
  const error = signal<string | null>(null);

  const onSubmit = async (ev: Event) => {
    ev.preventDefault();
    if (state.peek() === "busy") return;
    const form = new FormData(ev.currentTarget as HTMLFormElement);
    const input: Record<string, unknown> = { genres: form.getAll("genres") };
    for (const [k, v] of form) if (k !== "genres" && typeof v === "string") input[k] = v;
    state.value = "busy";
    error.value = null;
    try {
      await suggestEvent(input);
      haptic("success");
      state.value = "sent";
    } catch (err) {
      haptic("warning");
      error.value = err instanceof ApiError ? err.message : "Senden fehlgeschlagen.";
      state.value = "form";
    }
  };

  if (state.value === "sent")
    return (
      <Screen title="Vorschlagen" large={false}>
        <EmptyState title="Danke für deinen Vorschlag" picture={{ world: "summer", motif: "castle", seed: 4 }}>
          <p>Wir prüfen die Angaben und tragen die Veranstaltung ein.</p>
          <div class="button-row">
            <button type="button" class="btn" onClick={() => (state.value = "form")}>
              Weitere vorschlagen
            </button>
            <a class="btn ghost" href="/">
              Zu den Terminen
            </a>
          </div>
        </EmptyState>
      </Screen>
    );

  return (
    <Screen title="Vorschlagen" large="Veranstaltung vorschlagen" lead={<p class="lead">Pflicht sind nur Name und Datum. Der Anmeldelink hilft am meisten.</p>}>
      <form class="form" onSubmit={onSubmit}>
        <div class="form-group">
          <label class="field">
            <span>Name *</span>
            <input name="title" required minlength={3} maxlength={200} autocomplete="off" placeholder="Name der Veranstaltung" value={shared.title} />
          </label>
          <label class="field">
            <span>Erster Tag *</span>
            <input name="startDate" type="date" required />
          </label>
          <label class="field">
            <span>Letzter Tag</span>
            <input name="endDate" type="date" />
          </label>
        </div>
        <div class="form-group">
          <label class="field">
            <span>Anmeldung</span>
            <input name="registrationUrl" type="url" placeholder="https://" inputmode="url" />
          </label>
          <label class="field">
            <span>Website</span>
            <input name="websiteUrl" type="url" placeholder="https://" inputmode="url" value={shared.websiteUrl} />
          </label>
        </div>
        <div class="form-group">
          <label class="field">
            <span>PLZ</span>
            <input name="postalCode" maxlength={12} inputmode="numeric" autocomplete="postal-code" />
          </label>
          <label class="field">
            <span>Ort</span>
            <input name="city" maxlength={120} />
          </label>
          <label class="field">
            <span>Gelände</span>
            <input name="venue" maxlength={200} placeholder="Burg, Zeltplatz, Jugendherberge" />
          </label>
          <label class="field">
            <span>Veranstalter</span>
            <input name="organizer" maxlength={200} />
          </label>
          <label class="field">
            <span>Art</span>
            <select name="eventType">
              {Object.entries(EVENT_TYPES).map(([k, v]) => (
                <option key={k} value={k} selected={k === "con"}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset class="field-group">
          <legend>Genre</legend>
          <div class="chips wrap">
            {(Object.keys(GENRES) as Genre[]).map((g) => (
              <label key={g} class="chip check-chip">
                <input type="checkbox" name="genres" value={g} />
                {GENRES[g]}
              </label>
            ))}
          </div>
        </fieldset>
        <div class="form-group">
          <label class="field">
            <span>Preis</span>
            <input name="priceText" maxlength={200} placeholder="SC 120 €, NSC 60 €" />
          </label>
          <label class="field stacked">
            <span>Kurzbeschreibung</span>
            <textarea name="summary" maxlength={300} rows={3} />
          </label>
          <label class="field">
            <span>Kontakt</span>
            <input name="submitter" maxlength={200} placeholder="optional, nur für Rückfragen" />
          </label>
        </div>
        <label class="hp" aria-hidden="true">
          Website (leer lassen)
          <input name="website" tabindex={-1} autocomplete="off" />
        </label>
        {error.value ? (
          <p class="form-error" role="alert">
            {error.value}
          </p>
        ) : null}
        <button class="btn primary block big" type="submit" disabled={state.value === "busy"}>
          {state.value === "busy" ? "Wird gesendet …" : "Vorschlag senden"}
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
        <a class="btn" href="/">
          Zu den Terminen
        </a>
      </EmptyState>
    </Screen>
  );
}
