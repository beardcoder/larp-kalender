/**
 * The short viewport of some iPhone Home Screen apps.
 *
 * An app whose icon was added while the status bar was translucent draws under the status bar, yet iOS can size
 * its viewport as if the status bar took room: a strip as tall as the status bar stays empty at the bottom of the
 * screen, below the tab bar (WebKit bug 313800).
 *
 * In standalone mode app.css sizes the root to 100vh, which makes iOS lay out the full screen on most versions,
 * usually within a second of launch. This watches what came of it:
 * - if the root stays taller than what iOS shows, it goes back to the visible height (`is-viewport-clamped`), so
 *   nothing ends up in the strip, where iOS draws nothing;
 * - while the strip is there, the bars below stop reserving room for the home indicator (`has-viewport-strip`):
 *   the strip already keeps them clear of it.
 */

const SETTLE_MS = 1500;

export function watchViewport(): void {
  const standalone =
    matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!standalone) return;

  const root = document.documentElement;
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
  document.body.append(probe);

  let settled = false;
  const check = () => {
    if (settled && root.getBoundingClientRect().height > innerHeight + 1) root.classList.add("is-viewport-clamped");
    const portrait = innerHeight >= innerWidth;
    const screenHeight = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const top = probe.offsetHeight;
    // The strip is as tall as the status bar the page already draws under.
    root.classList.toggle("has-viewport-strip", top > 0 && Math.abs(screenHeight - innerHeight - top) <= 8);
  };

  check();
  addEventListener("resize", check);
  setTimeout(() => {
    settled = true;
    check();
  }, SETTLE_MS);
}
