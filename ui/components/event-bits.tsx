/** Pieces of an event shown across screens: date block, status, the list row with its gestures, landscape art. */

import type { Child } from "hono/jsx";
import { computed } from "hono/jsx/signal";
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

/** Start day of an event: weekday, day, month (the length goes into the row's text). */
export function DateBlock({ event: e }: { event: LarpEvent }) {
  const s = parseDate(e.startDate);
  return (
    <div class="date" aria-hidden="true">
      <span class="date-wd">{weekdayShort(s.getDay())}</span>
      <span class="date-day">{s.getDate()}</span>
      <span class="date-mon">{monthShort(s.getMonth())}</span>
    </div>
  );
}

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

/* ---------- list row ---------- */

export function EventRow({ event: e, removable = false, selected = false }: { event: LarpEvent; removable?: boolean; selected?: boolean }) {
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
  const genres = e.genres.map((g) => GENRES[g]).filter((g) => g !== type);
  const meta = [
    km !== null ? `${place ? `${place}, ` : ""}${Math.round(km)} km` : place,
    days > 1 ? `${days} Tage` : e.startTime ? `ab ${e.startTime} Uhr` : "",
    type,
    genres.length ? genres[0] + (genres.length > 1 ? ` +${genres.length - 1}` : "") : "",
  ].filter(Boolean);

  return (
    <li class={`event-item tone-${tone}${removable || fav ? " is-fav" : ""}`} ref={mount}>
      <div class={`swipe-action${removable ? " is-remove" : ""}`} aria-hidden="true">
        <Icon name={removable ? "trash" : fav ? "bookmarkFill" : "bookmark"} />
        <span>{removable || fav ? "Entfernen" : "Merken"}</span>
      </div>
      <a
        class={`event-row${selected ? " is-selected" : ""}`}
        href={`/termin/${e.slug}`}
        aria-current={selected ? "page" : undefined}
        aria-label={`${e.title}, ${formatDateRange(e.startDate, e.endDate)}`}
      >
        <DateBlock event={e} />
        <div class="event-main">
          <h3 class="event-title">
            <span>{e.title}</span>
            {newSince && e.createdAt > newSince ? <span class="new-tag">Neu</span> : null}
          </h3>
          <p class="event-meta">{meta.join(" · ")}</p>
          <p class="event-status">
            <StatusLine event={e} today={today} />
          </p>
        </div>
        {fav ? <Icon name="bookmarkFill" size={16} class="event-fav" /> : null}
      </a>
    </li>
  );
}

/** Split view: the event shown beside the list is highlighted. */
const $selectedSlug = computed(() => {
  const top = $nav.value.state.layers.at(-1);
  return top ? parse(top).slug : undefined;
});

export function EventList({ events, removable }: { events: LarpEvent[]; removable?: boolean }) {
  const selected = $selectedSlug.value;
  return (
    <ul class="event-list" role="list">
      {events.map((e) => (
        <EventRow key={e.id} event={e} removable={removable} selected={e.slug === selected} />
      ))}
    </ul>
  );
}

/* ---------- empty states and landscape art ---------- */

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth ridge through points (Catmull-Rom to Bézier). */
function ridge(points: [number, number][], h: number): string {
  let d = `M0 ${h} L${points[0]![0]} ${points[0]![1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${p2[0]} ${p2[1].toFixed(1)}`;
  }
  return `${d} L400 ${h} Z`;
}

/** Layered fjells under a low sun, different for every seed: the quiet picture of the app. */
export function Fjell({ seed, class: cls = "" }: { seed: number; class?: string }) {
  const r = rng(seed * 9301 + 49297);
  const h = 160;
  const layers = [0, 1, 2].map((i) => {
    const n = 5 + i * 2;
    const base = 78 + i * 26;
    const amp = 46 - i * 12;
    const pts: [number, number][] = Array.from({ length: n + 1 }, (_, k) => [Math.round((400 / n) * k), base - amp * (0.25 + r() * 0.75)]);
    return ridge(pts, h);
  });
  const sun = { x: 60 + r() * 280, y: 34 + r() * 26, r: 14 + r() * 10 };
  return (
    <svg class={`fjell ${cls}`} viewBox={`0 0 400 ${h}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <circle class="fjell-sun" cx={sun.x.toFixed(1)} cy={sun.y.toFixed(1)} r={sun.r.toFixed(1)} />
      {layers.map((d, i) => (
        <path class={`fjell-${i}`} d={d} key={i} />
      ))}
    </svg>
  );
}

export function EmptyState({ title, children, seed = 7 }: { title: string; children?: Child; seed?: number }) {
  return (
    <div class="empty">
      <Fjell seed={seed} class="empty-art" />
      <h2>{title}</h2>
      {children}
    </div>
  );
}
