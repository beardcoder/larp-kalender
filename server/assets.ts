/** The hashed browser assets of the last build (dist/manifest.json, written by scripts/build.ts). */

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AssetManifest } from "../scripts/build.ts";

export const DIST = join(import.meta.dir, "..", "dist");
const file = join(DIST, "manifest.json");

let cached: { mtime: number; manifest: AssetManifest } | null = null;

/** Re-read when the build changed it (watch mode); missing build -> a clear error page instead of a crash. */
export function assets(): AssetManifest {
  let mtime = 0;
  try {
    mtime = statSync(file).mtimeMs;
  } catch {
    throw new Error("No browser build found. Run `bun run build` (or `bun run dev`).");
  }
  if (cached?.mtime !== mtime) cached = { mtime, manifest: JSON.parse(readFileSync(file, "utf8")) as AssetManifest };
  return cached.manifest;
}
