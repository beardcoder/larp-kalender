/** Pieces of an event shown across screens: its picture with the date, status, the list card with its gestures, empty states. */

import type { Child } from "hono/jsx";
import { computed, signal } from "hono/jsx/signal";
import { daysBetween, durationDays, formatDateRange, monthShort, parseDate, weekdayShort } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { COUNTRIES, EVENT_TYPES, GENRES, REGISTRATION_STATUS } from "../../lib/shared/vocab.ts";
import { $data, useData } from "../lib/data.ts";
import { useMount } from "../lib/dom.ts";
import { longPress, swipeRow } from "../lib/gestures.ts";
import { haptic } from "../lib/haptics.ts";
import { $nav, navigate, parse } from "../lib/router.ts";
import { $favorites, $position, eventKm, toggleFavorite } from "../lib/state.ts";
import { Icon } from "./Icon.tsx";
import { openMenu } from "./Overlays.tsx";
import { Scene, StampArt, worldOf, type World } from "./Scene.tsx";
import { toast } from "./Toasts.tsx";

export type Tone = "open" | "soon" | "closed" | "past" | "cancelled";

/** Registration open, soon/waitlist, closed/unknown, over or cancelled. */
export function toneOf(e: LarpEvent, today: string): Tone {
  if (e.status === "cancelled") return "cancelled";
  if (e.endDate < today) return "past";
  if (e.registrationStatus === "open") return "open";
  if (e.registrationStatus === "waitlist" || e.registrationStatus === "soon") return "soon";
  return "closed";
}

/** Start day, set over the sky of the event's picture. */
function DatePlate({ event: e, lines }: { event: LarpEvent; lines: "weekday" | "month" | "both" }) {
  const s = parseDate(e.startDate);
  return (
    <div class="date" aria-hidden="true">
      <span class="date-small">{lines === "month" ? monthShort(s.getMonth()) : weekdayShort(s.getDay())}</span>
      <span class="date-day">{s.getDate()}</span>
      {lines === "both" ? <span class="date-small">{monthShort(s.getMonth())}</span> : null}
    </div>
  );
}

/** How far away an event is, for the corner of its large picture. */
function whenText(e: LarpEvent, today: string): string {
  if (e.status === "cancelled") return "Abgesagt";
  if (e.endDate < today) return "Vorbei";
  const days = daysBetween(today, e.startDate);
  if (days <= 0) return e.startDate === today ? "Heute" : "Läuft gerade";
  return days === 1 ? "Morgen" : days < 100 ? `In ${days} Tagen` : "";
}

/** Photos live on the organisers' servers: one that no longer loads gives way to the drawn picture. */
const $broken = signal<string[]>([]);

/** The large picture of an event with its date: first card of the list, top of the detail screen. */
export function Cover({ event: e, today }: { event: LarpEvent; today: string }) {
  const world = worldOf(e);
  const photo = e.imageUrl && !$broken.value.includes(e.imageUrl) ? e.imageUrl : null;
  const when = whenText(e, today);
  return (
    <div class={`cover world-${world.world} tone-${toneOf(e, today)}${photo ? " has-image" : ""}`}>
      {photo ? (
        <img class="cover-image" src={photo} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => ($broken.value = [...$broken.value, photo])} />
      ) : (
        <Scene {...world} />
      )}
      <DatePlate event={e} lines="both" />
      {when ? <span class="cover-when">{when}</span> : null}
    </div>
  );
}

/** Classes of a poster: a large picture whose ground carries on below it as the paper for the text. */
export const posterClass = (e: LarpEvent) => {
  const w = worldOf(e);
  return `poster world-${w.world}${w.motif === "longship" ? " is-afloat" : ""}`;
};

/** "Anmeldung offen · noch 3 Tage" with a coloured dot. */
export function StatusLine({ event: e, today }: { event: LarpEvent; today: string }) {
  const tone = toneOf(e, today);
  let text: string = REGISTRATION_STATUS[e.registrationStatus];
  let extra = "";
  if (tone === "cancelled") text = "Abgesagt";
  else if (tone === "past") text = "Vorbei";
  else {
    if (e.registrationStatus === "soon" && e.registrationOpens && e.registrationOpens > today)
      text = `Anmeldung ab ${formatDateRange(e.registrationOpens, e.registrationOpens).replace(/ \d{4}$/, "")}`;
    const deadline = e.registrationDeadline && e.registrationDeadline >= today ? daysBetween(today, e.registrationDeadline) : null;
    if (deadline !== null && deadline <= 14 && ["open", "waitlist"].includes(e.registrationStatus))
      extra = deadline === 0 ? "nur noch heute" : `noch ${deadline} ${deadline === 1 ? "Tag" : "Tage"}`;
  }
  return (
    <span class={`status tone-${tone}`}>
      <span class="dot" aria-hidden="true" />
      {text}
      {extra ? <span class="status-extra"> · {extra}</span> : null}
    </span>
  );
}

export function placeLine(e: LarpEvent): string {
  const country = e.country !== "DE" ? (COUNTRIES[e.country as keyof typeof COUNTRIES] ?? e.country) : "";
  return [e.city || e.venue, country].filter(Boolean).join(", ");
}

export const canRegister = (e: LarpEvent, today: string) =>
  !!e.registrationUrl && e.status !== "cancelled" && e.endDate >= today && ["open", "waitlist"].includes(e.registrationStatus);

export const genreText = (e: LarpEvent) => e.genres.map((g) => GENRES[g]).join(", ");

/* ---------- actions on an event ---------- */

export function toggleFavoriteWithFeedback(e: LarpEvent): void {
  const added = toggleFavorite(e.id);
  haptic(added ? "success" : "light");
  toast(added ? "Auf der Merkliste" : "Von der Merkliste entfernt", { label: "Rückgängig", run: () => toggleFavorite(e.id) });
}

export async function shareEvent(e: LarpEvent): Promise<void> {
  const url = `${location.origin}/termin/${e.slug}`;
  if (navigator.share) return navigator.share({ title: e.title, text: `${e.title} – ${formatDateRange(e.startDate, e.endDate)}`, url }).catch(() => undefined);
  await navigator.clipboard.writeText(url).then(
    () => toast("Link kopiert"),
    () => toast("Kopieren nicht möglich"),
  );
}

export function eventMenu(e: LarpEvent, today: string, x: number, y: number): void {
  const fav = $favorites.peek().includes(e.id);
  openMenu(
    e.title,
    [
      { label: "Öffnen", icon: "chevron", run: () => navigate(`/termin/${e.slug}`) },
      { label: fav ? "Von der Merkliste" : "Merken", icon: "bookmark", run: () => toggleFavoriteWithFeedback(e), destructive: fav },
      ...(canRegister(e, today) ? [{ label: "Zur Anmeldung", icon: "ticket" as const, run: () => void window.open(e.registrationUrl!, "_blank", "noopener") }] : []),
      { label: "In den Kalender", icon: "calendar", run: () => void (location.href = `/termin/${e.slug}/kalender.ics`) },
      { label: "Teilen", icon: "share", run: () => void shareEvent(e) },
    ],
    x,
    y,
    formatDateRange(e.startDate, e.endDate),
  );
}

/* ---------- list card ---------- */

interface RowProps {
  event: LarpEvent;
  removable?: boolean;
  selected?: boolean;
  /** Large picture above the text: the next event on top of the list. */
  lead?: boolean;
  /** The list is not grouped by month, so the card names it (instead of the weekday). */
  months?: boolean;
}

export function EventRow({ event: e, removable = false, selected = false, lead = false, months = false }: RowProps) {
  const { today, newSince } = useData();
  const fav = $favorites.value.includes(e.id);
  const km = eventKm(e, $position.value);
  const tone = toneOf(e, today);

  // The row is keyed by the event id: the gestures look the event up when they fire, so they see fresh data.
  const id = e.id;
  const current = () => $data.peek().events.find((x) => x.id === id) ?? e;
  const mount = useMount<HTMLLIElement>((li) => {
    const row = li.querySelector<HTMLElement>(".event-row")!;
    const offSwipe = swipeRow(row, li, {
      removes: removable,
      onAction: () => {
        if (removable) {
          toggleFavorite(id);
          toast("Von der Merkliste entfernt", { label: "Rückgängig", run: () => toggleFavorite(id) });
        } else toggleFavoriteWithFeedback(current());
      },
    });
    const offPress = longPress(row, (x, y) => eventMenu(current(), $data.peek().today, x, y));
    return () => {
      offSwipe();
      offPress();
    };
  });

  const days = durationDays(e.startDate, e.endDate);
  const place = placeLine(e);
  const type = EVENT_TYPES[e.eventType];
  const world = worldOf(e);
  // Most telling first: what does not fit on the line is left out. "Con" is the rule, so only other types are named.
  const meta = [
    km !== null ? `${place ? `${place}, ` : ""}${Math.round(km)} km` : place,
    days > 1 ? `${days} Tage` : e.startTime ? `ab ${e.startTime} Uhr` : "",
    e.eventType === "con" ? "" : type,
    ...e.genres.map((g) => GENRES[g]).filter((g) => g !== type),
  ].filter(Boolean);
  const known = e.registrationStatus !== "unknown" || tone === "cancelled" || tone === "past";

  return (
    <li class={`event-item tone-${tone}${removable || fav ? " is-fav" : ""}`} ref={mount}>
      <div class={`swipe-action${removable ? " is-remove" : ""}`} aria-hidden="true">
        <Icon name={removable ? "trash" : fav ? "bookmarkFill" : "bookmark"} />
        <span>{removable || fav ? "Entfernen" : "Merken"}</span>
      </div>
      <a
        class={`event-row${lead ? ` is-lead ${posterClass(e)}` : ""}${selected ? " is-selected" : ""}`}
        href={`/termin/${e.slug}`}
        aria-current={selected ? "page" : undefined}
        aria-label={`${e.title}, ${formatDateRange(e.startDate, e.endDate)}`}
      >
        {lead ? (
          <Cover event={e} today={today} />
        ) : (
          <div class={`stamp world-${world.world}`}>
            <StampArt {...world} />
            <DatePlate event={e} lines={months ? "month" : "weekday"} />
          </div>
        )}
        <div class="event-main">
          <h3 class="event-title">
            <span>{e.title}</span>
            {newSince && e.createdAt > newSince ? <span class="new-tag">Neu</span> : null}
          </h3>
          {meta.length ? (
            <p class="event-meta">
              {meta.map((m) => (
                <span key={m}>{m}</span>
              ))}
            </p>
          ) : null}
          {known ? (
            <p class="event-status">
              <StatusLine event={e} today={today} />
            </p>
          ) : null}
        </div>
        {fav ? <Icon name="bookmarkFill" size={20} class="event-fav" /> : null}
      </a>
    </li>
  );
}

/** Split view: the event shown beside the list is highlighted. */
const $selectedSlug = computed(() => {
  const top = $nav.value.state.layers.at(-1);
  return top ? parse(top).slug : undefined;
});

export function EventList({ events, removable, lead, months }: { events: LarpEvent[]; removable?: boolean; lead?: number; months?: boolean }) {
  const selected = $selectedSlug.value;
  return (
    <ul class="event-list" role="list">
      {events.map((e) => (
        <EventRow key={e.id} event={e} removable={removable} selected={e.slug === selected} lead={e.id === lead} months={months} />
      ))}
    </ul>
  );
}

/* ---------- empty states ---------- */

export function EmptyState({ title, children, picture }: { title: string; children?: Child; picture: World }) {
  return (
    <div class="empty">
      <Scene {...picture} class="empty-art" />
      <h2>{title}</h2>
      {children}
    </div>
  );
}
