import { WorkerEntrypoint } from "cloudflare:workers";
import { Container } from "./container.ts";
import type { Env } from "./env.ts";

// The Durable Object class must be exported by the Worker's main module.
export { Notifier } from "./notifier.ts";

// The one module-level object: the composition root, shared by every request this
// Worker copy serves, so in-memory schemas and channel lookups survive between them.
const container = new Container({
  queuesApiBase: "https://api.cloudflare.com/client/v4",
  queuesPerPage: 500,
  queuePrefix: "ch-",
  schemaHashLength: 32,
  maxChannelNameLength: 25, // "ch-" + 25 + "-" + 32 = 61 ≤ 63
  schemaDraft: "2020-12",
  maxBodyBytes: 120_000,
  maxMessageBytes: 128_000,
  maxQueueNameLength: 63,
  messageRetentionHours: 24,
  consumerReady: { attempts: 10, delayMs: 500 }, // up to ~5 s, once per new channel
  schemaHoldMs: 25_000, // under waitUntil's 30 s limit
  cors: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  },
  subscription: {
    heartbeatMs: 30_000,
    batchSize: 10,
    visibilityTimeoutMs: 30_000,
    reconnectMs: 1_000,
  },
});

/** The Worker entry point. */
export default class PulsyfluxWorker extends WorkerEntrypoint<Env> {
  fetch(req: Request): Promise<Response> {
    return container.router(this.env).handle(req, this.ctx);
  }
}
