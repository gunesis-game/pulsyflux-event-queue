import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "./env.ts";
import { ApiEntry } from "./generated/api-entry.ts";

// The Durable Object class must be exported by the Worker's main module.
export { Hub } from "./hub.ts";

// The one module-level object: the generated API entry, shared by every request this
// Worker copy serves, so in-memory schemas survive between them. This entry point knows
// only the generated code (src/generated/, from public/docs/openapi.json).
const api = new ApiEntry<Env>();

/** The Worker entry point: every request goes to the generated API. */
export default class PulsyfluxWorker extends WorkerEntrypoint<Env> {
  fetch(req: Request): Promise<Response> {
    return api.handle(req, this.env, this.ctx);
  }
}
