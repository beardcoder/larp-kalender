/** Sign-in of the backend. */

import { motion } from "motion/react";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { SNAP } from "../lib/motion.ts";
import { ErrorLine, Field, useTitle } from "./bits.tsx";
import { action as withApi, api, backTo, problemOf } from "./data.ts";

export const action = withApi(async (input: { email: string; password: string }, { request }) => {
  await api("POST", "/login", input);
  return redirect(backTo(request.url));
});

export const signOut = withApi(async () => {
  await api("POST", "/logout");
  return redirect("/login");
});

export function Login() {
  const problem = problemOf(useActionData());
  const busy = useNavigation().state !== "idle";
  useTitle("Anmelden");
  return (
    <main className="bare">
      <motion.div className="login" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={SNAP}>
        <Form className="card form" method="post" replace>
          <img src="/icons/icon.svg" alt="" width="52" height="52" />
          <h1>Redaktion</h1>
          <Field label="E-Mail" name="email" type="email" autoComplete="username" required autoFocus />
          <Field label="Passwort" name="password" type="password" autoComplete="current-password" required />
          <ErrorLine error={busy ? null : problem?.error} />
          <button className="btn primary block" disabled={busy}>
            {busy ? "Einen Moment …" : "Anmelden"}
          </button>
          <a className="quiet-link" href="/">
            Zurück zum Kalender
          </a>
        </Form>
      </motion.div>
    </main>
  );
}
