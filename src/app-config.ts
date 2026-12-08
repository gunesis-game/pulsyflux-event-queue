import type { SchemaDraft } from "@cfworker/json-schema";
import type { SubscriptionSettings } from "./subscription-settings.ts";

/** Fixed settings for the object graph; per-deploy limits come from Env. */
export interface AppConfig {
  readonly queuesApiBase: string;
  /** Queues per list page (the API allows up to 500). */
  readonly queuesPerPage: number;
  /** Prefix of every channel queue's name. */
  readonly queuePrefix: string;
  /** Hex characters kept from a schema's SHA-256. */
  readonly schemaHashLength: number;
  /** Longest channel name; queuePrefix + name + 1 + schemaHashLength must be ≤ 63. */
  readonly maxChannelNameLength: number;
  readonly schemaDraft: SchemaDraft;
  /** Largest request body; a queue message is capped at 128 KB. */
  readonly maxBodyBytes: number;
  /** Largest queue message (Cloudflare Queues: 128 KB). */
  readonly maxMessageBytes: number;
  /** Longest queue name (Cloudflare Queues: 63). */
  readonly maxQueueNameLength: number;
  /** How long an unread message is kept (Workers Free: 24 hours). */
  readonly messageRetentionHours: number;
  readonly cors: Record<string, string>;
  /** How often, and how far apart, a new channel's queue is checked until it accepts pulls. */
  readonly consumerReady: { readonly attempts: number; readonly delayMs: number };
  /**
   * How long the Worker copy that created a channel keeps its schema reference with
   * the channel's Notifier after answering, so a publish that follows on another copy
   * finds the schema. Must stay under waitUntil's 30 s limit.
   */
  readonly schemaHoldMs: number;
  /** Everything but maxSubrequests, which comes from Env. */
  readonly subscription: Omit<SubscriptionSettings, "maxSubrequests">;
}
