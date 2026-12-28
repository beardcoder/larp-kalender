/** All events: coming up, waiting for a look, over. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { Form, Link, useLoaderData, useSubmit, type LoaderFunctionArgs } from "react-router";
import type { AdminEventLine, AdminEvents, EventTab } from "../../lib/shared/admin.ts";
import { EVENT_TABS } from "../../lib/shared/admin.ts";
import { formatDateRange } from "../../lib/shared/format.ts";
import { EVENT_TYPES, REGISTRATION_STATUS } from "../../lib/shared/vocab.ts";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { LEAVE, SNAP } from "../lib/motion.ts";
import { Head } from "./bits.tsx";
import { action, api, load, useAct } from "./data.ts";

const TABS: Record<EventTab, string> = { upcoming: "Kommend", drafts: "Vorschläge & Entwürfe", past: "Vergangen" };
const SOURCE: Record<string, string> = { mcp: "KI", suggestion: "Vorschlag", api: "API", manual: "Backend" };

export async function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const tab = EVENT_TABS.find((t) => t === params.get("tab")) ?? "upcoming";
  const q = params.get("q")?.trim() ?? "";
  return { tab, q, ...(await load<AdminEvents>(`/events?${new URLSearchParams({ tab, q })}`, request)) };
}

export const publish = action(async (_input, { params }) => {
  await api("PATCH", `/events/${params.id}`, { status: "published" });
  toast("Veröffentlicht");
});

const listUrl = (tab: EventTab, q: string) => `/?${new URLSearchParams({ tab, ...(q && { q }) })}`;

function Search({ tab, q }: { tab: EventTab; q: string }) {
  const submit = useSubmit();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<Timer>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Back and forward change the search as well.
  useEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = q;
  }, [q]);
  return (
    <Form className="search" role="search" replace preventScrollReset>
      <Icon name="search" size={18} />
      <input type="hidden" name="tab" value={tab} />
      <input
        ref={input}
        type="search"
        name="q"
        placeholder="Titel, Ort, Veranstalter"
        defaultValue={q}
        aria-label="Suchen"
        onChange={(e) => {
          const { form } = e.currentTarget;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void submit(form, { replace: true, preventScrollReset: true }), 200);
        }}
      />
    </Form>
  );
}

function Row({ e }: { e: AdminEventLine }) {
  const { act, busy } = useAct();
  const url = `/veranstaltung/${e.id}`;
  return (
    <motion.li className={`event-line${e.status === "cancelled" ? " is-cancelled" : ""}`} exit={{ height: 0, opacity: 0, paddingBlock: 0, transition: LEAVE }}>
      <span className="when">{formatDateRange(e.startDate, e.endDate)}</span>
      <Link className="what" to={url}>
        <strong>{e.title}</strong>
        <span>{[e.city, EVENT_TYPES[e.eventType], e.status === "cancelled" ? "abgesagt" : ""].filter(Boolean).join(" · ")}</span>
      </Link>
      <span className="reg">
        <span className={`pill reg-${e.registrationStatus}`}>{REGISTRATION_STATUS[e.registrationStatus]}</span>
        {!e.registrationUrl ? <span className="warn">kein Anmeldelink</span> : null}
      </span>
      <span className="src">
        {SOURCE[e.source] ?? e.source}
        {e.createdByName ? <small>{e.createdByName}</small> : null}
      </span>
      <span className="act">
        {e.status === "draft" ? (
          <button className="btn small primary" disabled={busy} onClick={() => act({}, { action: `${url}/veroeffentlichen` })}>
            Veröffentlichen
          </button>
        ) : (
          <Link className="btn small ghost" to={url}>
            Bearbeiten
          </Link>
        )}
      </span>
    </motion.li>
  );
}

export function Events() {
  const { tab, q, events, stats } = useLoaderData<typeof loader>();
  const figures: [string, number, string?][] = [
    ["kommend", stats.upcoming],
    ["Anmeldung offen", stats.openRegistration],
    ["zu prüfen", stats.drafts, stats.drafts ? "is-due" : ""],
    ["Push-Abos", stats.push],
  ];
  return (
    <>
      <Head title="Veranstaltungen">
        <Link className="btn primary" to="/veranstaltung/neu">
          <Icon name="plus" size={18} /> Neue Veranstaltung
        </Link>
      </Head>
      <dl className="stats">
        {figures.map(([label, value, state]) => (
          <div key={label} className={state}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div className="toolbar">
        <nav className="segmented" aria-label="Ansicht">
          {EVENT_TABS.map((t) => (
            <Link key={t} to={listUrl(t, q)} preventScrollReset className={tab === t ? "is-on" : ""} aria-current={tab === t ? "page" : undefined}>
              {tab === t ? <motion.span className="marker" layoutId="tab" transition={SNAP} /> : null}
              <span>{TABS[t]}</span>
              {t === "drafts" && stats.drafts ? <span className="badge">{stats.drafts}</span> : null}
            </Link>
          ))}
        </nav>
        <Search tab={tab} q={q} />
      </div>

      {events.length ? (
        // Another list replaces this one at once; in the same list, a published draft makes way.
        <ul className="event-table" role="list" key={`${tab} ${q}`}>
          <AnimatePresence initial={false}>
            {events.map((e) => (
              <Row key={e.id} e={e} />
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="empty-note">{q ? "Nichts gefunden." : "Keine Einträge."}</p>
      )}
    </>
  );
}
