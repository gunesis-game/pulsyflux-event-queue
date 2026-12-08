/** The limits and quotas the service runs under, as `GET /limits` reports them. */
export interface ServiceLimits {
  /** Most queues the account may hold; channel creation stops here. */
  readonly max_queues: number;
  /** Queue operations included per day (Workers Free: 10,000). */
  readonly queue_operations_per_day: number;
  /** Pulls, acks and Notifier calls one SSE stream may make before it reconnects. */
  readonly subrequests_per_stream: number;
  /** Largest request body the Worker accepts. */
  readonly max_body_bytes: number;
  /** Largest queue message. */
  readonly max_message_bytes: number;
  /** Longest channel name. */
  readonly max_channel_name_length: number;
  /** Longest queue name. */
  readonly max_queue_name_length: number;
  /** How long an unread message stays in a queue. */
  readonly message_retention_hours: number;
  /** JSON Schema draft that schemas are validated with. */
  readonly schema_draft: string;
  /** How often an idle stream writes a `: ping` comment; costs no Queue operation. */
  readonly heartbeat_interval_ms: number;
  /** Messages per pull. */
  readonly pull_batch_size: number;
  /** How long a pulled, unacknowledged message stays hidden. */
  readonly visibility_timeout_ms: number;
}
