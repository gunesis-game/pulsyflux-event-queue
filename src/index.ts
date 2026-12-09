import { WorkerEntrypoint } from "cloudflare:workers";
import api from "./api/index.ts";
import type { Env } from "./env.ts";

// The Durable Object class must be exported by the Worker's main module.
export { Hub } from "./hub.ts";

/**
 * The Worker entry point. It knows only the API layer generated from the OpenAPI
 * document (src/api/index.ts, by hono-takibi): every request goes to it.
 */
export default class PulsyfluxWorker extends WorkerEntrypoint<Env> {
  fetch(req: Request): Response | Promise<Response> {
    return api.fetch(req, this.env, this.ctx);
  }
}
