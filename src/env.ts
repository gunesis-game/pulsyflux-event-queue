import type { Notifier } from "./notifier.ts";

/** The Worker's bindings, vars and secrets. */
export interface Env {
  /** One Notifier Durable Object per channel: the doorbell that wakes subscribers. */
  readonly NOTIFIER: DurableObjectNamespace<Notifier>;
  /** Account id, for the Queues API. */
  readonly ACCOUNT_ID: string;
  /** Secret: API token with Queues Read + Write (create queues, send, pull, ack). */
  readonly QUEUES_API_TOKEN: string;
  /** Most queues the account may hold; channel creation stops here. Free plan: 10,000. */
  readonly MAX_QUEUES?: string;
  /** Pulls, acks and Notifier calls one SSE connection may make before it asks the client to reconnect. */
  readonly MAX_SUBREQUESTS?: string;
  /** Queue operations included per day, reported by GET /limits. Workers Free: 10,000. */
  readonly QUEUE_OPERATIONS_PER_DAY?: string;
}
