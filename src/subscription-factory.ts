import type { HubClient } from "./hub-client.ts";
import { SseStream } from "./sse-stream.ts";
import { Subscription } from "./subscription.ts";

/** Creates a Subscription, with its own SSE stream, for each subscriber. */
export class SubscriptionFactory {
  readonly #hub: HubClient;
  readonly #heartbeatMs: number;
  readonly #reconnectMs: number;

  /**
   * @param heartbeatMs how long an idle stream waits before writing a `: ping` comment
   * @param reconnectMs EventSource reconnect delay sent to the client
   */
  constructor(hub: HubClient, heartbeatMs: number, reconnectMs: number) {
    this.#hub = hub;
    this.#heartbeatMs = heartbeatMs;
    this.#reconnectMs = reconnectMs;
  }

  create(channelId: string, signal: AbortSignal): Subscription {
    return new Subscription(this.#hub, channelId, new SseStream(), signal, this.#heartbeatMs, this.#reconnectMs);
  }
}
