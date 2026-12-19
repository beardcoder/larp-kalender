/** Event detail: landscape hero, status, quick actions, facts, description, and a pinned bar for registration. */

import type { Child } from "hono/jsx";
import { addDaysIso, daysBetween, durationDays, formatDate, formatDateRange } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { EVENT_TYPES, GENRES } from "../../lib/shared/vocab.ts";
import { canRegister, EmptyState, Fjell, placeLine, shareEvent, StatusLine, toggleFavoriteWithFeedback, toneOf } from "../components/event-bits.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { openMenu } from "../components/Overlays.tsx";
import { Screen } from "../components/Screen.tsx";
import { findEvent, useData } from "../lib/data.ts";
import { $favorites, $position, eventKm, originLabel } from "../lib/state.ts";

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

function Fact({ icon, label, children, sub }: { icon: IconName; label: string; children: Child; sub?: Child }) {
  return (
    <div class="fact">
      <dt>
        <Icon name={icon} size={20} />
        <span class="sr-only">{label}</span>
      </dt>
      <dd>
        <span>{children}</span>
        {sub ? <span class="fact-sub">{sub}</span> : null}
      </dd>
    </div>
  );
}

const pointer = (ev: MouseEvent): [number, number] => {
  const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
  return [r.left + r.width / 2, r.bottom - 8];
};

export function DetailScreen({ slug }: { slug: string }) {
  const data = useData();
  const e = findEvent(data, slug);
  if (e === undefined)
    return (
      <Screen title="Termin" large={false}>
        <div class="loading" aria-busy="true">
          <Fjell seed={slug.length * 31} class="loading-art" />
        </div>
      </Screen>
    );
  if (!e)
    return (
      <Screen title="Nicht gefunden" large={false}>
        <EmptyState title="Termin nicht gefunden" seed={23}>
          <p>Vielleicht wurde er entfernt oder der Link ist unvollständig.</p>
          <a class="btn" href="/">
            Alle Termine
          </a>
        </EmptyState>
      </Screen>
    );
  return <Detail event={e} today={data.today} />;
}

function Detail({ event: e, today }: { event: LarpEvent; today: string }) {
  const fav = $favorites.value.includes(e.id);
  const origin = $position.value;
  const km = eventKm(e, origin);
  const tone = toneOf(e, today);
  const days = durationDays(e.startDate, e.endDate);
  const until = daysBetween(today, e.startDate);
  const address = [e.venue, e.street, [e.postalCode, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const mapQuery = e.lat != null && e.lng != null ? `${e.lat},${e.lng}` : address;
  const register = canRegister(e, today);
  const site = e.websiteUrl && e.status !== "cancelled" ? e.websiteUrl : null;

  const hero = (
    <div class={`hero tone-${tone}`}>
      {e.imageUrl ? (
        <img class="hero-image" src={e.imageUrl} alt="" loading="lazy" referrerpolicy="no-referrer" />
      ) : (
        <Fjell seed={e.id} class="hero-art" />
      )}
    </div>
  );

  const footer =
    register || site ? (
      <div class="cta-bar">
        <button type="button" class={`cta-fav${fav ? " is-on" : ""}`} aria-pressed={fav} aria-label={fav ? "Gemerkt" : "Merken"} onClick={() => toggleFavoriteWithFeedback(e)}>
          <Icon name={fav ? "bookmarkFill" : "bookmark"} />
        </button>
        <a class="btn primary cta" href={register ? e.registrationUrl! : site!} target="_blank" rel="noopener noreferrer">
          {register ? (e.registrationStatus === "waitlist" ? "Auf die Warteliste" : "Zur Anmeldung") : "Zur Website"}
          <Icon name="external" size={18} />
        </a>
      </div>
    ) : undefined;

  return (
    <Screen title={e.title} large={false} hero={hero} footer={footer} class={`detail${e.status === "cancelled" ? " is-cancelled" : ""}`}>
      <header class="detail-head">
        <p class="kicker">
          {EVENT_TYPES[e.eventType]}
          {e.organizer ? ` · ${e.organizer}` : ""}
        </p>
        <h1 class="detail-title">{e.title}</h1>
        {e.genres.length ? (
          <p class="tags">
            {e.genres.map((g) => (
              <span class="tag" key={g}>
                {GENRES[g]}
              </span>
            ))}
          </p>
        ) : null}
      </header>

      {e.status === "cancelled" ? <p class="banner tone-cancelled">Diese Veranstaltung wurde abgesagt.</p> : null}

      <section class={`status-card tone-${tone}`} aria-label="Anmeldung">
        <StatusLine event={e} today={today} />
        {e.registrationDeadline ? <p>Anmeldeschluss {formatDate(e.registrationDeadline, true)}</p> : null}
        {e.registrationOpens && e.registrationOpens > today ? <p>Anmeldung öffnet {formatDate(e.registrationOpens, true)}</p> : null}
        {e.priceText ? <p>{e.priceText}</p> : null}
      </section>

      <div class="actions" role="group" aria-label="Aktionen">
        <button type="button" class={`action${fav ? " is-on" : ""}`} aria-pressed={fav} onClick={() => toggleFavoriteWithFeedback(e)}>
          <Icon name={fav ? "bookmarkFill" : "bookmark"} />
          <span>{fav ? "Gemerkt" : "Merken"}</span>
        </button>
        <button type="button" class="action" onClick={(ev: MouseEvent) => calendarMenu(e, ...pointer(ev))}>
          <Icon name="calendar" />
          <span>Kalender</span>
        </button>
        <button type="button" class="action" onClick={() => void shareEvent(e)}>
          <Icon name="share" />
          <span>Teilen</span>
        </button>
        {mapQuery ? (
          <a class="action" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noopener noreferrer">
            <Icon name="pin" />
            <span>Route</span>
          </a>
        ) : null}
      </div>

      <dl class="facts">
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

      {e.summary ? <p class="detail-summary">{e.summary}</p> : null}
      {e.description ? (
        <div class="detail-text">
          <RichText text={e.description} />
        </div>
      ) : null}
      {e.tags.length ? (
        <p class="tags quiet">
          {e.tags.map((t) => (
            <span class="tag" key={t}>
              {t}
            </span>
          ))}
        </p>
      ) : null}

      <footer class="detail-foot">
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
