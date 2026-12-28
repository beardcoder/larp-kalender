/** "Mitteilungen": reminders for bookmarked events and recent activity, grouped by day; swipe or tap × to dismiss. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { daysBetween, formatDate } from "../../lib/shared/format.ts";
import { EmptyState } from "../components/event-bits.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Screen } from "../components/Screen.tsx";
import { StampArt, worldOf } from "../components/Scene.tsx";
import { SwipeItem } from "../components/SwipeItem.tsx";
import { toast } from "../components/Toasts.tsx";
import { Segmented } from "../components/ui.tsx";
import { refresh, useData } from "../lib/data.ts";
import { LEAVE, POP } from "../lib/motion.ts";
import { $unread, dismiss, markSeen, useNotices, type Notice } from "../lib/notices.ts";
import { $pushPrefs, enablePush, needsInstallForPush, pushSupported } from "../lib/push.ts";
import { useHydrated, useStore } from "../lib/store.ts";

const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });

/** What "today" means: the device's own time, or for the server's render (and its hydration) that of its readers. */
interface Clock {
  now: number;
  day: (at: number | string) => string;
}

function useClock(): Clock {
  const { renderedAt } = useData();
  const timeZone = renderedAt === undefined ? undefined : "Europe/Berlin";
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone });
  return { now: renderedAt ?? Date.now(), day: (at) => (typeof at === "string" && at.length === 10 ? at : format.format(new Date(at))) };
}

/** "gerade eben", "vor 3 Stunden", "gestern", "12. Oktober" (with the year if it is another one) */
function relativeTime(iso: string, { now, day }: Clock): string {
  const days = daysBetween(day(iso), day(now));
  if (days <= 0 && iso.length > 10) {
    const minutes = Math.round((now - Date.parse(iso)) / 60_000);
    if (minutes < 1) return "gerade eben";
    return minutes < 60 ? rtf.format(-minutes, "minute") : rtf.format(-Math.round(minutes / 60), "hour");
  }
  if (days < 7) return rtf.format(-days, "day");
  const date = formatDate(day(iso));
  return day(iso).slice(0, 4) === day(now).slice(0, 4) ? date.replace(/ \d{4}$/, "") : date;
}

function groupLabel(iso: string, { now, day }: Clock): string {
  const days = daysBetween(day(iso), day(now));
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
  const at = relativeTime(n.at, useClock());
  return (
    <SwipeItem
      className="notice-item"
      icon="trash"
      label="Entfernen"
      removes
      gap={8}
      onAction={() => remove([n.id])}
      row={{ className: `notice${unread ? " is-unread" : ""}`, href: `/termin/${encodeURIComponent(n.slug)}` }}
      after={
        <button type="button" className="notice-close" aria-label={`Entfernen: ${n.title}`} onClick={() => remove([n.id])}>
          <Icon name="close" size={14} />
        </button>
      }
    >
      <span className={`notice-icon tone-${tone}${event ? " has-picture" : ""}`} aria-hidden="true">
        {event ? <StampArt {...worldOf(event)} /> : null}
        <span className="notice-sign">
          <Icon name={icon} size={event ? 13 : 18} />
        </span>
      </span>
      <span className="notice-body">
        {kicker ? (
          <span className="notice-kicker">
            {kicker} · <time dateTime={n.at}>{at}</time>
          </span>
        ) : null}
        <span className="notice-title">{n.title}</span>
        <span className="notice-text">{n.text}</span>
      </span>
      <span className="notice-meta">
        {unread ? <span className="notice-dot" aria-label="Ungelesen" /> : null}
        {n.favorite && n.kind !== "reminder" ? <Icon name="bookmarkFill" size={14} className="notice-fav" /> : null}
      </span>
    </SwipeItem>
  );
}

function NoticeList({ items, unread }: { items: Notice[]; unread: ReadonlySet<string> }) {
  return (
    <ul className="notice-list">
      <AnimatePresence initial={false}>
        {items.map((n) => (
          <NoticeRow key={n.id} n={n} unread={unread.has(n.id)} />
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** Section heading with a clear button: tap ×, then confirm with "Löschen" (resets after 3 s). */
function GroupHead({ label, ids }: { label: string; ids: string[] }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);
  return (
    <div className="notice-group-head">
      <h2 className="month-head">
        <span className="month-name">{label}</span>
      </h2>
      <AnimatePresence initial={false} mode="popLayout">
        {confirming ? (
          <motion.button
            key="confirm"
            type="button"
            className="notice-clear is-confirm"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1, transition: POP }}
            exit={{ opacity: 0, scale: 0.6, transition: LEAVE }}
            onClick={() => remove(ids, "Gelöscht")}
          >
            Löschen
          </motion.button>
        ) : (
          <motion.button
            key="clear"
            type="button"
            className="notice-clear"
            aria-label={`${label} entfernen`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: LEAVE }}
            onClick={() => setConfirming(true)}
          >
            <Icon name="close" size={14} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

function PushPrompt() {
  const [busy, setBusy] = useState(false);
  const { enabled } = useStore($pushPrefs);
  if (!useHydrated() || enabled) return null;
  if (!pushSupported())
    return needsInstallForPush() ? (
      <div className="prompt">
        <Icon name="install" size={22} />
        <p>Füge den LARP-Kalender zum Home-Bildschirm hinzu („Teilen“ → „Zum Home-Bildschirm“), dann melden wir uns auch, wenn die App geschlossen ist.</p>
      </div>
    ) : null;
  return (
    <div className="prompt">
      <Icon name="bell" size={22} />
      <div>
        <p>
          <strong>Auch aufs Handy?</strong> Mit Push erfährst du von Änderungen und Fristen, auch wenn die App zu ist.
        </p>
        <button
          type="button"
          className="btn primary small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await enablePush();
              toast("Benachrichtigungen aktiviert");
            } catch (err) {
              toast((err as Error).message);
            } finally {
              setBusy(false);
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
  const clock = useClock();
  const [filter, setFilter] = useState<"all" | "favorites">("all");
  // Unread markers stay visible while the screen is open; the badge clears right away.
  const unread = useStore($unread);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!unread.size) return;
    setShown((s) => new Set([...s, ...unread]));
    markSeen([...unread]);
  }, [unread]);

  const list = filter === "favorites" ? activity.filter((n) => n.favorite) : activity;
  const groups: { label: string; items: Notice[] }[] = [];
  for (const n of list) {
    const label = groupLabel(n.at, clock);
    const g = groups.at(-1);
    if (g?.label === label) g.items.push(n);
    else groups.push({ label, items: [n] });
  }

  return (
    <Screen
      title="Mitteilungen"
      actions={
        <a className="icon-btn" href="/mehr/benachrichtigungen" aria-label="Einstellungen für Benachrichtigungen">
          <Icon name="settings" />
        </a>
      }
      onRefresh={refresh}
    >
      <PushPrompt />

      {reminders.length ? (
        <section className="notice-group" aria-label="Fällig auf deiner Merkliste">
          <GroupHead label="Fällig auf der Merkliste" ids={reminders.map((n) => n.id)} />
          <NoticeList items={reminders} unread={shown} />
        </section>
      ) : null}

      {activity.length ? (
        <div className="group-pad">
          <Segmented
            label="Anzeigen"
            value={filter}
            onChange={setFilter}
            options={[
              ["all", "Alle"],
              ["favorites", "Nur Merkliste"],
            ]}
          />
        </div>
      ) : null}

      {groups.map((g) => (
        <section className="notice-group" key={g.label} aria-label={g.label}>
          <GroupHead label={g.label} ids={g.items.map((n) => n.id)} />
          <NoticeList items={g.items} unread={shown} />
        </section>
      ))}

      {!list.length && !reminders.length ? (
        <EmptyState title={filter === "favorites" ? "Nichts Neues auf der Merkliste" : "Alles ruhig"} picture={{ world: "winter", motif: "tavern", seed: 9 }}>
          <p>
            {filter === "favorites"
              ? "Sobald sich bei gemerkten Terminen etwas ändert, steht es hier."
              : "Neue Veranstaltungen, Änderungen und Erinnerungen an deine Merkliste erscheinen hier."}
          </p>
        </EmptyState>
      ) : list.length ? (
        <p className="list-foot">Ältere Einträge verschwinden nach 30 Tagen von selbst.</p>
      ) : null}
    </Screen>
  );
}
