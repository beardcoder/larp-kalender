/** Radius filter: centre from postcode/town search or the device location, radius and sorting by distance. */

import { useEffect, useState } from "react";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { Switch } from "../components/ui.tsx";
import { call, errorText } from "../lib/api.ts";
import { $filters, $position, originLabel, requestPosition } from "../lib/state.ts";
import { useStore } from "../lib/store.ts";

const RADII = [25, 50, 100, 200, 400];
type Place = { label: string; lat: number; lng: number };

export function RadiusPicker() {
  const filters = useStore($filters);
  const origin = useStore($position);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounced: the server forwards to OpenStreetMap at most once per second.
  useEffect(() => {
    const q = query.trim();
    setError(null);
    if (q.length < 2) return setResults([]);
    let current = true;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const { places = [] } = await call<{ places?: Place[] }>("GET", `/api/places?q=${encodeURIComponent(q)}`);
        if (!current) return;
        setResults(places);
        if (!places.length) setError("Kein Ort gefunden. Versuche eine Postleitzahl oder einen anderen Namen.");
      } catch (err) {
        if (current) setError(errorText(err));
      } finally {
        if (current) setBusy(false);
      }
    }, 450);
    return () => {
      current = false;
      setBusy(false);
      clearTimeout(t);
    };
  }, [query]);

  const withRadius = () => $filters.set((f) => ({ ...f, radiusKm: f.radiusKm ?? 100 }));

  const choose = (p: Place) => {
    $position.set({ ...p, source: "place" });
    setQuery("");
    setResults([]);
    withRadius();
  };

  const useDevice = async () => {
    setBusy(true);
    const ok = await requestPosition();
    setBusy(false);
    if (!ok) return toast("Standort nicht verfügbar. Erlaube den Zugriff oder gib einen Ort ein.");
    withRadius();
    toast("Standort übernommen");
  };

  return (
    <fieldset className="field-group">
      <legend>Umkreis</legend>
      <div className="radius-origin">
        <label className="search-field">
          <Icon name="pin" size={18} />
          <span className="sr-only">Postleitzahl oder Ort</span>
          <input
            type="search"
            placeholder={origin ? `Mittelpunkt: ${originLabel(origin, "nom")}` : "Postleitzahl oder Ort"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              const first = results[0];
              if (e.key === "Enter" && first) {
                e.preventDefault();
                choose(first);
              }
            }}
            autoComplete="postal-code"
            enterKeyHint="search"
          />
        </label>
        <button type="button" className="icon-btn filled" onClick={() => void useDevice()} aria-label="Meinen Standort verwenden" disabled={busy}>
          <Icon name="locate" size={20} />
        </button>
      </div>

      {results.length ? (
        <ul className="place-results" aria-label="Gefundene Orte">
          {results.map((p) => (
            <li key={p.label}>
              <button type="button" onClick={() => choose(p)}>
                <Icon name="pin" size={16} />
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {busy && query.trim().length >= 2 ? <p className="hint">Suche …</p> : null}
      {error ? <p className="hint">{error}</p> : null}

      <div className="chips wrap" role="group" aria-label="Radius">
        <button type="button" className={`chip${!filters.radiusKm ? " is-on" : ""}`} aria-pressed={!filters.radiusKm} onClick={() => $filters.set((f) => ({ ...f, radiusKm: null }))}>
          Überall
        </button>
        {RADII.map((km) => (
          <button
            type="button"
            key={km}
            className={`chip${filters.radiusKm === km ? " is-on" : ""}`}
            aria-pressed={filters.radiusKm === km}
            disabled={!origin}
            onClick={() => $filters.set((f) => ({ ...f, radiusKm: km }))}
          >
            {km} km
          </button>
        ))}
      </div>

      {origin ? (
        <Switch checked={filters.sortByDistance} onChange={(v) => $filters.set((f) => ({ ...f, sortByDistance: v }))}>
          Nach Entfernung sortieren
        </Switch>
      ) : null}

      <p className="hint">
        {origin
          ? `Luftlinie ab ${originLabel(origin)}. Der Mittelpunkt bleibt auf diesem Gerät. `
          : "Gib eine Postleitzahl oder einen Ort ein oder nutze deinen Standort."}
        {origin ? (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              $position.set(null);
              $filters.set((f) => ({ ...f, radiusKm: null, sortByDistance: false }));
            }}
          >
            Mittelpunkt entfernen
          </button>
        ) : null}
      </p>
    </fieldset>
  );
}
