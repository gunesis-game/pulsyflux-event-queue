/** Tuning for the pull → write → ack loop behind each SSE stream. */
export interface SubscriptionSettings {
  /** Pulls + acks one stream may make before it ends and the client reconnects. */
  readonly maxSubrequests: number;
  /** Wait between pulls while the queue is empty. */
  readonly idleWaitMs: number;
  /** Messages per pull (the API allows up to 100). */
  readonly batchSize: number;
  /** How long a pulled message stays leased before it returns to the queue. */
  readonly visibilityTimeoutMs: number;
  /** EventSource reconnect delay sent to the client. */
  readonly reconnectMs: number;
}
