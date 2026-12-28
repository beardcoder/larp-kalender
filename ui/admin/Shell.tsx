/** Frame of the backend: navigation, the page, and a line on top while the next one loads. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { Form, isRouteErrorResponse, Link, Outlet, ScrollRestoration, useLoaderData, useLocation, useNavigation, useRouteError, type LoaderFunctionArgs } from "react-router";
import type { AdminMe } from "../../lib/shared/admin.ts";
import { Icon, type IconName } from "../components/Icon.tsx";
import { FADE, SNAP } from "../lib/motion.ts";
import { Head, useTitle } from "./bits.tsx";
import { load } from "./data.ts";

export const loader = ({ request }: LoaderFunctionArgs) => load<AdminMe>("/me", request);

const NAV: { to: string; label: string; icon: IconName; adminOnly?: boolean }[] = [
  { to: "/", label: "Veranstaltungen", icon: "list" },
  { to: "/verbindungen", label: "KI & Schnittstellen", icon: "link" },
  { to: "/benutzer", label: "Benutzer", icon: "users", adminOnly: true },
  { to: "/profil", label: "Profil", icon: "user" },
];

function Nav({ me, className, size }: { me: AdminMe; className: string; size: number }) {
  const { pathname } = useLocation();
  const nav = useRef<HTMLElement>(null);
  // On a phone the links scroll sideways.
  useEffect(() => {
    void nav.current!.querySelector(".is-on")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname]);
  const isOn = (to: string) => (to === "/" ? pathname === "/" || pathname.startsWith("/veranstaltung") : pathname.startsWith(to));
  return (
    <nav ref={nav} className={className} aria-label="Redaktion">
      {NAV.filter((n) => !n.adminOnly || me.user.role === "admin").map((n) => (
        <Link key={n.to} to={n.to} className={isOn(n.to) ? "is-on" : ""} aria-current={isOn(n.to) ? "page" : undefined}>
          {isOn(n.to) ? <motion.span className="marker" layoutId={className} transition={SNAP} /> : null}
          <Icon name={n.icon} size={size} />
          <span>{n.label}</span>
          {n.to === "/" && me.drafts ? <span className="badge">{me.drafts}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Shows only when loading takes long enough to wonder. */
function Progress() {
  const busy = useNavigation().state !== "idle";
  return (
    <AnimatePresence>
      {busy ? (
        <motion.div
          className="progress"
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 0.85, opacity: 1, transition: { delay: 0.2, duration: 3, ease: [0.1, 0.8, 0.2, 1], opacity: { delay: 0.2, duration: 0.1 } } }}
          exit={{ scaleX: 1, opacity: 0, transition: { duration: 0.25 } }}
        />
      ) : null}
    </AnimatePresence>
  );
}

export function Shell() {
  const me = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shown = useRef(pathname);
  // Screen readers and the keyboard go on in the new page, not in the link that led there.
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    main.current!.focus({ preventScroll: true });
  }, [pathname]);
  return (
    <div className="shell">
      <Progress />
      <aside className="sidebar">
        <a className="brand" href="/">
          <img src="/icons/icon.svg" alt="" width="32" height="32" />
          <span>
            LARP-Kalender
            <small>Redaktion</small>
          </span>
        </a>
        <Nav me={me} className="side-nav" size={20} />
        <Form method="post" action="/abmelden" className="side-foot">
          <span>
            {me.user.name}
            <small>v{me.version}</small>
          </span>
          <button className="link-btn">Abmelden</button>
        </Form>
      </aside>
      <Nav me={me} className="topnav" size={18} />
      <main className="main" ref={main} tabIndex={-1}>
        <motion.div key={pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={FADE}>
          <Outlet />
        </motion.div>
      </main>
      <ScrollRestoration />
    </div>
  );
}

/** While the first page loads. */
export const Waiting = () => (
  <motion.p className="waiting" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
    Wird geladen …
  </motion.p>
);

const messageOf = (err: unknown) => (isRouteErrorResponse(err) && typeof err.data === "string" && err.data ? err.data : "Das hat nicht geklappt. Bitte lade die Seite neu.");

/** A page that could not be shown; the navigation around it goes on working. */
export function Failed() {
  const err = useRouteError();
  useEffect(() => {
    if (!isRouteErrorResponse(err)) console.error(err);
  }, [err]);
  return (
    <>
      <Head title={isRouteErrorResponse(err) && err.status === 404 ? "Nicht gefunden" : "Fehler"} />
      <p className="empty-note">{messageOf(err)}</p>
    </>
  );
}

/** The same when the frame itself did not come. */
export function Broken() {
  const err = useRouteError();
  useTitle("Fehler");
  return (
    <main className="bare">
      <div className="login">
        <div className="card">
          <h1>Fehler</h1>
          <p>{messageOf(err)}</p>
          <button className="btn primary block" onClick={() => location.reload()}>
            Neu laden
          </button>
        </div>
      </div>
    </main>
  );
}
