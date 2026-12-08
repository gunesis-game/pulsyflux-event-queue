import type { ChannelNotifier } from "./channel-notifier.ts";
import type { Doorbell } from "./doorbell.ts";
import type { PulledMessage } from "./pulled-message.ts";
import type { QueueClient } from "./queue-client.ts";
import type { SseStream } from "./sse-stream.ts";
import type { SubscriptionSettings } from "./subscription-settings.ts";

/**
 * Feeds one SSE stream from one channel's queue, without polling. It leaves a
 * callback with the channel's Notifier and waits; each publish rings it, and only
 * then does it pull: write each message as an event, acknowledge only what was
 * written. Unacknowledged messages return to the queue when their visibility
 * timeout runs out, so a dropped client loses nothing. Each message reaches ONE
 * subscriber: whoever pulls it first.
 *
 * While nothing is published it makes no Queue operations; it only writes a
 * `: ping` comment now and then so proxies keep the stream open. A ring whose pull
 * finds nothing (another subscriber was faster) writes `: empty`.
 *
 * Every pull, ack and Notifier call is a subrequest, and a request may make only
 * so many (50 on Workers Free). When the budget is spent the stream ends and
 * EventSource reconnects on its own.
 */
export class Subscription {
  readonly #client: QueueClient;
  readonly #notifier: ChannelNotifier;
  readonly #channelId: string;
  readonly #queueId: string;
  readonly #stream: SseStream;
  readonly #bell: Doorbell;
  readonly #signal: AbortSignal;
  readonly #settings: SubscriptionSettings;
  #budget: number;

  constructor(
    client: QueueClient,
    notifier: ChannelNotifier,
    channelId: string,
    queueId: string,
    stream: SseStream,
    bell: Doorbell,
    signal: AbortSignal,
    settings: SubscriptionSettings,
    subrequestsUsed: number,
  ) {
    this.#client = client;
    this.#notifier = notifier;
    this.#channelId = channelId;
    this.#queueId = queueId;
    this.#stream = stream;
    this.#bell = bell;
    this.#signal = signal;
    this.#settings = settings;
    this.#budget = settings.maxSubrequests - subrequestsUsed - 1; // 1 kept for leaving the Notifier
  }

  response(): Response {
    return this.#stream.response();
  }

  async run(): Promise<void> {
    const listenerId = crypto.randomUUID();
    let listening = false;
    try {
      await this.#stream.retry(this.#settings.reconnectMs);
      await this.#stream.comment("connected");
      this.#budget--;
      await this.#notifier.listen(this.#channelId, listenerId, () => this.#bell.ring());
      listening = true;
      this.#bell.ring(); // deliver what was published before we listened
      while (!this.#signal.aborted && this.#budget >= 2) {
        const rung = await this.#bell.wait(this.#settings.heartbeatMs, this.#signal);
        if (this.#signal.aborted) return;
        if (!rung) {
          await this.#stream.comment("ping"); // no Queue operation: keeps proxies from closing the idle stream
          continue;
        }
        if (!(await this.#drain())) return; // client is gone
      }
    } catch (err) {
      console.error("subscription ended", err);
    } finally {
      if (listening) await this.#notifier.leave(this.#channelId, listenerId).catch(() => {});
      await this.#stream.close();
    }
  }

  /** Pulls until the queue is empty or the budget is spent; false once the client is gone. */
  async #drain(): Promise<boolean> {
    while (this.#budget >= 2) {
      const messages = await this.#pull();
      if (messages.length === 0) {
        await this.#stream.comment("empty");
        return true;
      }
      const delivered = await this.#deliver(messages);
      await this.#ack(delivered);
      if (delivered.length < messages.length) return false;
      if (messages.length < this.#settings.batchSize) return true; // the queue is drained: skip an empty pull
    }
    return true;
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
}
