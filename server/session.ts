/** Session cookie, current user and request helpers for Hono handlers. */

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { feedToken, getFavorites } from "../lib/server/account.ts";
import { getApp } from "../lib/server/app.ts";
import { bearerUser, createSession, deleteSession, SESSION_DAYS, sessionUser } from "../lib/server/users.ts";
import type { Account, User } from "../lib/shared/types.ts";
import { STAFF_ROLES } from "../lib/shared/vocab.ts";

export const SESSION_COOKIE = "lk_session";

export const isStaff = (user: User | null | undefined): boolean => !!user && STAFF_ROLES.includes(user.role);

export const sessionToken = (c: Context) => getCookie(c, SESSION_COOKIE);

export function currentUser(c: Context): User | null {
  return sessionUser(getApp().db, sessionToken(c));
}

export function signIn(c: Context, userId: number): void {
  setCookie(c, SESSION_COOKIE, createSession(getApp().db, userId), {
    httpOnly: true,
    sameSite: "Lax",
    secure: getApp().cfg.secureCookies,
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function signOut(c: Context): void {
  const token = sessionToken(c);
  if (token) deleteSession(getApp().db, token);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

/** Set-Cookie value for a session, for responses built outside Hono (OAuth consent). */
export function sessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${getApp().cfg.secureCookies ? "; Secure" : ""}`;
}

/** Bearer token (personal API token or OAuth access token). */
export function requestBearerUser(c: Context): User | null {
  const auth = c.req.header("authorization");
  return auth?.startsWith("Bearer ") ? bearerUser(getApp().db, auth.slice(7).trim()) : null;
}

/** The member view of the signed-in user for the app. */
export function accountOf(user: User | null): Account | null {
  if (!user) return null;
  const { db } = getApp();
  return { name: user.name, email: user.email, favorites: getFavorites(db, user.id), feedToken: feedToken(db, user.id), staff: isStaff(user) };
}

/** Client address; the reverse proxy (Traefik) appends the real one as the last X-Forwarded-For entry. */
export const clientIp = (c: Context) => c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";

/** Public base URL: PUBLIC_URL, or derived from the (proxied) request. */
export function baseUrl(c: Context): string {
  const { publicUrl } = getApp().cfg;
  if (publicUrl) return publicUrl;
  const url = new URL(c.req.url);
  return `${c.req.header("x-forwarded-proto") ?? url.protocol.slice(0, -1)}://${c.req.header("x-forwarded-host") ?? url.host}`;
}
