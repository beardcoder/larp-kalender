/** One event: create, edit, publish, delete. */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { redirect, useActionData, useBlocker, useLoaderData, useNavigation, useSubmit, type LoaderFunctionArgs } from "react-router";
import type { Duplicate } from "../../lib/shared/admin.ts";
import { formatDateRange } from "../../lib/shared/format.ts";
import type { AdminLarpEvent } from "../../lib/shared/types.ts";
import { COUNTRIES, EVENT_STATUS, EVENT_TYPES, GENRES, REGISTRATION_STATUS } from "../../lib/shared/vocab.ts";
import { ask } from "../components/Dialog.tsx";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { ErrorLine, Field, fmtDateTime, Head, Options, Reveal } from "./bits.tsx";
import { action as withApi, api, BASE, load, problemOf } from "./data.ts";

/* ---------- data ---------- */

type Intent = "save" | "check" | "publish" | "duplicate" | "delete";
/** The form as typed: every field a string, genres and tags separated by commas. */
type Values = Record<string, string>;

export const loader = ({ request, params }: LoaderFunctionArgs) => load<{ event: AdminLarpEvent }>(`/events/${params.id}`, request);

const SAVED: Partial<Record<Intent, string>> = { publish: "Veröffentlicht", check: "Gespeichert und als geprüft markiert" };

export const action = withApi(async ({ intent, event }: { intent: Intent; event: object }, { params }) => {
  const { id } = params;
  if (intent === "delete") {
    await api("DELETE", `/events/${id}`);
    toast("Gelöscht");
    return redirect("/");
  }
  if (id) {
    await api("PATCH", `/events/${id}${intent === "check" ? "?checked=1" : ""}`, event);
    toast(SAVED[intent] ?? "Gespeichert");
    return null;
  }
  const created = await api<{ event: AdminLarpEvent }>("POST", `/events${intent === "duplicate" ? "?force=1" : ""}`, event);
  toast("Veranstaltung angelegt");
  return redirect(`/veranstaltung/${created.event.id}`);
});

const TEXT_FIELDS = [
  "title", "summary", "description", "startDate", "endDate", "startTime", "endTime", "eventType", "organizer", "venue", "street",
  "postalCode", "city", "region", "country", "websiteUrl", "registrationUrl", "registrationOpens", "registrationDeadline",
  "registrationStatus", "priceText", "imageUrl", "contactEmail", "status", "sourceUrl", "notesInternal",
] as const;
const NUMBER_FIELDS = ["lat", "lng", "priceMin", "priceMax", "minAge", "capacity"] as const;
/** These always have a value: nothing chosen means "leave it". */
const CHOICES: readonly string[] = ["eventType", "registrationStatus", "status", "country"];

const list = (v = "") => v.split(",").map((t) => t.trim()).filter(Boolean);
const genreList = (chosen: string[]) => Object.keys(GENRES).filter((g) => chosen.includes(g)).join(",");

function valuesOf(e: AdminLarpEvent | null): Values {
  const source: Record<string, unknown> = { ...(e ?? { eventType: "con", registrationStatus: "unknown", status: "published", country: "DE" }) };
  const values: Values = { genres: genreList(e?.genres ?? []), tags: (e?.tags ?? []).join(", ") };
  for (const k of [...TEXT_FIELDS, ...NUMBER_FIELDS]) values[k] = String(source[k] ?? "");
  return values;
}

/** What the API gets: an empty field clears the value, numbers may have a decimal comma. */
function payloadOf(values: Values): Record<string, unknown> {
  const payload: Record<string, unknown> = { genres: list(values.genres), tags: list(values.tags) };
  for (const k of TEXT_FIELDS) {
    const value = values[k]!.trim();
    if (value || !CHOICES.includes(k)) payload[k] = value || null;
  }
  for (const k of NUMBER_FIELDS) {
    const value = values[k]!.trim();
    const number = Number(value.replace(",", "."));
    // Something else than a number goes along as it is, for the server to turn it down.
    payload[k] = !value ? null : Number.isNaN(number) ? value : number;
  }
  return payload;
}

/* ---------- form ---------- */

const SOURCE: Record<string, string> = { mcp: "KI (MCP)", suggestion: "Vorschlagsformular", api: "API", manual: "Backend" };

const leadOf = (e: AdminLarpEvent) =>
  [
    `Angelegt ${fmtDateTime(e.createdAt)}${e.createdByName ? ` von ${e.createdByName}` : ""} über ${SOURCE[e.source] ?? e.source}`,
    `geändert ${fmtDateTime(e.updatedAt)}`,
    e.lastCheckedAt ? `geprüft ${fmtDateTime(e.lastCheckedAt)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

/** Asks before edits get lost: on the way to another page, and by closing the tab. */
function useUnsavedGuard(dirty: boolean): void {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void ask({ title: "Änderungen verwerfen?", text: "Was du hier geändert hast, ist noch nicht gespeichert.", action: "Verwerfen", danger: true }).then((yes) => (yes ? blocker.proceed() : blocker.reset()));
  }, [blocker.state]);
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", onLeave);
    return () => removeEventListener("beforeunload", onLeave);
  }, [dirty]);
}

function Duplicates({ list, onCreate, busy }: { list: Duplicate[]; onCreate: () => void; busy: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // At the end of a long form: bring it into view, over the bar with the buttons.
  useEffect(() => {
    void box.current!.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [list]);
  return (
    <div className="callout is-warn" role="alert" ref={box}>
      <p>
        <strong>Möglicherweise schon eingetragen:</strong>
      </p>
      <ul>
        {list.map((d) => (
          <li key={d.id}>
            <a href={`${BASE}/veranstaltung/${d.id}`} target="_blank">
              {d.title}
            </a>{" "}
            – {formatDateRange(d.startDate, d.endDate)} ({d.reason})
          </li>
        ))}
      </ul>
      <button type="button" className="btn small" onClick={onCreate} disabled={busy}>
        Trotzdem anlegen
      </button>
    </div>
  );
}

function Form({ event }: { event: AdminLarpEvent | null }) {
  const saved = useMemo(() => valuesOf(event), [event]);
  const [values, setValues] = useState(saved);
  // The server may have put something straight.
  useEffect(() => setValues(saved), [saved]);
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));
  const dirty = Object.keys(saved).some((k) => saved[k] !== values[k]);
  useUnsavedGuard(dirty);

  const submit = useSubmit();
  const busy = useNavigation().state !== "idle";
  const problem = problemOf(useActionData());
  const form = useRef<HTMLFormElement>(null);
  const send = (intent: Intent) => {
    if (busy || (intent !== "delete" && !form.current!.reportValidity())) return;
    const payload = payloadOf(values);
    if (intent === "publish") payload.status = "published";
    void submit({ intent, event: payload } as never, { method: "post", encType: "application/json", preventScrollReset: !!event && intent !== "delete" });
  };
  const remove = async () => {
    if (await ask({ title: "Veranstaltung löschen?", text: `„${event!.title}“ verschwindet endgültig, auch aus allen Merklisten.`, action: "Löschen", danger: true })) send("delete");
  };
  // Straight to the first thing to put right.
  useEffect(() => {
    if (problem?.fields) form.current!.querySelector<HTMLElement>(".is-wrong :is(input, select, textarea)")?.focus();
  }, [problem]);

  const wrong = problem?.fields ?? {};
  const bind = (name: string) => ({
    name,
    value: values[name],
    onChange: (e: { currentTarget: { value: string } }) => set(name, e.currentTarget.value),
  });
  const field = (name: string, label: string, o: { type?: string; required?: boolean; placeholder?: string; wide?: boolean; step?: string } = {}) => <Field label={o.required ? `${label} *` : label} error={wrong[name]} {...o} {...bind(name)} />;
  const select = (name: string, label: string, options: Record<string, string>) => (
    <Field label={label} error={wrong[name]}>
      <select {...bind(name)}>
        <Options of={options} />
      </select>
    </Field>
  );
  const area = (name: string, label: string, rows: number, maxLength?: number) => (
    <Field label={label} error={wrong[name]} wide>
      <textarea rows={rows} maxLength={maxLength} {...bind(name)} />
    </Field>
  );
  const card = (legend: string, children: ReactNode) => (
    <fieldset className="card">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
  const genres = list(values.genres);

  return (
    <form
      ref={form}
      className="form event-form"
      onSubmit={(e) => {
        e.preventDefault();
        send("save");
      }}
    >
      <Reveal show={event?.status === "draft"}>
        <div className="callout">
          <p>
            <strong>Entwurf.</strong> {event?.notesInternal ?? "Noch nicht öffentlich sichtbar."}
          </p>
          <button type="button" className="btn primary small" onClick={() => send("publish")} disabled={busy}>
            Prüfen und veröffentlichen
          </button>
        </div>
      </Reveal>

      {card(
        "Grunddaten",
        <>
          {field("title", "Titel", { required: true, wide: true })}
          {area("summary", "Kurzbeschreibung (1–2 Sätze)", 2, 300)}
          {area("description", "Beschreibung", 6)}
          {select("eventType", "Art", EVENT_TYPES)}
          {field("organizer", "Veranstalter")}
          <div className="field wide" role="group" aria-labelledby="genres">
            <span id="genres">Genres</span>
            <div className="chips">
              {Object.entries(GENRES).map(([g, label]) => (
                <label className="chip" key={g}>
                  <input type="checkbox" checked={genres.includes(g)} onChange={(e) => set("genres", genreList(e.target.checked ? [...genres, g] : genres.filter((x) => x !== g)))} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          {field("tags", "Schlagworte (kommagetrennt)", { wide: true, placeholder: "Anfängerfreundlich, Zelten, Vollverpflegung" })}
        </>,
      )}
      {card(
        "Termin",
        <>
          {field("startDate", "Erster Tag", { type: "date", required: true })}
          {field("endDate", "Letzter Tag", { type: "date" })}
          {field("startTime", "Beginn", { type: "time" })}
          {field("endTime", "Ende", { type: "time" })}
        </>,
      )}
      {card(
        "Anmeldung",
        <>
          {field("registrationUrl", "Anmeldelink", { type: "url", wide: true, placeholder: "https://" })}
          {select("registrationStatus", "Status", REGISTRATION_STATUS)}
          {field("registrationOpens", "Anmeldung öffnet", { type: "date" })}
          {field("registrationDeadline", "Anmeldeschluss", { type: "date" })}
          {field("priceText", "Preise (Text)", { placeholder: "SC 140 €, NSC 60 €" })}
          {field("priceMin", "Preis ab (€)", { type: "number", step: "0.01" })}
          {field("priceMax", "Preis bis (€)", { type: "number", step: "0.01" })}
        </>,
      )}
      {card(
        "Ort",
        <>
          {field("venue", "Veranstaltungsort", { wide: true })}
          {field("street", "Straße")}
          {field("postalCode", "PLZ")}
          {field("city", "Ort")}
          {field("region", "Bundesland / Region")}
          {select("country", "Land", COUNTRIES)}
          {field("lat", "Breitengrad", { type: "number", step: "any", placeholder: "wird automatisch ermittelt" })}
          {field("lng", "Längengrad", { type: "number", step: "any", placeholder: "wird automatisch ermittelt" })}
        </>,
      )}
      {card(
        "Weitere Angaben",
        <>
          {field("websiteUrl", "Website", { type: "url", placeholder: "https://" })}
          {field("contactEmail", "Kontakt-E-Mail", { type: "email" })}
          {field("imageUrl", "Bild-URL", { type: "url", placeholder: "https://" })}
          {field("minAge", "Mindestalter", { type: "number" })}
          {field("capacity", "Max. Teilnehmende", { type: "number" })}
        </>,
      )}
      {card(
        "Intern",
        <>
          {select("status", "Sichtbarkeit", EVENT_STATUS)}
          {field("sourceUrl", "Quelle", { type: "url", placeholder: "Wo stehen die Infos?" })}
          {area("notesInternal", "Notizen (nicht öffentlich)", 3)}
        </>,
      )}

      <Reveal>{problem?.duplicates ? <Duplicates list={problem.duplicates} onCreate={() => send("duplicate")} busy={busy} /> : null}</Reveal>

      <div className="form-bar">
        <ErrorLine error={busy || problem?.duplicates ? null : problem?.error} />
        {event ? (
          <button type="button" className="btn ghost danger" onClick={remove} disabled={busy}>
            Löschen
          </button>
        ) : null}
        <span className="spacer" />
        <span className="form-state" role="status">
          {busy ? "Speichert …" : dirty ? "Nicht gespeichert" : ""}
        </span>
        {event ? (
          <button type="button" className="btn ghost" onClick={() => send("check")} disabled={busy}>
            <Icon name="check" size={18} /> Speichern & geprüft
          </button>
        ) : null}
        <button className="btn primary" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}

const BACK = { to: "/", label: "Alle Veranstaltungen" };

export const NewEvent = () => (
  <>
    <Head title="Neue Veranstaltung" back={BACK} />
    <Form event={null} />
  </>
);

export function EditEvent() {
  const { event } = useLoaderData<typeof loader>();
  return (
    <>
      <Head title={event.title} back={BACK} lead={leadOf(event)}>
        {event.status !== "draft" ? (
          <a className="btn ghost small" href={`/termin/${event.slug}`} target="_blank">
            Ansehen <Icon name="external" size={16} />
          </a>
        ) : null}
      </Head>
      <Form key={event.id} event={event} />
    </>
  );
}
