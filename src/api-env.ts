import type { Env } from "./env.ts";

/** The Hono environment the API's routers run in: the Worker's bindings. */
export interface ApiEnv {
  Bindings: Env;
}
