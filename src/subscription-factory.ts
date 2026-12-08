import type { QueueClient } from "./queue-client.ts";
import { SseStream } from "./sse-stream.ts";
import { Subscription } from "./subscription.ts";
import type { SubscriptionSettings } from "./subscription-settings.ts";

/** Creates a Subscription, with its own SSE stream, for each subscriber. */
export class SubscriptionFactory {
  readonly #client: QueueClient;
  readonly #settings: SubscriptionSettings;

  constructor(client: QueueClient, settings: SubscriptionSettings) {
    this.#client = client;
    this.#settings = settings;
  }

  /** @param subrequestsUsed subrequests this request already made (e.g. a queue lookup) */
  create(queueId: string, signal: AbortSignal, subrequestsUsed: number): Subscription {
    return new Subscription(this.#client, queueId, new SseStream(), signal, this.#settings, subrequestsUsed);
  }
}
