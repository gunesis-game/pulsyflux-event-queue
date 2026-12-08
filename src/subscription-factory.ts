import type { ChannelNotifier } from "./channel-notifier.ts";
import { Doorbell } from "./doorbell.ts";
import type { QueueClient } from "./queue-client.ts";
import { SseStream } from "./sse-stream.ts";
import { Subscription } from "./subscription.ts";
import type { SubscriptionSettings } from "./subscription-settings.ts";

/** Creates a Subscription, with its own SSE stream and doorbell, for each subscriber. */
export class SubscriptionFactory {
  readonly #client: QueueClient;
  readonly #notifier: ChannelNotifier;
  readonly #settings: SubscriptionSettings;

  constructor(client: QueueClient, notifier: ChannelNotifier, settings: SubscriptionSettings) {
    this.#client = client;
    this.#notifier = notifier;
    this.#settings = settings;
  }

  /** @param subrequestsUsed subrequests this request already made (e.g. a queue lookup) */
  create(channelId: string, queueId: string, signal: AbortSignal, subrequestsUsed: number): Subscription {
    return new Subscription(
      this.#client, this.#notifier, channelId, queueId, new SseStream(), new Doorbell(), signal, this.#settings,
      subrequestsUsed,
    );
  }
}
