/** Small controls in the app's style: segmented control, switch, grouped list rows, calendar subscription links. */

import type { Child } from "hono/jsx";
import { haptic } from "../lib/haptics.ts";
import { isBrowser } from "../lib/store.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { toast } from "./Toasts.tsx";

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  const index = Math.max(options.findIndex(([v]) => v === value), 0);
  return (
    <div class="segmented" role="radiogroup" aria-label={label} style={{ "--n": String(options.length), "--i": String(index) }}>
      <span class="segmented-thumb" aria-hidden="true" />
      {options.map(([v, text]) => (
        <button
          type="button"
          key={v}
          role="radio"
          aria-checked={v === value}
          class={v === value ? "is-on" : ""}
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

export function Switch({ checked, onChange, children, disabled, hint }: { checked: boolean; onChange: (v: boolean) => void; children: Child; disabled?: boolean; hint?: Child }) {
  return (
    <label class={`switch-row${disabled ? " is-disabled" : ""}`}>
      <span class="switch-text">
        <span>{children}</span>
        {hint ? <small>{hint}</small> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        class="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e: Event) => {
          haptic("light");
          onChange((e.target as HTMLInputElement).checked);
        }}
      />
    </label>
  );
}

/** Inset group of rows with hairlines, the basic building block of settings-like screens. */
export function Group({ title, children, foot }: { title?: string; children: Child; foot?: Child }) {
  return (
    <section class="group">
      {title ? <h2 class="group-title">{title}</h2> : null}
      <div class="group-body">{children}</div>
      {foot ? <p class="group-foot">{foot}</p> : null}
    </section>
  );
}

interface RowProps {
  icon?: IconName;
  label: Child;
  detail?: Child;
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
        <span class={`row-icon${tone ? ` tone-${tone}` : ""}`} data-icon={icon} aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
      ) : null}
      <span class="row-label">{label}</span>
      {detail !== undefined ? <span class="row-detail">{detail}</span> : null}
      {href && !download ? <Icon name={external ? "external" : "chevron"} size={18} class="row-chevron" /> : null}
    </>
  );
  const cls = `row${tone ? ` row-${tone}` : ""}`;
  if (href)
    return (
      <a class={cls} href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} download={download || undefined}>
        {inner}
      </a>
    );
  return (
    <button type="button" class={cls} onClick={onClick}>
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
  const origin = isBrowser ? location.origin : "";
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
