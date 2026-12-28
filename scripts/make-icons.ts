/**
 * Generates the PWA artwork in public/icons: a fjell under a low sun on spruce, and a social image
 * with a scene of the app, and the launch images for iPhones. Rendered in Chromium (Playwright) so that image uses the app's fonts; ImageMagick packs favicon.ico.
 *
 *   bun scripts/make-icons.ts
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LAUNCH_SCREENS, launchFile, type Scheme } from "../lib/shared/launch.ts";
import { THEME_COLORS } from "../lib/shared/theme.ts";
import { Scene, SceneSprite } from "../ui/components/Scene.tsx";

const root = join(import.meta.dir, "..");
const out = join(root, "public/icons");
mkdirSync(join(out, "launch"), { recursive: true });

const PINE = "#0f6653";
const PINE_DARK = "#0a4439";
const PAPER = "#f8fcfd";
const SUN = "#f7bd4a";
const RIDGE_FAR = "#8ccbb6";
const RIDGE_MID = "#3f9a80";
const RIDGE_NEAR = "#f8fcfd";

/** The mark on a 100×100 grid: a low sun behind a fjell, a softer ridge and snow. */
function mark(simple = false): string {
  return [
    `<circle cx="69" cy="31" r="${simple ? 14 : 12}" fill="${SUN}"/>`,
    `<path d="M0 72 L19 54 L29 60 L49 35 L63 51 L73 45 L100 66 V100 H0Z" fill="${RIDGE_FAR}" stroke="${RIDGE_FAR}" stroke-width="3" stroke-linejoin="round"/>`,
    simple ? "" : `<path d="M0 79 C14 73 24 68 36 70 C50 72 60 80 74 76 C84 73 92 70 100 72 V100 H0Z" fill="${RIDGE_MID}"/>`,
    `<path d="M0 88 C20 82 36 80 52 84 C68 88 82 84 100 86 V100 H0Z" fill="${RIDGE_NEAR}"/>`,
  ].join("");
}

/** Square icon: rounded (any purpose) or full bleed (maskable, Apple). The sun stays inside the maskable safe zone. */
function icon(size: number, opts: { radius?: number; simple?: boolean } = {}): string {
  const { radius = 22, simple = false } = opts;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
<defs><clipPath id="c"><rect width="100" height="100" rx="${radius}"/></clipPath>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${PINE}"/><stop offset="1" stop-color="${PINE_DARK}"/></linearGradient></defs>
<g clip-path="url(#c)"><rect width="100" height="100" fill="url(#g)"/>${mark(simple)}</g></svg>`;
}

/** Glyph for shortcuts on the pine tile. */
function shortcut(glyph: string): string {
  const paths: Record<string, string> = {
    calendar: `<rect x="28" y="32" width="44" height="40" rx="7" fill="none" stroke="${PAPER}" stroke-width="6"/><path d="M28 46h44M40 25v12M60 25v12" stroke="${PAPER}" stroke-width="6" stroke-linecap="round"/>`,
    bookmark: `<path d="M34 26h32v50l-16-11-16 11z" fill="${PAPER}"/>`,
    suggest: `<path d="M50 28v44M28 50h44" stroke="${PAPER}" stroke-width="8" stroke-linecap="round"/>`,
    bell: `<path d="M32 64V48a18 18 0 0 1 36 0v16l6 6H26z" fill="${PAPER}"/><path d="M44 74a6 6 0 0 0 12 0z" fill="${PAPER}"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 100 100"><rect width="100" height="100" rx="24" fill="${PINE}"/>${paths[glyph]}</svg>`;
}

/** Fonts as data URLs: a page set with setContent may not load files. */
interface Page {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  setContent(html: string, opts?: { waitUntil?: "load" }): Promise<void>;
  screenshot(opts: { path: string; omitBackground?: boolean; clip?: { x: number; y: number; width: number; height: number } }): Promise<unknown>;
  evaluate<T>(fn: () => T): Promise<unknown>;
}
interface Browser {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

const fontUrl = (pkg: string, file: string) =>
  `data:font/woff2;base64,${readFileSync(join(root, "node_modules/@fontsource-variable", pkg, "files", file)).toString("base64")}`;

const og = `<!doctype html><html><head><style>
@font-face{font-family:D;src:url("${fontUrl("familjen-grotesk", "familjen-grotesk-latin-wght-normal.woff2")}")}
@font-face{font-family:T;src:url("${fontUrl("schibsted-grotesk", "schibsted-grotesk-latin-wght-normal.woff2")}")}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
.scene-sprite{position:absolute}
.scene{position:absolute;inset:0;width:1200px;height:630px}
.scene use{transform:translateX(92px)}
.text{position:absolute;left:84px;top:54px;color:var(--on)}
.kicker{font:700 28px T}
h1{margin:12px 0 0;font:700 112px/.96 D;letter-spacing:-.04em}
p{margin:24px 0 0;font:600 30px T}
${readFileSync(join(root, "ui/styles/scenes.css"), "utf8")}
</style></head><body>
${renderToStaticMarkup(createElement(SceneSprite))}${renderToStaticMarkup(createElement(Scene, { world: "summer", motif: "castle", seed: 8, sun: [352, 82, 25] }))}
<div class="text world-summer"><div class="kicker">LARP-Kalender</div><h1>Alle Termine.<br>Ein Kalender.</h1><p>Mit Anmeldelinks und Fristen</p></div>
</body></html>`;

// Playwright is not a dependency of the app: a global install works, or `bun add -d playwright`.
const playwright = "playwright";
const { chromium } = (await import(playwright)) as { chromium: { launch(): Promise<Browser> } };
const browser = await chromium.launch();
const page = await browser.newPage();

async function png(name: string, svg: string, size: number): Promise<void> {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</body></html>`);
  await page.screenshot({ path: join(out, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

try {
  writeFileSync(join(out, "icon.svg"), icon(512));
  await png("icon-192.png", icon(192), 192);
  await png("icon-512.png", icon(512), 512);
  // Maskable and Apple: full bleed, the platform rounds the corners.
  await png("icon-maskable-512.png", icon(512, { radius: 0 }), 512);
  await png("apple-touch-icon.png", icon(180, { radius: 0 }), 180);
  for (const size of [16, 32, 48]) await png(`favicon-${size}.png`, icon(size, { simple: true }), size);
  // Monochrome badge for Android notifications: the sun over one ridge.
  await png(
    "badge-96.png",
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 100 100"><circle cx="66" cy="32" r="13" fill="#fff"/><path d="M4 80 C18 62 30 52 42 58 C54 64 62 46 74 44 C84 42 92 54 96 60 V84 H4Z" fill="#fff"/></svg>`,
    96,
  );
  for (const glyph of ["calendar", "bookmark", "suggest", "bell"]) await png(`shortcut-${glyph}.png`, shortcut(glyph), 96);

  // Launch images: the app's ground with the mark, so the app appears on it without a flash.
  for (const s of LAUNCH_SCREENS)
    for (const scheme of ["light", "dark"] satisfies Scheme[]) {
      const [width, height, size] = [s.width * s.ratio, s.height * s.ratio, 104 * s.ratio];
      await page.setViewportSize({ width, height });
      await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${THEME_COLORS[scheme]}">${icon(size)}</body>`);
      await page.screenshot({ path: join(out, "launch", launchFile(s, scheme)) });
    }

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(og, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, "og-image.png") });
} finally {
  await browser.close();
}

const magick = Bun.which("magick") ?? Bun.which("convert");
if (!magick) throw new Error("ImageMagick is needed to pack favicon.ico");
const ico = Bun.spawnSync([magick, ...[16, 32, 48].map((s) => join(out, `favicon-${s}.png`)), join(out, "favicon.ico")]);
if (ico.exitCode !== 0) throw new Error(ico.stderr.toString());
rmSync(join(out, "favicon-48.png"));
console.log("Icons written to", out);
