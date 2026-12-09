import type { Hub } from "./hub.ts";

/** The Worker's bindings. */
export interface Env {
  /** One hub Durable Object per channel: passes every publish to every subscriber. */
  readonly HUB: DurableObjectNamespace<Hub>;
}
