/** Starts the HTTP server (Bun). The App (database, push, live updates) starts with the first use of getApp(). */

import { getApp } from "../lib/server/app.ts";
import { app } from "./app.ts";

const { cfg } = getApp();

const server = Bun.serve({
  hostname: cfg.host,
  port: cfg.port,
  fetch: app.fetch,
  // Server-Sent Events (/api/live) stay open; heartbeats keep them alive well below this.
  idleTimeout: 60,
});

console.log(`LARP-Kalender on http://${server.hostname}:${server.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    void server.stop();
    process.exit(0);
  });
