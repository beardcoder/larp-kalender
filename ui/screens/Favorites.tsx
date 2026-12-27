/** "Merkliste": bookmarked events (swipe left to remove, with undo) and their calendar feed. */

import { EmptyState, EventList } from "../components/event-bits.tsx";
import { Screen } from "../components/Screen.tsx";
import { Row, Group } from "../components/ui.tsx";
import { refresh, useData } from "../lib/data.ts";
import { $favorites } from "../lib/state.ts";

export function FavoritesScreen() {
  const { events, account, today } = useData();
  const favorites = $favorites.value;
  const list = events.filter((e) => favorites.includes(e.id));
  const upcoming = list.filter((e) => e.endDate >= today);

  return (
    <Screen
      title="Merkliste"
      lead={
        <p class="lead">
          {account ? "Mit deinem Konto verbunden, auf allen Geräten gleich." : "Gespeichert auf diesem Gerät."}
        </p>
      }
      onRefresh={refresh}
    >
      {list.length ? (
        <>
          <h2 class="month-head">
            <span class="month-name">{upcoming.length === list.length ? "Gemerkt" : "Kommend"}</span>
            <span class="month-count">{list.length}</span>
          </h2>
          <EventList events={list} removable months />
          <p class="list-foot">Nach links wischen zum Entfernen.</p>
          <Group title="Im Kalender" foot={account ? "Neu gemerkte Termine erscheinen automatisch in deiner Kalender-App." : undefined}>
            <Row icon="calendar" label="Merkliste abonnieren" href="/mehr/abo?merkliste=1" />
            {!account ? <Row icon="user" label="Anmelden und überall dabeihaben" href="/mehr/konto" /> : null}
          </Group>
        </>
      ) : (
        <EmptyState title="Noch nichts gemerkt" picture={{ world: "summer", motif: "tents", seed: 11 }}>
          <p>Wische in der Terminliste nach links oder tippe in einem Termin auf „Merken“. Wir erinnern dich an Anmeldeschluss und Beginn.</p>
          <a class="btn" href="/">
            Termine ansehen
          </a>
        </EmptyState>
      )}
    </Screen>
  );
}
