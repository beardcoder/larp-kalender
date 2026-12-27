/** "Mitteilungen": reminders for bookmarked events and recent activity, grouped by day; swipe or tap × to dismiss. */

import { effect, signal, untracked } from "hono/jsx/signal";
import { formatDate } from "../../lib/shared/format.ts";
import { EmptyState } from "../components/event-bits.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Screen } from "../components/Screen.tsx";
import { StampArt, worldOf } from "../components/Scene.tsx";
import { toast } from "../components/Toasts.tsx";
import { Segmented } from "../components/ui.tsx";
import { refresh, useData } from "../lib/data.ts";
import { useMount } from "../lib/dom.ts";
import { swipeRow } from "../lib/gestures.ts";
import { $unread, dismiss, markSeen, useNotices, type Notice } from "../lib/notices.ts";
import { $pushPrefs, enablePush, needsInstallForPush, pushSupported } from "../lib/push.ts";
import { isBrowser } from "../lib/store.ts";

const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });

/** "gerade eben", "vor 3 Stunden", "gestern", "12. Oktober" (with the year if it is another one) */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = iso.length === 10 ? new Date(`${iso}T09:00:00`).getTime() : Date.parse(iso);
  const minutes = Math.round((now - t) / 60_000);
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24 && new Date(t).toDateString() === new Date(now).toDateString()) return rtf.format(-hours, "hour");
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days < 7) return rtf.format(-days, "day");
  const date = formatDate(new Date(t).toLocaleDateString("sv-SE"));
  return new Date(t).getFullYear() === new Date(now).getFullYear() ? date.replace(/ \d{4}$/, "") : date;
}

function groupLabel(iso: string): string {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "Heute" : days === 1 ? "Gestern" : days < 7 ? "Diese Woche" : "Früher";
}

function iconFor(n: Notice): { icon: IconName; tone: string } {
  if (n.kind === "reminder") return n.reminder === "start" ? { icon: "flag", tone: "start" } : { icon: "clock", tone: "deadline" };
  if (n.kind === "new") return { icon: "sparkle", tone: "new" };
  return n.cancelled ? { icon: "close", tone: "cancelled" } : { icon: "refresh", tone: "change" };
}

function remove(ids: string[], what = "Entfernt"): void {
  dismiss(ids);
  toast(what);
}

function NoticeRow({ n, unread }: { n: Notice; unread: boolean }) {
  const { icon, tone } = iconFor(n);
  const kicker = n.kind === "new" ? "Neu im Kalender" : n.kind === "change" ? (n.favorite ? "Merkliste · Änderung" : "Änderung") : null;
  const event = useData().events.find((e) => e.slug === n.slug);
  const id = n.id;
  const mount = useMount<HTMLLIElement>((li) => swipeRow(li.querySelector<HTMLElement>(".notice")!, li, { removes: true, onAction: () => remove([id]) }));
  return (
    <li class="notice-item" ref={mount}>
      <div class="swipe-action is-remove" aria-hidden="true">
        <Icon name="trash" />
        <span>Entfernen</span>
      </div>
      <a class={`notice${unread ? " is-unread" : ""}`} href={`/termin/${encodeURIComponent(n.slug)}`}>
        <span class={`notice-icon tone-${tone}${event ? " has-picture" : ""}`} aria-hidden="true">
          {event ? <StampArt {...worldOf(event)} /> : null}
          <span class="notice-sign">
            <Icon name={icon} size={event ? 13 : 18} />
          </span>
        </span>
        <span class="notice-body">
          {kicker ? (
            <span class="notice-kicker">
              {kicker} · <time datetime={n.at}>{relativeTime(n.at)}</time>
            </span>
          ) : null}
          <span class="notice-title">{n.title}</span>
          <span class="notice-text">{n.text}</span>
        </span>
        <span class="notice-meta">
          {unread ? <span class="notice-dot" aria-label="Ungelesen" /> : null}
          {n.favorite && n.kind !== "reminder" ? <Icon name="bookmarkFill" size={14} class="notice-fav" /> : null}
        </span>
      </a>
      <button type="button" class="notice-close" aria-label={`Entfernen: ${n.title}`} onClick={() => remove([id])}>
        <Icon name="close" size={14} />
      </button>
    </li>
  );
}

/** Section heading with a clear button: tap ×, then confirm with "Löschen" (resets after 3 s). */
function GroupHead({ label, ids }: { label: string; ids: string[] }) {
  const confirming = signal(false);
  const arm = () => {
    confirming.value = true;
    setTimeout(() => (confirming.value = false), 3000);
  };
  return (
    <div class="notice-group-head">
      <h2 class="month-head">
        <span class="month-name">{label}</span>
      </h2>
      {confirming.value ? (
        <button type="button" class="notice-clear is-confirm" onClick={() => remove(ids, "Gelöscht")}>
          Löschen
        </button>
      ) : (
        <button type="button" class="notice-clear" aria-label={`${label} entfernen`} onClick={arm}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

function PushPrompt() {
  const busy = signal(false);
  if (!isBrowser || $pushPrefs.value.enabled) return null;
  if (!pushSupported())
    return needsInstallForPush() ? (
      <div class="prompt">
        <Icon name="install" size={22} />
        <p>Füge den LARP-Kalender zum Home-Bildschirm hinzu („Teilen“ → „Zum Home-Bildschirm“), dann melden wir uns auch, wenn die App geschlossen ist.</p>
      </div>
    ) : null;
  return (
    <div class="prompt">
      <Icon name="bell" size={22} />
      <div>
        <p>
          <strong>Auch aufs Handy?</strong> Mit Push erfährst du von Änderungen und Fristen, auch wenn die App zu ist.
        </p>
        <button
          type="button"
          class="btn primary small"
          disabled={busy.value}
          onClick={async () => {
            busy.value = true;
            try {
              await enablePush();
              toast("Benachrichtigungen aktiviert");
            } catch (err) {
              toast((err as Error).message);
            } finally {
              busy.value = false;
            }
          }}
        >
          Push aktivieren
        </button>
      </div>
    </div>
  );
}

export function NotificationsScreen() {
  const { reminders, activity } = useNotices();
  const filter = signal<"all" | "favorites">("all");
  // Unread markers stay visible while the screen is open; the badge clears right away.
  const highlight = signal<Set<string>>(new Set());
  effect(() => {
    const unread = $unread.value;
    if (!unread.size) return;
    untracked(() => {
      highlight.value = new Set([...highlight.peek(), ...unread]);
      markSeen([...unread]);
    });
  });
  const shown = highlight.value;

  const list = filter.value === "favorites" ? activity.filter((n) => n.favorite) : activity;
  const groups: { label: string; items: Notice[] }[] = [];
  for (const n of list) {
    const label = groupLabel(n.at);
    const g = groups.at(-1);
    if (g?.label === label) g.items.push(n);
    else groups.push({ label, items: [n] });
  }

  return (
    <Screen
      title="Mitteilungen"
      actions={
        <a class="icon-btn" href="/mehr/benachrichtigungen" aria-label="Einstellungen für Benachrichtigungen">
          <Icon name="settings" />
        </a>
      }
      onRefresh={refresh}
    >
      <PushPrompt />

      {reminders.length ? (
        <section class="notice-group" aria-label="Fällig auf deiner Merkliste">
          <GroupHead label="Fällig auf der Merkliste" ids={reminders.map((n) => n.id)} />
          <ul class="notice-list">
            {reminders.map((n) => (
              <NoticeRow key={n.id} n={n} unread={shown.has(n.id)} />
            ))}
          </ul>
        </section>
      ) : null}

      {activity.length ? (
        <div class="group-pad">
          <Segmented
            label="Anzeigen"
            value={filter.value}
            onChange={(v) => (filter.value = v)}
            options={[
              ["all", "Alle"],
              ["favorites", "Nur Merkliste"],
            ]}
          />
        </div>
      ) : null}

      {groups.map((g) => (
        <section class="notice-group" key={g.label} aria-label={g.label}>
          <GroupHead label={g.label} ids={g.items.map((n) => n.id)} />
          <ul class="notice-list">
            {g.items.map((n) => (
              <NoticeRow key={n.id} n={n} unread={shown.has(n.id)} />
            ))}
          </ul>
        </section>
      ))}

      {!list.length && !reminders.length ? (
        <EmptyState title={filter.value === "favorites" ? "Nichts Neues auf der Merkliste" : "Alles ruhig"} picture={{ world: "winter", motif: "tavern", seed: 9 }}>
          <p>
            {filter.value === "favorites"
              ? "Sobald sich bei gemerkten Terminen etwas ändert, steht es hier."
              : "Neue Veranstaltungen, Änderungen und Erinnerungen an deine Merkliste erscheinen hier."}
          </p>
        </EmptyState>
      ) : list.length ? (
        <p class="list-foot">Ältere Einträge verschwinden nach 30 Tagen von selbst.</p>
      ) : null}
    </Screen>
  );
}
