/**
 * Takes the pictures the install dialog of Android and desktop browsers shows (manifest `screenshots`), from a
 * running app:
 *
 *   bun scripts/make-screenshots.ts http://localhost:3000
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const out = join(import.meta.dir, "../public/icons/screens");
mkdirSync(out, { recursive: true });

interface Page {
  goto(url: string, opts: { waitUntil: "load" }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(opts: { path: string }): Promise<unknown>;
  locator(selector: string): { first(): { getAttribute(name: string): Promise<string | null> } };
}
interface Browser {
  newPage(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number; serviceWorkers: "block" }): Promise<Page>;
  close(): Promise<void>;
}

// Playwright is not a dependency of the app: a global install works, or `bun add -d playwright`.
const playwright = "playwright";
const { chromium } = (await import(playwright)) as { chromium: { launch(): Promise<Browser> } };
const browser = await chromium.launch();

const phone = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, serviceWorkers: "block" } as const;
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block" } as const;

async function shot(name: string, path: string, opts: typeof phone | typeof desktop): Promise<Page> {
  const page = await browser.newPage(opts);
  await page.goto(base + path, { waitUntil: "load" });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(out, `${name}.png`) });
  return page;
}

try {
  const list = await shot("termine", "/", phone);
  const event = (await list.locator('a[href^="/termin/"]').first().getAttribute("href")) ?? "/";
  await Promise.all([shot("termin", event, phone), shot("kalender", "/kalender", phone), shot("desktop", event, desktop)]);
} finally {
  await browser.close();
}
console.log("Screenshots written to", out);
