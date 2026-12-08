import type { Notifier } from "./notifier.ts";

/**
 * Reaches a channel's Notifier Durable Object, named by the channel_id. Each call
 * is one Durable Object request and one subrequest of the calling request.
 */
export class ChannelNotifier {
  readonly #namespace: DurableObjectNamespace<Notifier>;

  constructor(namespace: DurableObjectNamespace<Notifier>) {
    this.#namespace = namespace;
  }

  /** Leaves `callback` with the channel's Notifier; it is called on every publish. */
  async listen(channelId: string, listenerId: string, callback: () => void): Promise<void> {
    await this.#stub(channelId).thisIsWhereIAm(listenerId, callback as never);
  }

  async leave(channelId: string, listenerId: string): Promise<void> {
    await this.#stub(channelId).iAmGone(listenerId);
  }

  /** Rings the channel's listeners; returns how many were rung. */
  async ring(channelId: string): Promise<number> {
    return this.#stub(channelId).notify();
  }

  #stub(channelId: string): DurableObjectStub<Notifier> {
    return this.#namespace.get(this.#namespace.idFromName(channelId));
  }
}
