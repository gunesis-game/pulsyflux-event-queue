import type { PulledMessage } from "./pulled-message.ts";
import type { QueueClient } from "./queue-client.ts";
import type { SseStream } from "./sse-stream.ts";
import type { SubscriptionSettings } from "./subscription-settings.ts";

/**
 * Feeds one SSE stream from one channel's queue: pull a batch, write each message
 * as an event, acknowledge only what was written. Unacknowledged messages return
 * to the queue when their visibility timeout runs out, so a dropped client loses
 * nothing. Each message reaches ONE subscriber: whoever pulls it first.
 *
 * Every pull and ack is a subrequest, and a request may make only so many
 * (50 on Workers Free). When the budget is spent the stream ends and
 * EventSource reconnects on its own.
 */
export class Subscription {
  readonly #client: QueueClient;
  readonly #queueId: string;
  readonly #stream: SseStream;
  readonly #signal: AbortSignal;
  readonly #settings: SubscriptionSettings;
  #budget: number;

  constructor(
    client: QueueClient,
    queueId: string,
    stream: SseStream,
    signal: AbortSignal,
    settings: SubscriptionSettings,
    subrequestsUsed: number,
  ) {
    this.#client = client;
    this.#queueId = queueId;
    this.#stream = stream;
    this.#signal = signal;
    this.#settings = settings;
    this.#budget = settings.maxSubrequests - subrequestsUsed;
  }

  response(): Response {
    return this.#stream.response();
  }

  async run(): Promise<void> {
    try {
      await this.#stream.retry(this.#settings.reconnectMs);
      await this.#stream.comment("connected");
      while (!this.#signal.aborted && this.#budget >= 2) {
        const messages = await this.#pull();
        if (messages.length === 0) {
          await this.#stream.comment("ping"); // keeps proxies from closing the idle stream
          await this.#sleep(this.#settings.idleWaitMs);
          continue;
        }
        const delivered = await this.#deliver(messages);
        await this.#ack(delivered);
        if (delivered.length < messages.length) return; // client is gone
      }
    } catch (err) {
      console.error("subscription ended", err);
    } finally {
      await this.#stream.close();
    }
  }

  async #pull(): Promise<PulledMessage[]> {
    this.#budget--;
    return this.#client.pullMessages(this.#queueId, this.#settings.batchSize, this.#settings.visibilityTimeoutMs);
  }

  /** Writes messages in order; returns the lease ids of those written. */
  async #deliver(messages: PulledMessage[]): Promise<string[]> {
    const delivered: string[] = [];
    for (const msg of messages) {
      try {
        await this.#stream.event(this.#eventId(msg), msg.body);
        delivered.push(msg.lease_id);
      } catch {
        break; // the rest return to the queue after the visibility timeout
      }
    }
    return delivered;
  }

  async #ack(leaseIds: string[]): Promise<void> {
    if (leaseIds.length === 0) return;
    this.#budget--;
    await this.#client.ackMessages(this.#queueId, leaseIds);
  }

  /** The event id set at publish time, or the queue's message id. */
  #eventId(msg: PulledMessage): string {
    try {
      return JSON.parse(msg.body).id ?? msg.id;
    } catch {
      return msg.id;
    }
  }

  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.#signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }
}
