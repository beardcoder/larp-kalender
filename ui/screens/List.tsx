/** "Termine": all upcoming events grouped by month, with search, quick filters and the filter sheet. */

import { EmptyState, EventList } from "../components/event-bits.tsx";
import { Icon } from "../components/Icon.tsx";
import { openSheet } from "../components/Overlays.tsx";
import { Screen } from "../components/Screen.tsx";
import { Switch } from "../components/ui.tsx";
import type { LarpEvent } from "../../lib/shared/types.ts";
import { COUNTRIES, EVENT_TYPES, GENRES, type Genre } from "../../lib/shared/vocab.ts";
import { monthName } from "../../lib/shared/format.ts";
import { refresh, useData } from "../lib/data.ts";
import { useNotices } from "../lib/notices.ts";
import { $filters, $position, activeFilterCount, applyFilters, countWithoutLocation, emptyFilters, originLabel, toggleIn, type Filters } from "../lib/state.ts";
import { update } from "../lib/store.ts";
import { RadiusPicker } from "./Radius.tsx";

function groupByMonth(events: LarpEvent[]) {
  const groups = new Map<string, LarpEvent[]>();
  for (const e of events) {
    const key = e.startDate.slice(0, 7);
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  return [...groups].map(([key, list]) => ({ key, month: monthName(Number(key.slice(5, 7)) - 1), year: key.slice(0, 4), events: list }));
}

/** Bell with the unread count, in the bar of the list. */
export function BellButton() {
  const { unread } = useNotices();
  return (
    <a class="icon-btn bell" href="/benachrichtigungen" aria-label={unread.size ? `Mitteilungen, ${unread.size} neu` : "Mitteilungen"}>
      <Icon name="bell" />
      {unread.size ? <span class="badge">{unread.size > 9 ? "9+" : unread.size}</span> : null}
    </a>
  );
}

export function AccountButton() {
  const { account } = useData();
  return (
    <a class="avatar-btn" href="/mehr/konto" aria-label={account ? `Konto: ${account.name}` : "Anmelden"}>
      {account ? <span class="avatar small">{account.name.slice(0, 1).toUpperCase()}</span> : <Icon name="user" />}
    </a>
  );
}

const setFilters = (patch: Partial<Filters>) => update($filters, (f) => ({ ...f, ...patch }));

function FilterSheet({ close }: { close: () => void }) {
  const { events, newSince } = useData();
  const filters = $filters.value;
  const count = applyFilters(events, filters, $position.value, newSince).length;
  return (
    <div class="filter-sheet">
      <RadiusPicker />
      <fieldset class="field-group">
        <legend>Anmeldung</legend>
        <Switch checked={filters.openOnly} onChange={(v) => setFilters({ openOnly: v })}>
          Nur mit offener Anmeldung oder Warteliste
        </Switch>
        <Switch checked={filters.onlyNew} onChange={(v) => setFilters({ onlyNew: v })}>
          Nur neu eingetragene
        </Switch>
      </fieldset>
      <fieldset class="field-group">
        <legend>Genre</legend>
        <div class="chips wrap">
          {(Object.keys(GENRES) as Genre[]).map((g) => (
            <button type="button" key={g} class={`chip${filters.genres.includes(g) ? " is-on" : ""}`} aria-pressed={filters.genres.includes(g)} onClick={() => setFilters({ genres: toggleIn(filters.genres, g) })}>
              {GENRES[g]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="field-group">
        <legend>Art der Veranstaltung</legend>
        <div class="chips wrap">
          {Object.entries(EVENT_TYPES).map(([k, label]) => (
            <button type="button" key={k} class={`chip${filters.types.includes(k) ? " is-on" : ""}`} aria-pressed={filters.types.includes(k)} onClick={() => setFilters({ types: toggleIn(filters.types, k) })}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="field-group">
        <legend>Land</legend>
        <div class="chips wrap">
          {Object.entries(COUNTRIES)
            .slice(0, 7)
            .map(([k, label]) => (
              <button type="button" key={k} class={`chip${filters.countries.includes(k) ? " is-on" : ""}`} aria-pressed={filters.countries.includes(k)} onClick={() => setFilters({ countries: toggleIn(filters.countries, k) })}>
                {label}
              </button>
            ))}
        </div>
      </fieldset>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" onClick={() => ($filters.value = { ...emptyFilters, q: filters.q })}>
          Zurücksetzen
        </button>
        <button type="button" class="btn primary" onClick={close}>
          {count} {count === 1 ? "Termin" : "Termine"} anzeigen
        </button>
      </div>
    </div>
  );
}

export const openFilters = () => openSheet("Filter", FilterSheet);

export function ListScreen({ onlyNew }: { onlyNew?: boolean }) {
  const { events, newSince } = useData();
  const stored = $filters.value;
  const origin = $position.value;
  // Link from a "new events" notification (/?neu=1).
  const filters = onlyNew ? { ...stored, onlyNew: true } : stored;
  const visible = applyFilters(events, filters, origin, newSince);
  const byDistance = filters.sortByDistance && !!origin;
  const groups = byDistance ? [{ key: "distance", month: "Nach Entfernung", year: "", events: visible }] : groupByMonth(visible);
  const active = activeFilterCount(filters);
  const radiusOn = !!filters.radiusKm && !!origin;
  const hidden = countWithoutLocation(events, filters, origin);
  // The next event opens the untouched list with a large picture; search and filters give a plain list.
  const lead = active || filters.q || byDistance ? undefined : visible.find((e) => e.status !== "cancelled")?.id;

  const quick = (on: boolean, label: string, toggle: () => void, icon?: Parameters<typeof Icon>[0]["name"]) => (
    <button type="button" class={`chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={toggle}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {label}
    </button>
  );

  return (
    <Screen
      title="Termine"
      lead={
        <p class="lead">
          {visible.length === events.length
            ? `${events.length} kommende Veranstaltungen`
            : `${visible.length} von ${events.length} Veranstaltungen`}
        </p>
      }
      actions={
        <>
          <BellButton />
          <AccountButton />
        </>
      }
      onRefresh={refresh}
    >
      <div class="toolbar">
        <label class="search-field">
          <Icon name="search" size={18} />
          <span class="sr-only">Suchen</span>
          <input
            type="search"
            placeholder="Titel, Ort, Veranstalter"
            value={filters.q}
            onInput={(e: Event) => setFilters({ q: (e.target as HTMLInputElement).value })}
            enterkeyhint="search"
          />
          {filters.q ? (
            <button type="button" class="search-clear" onClick={() => setFilters({ q: "" })} aria-label="Suche leeren">
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </label>
        <div class="chips chips-scroll no-pull" role="group" aria-label="Schnellfilter">
          <button type="button" class={`chip chip-filter${active ? " is-on" : ""}`} onClick={openFilters}>
            <Icon name="filter" size={16} />
            Filter{active ? <span class="chip-count">{active}</span> : null}
          </button>
          {quick(radiusOn, radiusOn ? `${filters.radiusKm} km · ${originLabel(origin, "nom").split(",")[0]}` : "Umkreis", openFilters, "pin")}
          {quick(filters.openOnly, "Anmeldung offen", () => setFilters({ openOnly: !filters.openOnly }))}
          {quick(filters.types.includes("tavern"), "Taverne", () => setFilters({ types: toggleIn(filters.types, "tavern") }), "mug")}
          {(Object.keys(GENRES) as Genre[])
            .filter((g) => g !== "other")
            .map((g) => (
              <span key={g}>{quick(filters.genres.includes(g), GENRES[g], () => setFilters({ genres: toggleIn(filters.genres, g) }))}</span>
            ))}
        </div>
      </div>

      {origin && (filters.radiusKm || filters.sortByDistance) ? (
        <div class="note">
          <Icon name="pin" size={16} />
          <span>
            {filters.radiusKm ? `Bis ${filters.radiusKm} km um ${originLabel(origin, "acc")}` : `Sortiert nach Entfernung zu ${originLabel(origin)}`}
            {hidden ? ` · ${hidden} ohne genauen Ort ausgeblendet` : ""}
          </span>
          <button type="button" class="icon-btn small" aria-label="Umkreis aufheben" onClick={() => setFilters({ radiusKm: null, sortByDistance: false })}>
            <Icon name="close" size={16} />
          </button>
        </div>
      ) : null}

      {!visible.length ? (
        events.length ? (
          <EmptyState title="Nichts gefunden" picture={{ world: "mist", motif: "bare", seed: 3 }}>
            <p>Keine Veranstaltung passt zu deinen Filtern.</p>
            <button type="button" class="btn" onClick={() => ($filters.value = emptyFilters)}>
              Filter zurücksetzen
            </button>
          </EmptyState>
        ) : (
          <EmptyState title="Noch keine Termine" picture={{ world: "spring", motif: "forest", seed: 5 }}>
            <p>Kennst du eine Veranstaltung, die hier fehlt?</p>
            <a class="btn" href="/vorschlagen">
              Veranstaltung vorschlagen
            </a>
          </EmptyState>
        )
      ) : null}

      {groups.map((g) => (
        <section class="month" key={g.key} aria-label={`${g.month} ${g.year}`}>
          <h2 class="month-head">
            <span class="month-name">{g.month}</span>
            {g.year ? <span class="month-year">{g.year}</span> : null}
            <span class="month-count">{g.events.length}</span>
          </h2>
          <EventList events={g.events} lead={lead} months={byDistance} />
        </section>
      ))}

      {visible.length ? (
        <p class="list-foot">
          {active || filters.q ? (
            <button type="button" class="link-btn" onClick={() => ($filters.value = emptyFilters)}>
              Alle Filter zurücksetzen
            </button>
          ) : (
            "Nach links wischen zum Merken, lange drücken für mehr."
          )}
        </p>
      ) : null}
    </Screen>
  );
}

