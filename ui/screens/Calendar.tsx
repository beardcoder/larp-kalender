/** "Kalender": a picture for every month, the month grid with the events as bars (swipe anywhere for the next or previous month), the events of a day or of the month below. */

import { AnimatePresence, motion, type MotionValue } from "motion/react";
import { memo, useDeferredValue, useRef, useState } from "react";
import { formatDate, monthName } from "../../lib/shared/format.ts";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { GENRES } from "../../lib/shared/vocab.ts";
import { EventList } from "../components/event-bits.tsx";
import { Icon } from "../components/Icon.tsx";
import { monthWorld, Scene, worldOf } from "../components/Scene.tsx";
import { Screen } from "../components/Screen.tsx";
import { Refreshed } from "../components/ui.tsx";
import { refresh, useData } from "../lib/data.ts";
import { haptic } from "../lib/haptics.ts";
import { useSwipe } from "../lib/motion.ts";
import { navigate } from "../lib/router.ts";
import { $filters, $position, activeFilterCount, applyFilters } from "../lib/state.ts";
import { useStore } from "../lib/store.ts";
import { usePageOnStrip, useStrip } from "../lib/strip.ts";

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

/* ---------- the grid ---------- */

interface MonthProps {
  year: number;
  /** From 0; beyond the year it counts on into the next one. */
  month: number;
  events: LarpEvent[];
  today: string;
  /** Day whose events are listed below. */
  selected: string | null;
  onDay: (date: string) => void;
  strip: MotionValue<number>;
  place: number;
  /** The month shown, not a neighbour that a swipe pulls in. */
  current: boolean;
}

const weeksOf = (year: number, month: number) => Math.ceil((startOf(year, month) + new Date(year, month + 1, 0).getDate()) / 7);
/** Days of the month before in the first week (weeks begin on Monday). */
const startOf = (year: number, month: number) => (new Date(year, month, 1).getDay() + 6) % 7;

/** The days of one month with the events as bars, at its place on the strip of months. */
function MonthGrid({ year, month, events, today, selected, onDay, strip, place, current }: MonthProps) {
  const { x, present } = usePageOnStrip(strip, place);
  const shown = present && current;
  const cells = Array.from({ length: weeksOf(year, month) * 7 }, (_, i) => {
    const d = new Date(year, month, 1 - startOf(year, month) + i);
    const date = iso(d);
    return { date, day: d.getDate(), inMonth: d.getMonth() === new Date(year, month, 1).getMonth(), events: events.filter((e) => e.startDate <= date && e.endDate >= date) };
  });
  const lanes = lanesOf(events.filter((e) => e.startDate <= cells.at(-1)!.date && e.endDate >= cells[0]!.date));
  const first = new Date(year, month, 1);
  return (
    <motion.div className={`cal-grid${shown ? "" : " is-beside"}`} style={{ x }} role="grid" aria-label={`${monthName(first.getMonth())} ${first.getFullYear()}`} inert={!shown}>
      {cells.map((c) => (
        <button
          type="button"
          key={c.date}
          role="gridcell"
          className={`cal-day${c.inMonth ? "" : " is-out"}${c.date === today ? " is-today" : ""}${c.date === selected ? " is-selected" : ""}${c.events.length ? " has-events" : ""}`}
          onClick={() => onDay(c.date)}
          aria-label={`${formatDate(c.date, true)}: ${c.events.length ? `${c.events.length} Veranstaltung${c.events.length > 1 ? "en" : ""}` : "keine Veranstaltungen"}`}
          aria-pressed={c.date === selected}
        >
          <span className="cal-num">{c.day}</span>
          <span className="cal-bars" aria-hidden="true">
            {Array.from({ length: LANES }, (_, lane) => {
              const e = c.events.find((e) => lanes.get(e.id) === lane);
              return <span key={lane} className={e ? `cal-bar is-on world-${barWorld(e)}${e.startDate === c.date ? " is-start" : ""}${e.endDate === c.date ? " is-end" : ""}` : "cal-bar"} />;
            })}
          </span>
        </button>
      ))}
    </motion.div>
  );
}

/** The events of a day or of a whole month ("from to"). */
const Agenda = memo(function Agenda({ span }: { span: string }) {
  const { events, newSince } = useData();
  const visible = applyFilters(events, useStore($filters), useStore($position), newSince);
  const [from, to] = span.split(" ") as [string, string];
  const day = from === to;
  const listed = visible.filter((e) => e.startDate <= to && e.endDate >= from);
  return (
    <Refreshed when={span}>
      <h2 className="month-head">
        <span className="month-name">{day ? formatDate(from, true) : `Alles im ${monthName(Number(from.slice(5, 7)) - 1)}`}</span>
        <span className="month-count">{listed.length}</span>
      </h2>
      {listed.length ? (
        <EventList events={listed} />
      ) : (
        <p className="quiet-note">{day ? "An diesem Tag ist nichts eingetragen." : "In diesem Monat ist nichts eingetragen."}</p>
      )}
    </Refreshed>
  );
});

export function CalendarScreen({ month }: { month?: string }) {
  const { events, today, newSince } = useData();
  const filters = useStore($filters);
  const [year, m] = shownMonth(month, today);
  const [selected, select] = useState<string | null>(null);
  const visible = applyFilters(events, filters, useStore($position), newSince);

  const first = iso(new Date(year, m, 1));
  const last = iso(new Date(year, m + 1, 0));
  const day = selected && selected >= first && selected <= last ? selected : null;
  // Which colour stands for which genres this month.
  const legend = new Map<string, Set<string>>();
  for (const e of visible.filter((x) => x.startDate <= last && x.endDate >= first)) {
    const world = barWorld(e);
    legend.set(world, (legend.get(world) ?? new Set()).add(GENRES[e.genres[0] ?? "other"]));
  }
  // The list may take a moment longer, so that building it never holds up the month sliding in.
  const span = useDeferredValue(day ? `${day} ${day}` : `${first} ${last}`);
  const picture = monthWorld(m, year * 12 + m);
  const isCurrent = today.startsWith(`${year}-${pad(m + 1)}`);

  const box = useRef<HTMLDivElement>(null);
  const go = (delta: 1 | -1, url = `/kalender?monat=${monthParam(new Date(year, m + delta, 1))}`) => {
    select(null);
    navigate(url);
  };
  const press = (...to: Parameters<typeof go>) => {
    haptic("light");
    go(...to);
  };
  const months = useStrip({ id: `${year}-${m}`, index: year * 12 + m, before: true, after: true, box, onTurn: go, alwaysSlides: true });
  // Everywhere on the screen but on the rows of the list, which swipe themselves.
  const swipe = useSwipe({ axis: "x", onMove: months.onMove, onEnd: months.onEnd });
  const onDay = (date: string) => {
    if (date < first || date > last) return press(date < first ? -1 : 1);
    haptic("light");
    select(date === selected ? null : date);
  };

  return (
    <Screen
      title={`${monthName(m)} ${year}`}
      className={`cal-screen world-${picture.world}`}
      hero={
        <div className="cal-picture">
          <AnimatePresence initial={false}>
            {/* The new picture fades in over the old one, which stays until it is covered. */}
            <motion.div key={`${year}-${m}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0.99 }} transition={{ duration: 0.35 }}>
              <Scene {...picture} sun={[336, 130, 26]} />
            </motion.div>
          </AnimatePresence>
        </div>
      }
      large={
        <>
          {monthName(m)}{" "}
          <span className="large-year">
            {year}
            {activeFilterCount(filters) || filters.q ? " · gefiltert" : ""}
          </span>
        </>
      }
      actions={
        <>
          {!isCurrent ? (
            <button type="button" className="pill-btn" onClick={() => press(first > today ? -1 : 1, "/kalender")}>
              Heute
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Vorheriger Monat" onClick={() => press(-1)}>
            <Icon name="back" />
          </button>
          <button type="button" className="icon-btn" aria-label="Nächster Monat" onClick={() => press(1)}>
            <Icon name="next" />
          </button>
        </>
      }
      onRefresh={refresh}
      handlers={swipe}
    >
      <div className="cal" ref={box}>
        <div className="cal-week" aria-hidden="true">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <motion.div className="cal-pages" initial={false} animate={{ "--weeks": weeksOf(year, m) } as never}>
          <AnimatePresence initial={false}>
            {([-1, 0, 1] as const).map((beside) =>
              beside && beside !== months.peek ? null : (
                <MonthGrid
                  key={year * 12 + m + beside}
                  year={year}
                  month={m + beside}
                  events={visible}
                  today={today}
                  selected={day}
                  onDay={onDay}
                  strip={months.strip}
                  place={months.place + beside}
                  current={!beside}
                />
              ),
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      <p className="legend" aria-hidden="true">
        {[...legend].map(([world, genres]) => (
          <span key={world} className={`legend-item world-${world}`}>
            {[...genres].join(", ")}
          </span>
        ))}
      </p>

      <Agenda span={span} />
    </Screen>
  );
}
