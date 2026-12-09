import { WorkerEntrypoint } from "cloudflare:workers";
import { Container } from "./container.ts";
import type { Env } from "./env.ts";

// The Durable Object class must be exported by the Worker's main module.
export { Hub } from "./hub.ts";

// The one module-level object: the composition root, shared by every request this
// Worker copy serves, so in-memory schemas survive between them.
const container = new Container({
  schemaHashLength: 32,
  schemaHoldMs: 25_000, // under waitUntil's 30 s limit
  reconnectMs: 1_000,
  accessKeysRefetchMs: 10_000,
  cors: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  },
  limits: {
    hub_requests_per_day: 100_000, // Durable Object requests on Workers Free
    max_body_bytes: 120_000,
    max_channel_name_length: 25,
    schema_draft: "2020-12",
    heartbeat_interval_ms: 30_000,
  },
});

/** The Worker entry point. */
export default class PulsyfluxWorker extends WorkerEntrypoint<Env> {
  fetch(req: Request): Promise<Response> {
    return container.router(this.env).handle(req, this.ctx);
  }
}
