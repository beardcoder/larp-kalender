/** Short confirmations at the bottom, optionally with an action ("Rückgängig"). They leave on their own. */

import { signal } from "hono/jsx/signal";
import { update } from "../lib/store.ts";

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  leaving?: boolean;
}

const $toasts = signal<Toast[]>([]);
let nextId = 1;

function remove(id: number): void {
  update($toasts, (list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
  setTimeout(() => update($toasts, (list) => list.filter((t) => t.id !== id)), 220);
}

export function toast(text: string, action?: Toast["action"]): void {
  const id = nextId++;
  update($toasts, (list) => [...list.filter((t) => !t.leaving).slice(-1), { id, text, action }]);
  setTimeout(() => remove(id), action ? 5000 : 2800);
}

export function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      {$toasts.value.map((t) => (
        <div class={`toast${t.leaving ? " is-leaving" : ""}`} key={t.id}>
          <span>{t.text}</span>
          {t.action ? (
            <button
              type="button"
              class="toast-action"
              onClick={() => {
                t.action!.run();
                remove(t.id);
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
