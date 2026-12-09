import type { SchemaDraft } from "@cfworker/json-schema";
import type { ServiceLimits } from "./service-limits.ts";

/** Fixed settings for the object graph. */
export interface AppConfig {
  /** Hex characters kept from a schema's SHA-256. */
  readonly schemaHashLength: number;
  /** The spec's security schemes the Worker checks (all of them are a Cloudflare Access token). */
  readonly securitySchemes: readonly string[];
  /**
   * How long the Worker copy that created a channel keeps its schema reference with
   * the channel's hub after answering, so a publish that follows on another copy
   * finds the schema. Must stay under waitUntil's 30 s limit.
   */
  readonly schemaHoldMs: number;
  /** The least time between two fetches of Access's public keys by one Worker copy. */
  readonly accessKeysRefetchMs: number;
  /** EventSource reconnect delay sent to subscribers. */
  readonly reconnectMs: number;
  /** The limits GET /limits reports, which the service also applies. */
  readonly limits: ServiceLimits & { readonly schema_draft: SchemaDraft };
}
