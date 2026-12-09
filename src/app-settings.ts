import type { SchemaDraft } from "@cfworker/json-schema";
import type { AppConfig } from "./app-config.ts";
import type { ServiceLimits } from "./service-limits.ts";

/** The service's fixed settings and limits. */
export class AppSettings implements AppConfig {
  readonly schemaHashLength = 32;
  readonly schemaHoldMs = 25_000; // under waitUntil's 30 s limit
  readonly reconnectMs = 1_000;
  readonly accessKeysRefetchMs = 10_000;
  readonly cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  readonly limits: ServiceLimits & { readonly schema_draft: SchemaDraft } = {
    hub_requests_per_day: 100_000, // Durable Object requests on Workers Free
    max_body_bytes: 120_000,
    max_channel_name_length: 25,
    schema_draft: "2020-12",
    heartbeat_interval_ms: 30_000,
  };
}
