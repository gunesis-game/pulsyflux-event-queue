import type { ChannelDirectory } from "./channel-directory.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { QueueClient } from "./queue-client.ts";

/**
 * GET /channels — every channel in the account, read from its queue names:
 * `{ "channels": [{ "channel_id", "name", "schema_hash" }] }`. Schemas are not
 * included: a queue holds only messages, so the Worker keeps them in memory only.
 */
export class ListChannelsHandler {
  readonly #client: QueueClient;
  readonly #directory: ChannelDirectory;
  readonly #parser: ChannelIdParser;

  constructor(client: QueueClient, directory: ChannelDirectory, parser: ChannelIdParser) {
    this.#client = client;
    this.#directory = directory;
    this.#parser = parser;
  }

  async handle(): Promise<Response> {
    const queues = await this.#client.listQueues();
    this.#directory.index(queues);
    const channels = queues
      .map((q) => this.#parser.fromQueueName(q.queue_name))
      .filter((id) => id !== null)
      .map((id) => ({ channel_id: id.toString(), name: id.name, schema_hash: id.schemaHash }))
      .sort((a, b) => a.channel_id.localeCompare(b.channel_id));
    return Response.json({ channels });
  }
}
