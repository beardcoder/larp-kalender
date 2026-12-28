/** Accounts, for administrators. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { useFetcher, useLoaderData, useRouteLoaderData, type LoaderFunctionArgs } from "react-router";
import type { AdminMe } from "../../lib/shared/admin.ts";
import type { User } from "../../lib/shared/types.ts";
import { USER_ROLES } from "../../lib/shared/vocab.ts";
import { ask, askFor } from "../components/Dialog.tsx";
import { toast } from "../components/Toasts.tsx";
import { LEAVE } from "../lib/motion.ts";
import { ErrorLine, Field, fmtDateTime, Head, Options } from "./bits.tsx";
import { action as withApi, api, load, problemOf, useAct } from "./data.ts";

export const loader = ({ request }: LoaderFunctionArgs) => load<{ users: User[] }>("/users", request);

type Input = { intent: "change"; id: number; patch: object; done: string } | { intent: "delete"; id: number };

export const action = withApi(async (input: Input) => {
  if (input.intent === "delete") await api("DELETE", `/users/${input.id}`);
  else await api("PATCH", `/users/${input.id}`, input.patch);
  toast(input.intent === "delete" ? "Benutzer gelöscht" : input.done);
});

export const create = withApi(async (input: object) => {
  await api("POST", "/users", input);
  toast("Benutzer angelegt");
});

function Row({ u, isMe }: { u: User; isMe: boolean }) {
  const { act, busy } = useAct();
  const change = (patch: Partial<User> & { password?: string }, done: string) => act({ intent: "change", id: u.id, patch, done } satisfies Input);
  const setPassword = async () => {
    const password = await askFor({
      title: `Neues Passwort für ${u.name}`,
      text: "Alle Geräte werden dabei abgemeldet.",
      action: "Speichern",
      input: { label: "Passwort (mindestens 10 Zeichen)", minLength: 10, autoComplete: "new-password" },
    });
    if (password) change({ password }, "Passwort geändert");
  };
  const remove = async () => {
    if (await ask({ title: `${u.name} löschen?`, text: "Eingetragene Veranstaltungen bleiben erhalten.", action: "Löschen", danger: true })) act({ intent: "delete", id: u.id } satisfies Input);
  };
  return (
    <motion.li className={u.disabled ? "is-disabled" : ""} exit={{ height: 0, opacity: 0, paddingBlock: 0, transition: LEAVE }}>
      <div>
        <strong>
          {u.name}
          {u.disabled ? " (gesperrt)" : ""}
        </strong>
        <span>
          {u.email} · zuletzt angemeldet {fmtDateTime(u.lastLoginAt)}
        </span>
      </div>
      {isMe ? (
        <span className="pill">Das bist du</span>
      ) : (
        <div className="item-actions">
          <select value={u.role} aria-label={`Rolle von ${u.name}`} disabled={busy} onChange={(e) => change({ role: e.target.value as User["role"] }, "Rolle geändert")}>
            <Options of={USER_ROLES} />
          </select>
          <button className="btn ghost small" disabled={busy} onClick={setPassword}>
            Passwort
          </button>
          <button className="btn ghost small" disabled={busy} onClick={() => change({ disabled: !u.disabled }, u.disabled ? "Konto aktiviert" : "Konto gesperrt")}>
            {u.disabled ? "Aktivieren" : "Sperren"}
          </button>
          <button className="btn ghost small danger" disabled={busy} onClick={remove}>
            Löschen
          </button>
        </div>
      )}
    </motion.li>
  );
}

function NewUser() {
  const fetcher = useFetcher();
  const form = useRef<HTMLFormElement>(null);
  const busy = fetcher.state !== "idle";
  const problem = problemOf(fetcher.data);
  useEffect(() => {
    if (!busy && fetcher.data === null) form.current!.reset();
  }, [busy, fetcher.data]);
  return (
    <fetcher.Form ref={form} className="card form narrow" method="post" action="/benutzer/neu">
      <h2>Benutzer hinzufügen</h2>
      <Field label="Name" name="name" required minLength={2} autoComplete="off" />
      <Field label="E-Mail" name="email" type="email" required autoComplete="off" />
      <Field label="Startpasswort" name="password" required minLength={10} autoComplete="new-password" placeholder="mindestens 10 Zeichen" />
      <Field label="Rolle">
        <select name="role" defaultValue="editor">
          <Options of={USER_ROLES} />
        </select>
      </Field>
      <ErrorLine error={busy ? null : problem?.error} />
      <button className="btn primary" disabled={busy}>
        Anlegen
      </button>
    </fetcher.Form>
  );
}

export function Users() {
  const { users } = useLoaderData<typeof loader>();
  const me = useRouteLoaderData<AdminMe>("root")!;
  return (
    <>
      <Head title="Benutzer" lead="Redaktion pflegt Veranstaltungen und verbindet KI-Clients. Administratoren verwalten zusätzlich Benutzer. Mitglieder nutzen nur die öffentliche App." />
      <ul className="item-list card">
        <AnimatePresence initial={false}>
          {users.map((u) => (
            <Row key={u.id} u={u} isMe={u.id === me.user.id} />
          ))}
        </AnimatePresence>
      </ul>
      <NewUser />
    </>
  );
}
