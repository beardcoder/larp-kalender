/** Pieces of an event shown across screens: its picture with the date, status, the list card with its gestures, empty states. */

import { animate, AnimatePresence, motion, useMotionValue } from "motion/react";
import { createContext, memo, useContext, type MouseEvent, type ReactNode } from "react";
import { addDaysIso, daysBetween, durationDays, formatDateRange, monthShort, parseDate, weekdayShort } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { COUNTRIES, EVENT_TYPES, GENRES, REGISTRATION_STATUS } from "../../lib/shared/vocab.ts";
import { useData } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";
import { FADE, glide, SNAP, useArrived, useLongPress } from "../lib/motion.ts";
import { navigate } from "../lib/router.ts";
import { $favorites, $position, eventKm, toggleFavorite } from "../lib/state.ts";
import { atom, useHydrated, useStore } from "../lib/store.ts";
import { Icon } from "./Icon.tsx";
import { openMenu } from "./Overlays.tsx";
import { Scene, StampArt, worldOf, type World } from "./Scene.tsx";
import { SwipeItem } from "./SwipeItem.tsx";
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
    <div className="date" aria-hidden="true">
      <span className="date-small">{lines === "month" ? monthShort(s.getMonth()) : weekdayShort(s.getDay())}</span>
      <span className="date-day">{s.getDate()}</span>
      {lines === "both" ? <span className="date-small">{monthShort(s.getMonth())}</span> : null}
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
const $broken = atom<string[]>([]);
const broken = (url: string) => $broken.set((list) => (list.includes(url) ? list : [...list, url]));

/** The large picture of an event with its date: first card of the list, top of the detail screen. */
export function Cover({ event: e, today }: { event: LarpEvent; today: string }) {
  const world = worldOf(e);
  const failed = useStore($broken);
  const photo = e.imageUrl && !failed.includes(e.imageUrl) ? e.imageUrl : null;
  const when = whenText(e, today);
  return (
    <div className={`cover world-${world.world} tone-${toneOf(e, today)}${photo ? " has-image" : ""}`}>
      {photo ? (
        <img
          className="cover-image"
          src={photo}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => broken(photo)}
          // It may have failed before the app was there to hear of it.
          ref={(img) => void (img?.complete && !img.naturalWidth && img.currentSrc && broken(photo))}
        />
      ) : (
        <Scene {...world} />
      )}
      <DatePlate event={e} lines="both" />
      {when ? <span className="cover-when">{when}</span> : null}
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
    <span className={`status tone-${tone}`}>
      <span className="dot" aria-hidden="true" />
      {text}
      {extra ? <span className="status-extra"> · {extra}</span> : null}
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
  const fav = $favorites.get().includes(e.id);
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

const compact = (iso: string) => iso.replaceAll("-", "");

function calendarLinks(e: LarpEvent, url: string) {
  const details = [e.summary, e.registrationUrl ? `Anmeldung: ${e.registrationUrl}` : "", url].filter(Boolean).join("\n\n");
  const location = [e.venue, e.street, [e.postalCode, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const google = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${compact(e.startDate)}/${compact(addDaysIso(e.endDate, 1))}`, details, location });
  const outlook = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: e.title, startdt: e.startDate, enddt: addDaysIso(e.endDate, 1), allday: "true", body: details, location });
  return { google: `https://calendar.google.com/calendar/render?${google}`, outlook: `https://outlook.live.com/calendar/0/action/compose?${outlook}` };
}

const openExternal = (url: string) => void window.open(url, "_blank", "noopener");

/** Where to put the event: a file for the calendar of the device, or one of the big ones. */
export function calendarMenu(e: LarpEvent, x: number, y: number): void {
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

/** Where a menu opens for a button. */
export const pointer = (ev: MouseEvent): [number, number] => {
  const r = ev.currentTarget.getBoundingClientRect();
  return [r.left + r.width / 2, r.bottom - 8];
};

/* ---------- list card ---------- */

/** The bookmark on a card: drops in when the event is marked, but not for those the page starts with. */
function FavMark({ on }: { on: boolean }) {
  return (
    <AnimatePresence initial={false} key={String(useHydrated())}>
      {on ? (
        <motion.span className="event-fav" initial={{ y: -22, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -22, opacity: 0 }} transition={SNAP}>
          <Icon name="bookmarkFill" size={20} />
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
}

interface RowProps {
  event: LarpEvent;
  removable?: boolean;
  selected?: boolean;
  /** Large picture above the text: the next event on top of the list. */
  lead?: boolean;
  /** The list is not grouped by month, so the card names it (instead of the weekday). */
  months?: boolean;
}

const EventRow = memo(function EventRow({ event: e, removable = false, selected = false, lead = false, months = false }: RowProps) {
  const { today, newSince } = useData();
  const fav = useStore($favorites).includes(e.id);
  const km = eventKm(e, useStore($position));
  const tone = toneOf(e, today);
  const scale = useMotionValue(1);
  const press = useLongPress(
    (x, y) => eventMenu(e, today, x, y),
    // Gives way while the finger rests on it, until the menu opens.
    (down) => void (down ? animate(scale, 0.965, { delay: 0.1, duration: 0.38, ease: "easeOut" }) : glide(scale, 1, SNAP)),
  );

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
    <SwipeItem
      className={`event-item tone-${tone}${removable || fav ? " is-fav" : ""}`}
      icon={removable ? "trash" : fav ? "bookmarkFill" : "bookmark"}
      label={removable || fav ? "Entfernen" : "Merken"}
      removes={removable}
      gap={10}
      onAction={() => {
        if (!removable) return toggleFavoriteWithFeedback(e);
        toggleFavorite(e.id);
        toast("Von der Merkliste entfernt", { label: "Rückgängig", run: () => toggleFavorite(e.id) });
      }}
      tools={[
        { label: "Kalender", icon: "calendar", run: (ev) => calendarMenu(e, ...pointer(ev)) },
        { label: "Teilen", icon: "share", run: () => void shareEvent(e) },
      ]}
      row={{
        className: `event-row${lead ? ` is-lead ${posterClass(e)}` : ""}${selected ? " is-selected" : ""}`,
        href: `/termin/${e.slug}`,
        "aria-current": selected ? "page" : undefined,
        "aria-label": `${e.title}, ${formatDateRange(e.startDate, e.endDate)}`,
      }}
      handlers={press}
      scale={scale}
    >
      {lead ? (
        <Cover event={e} today={today} />
      ) : (
        <div className={`stamp world-${world.world}`}>
          <StampArt {...world} />
          <DatePlate event={e} lines={months ? "month" : "weekday"} />
        </div>
      )}
      <div className="event-main">
        <h3 className="event-title">
          <span>{e.title}</span>
          {newSince && e.createdAt > newSince ? <span className="new-tag">Neu</span> : null}
        </h3>
        {meta.length ? (
          <p className="event-meta">
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </p>
        ) : null}
        {known ? (
          <p className="event-status">
            <StatusLine event={e} today={today} />
          </p>
        ) : null}
      </div>
      <FavMark on={fav} />
    </SwipeItem>
  );
});

/** Split view: URL of the event shown beside the list, which highlights it there. */
export const BesideContext = createContext<string | undefined>(undefined);

export function EventList({ events, removable, lead, months }: { events: LarpEvent[]; removable?: boolean; lead?: number; months?: boolean }) {
  const beside = useContext(BesideContext);
  const rows = events.map((e) => <EventRow key={e.id} event={e} removable={removable} selected={beside === `/termin/${e.slug}`} lead={e.id === lead} months={months} />);
  return (
    <ul className="event-list" role="list">
      {removable ? <AnimatePresence initial={false}>{rows}</AnimatePresence> : rows}
    </ul>
  );
}

/* ---------- empty states ---------- */

export function EmptyState({ title, children, picture }: { title: string; children?: ReactNode; picture: World }) {
  return (
    <motion.div className="empty" initial={useArrived() ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={FADE}>
      <Scene {...picture} className="empty-art" />
      <h2>{title}</h2>
      {children}
    </motion.div>
  );
}
