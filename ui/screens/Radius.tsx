/** Radius filter: centre from postcode/town search or the device location, radius and sorting by distance. */

import { effect, signal } from "hono/jsx/signal";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { Switch } from "../components/ui.tsx";
import { $filters, $position, originLabel, requestPosition } from "../lib/state.ts";
import { update } from "../lib/store.ts";

const RADII = [25, 50, 100, 200, 400];
type Place = { label: string; lat: number; lng: number };

export function RadiusPicker() {
  const filters = $filters.value;
  const origin = $position.value;
  const query = signal("");
  const results = signal<Place[]>([]);
  const busy = signal(false);
  const error = signal<string | null>(null);

  // Debounced: the server forwards to OpenStreetMap at most once per second.
  effect(() => {
    const q = query.value.trim();
    error.value = null;
    if (q.length < 2) return void (results.value = []);
    const t = setTimeout(async () => {
      busy.value = true;
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(q)}`);
        const body = (await res.json()) as { places?: Place[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Ortssuche fehlgeschlagen.");
        results.value = body.places ?? [];
        if (!body.places?.length) error.value = "Kein Ort gefunden. Versuche eine Postleitzahl oder einen anderen Namen.";
      } catch (e) {
        error.value = (e as Error).message;
      } finally {
        busy.value = false;
      }
    }, 450);
    return () => clearTimeout(t);
  });

  const withRadius = () => update($filters, (f) => ({ ...f, radiusKm: f.radiusKm ?? 100 }));

  const choose = (p: Place) => {
    $position.value = { ...p, source: "place" };
    query.value = "";
    results.value = [];
    withRadius();
  };

  const useDevice = async () => {
    busy.value = true;
    const ok = await requestPosition();
    busy.value = false;
    if (!ok) return toast("Standort nicht verfügbar. Erlaube den Zugriff oder gib einen Ort ein.");
    withRadius();
    toast("Standort übernommen");
  };

  return (
    <fieldset class="field-group">
      <legend>Umkreis</legend>
      <div class="radius-origin">
        <label class="search-field">
          <Icon name="pin" size={18} />
          <span class="sr-only">Postleitzahl oder Ort</span>
          <input
            type="search"
            placeholder={origin ? `Mittelpunkt: ${originLabel(origin, "nom")}` : "PLZ oder Ort, z. B. 50667 oder Kassel"}
            value={query}
            onInput={(e: Event) => (query.value = (e.target as HTMLInputElement).value)}
            onKeyDown={(e: KeyboardEvent) => {
              const first = results.peek()[0];
              if (e.key === "Enter" && first) {
                e.preventDefault();
                choose(first);
              }
            }}
            autocomplete="postal-code"
            enterkeyhint="search"
          />
        </label>
        <button type="button" class="icon-btn filled" onClick={() => void useDevice()} aria-label="Meinen Standort verwenden" disabled={busy}>
          <Icon name="locate" size={20} />
        </button>
      </div>

      {results.value.length ? (
        <ul class="place-results" aria-label="Gefundene Orte">
          {results.value.map((p) => (
            <li key={p.label}>
              <button type="button" onClick={() => choose(p)}>
                <Icon name="pin" size={16} />
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {busy.value && query.value.trim().length >= 2 ? <p class="hint">Suche …</p> : null}
      {error.value ? <p class="hint">{error.value}</p> : null}

      <div class="chips wrap" role="group" aria-label="Radius">
        <button type="button" class={`chip${!filters.radiusKm ? " is-on" : ""}`} aria-pressed={!filters.radiusKm} onClick={() => update($filters, (f) => ({ ...f, radiusKm: null }))}>
          Überall
        </button>
        {RADII.map((km) => (
          <button
            type="button"
            key={km}
            class={`chip${filters.radiusKm === km ? " is-on" : ""}`}
            aria-pressed={filters.radiusKm === km}
            disabled={!origin}
            onClick={() => update($filters, (f) => ({ ...f, radiusKm: km }))}
          >
            {km} km
          </button>
        ))}
      </div>

      {origin ? (
        <Switch checked={filters.sortByDistance} onChange={(v) => update($filters, (f) => ({ ...f, sortByDistance: v }))}>
          Nach Entfernung sortieren
        </Switch>
      ) : null}

      <p class="hint">
        {origin
          ? `Luftlinie ab ${originLabel(origin)}. Der Mittelpunkt bleibt auf diesem Gerät. `
          : "Gib eine Postleitzahl oder einen Ort ein oder nutze deinen Standort."}
        {origin ? (
          <button
            type="button"
            class="link-btn"
            onClick={() => {
              $position.value = null;
              update($filters, (f) => ({ ...f, radiusKm: null, sortByDistance: false }));
            }}
          >
            Mittelpunkt entfernen
          </button>
        ) : null}
      </p>
    </fieldset>
  );
}
