/** Between the pages of the backend and its API: loading, changing, and what happens when either is refused. */

import { useEffect } from "react";
import { data, redirect, useFetcher, type ActionFunctionArgs, type SubmitOptions } from "react-router";
import type { Problem } from "../../lib/shared/admin.ts";
import { toast } from "../components/Toasts.tsx";
import { ApiError, call } from "../lib/api.ts";

export const BASE = "/admin";

export const api = <T>(method: string, path: string, body?: unknown) => call<T>(method, `${BASE}/api${path}`, body);

/** The page to open after the sign-in: only ever one of this backend. */
export const backTo = (url: string) => {
  const to = new URL(url).searchParams.get("weiter") ?? "/";
  return /^\/(?![/\\])/.test(to) ? to : "/";
};

/** For loaders. Without a session the way leads to the sign-in, and from there back here. */
export async function load<T>(path: string, request: Request): Promise<T> {
  try {
    return await api<T>("GET", path);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    if (err.status !== 401) throw data(err.message, { status: err.status || 503 });
    const { pathname, search } = new URL(request.url);
    const back = pathname.slice(BASE.length) + search;
    throw redirect(back.length > 1 ? `/login?weiter=${encodeURIComponent(back)}` : "/login");
  }
}

/**
 * Makes an action out of a call to the API. A refusal comes back as data with an error status: the page keeps its
 * data and everything typed into it.
 */
export const action =
  <T>(run: (input: T, args: ActionFunctionArgs) => Promise<unknown>) =>
  async (args: ActionFunctionArgs) => {
    const { request } = args;
    const input = request.headers.get("content-type")?.includes("json") ? await request.json() : Object.fromEntries(await request.formData());
    try {
      return (await run(input as T, args)) ?? null;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      const lostSession = err.status === 401 && !new URL(request.url).pathname.endsWith("/login");
      const problem = { ...err.body, error: lostSession ? "Du bist nicht mehr angemeldet. Melde dich in einem anderen Tab an und versuche es dann noch einmal." : err.message };
      return data(problem, { status: err.status || 503 });
    }
  };

export const problemOf = (result: unknown): Problem | null => (result && typeof result === "object" && "error" in result ? (result as Problem) : null);

/** Buttons and switches in lists: runs an action without leaving the page, a refusal shows as a toast. */
export function useAct() {
  const { state, data, submit } = useFetcher();
  const busy = state !== "idle";
  useEffect(() => {
    const problem = busy ? null : problemOf(data);
    if (problem) toast(problem.error);
  }, [busy, data]);
  const act = (input: object, options: SubmitOptions = {}) => {
    if (!busy) void submit(input as never, { method: "post", encType: "application/json", ...options } as never);
  };
  return { act, busy, data };
}
