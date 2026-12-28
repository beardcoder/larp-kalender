/** Building blocks of the backend's pages. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "../components/Icon.tsx";
import { toast } from "../components/Toasts.tsx";
import { LEAVE, SNAP } from "../lib/motion.ts";

export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–");

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} – Redaktion`;
  }, [title]);
}

export function Head({ title, lead, back, children }: { title: string; lead?: ReactNode; back?: { to: string; label: string }; children?: ReactNode }) {
  useTitle(title);
  return (
    <header className="page-head">
      <div>
        {back ? (
          <Link className="back-link" to={back.to}>
            <Icon name="back" size={16} /> {back.label}
          </Link>
        ) : null}
        <h1>{title}</h1>
        {lead ? <p className="lead">{lead}</p> : null}
      </div>
      {children ? <div className="page-actions">{children}</div> : null}
    </header>
  );
}

/** Makes room for what appears between other things, and closes the gap when it goes. */
export function Reveal({ children, show = !!children }: { children: ReactNode; show?: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div className="reveal" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0, transition: LEAVE }} transition={SNAP}>
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export const ErrorLine = ({ error }: { error?: string | null }) => (
  <Reveal>
    {error ? (
      <p className="form-error" role="alert">
        {error}
      </p>
    ) : null}
  </Reveal>
);

/** A labelled input, with the message of the server if it turned the value down. */
export function Field({ label, wide, error, children, ...input }: { label: string; wide?: boolean; error?: string; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const hint = useId();
  return (
    <label className={`field${wide ? " wide" : ""}${error ? " is-wrong" : ""}`}>
      <span>{label}</span>
      {children ?? <input aria-invalid={error ? true : undefined} aria-describedby={error ? hint : undefined} {...input} />}
      {error ? (
        <small className="field-error" id={hint}>
          {error}
        </small>
      ) : null}
    </label>
  );
}

export const Options = ({ of }: { of: Record<string, string> }) =>
  Object.entries(of).map(([value, label]) => (
    <option value={value} key={value}>
      {label}
    </option>
  ));

export const copy = (text: string, done = "Kopiert") =>
  navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast("Kopieren nicht möglich"),
  );

export function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="copy-field">
      <span className="label">{label}</span>
      <div>
        <code>{value}</code>
        <button type="button" className="icon-btn" aria-label={`${label} kopieren`} onClick={() => copy(value)}>
          <Icon name="copy" size={18} />
        </button>
      </div>
    </div>
  );
}
