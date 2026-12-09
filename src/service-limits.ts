/** The limits and quotas the service runs under, as `GET /limits` reports them. */
export interface ServiceLimits {
  /** Durable Object requests included per day (Workers Free: 100,000); each publish and each subscribe uses one. */
  readonly hub_requests_per_day: number;
  /** Largest request body the Worker accepts, and so the largest message. */
  readonly max_body_bytes: number;
  /** Longest channel name. */
  readonly max_channel_name_length: number;
  /** JSON Schema draft that schemas are validated with. */
  readonly schema_draft: string;
  /** How often an idle stream writes a `: ping` comment; costs nothing. */
  readonly heartbeat_interval_ms: number;
}
