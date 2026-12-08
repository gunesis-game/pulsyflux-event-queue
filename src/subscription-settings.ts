/** Tuning for the wait → pull → write → ack loop behind each SSE stream. */
export interface SubscriptionSettings {
  /** Pulls, acks and Notifier calls one stream may make before it ends and the client reconnects. */
  readonly maxSubrequests: number;
  /** How long a stream waits for a ring before writing a `: ping` comment (no Queue operation). */
  readonly heartbeatMs: number;
  /** Messages per pull (the API allows up to 100). */
  readonly batchSize: number;
  /** How long a pulled message stays leased before it returns to the queue. */
  readonly visibilityTimeoutMs: number;
  /** EventSource reconnect delay sent to the client. */
  readonly reconnectMs: number;
}
