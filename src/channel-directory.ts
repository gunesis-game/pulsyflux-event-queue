import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { QueueClient } from "./queue-client.ts";
import type { QueueInfo } from "./queue-info.ts";

/** Finds channels' queues, remembering channel id → queue id for the Worker copy's lifetime. */
export class ChannelDirectory {
  readonly #queueIds = new Map<string, string>();
  readonly #parser: ChannelIdParser;

  constructor(parser: ChannelIdParser) {
    this.#parser = parser;
  }

  /** The channel's queue id, listing the account's queues once on a cache miss. */
  async queueIdFor(client: QueueClient, channelId: ChannelId): Promise<string | null> {
    const key = channelId.toString();
    if (!this.#queueIds.has(key)) this.index(await client.listQueues());
    return this.#queueIds.get(key) ?? null;
  }

  /** Remembers every channel queue in a listing. */
  index(queues: QueueInfo[]): void {
    for (const q of queues) {
      const id = this.#parser.fromQueueName(q.queue_name);
      if (id) this.#queueIds.set(id.toString(), q.queue_id);
    }
  }

  remember(channelId: ChannelId, queueId: string): void {
    this.#queueIds.set(channelId.toString(), queueId);
  }

  /** Whether any queue in the listing belongs to a channel with this name. */
  isNameTaken(queues: QueueInfo[], name: string): boolean {
    return queues.some((q) => this.#parser.fromQueueName(q.queue_name)?.name === name);
  }
}
