/** The own account. */

import { useEffect, useRef } from "react";
import { Form, useActionData, useNavigation, useRouteLoaderData } from "react-router";
import type { AdminMe } from "../../lib/shared/admin.ts";
import { toast } from "../components/Toasts.tsx";
import { ErrorLine, Field, Head } from "./bits.tsx";
import { action as withApi, api, problemOf } from "./data.ts";

export const action = withApi(async ({ name, currentPassword, password }: Record<string, string>) => {
  await api("PATCH", "/profile", { name, ...(password && { password, currentPassword }) });
  toast("Gespeichert");
  return { savedAt: Date.now() };
});

export function Profile() {
  const { user } = useRouteLoaderData<AdminMe>("root")!;
  const result = useActionData();
  const problem = problemOf(result);
  const busy = useNavigation().state !== "idle";
  const form = useRef<HTMLFormElement>(null);
  // Saved: the name as it is now, and no passwords left in the fields.
  useEffect(() => {
    if (result && !problem) form.current!.reset();
  }, [result, user]);
  return (
    <>
      <Head title="Profil" />
      <Form ref={form} className="card form narrow" method="post">
        <Field label="Name" name="name" defaultValue={user.name} required minLength={2} autoComplete="name" />
        <Field label="E-Mail" defaultValue={user.email} disabled />
        <Field label="Aktuelles Passwort" name="currentPassword" type="password" autoComplete="current-password" />
        <Field label="Neues Passwort" name="password" type="password" minLength={10} autoComplete="new-password" placeholder="optional, mindestens 10 Zeichen" />
        <ErrorLine error={busy ? null : problem?.error} />
        <button className="btn primary" disabled={busy}>
          Speichern
        </button>
      </Form>
    </>
  );
}
