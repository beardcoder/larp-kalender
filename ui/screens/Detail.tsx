/** Event detail: landscape hero, status, quick actions, facts, description, and a pinned bar for registration. */

import { animate } from "motion/react";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { addDaysIso, daysBetween, durationDays, formatDate, formatDateRange } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { EVENT_TYPES, GENRES } from "../../lib/shared/vocab.ts";
import { canRegister, Cover, EmptyState, placeLine, posterClass, shareEvent, StatusLine, toggleFavoriteWithFeedback, toneOf } from "../components/event-bits.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { openMenu } from "../components/Overlays.tsx";
import { Scene } from "../components/Scene.tsx";
import { Screen } from "../components/Screen.tsx";
import { useData, useEvent } from "../lib/data.ts";
import { POP, reducedMotion } from "../lib/motion.ts";
import { $favorites, $position, eventKm, originLabel } from "../lib/state.ts";
import { useHydrated, useStore } from "../lib/store.ts";

const compact = (iso: string) => iso.replaceAll("-", "");

function calendarLinks(e: LarpEvent, url: string) {
  const details = [e.summary, e.registrationUrl ? `Anmeldung: ${e.registrationUrl}` : "", url].filter(Boolean).join("\n\n");
  const location = [e.venue, e.street, [e.postalCode, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const google = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${compact(e.startDate)}/${compact(addDaysIso(e.endDate, 1))}`, details, location });
  const outlook = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: e.title, startdt: e.startDate, enddt: addDaysIso(e.endDate, 1), allday: "true", body: details, location });
  return { google: `https://calendar.google.com/calendar/render?${google}`, outlook: `https://outlook.live.com/calendar/0/action/compose?${outlook}` };
}

const openExternal = (url: string) => void window.open(url, "_blank", "noopener");

function calendarMenu(e: LarpEvent, x: number, y: number): void {
  const links = calendarLinks(e, `${location.origin}/termin/${e.slug}`);
  openMenu(
    "In den Kalender",
    [
      { label: "Kalenderdatei (.ics)", icon: "download", run: () => void (location.href = `/termin/${e.slug}/kalender.ics`) },
      { label: "Google Kalender", icon: "globe", run: () => openExternal(links.google) },
      { label: "Outlook", icon: "mail", run: () => openExternal(links.outlook) },
    ],
    x,
    y,
    e.title,
  );
}

/** Plain text with paragraphs and clickable links. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i}>
          {para.split(/(https?:\/\/[^\s<]+)/g).map((part, j) =>
            /^https?:\/\//.test(part) ? (
              <a key={j} href={part} target="_blank" rel="noopener noreferrer">
                {part.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}
              </a>
            ) : (
              part.split("\n").flatMap((line, k) => (k ? [<br key={`${j}-${k}`} />, line] : [line]))
            ),
          )}
        </p>
      ))}
    </>
  );
}

function Fact({ icon, label, children, sub }: { icon: IconName; label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="fact">
      <dt>
        <Icon name={icon} size={20} />
        <span className="sr-only">{label}</span>
      </dt>
      <dd>
        <span>{children}</span>
        {sub ? <span className="fact-sub">{sub}</span> : null}
      </dd>
    </div>
  );
}

/** The bookmark on a button: a small jump confirms the tap, but not what was bookmarked before the page came. */
function Mark({ on }: { on: boolean }) {
  const icon = useRef<HTMLSpanElement>(null);
  const live = useHydrated();
  const last = useRef({ on, live });
  useEffect(() => {
    const tapped = last.current.live && last.current.on !== on;
    last.current = { on, live };
    if (tapped && !reducedMotion()) void animate(icon.current!, { scale: [0.6, 1] }, POP);
  }, [on, live]);
  return (
    <span className="mark" ref={icon}>
      <Icon name={on ? "bookmarkFill" : "bookmark"} />
    </span>
  );
}

const pointer = (ev: MouseEvent): [number, number] => {
  const r = ev.currentTarget.getBoundingClientRect();
  return [r.left + r.width / 2, r.bottom - 8];
};

export function DetailScreen({ slug }: { slug: string }) {
  const { today } = useData();
  const e = useEvent(slug);
  if (e === undefined)
    return (
      <Screen title="Termin" large={false}>
        <div className="loading" aria-busy="true">
          <Scene world="winter" motif="forest" seed={slug.length} className="loading-art" />
        </div>
      </Screen>
    );
  if (!e)
    return (
      <Screen title="Nicht gefunden" large={false}>
        <EmptyState title="Termin nicht gefunden" picture={{ world: "mist", motif: "manor", seed: 23 }}>
          <p>Vielleicht wurde er entfernt oder der Link ist unvollständig.</p>
          <a className="btn" href="/">
            Alle Termine
          </a>
        </EmptyState>
      </Screen>
    );
  return <Detail event={e} today={today} />;
}

function Detail({ event: e, today }: { event: LarpEvent; today: string }) {
  const fav = useStore($favorites).includes(e.id);
  const origin = useStore($position);
  const km = eventKm(e, origin);
  const tone = toneOf(e, today);
  const days = durationDays(e.startDate, e.endDate);
  const until = daysBetween(today, e.startDate);
  const address = [e.venue, e.street, [e.postalCode, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const mapQuery = e.lat != null && e.lng != null ? `${e.lat},${e.lng}` : address;
  const register = canRegister(e, today);
  const site = e.websiteUrl && e.status !== "cancelled" ? e.websiteUrl : null;

  const hero = (
    <header className={`hero ${posterClass(e)}`}>
      <Cover event={e} today={today} />
      <div className="poster-text">
        <p className="kicker">
          {EVENT_TYPES[e.eventType]}
          {e.organizer ? ` · ${e.organizer}` : ""}
        </p>
        <h1 className="detail-title">{e.title}</h1>
        {e.genres.length ? (
          <p className="tags">
            {e.genres.map((g) => (
              <span className="tag" key={g}>
                {GENRES[g]}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </header>
  );

  const footer =
    register || site ? (
      <div className="cta-bar">
        <button type="button" className={`cta-fav${fav ? " is-on" : ""}`} aria-pressed={fav} aria-label={fav ? "Gemerkt" : "Merken"} onClick={() => toggleFavoriteWithFeedback(e)}>
          <Mark on={fav} />
        </button>
        <a className="btn primary cta" href={register ? e.registrationUrl! : site!} target="_blank" rel="noopener noreferrer">
          {register ? (e.registrationStatus === "waitlist" ? "Auf die Warteliste" : "Zur Anmeldung") : "Zur Website"}
          <Icon name="external" size={18} />
        </a>
      </div>
    ) : undefined;

  return (
    <Screen title={e.title} large={false} hero={hero} footer={footer} className={`detail${e.status === "cancelled" ? " is-cancelled" : ""}`}>
      {e.status === "cancelled" ? <p className="banner tone-cancelled">Diese Veranstaltung wurde abgesagt.</p> : null}

      <section className={`status-card tone-${tone}`} aria-label="Anmeldung">
        <StatusLine event={e} today={today} />
        {e.registrationDeadline ? <p>Anmeldeschluss {formatDate(e.registrationDeadline, true)}</p> : null}
        {e.registrationOpens && e.registrationOpens > today ? <p>Anmeldung öffnet {formatDate(e.registrationOpens, true)}</p> : null}
        {e.priceText ? <p>{e.priceText}</p> : null}
      </section>

      <div className="actions" role="group" aria-label="Aktionen">
        <button type="button" className={`action${fav ? " is-on" : ""}`} aria-pressed={fav} onClick={() => toggleFavoriteWithFeedback(e)}>
          <Mark on={fav} />
          <span>{fav ? "Gemerkt" : "Merken"}</span>
        </button>
        <button type="button" className="action" onClick={(ev) => calendarMenu(e, ...pointer(ev))}>
          <Icon name="calendar" />
          <span>Kalender</span>
        </button>
        <button type="button" className="action" onClick={() => void shareEvent(e)}>
          <Icon name="share" />
          <span>Teilen</span>
        </button>
        {mapQuery ? (
          <a className="action" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noopener noreferrer">
            <Icon name="pin" />
            <span>Route</span>
          </a>
        ) : null}
      </div>

      <dl className="facts">
        <Fact
          icon="calendar"
          label="Datum"
          sub={[
            days > 1 ? `${days} Tage` : "Ein Tag",
            e.startTime ? `ab ${e.startTime} Uhr` : "",
            e.endTime ? `bis ${e.endTime} Uhr` : "",
            until > 0 ? `in ${until} ${until === 1 ? "Tag" : "Tagen"}` : until === 0 ? "heute" : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          {formatDateRange(e.startDate, e.endDate)}
        </Fact>
        {address || e.city ? (
          <Fact
            icon="pin"
            label="Ort"
            sub={
              <>
                {[e.region, km !== null ? `etwa ${Math.round(km)} km von ${originLabel(origin)}` : ""].filter(Boolean).join(" · ")}
                {mapQuery ? (
                  <>
                    {e.region || km !== null ? " · " : ""}
                    <a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noopener noreferrer">
                      Karte
                    </a>
                  </>
                ) : null}
              </>
            }
          >
            {address || placeLine(e)}
          </Fact>
        ) : null}
        {e.minAge || e.capacity ? (
          <Fact icon="users" label="Teilnahme">
            {[e.minAge ? `ab ${e.minAge} Jahren` : "", e.capacity ? `bis ${e.capacity} Teilnehmende` : ""].filter(Boolean).join(" · ")}
          </Fact>
        ) : null}
        {e.websiteUrl ? (
          <Fact icon="link" label="Website">
            <a href={e.websiteUrl} target="_blank" rel="noopener noreferrer">
              {e.websiteUrl.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
            </a>
          </Fact>
        ) : null}
      </dl>

      {e.summary ? <p className="detail-summary">{e.summary}</p> : null}
      {e.description ? (
        <div className="detail-text">
          <RichText text={e.description} />
        </div>
      ) : null}
      {e.tags.length ? (
        <p className="tags quiet">
          {e.tags.map((t) => (
            <span className="tag" key={t}>
              {t}
            </span>
          ))}
        </p>
      ) : null}

      <footer className="detail-foot">
        {e.lastCheckedAt ? `Zuletzt geprüft am ${formatDate(e.lastCheckedAt.slice(0, 10))}. ` : ""}
        Angaben ohne Gewähr – maßgeblich sind die Informationen der Veranstalter.
        {e.contactEmail ? (
          <>
            {" "}
            Kontakt: <a href={`mailto:${e.contactEmail}`}>{e.contactEmail}</a>
          </>
        ) : null}
      </footer>
    </Screen>
  );
}
