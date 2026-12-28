/** "Kalender": a picture for every month, the month grid (swipe for the next or previous one) with the events as bars, the events of a day or of the month below. */

import { AnimatePresence, motion, useMotionValue, useMotionValueEvent, usePresence, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import { glide, SLIDE, useSwipe } from "../lib/motion.ts";
import { navigate } from "../lib/router.ts";
import { $filters, $position, activeFilterCount, applyFilters } from "../lib/state.ts";
import { useStore } from "../lib/store.ts";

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

/* ---------- paging ---------- */

/**
 * The months lie side by side on a strip, and one spring moves the strip. So the page that leaves and the one that
 * comes always touch, however fast one pages, and wherever the finger let go.
 */
function useStrip(index: number) {
  // Counted in pages since the calendar opened: the next month shown is always the neighbour, "Heute" included.
  const [at, setAt] = useState({ index, place: 0 });
  if (at.index !== index) setAt({ index, place: at.place + Math.sign(index - at.index) });
  const strip = useMotionValue(0);
  const speed = useRef(0);
  const held = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (strip.get() !== at.place) void glide(strip, at.place, { ...SLIDE, velocity: speed.current });
    speed.current = 0;
  }, [at.place]);
  return {
    place: at.place,
    strip,
    /** Follows the finger, from wherever the strip was when it was caught. */
    pull(pages: number) {
      held.current ??= strip.get();
      strip.set(held.current - pages);
    },
    /** Lets go: to the neighbour that is about to be shown, or back. */
    release(pagesPerSecond: number, turns: boolean) {
      held.current = null;
      speed.current = turns ? -pagesPerSecond : 0;
      if (!turns) void glide(strip, at.place);
    },
  };
}

interface PageProps {
  strip: MotionValue<number>;
  place: number;
  label: string;
  children: ReactNode;
}

/** The grid of one month at its place on the strip; it goes once the strip has carried it out of sight. */
function MonthPage({ strip, place, label, children }: PageProps) {
  const [present, remove] = usePresence();
  const x = useTransform(strip, (at) => `${(place - at) * 100}%`);
  useMotionValueEvent(strip, "change", (at) => {
    if (!present && Math.abs(place - at) > 0.995) remove();
  });
  return (
    <motion.div className={`cal-grid${present ? "" : " is-leaving"}`} style={{ x }} role="grid" aria-label={label} aria-hidden={!present || undefined}>
      {children}
    </motion.div>
  );
}

export function CalendarScreen({ month }: { month?: string }) {
  const { events, today, newSince } = useData();
  const filters = useStore($filters);
  const [year, m] = shownMonth(month, today);
  const [selected, select] = useState<string | null>(null);
  const visible = applyFilters(events, filters, useStore($position), newSince);

  const offset = (new Date(year, m, 1).getDay() + 6) % 7; // Monday first
  const total = Math.ceil((offset + new Date(year, m + 1, 0).getDate()) / 7) * 7;
  const cells = Array.from({ length: total }, (_, i) => {
    const d = new Date(year, m, 1 - offset + i);
    const date = iso(d);
    return { date, day: d.getDate(), inMonth: d.getMonth() === m, events: visible.filter((e) => e.startDate <= date && e.endDate >= date) };
  });

  const first = iso(new Date(year, m, 1));
  const last = iso(new Date(year, m + 1, 0));
  const day = selected && selected >= first && selected <= last ? selected : null;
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

  const box = useRef<HTMLDivElement>(null);
  const { strip, place, pull, release } = useStrip(year * 12 + m);
  const go = (delta: 1 | -1, url = `/kalender?monat=${monthParam(new Date(year, m + delta, 1))}`) => {
    haptic("light");
    select(null);
    navigate(url);
  };
  const swipe = useSwipe({
    axis: "x",
    onMove: (d) => pull(d / box.current!.offsetWidth),
    onEnd: (d, speed, cancelled) => {
      const width = box.current!.offsetWidth;
      const turns = !cancelled && (Math.abs(d) > width * 0.25 || (Math.abs(speed) > 450 && Math.abs(d) > 24 && Math.sign(speed) === Math.sign(d)));
      release(speed / width, turns);
      if (turns) go(d < 0 ? 1 : -1);
    },
  });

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
            <button type="button" className="pill-btn" onClick={() => go(first > today ? -1 : 1, "/kalender")}>
              Heute
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Vorheriger Monat" onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
          <button type="button" className="icon-btn" aria-label="Nächster Monat" onClick={() => go(1)}>
            <Icon name="next" />
          </button>
        </>
      }
      onRefresh={refresh}
    >
      <div className="cal" ref={box} {...swipe}>
        <div className="cal-week" aria-hidden="true">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <motion.div className="cal-pages" initial={false} animate={{ "--weeks": total / 7 } as never}>
          <AnimatePresence initial={false}>
            <MonthPage key={`${year}-${m}`} strip={strip} place={place} label={`${monthName(m)} ${year}`}>
              {cells.map((c) => (
                <button
                  type="button"
                  key={c.date}
                  role="gridcell"
                  className={`cal-day${c.inMonth ? "" : " is-out"}${c.date === today ? " is-today" : ""}${c.date === day ? " is-selected" : ""}${c.events.length ? " has-events" : ""}`}
                  onClick={() => {
                    if (!c.inMonth) return go(c.date < first ? -1 : 1);
                    haptic("light");
                    select(c.date === selected ? null : c.date);
                  }}
                  aria-label={`${formatDate(c.date, true)}: ${c.events.length ? `${c.events.length} Veranstaltung${c.events.length > 1 ? "en" : ""}` : "keine Veranstaltungen"}`}
                  aria-pressed={c.date === day}
                >
                  <span className="cal-num">{c.day}</span>
                  <span className="cal-bars" aria-hidden="true">
                    {Array.from({ length: LANES }, (_, lane) => {
                      const e = c.events.find((x) => lanes.get(x.id) === lane);
                      return <span key={lane} className={e ? `cal-bar is-on world-${barWorld(e)}${e.startDate === c.date ? " is-start" : ""}${e.endDate === c.date ? " is-end" : ""}` : "cal-bar"} />;
                    })}
                  </span>
                </button>
              ))}
            </MonthPage>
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

      <Refreshed when={day ?? first}>
        <h2 className="month-head">
          <span className="month-name">{day ? formatDate(day, true) : `Alles im ${monthName(m)}`}</span>
          <span className="month-count">{listed.length}</span>
        </h2>
        {listed.length ? (
          <EventList events={listed} />
        ) : (
          <p className="quiet-note">{day ? "An diesem Tag ist nichts eingetragen." : "In diesem Monat ist nichts eingetragen."}</p>
        )}
      </Refreshed>
    </Screen>
  );
}
