/** "Kalender": a picture for every month, the month grid (swipe for the next or previous one) with the events as bars, the events of a day or of the month below. */

import { signal } from "hono/jsx/signal";
import { formatDate, monthName } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { GENRES } from "../../lib/shared/vocab.ts";
import { EventList } from "../components/event-bits.tsx";
import { Icon } from "../components/Icon.tsx";
import { monthWorld, Scene, worldOf } from "../components/Scene.tsx";
import { Screen } from "../components/Screen.tsx";
import { $data, refresh, useData } from "../lib/data.ts";
import { useMount } from "../lib/dom.ts";
import { pager } from "../lib/gestures.ts";
import { haptic } from "../lib/haptics.ts";
import { $nav, navigate, parse } from "../lib/router.ts";
import { $filters, $position, activeFilterCount, applyFilters } from "../lib/state.ts";

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthParam = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

const LANES = 3;

/** Gives every event a lane that stays free for all its days, so its bar runs straight through the grid. */
function lanesOf(events: LarpEvent[]): Map<number, number> {
  const busyUntil: string[] = [];
  const lanes = new Map<number, number>();
  for (const e of [...events].sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate))) {
    const free = busyUntil.findIndex((end) => end < e.startDate);
    const lane = free < 0 ? busyUntil.length : free;
    busyUntil[lane] = e.endDate;
    lanes.set(e.id, lane);
  }
  return lanes;
}

/** Bars have one colour per season, by day and at dusk. */
const barWorld = (e: LarpEvent) => worldOf(e).world.replace("-dusk", "");

/** The month in the URL (?monat=2026-07), or the current one. */
function shownMonth(month: string | undefined, today: string): [number, number] {
  const [y, m] = (month ?? today.slice(0, 7)).split("-").map(Number) as [number, number];
  return [y, m - 1];
}

/** Moves the calendar by months; reads the current month from the URL so gestures never act on a stale one. */
function shiftMonth(delta: number): void {
  const [y, m] = shownMonth(parse($nav.peek().state.root).month, $data.peek().today);
  navigate(`/kalender?monat=${monthParam(new Date(y, m + delta, 1))}`);
}

export function CalendarScreen({ month }: { month?: string }) {
  const { events, today, newSince } = useData();
  const filters = $filters.value;
  const [year, m] = shownMonth(month, today);
  const selected = signal<string | null>(null);
  const visible = applyFilters(events, filters, $position.value, newSince);

  const offset = (new Date(year, m, 1).getDay() + 6) % 7; // Monday first
  const total = Math.ceil((offset + new Date(year, m + 1, 0).getDate()) / 7) * 7;
  const cells = Array.from({ length: total }, (_, i) => {
    const d = new Date(year, m, 1 - offset + i);
    const date = iso(d);
    return { date, day: d.getDate(), inMonth: d.getMonth() === m, events: visible.filter((e) => e.startDate <= date && e.endDate >= date) };
  });

  const first = iso(new Date(year, m, 1));
  const last = iso(new Date(year, m + 1, 0));
  const day = selected.value && selected.value >= first && selected.value <= last ? selected.value : null;
  const listed = visible.filter((e) => (day ? e.startDate <= day && e.endDate >= day : e.startDate <= last && e.endDate >= first));
  const lanes = lanesOf(visible.filter((e) => e.startDate <= cells.at(-1)!.date && e.endDate >= cells[0]!.date));
  // Which colour stands for which genres this month.
  const legend = new Map<string, Set<string>>();
  for (const e of visible.filter((x) => x.startDate <= last && x.endDate >= first)) {
    const world = barWorld(e);
    legend.set(world, (legend.get(world) ?? new Set()).add(GENRES[e.genres[0] ?? "other"]));
  }
  const picture = monthWorld(m, year * 12 + m);
  const isCurrent = today.startsWith(`${year}-${pad(m + 1)}`);

  const mount = useMount<HTMLDivElement>((grid) =>
    pager(grid, (dir) => {
      selected.value = null;
      shiftMonth(dir);
    }),
  );
  const go = (delta: number) => {
    haptic("light");
    selected.value = null;
    shiftMonth(delta);
  };

  return (
    <Screen
      title={`${monthName(m)} ${year}`}
      class={`cal-screen world-${picture.world}`}
      hero={
        <div class="cal-picture">
          <Scene {...picture} sun={[336, 126, 27]} />
        </div>
      }
      large={
        <>
          {monthName(m)} <span class="large-year">{year}</span>
        </>
      }
      lead={activeFilterCount(filters) || filters.q ? <p class="lead">Gefiltert wie die Terminliste</p> : undefined}
      actions={
        <>
          {!isCurrent ? (
            <button type="button" class="pill-btn" onClick={() => {
                selected.value = null;
                navigate("/kalender");
              }}>
              Heute
            </button>
          ) : null}
          <button type="button" class="icon-btn" aria-label="Vorheriger Monat" onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
          <button type="button" class="icon-btn" aria-label="Nächster Monat" onClick={() => go(1)}>
            <Icon name="next" />
          </button>
        </>
      }
      onRefresh={refresh}
    >
      <div class="cal" ref={mount}>
        <div class="cal-grid" role="grid" aria-label={`${monthName(m)} ${year}`}>
          {WEEKDAYS.map((w) => (
            <div class="cal-wd" role="columnheader" key={w}>
              {w}
            </div>
          ))}
          {cells.map((c) => (
            <button
              type="button"
              key={c.date}
              role="gridcell"
              class={`cal-day${c.inMonth ? "" : " is-out"}${c.date === today ? " is-today" : ""}${c.date === day ? " is-selected" : ""}${c.events.length ? " has-events" : ""}`}
              onClick={() => {
                if (!c.inMonth) return go(c.date < first ? -1 : 1);
                haptic("light");
                selected.value = c.date === selected.peek() ? null : c.date;
              }}
              aria-label={`${formatDate(c.date, true)}: ${c.events.length ? `${c.events.length} Veranstaltung${c.events.length > 1 ? "en" : ""}` : "keine Veranstaltungen"}`}
              aria-pressed={c.date === day}
            >
              <span class="cal-num">{c.day}</span>
              <span class="cal-bars" aria-hidden="true">
                {Array.from({ length: LANES }, (_, lane) => {
                  const e = c.events.find((x) => lanes.get(x.id) === lane);
                  return <span key={lane} class={e ? `cal-bar is-on world-${barWorld(e)}${e.startDate === c.date ? " is-start" : ""}${e.endDate === c.date ? " is-end" : ""}` : "cal-bar"} />;
                })}
              </span>
            </button>
          ))}
        </div>
      </div>

      <p class="legend" aria-hidden="true">
        {[...legend].map(([world, genres]) => (
          <span key={world} class={`legend-item world-${world}`}>
            {[...genres].join(", ")}
          </span>
        ))}
      </p>

      <h2 class="month-head">
        <span class="month-name">{day ? formatDate(day, true) : `Alles im ${monthName(m)}`}</span>
        <span class="month-count">{listed.length}</span>
      </h2>
      {listed.length ? (
        <EventList events={listed} />
      ) : (
        <p class="quiet-note">{day ? "An diesem Tag ist nichts eingetragen." : "In diesem Monat ist nichts eingetragen."}</p>
      )}
    </Screen>
  );
}
