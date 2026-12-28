/**
 * Builds the browser assets into dist/: the bundles and styles of the app and the backend with content hashes, the
 * web fonts, the service worker with its precache list, and .br/.gz copies for the server.
 * `--watch` rebuilds on changes (development).
 *
 *   bun scripts/build.ts [--watch]
 */

import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import { basename, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = join(import.meta.dir, "..");
const out = join(root, "dist");
const dev = process.argv.includes("--watch");

export interface AssetManifest {
  /** Served path of each entry, e.g. "main.js" -> "/assets/main-3f2a1c9d.js". */
  files: Record<string, string>;
  /** Scripts each entry imports, for `modulepreload`. */
  imports: Record<string, string[]>;
  /** Fonts worth preloading (latin subsets). */
  preload: string[];
  version: string;
}

/** The fonts of base.css, referenced there as /assets/fonts/<file> (Bun would inline them as data URLs). */
const FONTS = [
  "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2",
  "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-ext-wght-normal.woff2",
  "@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2",
  "@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-ext-wght-normal.woff2",
];

const hash = (data: string | Uint8Array) => new Bun.CryptoHasher("sha1").update(data).digest("hex").slice(0, 10);

/** Writes a file under /assets with its content hash in the name; returns the served path. */
async function emit(name: string, data: string | Uint8Array): Promise<string> {
  const dot = name.lastIndexOf(".");
  const file = `${name.slice(0, dot)}-${hash(data)}${name.slice(dot)}`;
  await writeFile(join(out, "assets", file), data);
  return `/assets/${file}`;
}

async function bundle(): Promise<AssetManifest> {
  const started = performance.now();
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "assets"), { recursive: true });

  const fonts = new Map<string, string>();
  const preload: string[] = [];
  for (const font of FONTS) {
    const served = await emit(basename(font), new Uint8Array(await Bun.file(join(root, "node_modules", font)).arrayBuffer()));
    fonts.set(`/assets/fonts/${basename(font)}`, served);
    if (font.endsWith("-latin-wght-normal.woff2")) preload.push(served);
  }

  const files: Record<string, string> = {};
  const imports: Record<string, string[]> = {};
  const chunks: string[] = [];
  // Each on its own: in one build, what only the backend uses of a library would end up in the chunk both share.
  for (const entrypoints of [["ui/main.tsx", "ui/styles/app.css"], ["ui/admin.tsx", "ui/styles/admin.css"]]) {
    const result = await Bun.build({
      entrypoints: entrypoints.map((path) => join(root, path)),
      target: "browser",
      minify: !dev,
      sourcemap: dev ? "inline" : "none",
      external: ["/assets/*"],
      // Motion loads its drag and layout features on demand.
      splitting: true,
      naming: { entry: "[name].[ext]", chunk: "chunk-[hash].[ext]" },
      metafile: true,
      jsx: { runtime: "automatic", importSource: "react", development: dev },
      define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      throw new Error("Build failed");
    }
    // Everything an entry needs before it runs, through all its chunks; what loads on demand is left out.
    const outputs = new Map(Object.entries(result.metafile!.outputs).map(([path, o]) => [basename(path), o]));
    const needs = (name: string): string[] =>
      outputs.get(name)!.imports.flatMap((i) => (i.kind === "import-statement" ? [basename(i.path), ...needs(basename(i.path))] : []));
    for (const o of result.outputs) {
      const name = basename(o.path);
      let text = await o.text();
      if (o.kind === "chunk") {
        // Imported by name, with the hash Bun gave it.
        await writeFile(join(out, "assets", name), text);
        chunks.push(`/assets/${name}`);
        continue;
      }
      if (name.endsWith(".css")) for (const [from, to] of fonts) text = text.replaceAll(from, to);
      files[name] = await emit(name, text);
      imports[name] = [...new Set(needs(name))].map((chunk) => `/assets/${chunk}`);
    }
  }
  for (const need of ["main.js", "admin.js", "app.css", "admin.css"]) if (!files[need]) throw new Error(`Missing build output ${need}`);

  const version = hash([...Object.values(files), ...chunks].join("|"));

  // Service worker: fixed URL, knows the hashed files of this build.
  const precache = [files["main.js"], ...imports["main.js"]!, files["app.css"], ...preload, "/icons/icon.svg", "/icons/icon-192.png"];
  const sw = await Bun.build({
    entrypoints: [join(root, "ui/sw.ts")],
    target: "browser",
    minify: !dev,
    define: { __VERSION__: JSON.stringify(version), __PRECACHE__: JSON.stringify(precache) },
  });
  if (!sw.success) {
    for (const log of sw.logs) console.error(log);
    throw new Error("Service worker build failed");
  }
  const swCode = await sw.outputs[0]!.text();
  if (!swCode.includes(version)) throw new Error("The service worker does not know its version");
  await writeFile(join(out, "sw.js"), swCode);

  const manifest: AssetManifest = { files, imports, preload, version };
  await writeFile(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));

  if (!dev) await precompress(out);
  console.log(`[build] ${Object.keys(files).length} entries, version ${version} in ${Math.round(performance.now() - started)} ms`);
  return manifest;
}

/** .br and .gz next to text files, served by serveStatic({ precompressed: true }). */
async function precompress(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    if ((await stat(path)).isDirectory()) {
      await precompress(path);
      continue;
    }
    if (!/\.(js|css|svg|json)$/.test(name)) continue;
    const data = new Uint8Array(await Bun.file(path).arrayBuffer());
    await writeFile(`${path}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
    await writeFile(`${path}.gz`, gzipSync(data, { level: 9 }));
  }
}

if (import.meta.main) {
  await bundle();
  if (dev) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const again = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void bundle().catch((err) => console.error(err)), 80);
    };
    for (const dir of ["ui", "lib/shared"]) watch(join(root, dir), { recursive: true }, again);
    console.log("[build] watching ui/ and lib/shared/");
  }
}
