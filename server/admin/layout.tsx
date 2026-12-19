/** Page frame, flash messages and small building blocks of the editorial backend (server-rendered Hono JSX). */

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { getApp } from "../../lib/server/app.ts";
import { eventStats } from "../../lib/server/events.ts";
import { THEME_COLORS } from "../../lib/shared/theme.ts";
import type { User } from "../../lib/shared/types.ts";
import { Icon, type IconName } from "../../ui/components/Icon.tsx";
import { assets } from "../assets.ts";
import pkg from "../../package.json" with { type: "json" };

/* ---------- flash messages (one request after a redirect) ---------- */

const FLASH = "lk_flash";

export function flash(c: Context, message: string): void {
  setCookie(c, FLASH, encodeURIComponent(message), { path: "/admin", httpOnly: true, sameSite: "Lax", maxAge: 60 });
}

function takeFlash(c: Context): string | null {
  const value = getCookie(c, FLASH);
  if (!value) return null;
  deleteCookie(c, FLASH, { path: "/admin" });
  return decodeURIComponent(value);
}

/** Saves, then redirects with a message (post/redirect/get). */
export function done(c: Context, to: string, message?: string) {
  if (message) flash(c, message);
  return c.redirect(to, 303);
}

export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–");

/* ---------- document ---------- */

function Document({ title, children, bodyClass = "" }: { title: string; children: Child; bodyClass?: string }) {
  const files = assets().files;
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="de">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="robots" content="noindex, nofollow" />
          <meta name="theme-color" content={THEME_COLORS.light} media="(prefers-color-scheme: light)" />
          <meta name="theme-color" content={THEME_COLORS.dark} media="(prefers-color-scheme: dark)" />
          <title>{`${title} – Redaktion`}</title>
          <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
          <link rel="stylesheet" href={files["admin.css"]} />
          <script type="module" src={files["admin.js"]} />
        </head>
        <body class={bodyClass}>{children}</body>
      </html>
    </>
  );
}

const NAV: { path: string; label: string; icon: IconName; adminOnly?: boolean }[] = [
  { path: "/admin", label: "Veranstaltungen", icon: "list" },
  { path: "/admin/verbindungen", label: "KI & Schnittstellen", icon: "link" },
  { path: "/admin/benutzer", label: "Benutzer", icon: "users", adminOnly: true },
  { path: "/admin/profil", label: "Profil", icon: "user" },
];

interface PageProps {
  c: Context;
  user: User;
  title: string;
  children: Child;
}

/** Renders a backend page for a signed-in editor. */
export function page({ c, user, title, children }: PageProps) {
  const path = c.req.path.replace(/\/$/, "") || "/admin";
  const active = (p: string) => (p === "/admin" ? path === "/admin" || path.startsWith("/admin/veranstaltung") : path.startsWith(p));
  const { drafts } = eventStats(getApp().db);
  const message = takeFlash(c);
  const nav = NAV.filter((n) => !n.adminOnly || user.role === "admin");
  return c.html(
    <Document title={title}>
      <div class="shell">
        <aside class="sidebar">
          <a class="brand" href="/">
            <img src="/icons/icon.svg" alt="" width="32" height="32" />
            <span>
              LARP-Kalender
              <small>Redaktion</small>
            </span>
          </a>
          <nav class="side-nav" aria-label="Redaktion">
            {nav.map((n) => (
              <a href={n.path} class={active(n.path) ? "is-on" : ""} aria-current={active(n.path) ? "page" : undefined}>
                <Icon name={n.icon} size={20} />
                <span>{n.label}</span>
                {n.path === "/admin" && drafts ? <span class="badge">{drafts}</span> : null}
              </a>
            ))}
          </nav>
          <form method="post" action="/admin/abmelden" class="side-foot">
            <span>
              {user.name}
              <small>v{pkg.version}</small>
            </span>
            <button class="link-btn">Abmelden</button>
          </form>
        </aside>
        <nav class="topnav" aria-label="Redaktion">
          {nav.map((n) => (
            <a href={n.path} class={active(n.path) ? "is-on" : ""} aria-current={active(n.path) ? "page" : undefined}>
              <Icon name={n.icon} size={18} />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
        <main class="main">{children}</main>
      </div>
      {message ? (
        <div class="toast" role="status" data-flash>
          {message}
        </div>
      ) : null}
    </Document>,
  );
}

/** Pages without the navigation (sign-in). */
export function bare(c: Context, title: string, children: Child, status: 200 | 400 | 401 | 403 | 429 = 200) {
  return c.html(
    <Document title={title} bodyClass="bare">
      {children}
    </Document>,
    status,
  );
}

/* ---------- building blocks ---------- */

export function Head({ title, lead, back, actions }: { title: Child; lead?: Child; back?: { href: string; label: string }; actions?: Child }) {
  return (
    <header class="page-head">
      <div>
        {back ? (
          <a class="back-link" href={back.href}>
            <Icon name="back" size={16} /> {back.label}
          </a>
        ) : null}
        <h1>{title}</h1>
        {lead ? <p class="lead">{lead}</p> : null}
      </div>
      {actions ? <div class="page-actions">{actions}</div> : null}
    </header>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div class="copy-field">
      <span class="label">{label}</span>
      <div>
        <code>{value}</code>
        <button type="button" class="icon-btn" aria-label={`${label} kopieren`} data-copy={value}>
          <Icon name="copy" size={18} />
        </button>
      </div>
    </div>
  );
}

export const ErrorLine = ({ error }: { error?: string | null }) =>
  error ? (
    <p class="form-error" role="alert">
      {error}
    </p>
  ) : null;
