/**
 * Haptic feedback: the Vibration API on Android; on iOS (no Vibration API) toggling a native `<input switch>`
 * gives the system "tick" since iOS 18. Both only work while handling a user gesture.
 */

type Kind = "light" | "medium" | "success" | "warning";

const PATTERNS: Record<Kind, number | number[]> = { light: 8, medium: 14, success: [8, 40, 12], warning: [14, 60, 14] };

let label: HTMLLabelElement | null = null;

function iosTick(): void {
  if (!label) {
    label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-10px;top:0";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.append(input);
    document.body.append(label);
  }
  label.click();
}

const ios = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);

export function haptic(kind: Kind = "light"): void {
  if (typeof navigator === "undefined") return;
  if (typeof navigator.vibrate === "function" && !ios) navigator.vibrate(PATTERNS[kind]);
  else if (ios) {
    iosTick();
    if (kind === "success" || kind === "warning") setTimeout(iosTick, 90);
  }
}
