/** Small controls in the app's style: segmented control, switch, grouped list rows, calendar subscription links. */

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { haptic } from "../lib/haptics.ts";
import { FADE, glide, reducedMotion, SNAP, useSwipe } from "../lib/motion.ts";
import { useHydrated } from "../lib/store.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { toast } from "./Toasts.tsx";

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  const index = Math.max(options.findIndex(([v]) => v === value), 0);
  const box = useRef<HTMLDivElement>(null);
  /** Where the thumb is, counted in options. */
  const at = useMotionValue(index);
  const x = useTransform(at, (v) => `${v * 100}%`);
  const held = useRef(0);
  useLayoutEffect(() => {
    if (at.get() !== index) void glide(at, index, SNAP);
  }, [index]);
  const within = (v: number) => Math.min(Math.max(v, 0), options.length - 1);
  const step = () => (box.current!.offsetWidth - 4) / options.length;
  const swipe = useSwipe({
    axis: "x",
    takes: () => ((held.current = at.get()), true),
    onMove: (d) => at.set(within(held.current + d / step())),
    onEnd: (d, speed, cancelled) => {
      // A flick carries the thumb a little further.
      const to = cancelled ? index : Math.round(within(held.current + (d + speed * 0.12) / step()));
      if (to === index) return void glide(at, index, SNAP);
      haptic("light");
      onChange(options[to]![0]);
    },
  });
  return (
    <div ref={box} className="segmented" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }} {...swipe}>
      <motion.span
        className="segmented-thumb"
        aria-hidden="true"
        style={{ x, width: `calc((100% - 4px) / ${options.length})` }}
      />
      {options.map(([v, text]) => (
        <button
          type="button"
          key={v}
          role="radio"
          aria-checked={v === value}
          className={v === value ? "is-on" : ""}
          onClick={() => {
            if (v !== value) haptic("light");
            onChange(v);
          }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, children, disabled, hint }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean; hint?: ReactNode }) {
  return (
    <label className={`switch-row${disabled ? " is-disabled" : ""}`}>
      <span className="switch-text">
        <span>{children}</span>
        {hint ? <small>{hint}</small> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          haptic("light");
          onChange(e.target.checked);
        }}
      />
    </label>
  );
}

/** Content that fades in again once `when` changes, so another selection reads as one (rows are kept, not remounted). */
export function Refreshed({ when, children, className }: { when: string; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef(when);
  const hydrated = useHydrated();
  useLayoutEffect(() => {
    if (shown.current === when) return;
    shown.current = when;
    if (hydrated && !reducedMotion()) void animate(box.current!, { opacity: [0.2, 1] }, FADE);
  }, [when, hydrated]);
  return (
    <div ref={box} className={className}>
      {children}
    </div>
  );
}

/** Inset group of rows with hairlines, the basic building block of settings-like screens. */
export function Group({ title, children, foot }: { title?: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <section className="group">
      {title ? <h2 className="group-title">{title}</h2> : null}
      <div className="group-body">{children}</div>
      {foot ? <p className="group-foot">{foot}</p> : null}
    </section>
  );
}

interface RowProps {
  icon?: IconName;
  label: ReactNode;
  detail?: ReactNode;
  href?: string;
  onClick?: () => void;
  external?: boolean;
  download?: boolean;
  tone?: "accent" | "danger";
}

export function Row({ icon, label, detail, href, onClick, external, download, tone }: RowProps) {
  const inner = (
    <>
      {icon ? (
        <span className={`row-icon${tone ? ` tone-${tone}` : ""}`} data-icon={icon} aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
      ) : null}
      <span className="row-label">{label}</span>
      {detail !== undefined ? <span className="row-detail">{detail}</span> : null}
      {href && !download ? <Icon name={external ? "external" : "chevron"} size={18} className="row-chevron" /> : null}
    </>
  );
  const cls = `row${tone ? ` row-${tone}` : ""}`;
  if (href)
    return (
      <a className={cls} href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} download={download || undefined}>
        {inner}
      </a>
    );
  return (
    <button type="button" className={cls} onClick={onClick}>
      {inner}
    </button>
  );
}

export const copyText = (text: string, done = "Kopiert") =>
  void navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast("Kopieren nicht möglich"),
  );

/** Subscribe to an iCal feed in common calendar apps. */
export function SubscribeLinks({ params }: { params: Record<string, string> }) {
  const origin = useHydrated() ? location.origin : "";
  const qs = new URLSearchParams(params).toString();
  const https = `${origin}/kalender.ics${qs ? `?${qs}` : ""}`;
  const webcal = https.replace(/^https?:/, "webcal:");
  const name = params.name ?? "LARP-Kalender";
  return (
    <Group>
      <Row icon="calendar" label="In Kalender-App abonnieren" href={webcal} tone="accent" />
      <Row icon="globe" label="Google Kalender" href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} external />
      <Row
        icon="mail"
        label="Outlook"
        href={`https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent(name)}`}
        external
      />
      <Row icon="copy" label="Abo-Link kopieren" onClick={() => copyText(https, "Abo-Link kopiert")} />
    </Group>
  );
}
